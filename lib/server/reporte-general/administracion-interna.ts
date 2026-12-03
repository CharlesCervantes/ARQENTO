import "server-only";
import * as z from "zod";
import { db } from "@/lib/server/db";
import type { Prisma } from "@/lib/generated/prisma/client";
import { registrarAuditoriaTx } from "@/lib/server/auditoria";
import { puedeGestionarAdministracionInterna, puedeLiquidarPagos } from "@/lib/server/permisos";
import type { UsuarioSesion } from "@/lib/server/session";
import {
  fechaAParametro,
  formatearRangoSemana,
  obtenerOCrearSemanaTx,
  parametroAFecha,
  semanasAlrededorDe,
} from "@/lib/server/semanas";
import { ProyectoNoEncontradoError, SinPermisoError, ValidacionError } from "@/lib/server/control-de-obra/proyectos";
import {
  administracionImportada,
  calcularReparto,
  centavos,
  mismosParticipantes,
  validarParticipantes,
  versionVigente,
  type EstimacionOrigenAdministracion,
  type ParticipanteAdministracion,
} from "@/lib/reporte-general/administracion-interna";

// ---------------------------------------------------------------------------
// Administración interna por obra (diciembre 2026). Ver
// docs/negocio/03-modulo-reporte-general.md §2.9.
//
// - Configuración versionada por semana (AdministracionInternaVersion): un
//   cambio rige desde la semana elegida y nunca reescribe la configuración que
//   aplicó en semanas anteriores.
// - Pagos: un MovimientoSemanal ADMINISTRACION_INTERNA Pendiente de pago por
//   persona, obra y semana (índice único parcial de movimientos_semanales). Se
//   generan al emitir la estimación General de la semana y al guardar un
//   cambio de configuración para las semanas que ya tienen estimación General
//   emitida. Abrir el Reporte General o una vista preliminar nunca los crea.
// - Un movimiento con pagos (liquidado, cubierto por fondo puente o con saldo
//   trasladado) nunca se reescribe: si el cálculo vigente difiere, se guarda en
//   importeRecalculado para revisión.
// ---------------------------------------------------------------------------

type Tx = Prisma.TransactionClient;
type Ctx = { empresaId: string; usuarioId: string };

export type DatosAdministracionInterna = {
  // Inicio de la semana de ARQENTO desde la que rige, YYYY-MM-DD.
  semanaDesde: string;
  participantes: ParticipanteAdministracion[];
};

const EntradaSchema = z.object({
  semanaDesde: z
    .string({ error: "Elige desde qué semana entra en vigor la administración interna." })
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Elige desde qué semana entra en vigor la administración interna."),
  participantes: z.array(
    z.object({
      beneficiarioId: z.string().trim(),
      porcentaje: z.union([z.number(), z.string()]),
    })
  ),
});

// El formulario manda la sección como JSON. Valida forma y reglas puras
// (porcentaje > 0, sin duplicados, suma ≤ 100 %); lo que depende de la base
// (que cada persona sea de Administración, activa y de la empresa) se valida al
// guardar.
export function leerAdministracionInterna(crudo: unknown): DatosAdministracionInterna {
  let valor = crudo;
  if (typeof crudo === "string") {
    try {
      valor = JSON.parse(crudo);
    } catch {
      throw new ValidacionError("No se pudo leer la administración interna. Vuelve a intentarlo.");
    }
  }
  const entrada = EntradaSchema.parse(valor);
  const participantes = entrada.participantes.map((p) => {
    const texto = String(p.porcentaje).trim();
    if (!/^\d+(\.\d+)?$/.test(texto)) throw new ValidacionError("Cada porcentaje debe ser un número mayor a 0.");
    return { beneficiarioId: p.beneficiarioId, porcentaje: Number(texto) };
  });
  const error = validarParticipantes(participantes);
  if (error) throw new ValidacionError(error);
  return { semanaDesde: entrada.semanaDesde, participantes };
}

async function validarBeneficiariosTx(tx: Tx, empresaId: string, participantes: ParticipanteAdministracion[]) {
  if (participantes.length === 0) return;
  const ids = participantes.map((p) => p.beneficiarioId);
  const validos = await tx.beneficiario.count({
    where: { id: { in: ids }, empresaId, tipo: "ADMINISTRACION", activo: true, mismaPersonaQueId: null },
  });
  if (validos !== ids.length) {
    throw new ValidacionError("Cada persona debe ser un beneficiario activo de Administración de tu empresa.");
  }
}

const aParticipantes = (filas: { beneficiarioId: string; porcentaje: Prisma.Decimal }[]) =>
  filas.map((p) => ({ beneficiarioId: p.beneficiarioId, porcentaje: Number(p.porcentaje) }));

// Guarda la configuración como parte de crear o editar el proyecto (misma
// transacción). Sin cambios respecto a lo que ya rige esa semana = no hace nada.
export async function guardarAdministracionInternaTx(
  tx: Tx,
  ctx: Ctx,
  proyectoId: string,
  datos: DatosAdministracionInterna
): Promise<{ cambio: boolean; semanasSincronizadas: number }> {
  await tx.$queryRaw`SELECT id FROM proyectos WHERE id = ${proyectoId} FOR UPDATE`;
  const semana = await obtenerOCrearSemanaTx(tx, ctx.empresaId, parametroAFecha(datos.semanaDesde));
  const versiones = await tx.administracionInternaVersion.findMany({
  where: { proyectoId },
  include: { participantes: true },
});
const vigente = versionVigente(versiones, semana.fechaInicio);
const actuales = vigente ? aParticipantes(vigente.participantes) : [];
if (mismosParticipantes(actuales, datos.participantes)) return { cambio: false, semanasSincronizadas: 0 };

await validarBeneficiariosTx(tx, ctx.empresaId, datos.participantes);

const existente = versiones.find((v) => v.semanaDesdeId === semana.id) ?? null;
let versionId: string;
if (existente) {
  await tx.administracionInternaParticipante.deleteMany({ where: { versionId: existente.id } });
  await tx.administracionInternaVersion.update({
    where: { id: existente.id },
    data: {
      creadoPorId: ctx.usuarioId,
      participantes: { create: datos.participantes },
    },
  });
    versionId = existente.id;
  } else {
    const creada = await tx.administracionInternaVersion.create({
      data: {
        empresaId: ctx.empresaId,
        proyectoId,
        semanaDesdeId: semana.id,
        fechaDesde: semana.fechaInicio,
        creadoPorId: ctx.usuarioId,
        participantes: { create: datos.participantes },
      },
    });
    versionId = creada.id;
  }

  await registrarAuditoriaTx(tx, {
    empresaId: ctx.empresaId,
    usuarioId: ctx.usuarioId,
    entidad: "AdministracionInternaVersion",
    entidadId: versionId,
    accion: existente ? "EDITAR" : "CREAR",
    valorAnterior: {
      vigenteDesde: vigente ? fechaAParametro(vigente.fechaDesde) : null,
      participantes: actuales,
    },
    valorNuevo: { proyectoId, vigenteDesde: fechaAParametro(semana.fechaInicio), participantes: datos.participantes },
  });

  // Semanas desde la vigencia que ya tienen estimación General emitida (en
  // ARQENTO o importada de antes de ARQENTO) o pagos de administración
  // interna: se generan o actualizan con la configuración que rige cada una.
  const desde = { fechaInicio: { gte: semana.fechaInicio } };
  const conEstimacion = await tx.estimacionClienteCapa.findMany({
    where: { capa: "OPERATIVO", estatus: "EMITIDA", estimacionCliente: { proyectoId, semana: desde } },
    select: { estimacionCliente: { select: { semanaId: true } } },
  });
  const conImportada = await tx.estimacionExterna.findMany({
    where: { proyectoId, capa: "OPERATIVO", semana: desde },
    select: { semanaId: true },
  });
  const conMovimientos = await tx.movimientoSemanal.findMany({
    where: { origen: "ADMINISTRACION_INTERNA", beneficiarioProyecto: { proyectoId }, semana: desde },
    select: { semanaId: true },
  });
  // Semanas ya cerradas (base preliminar hasta emitir, diciembre 2026).
  const cerradas = await tx.cierreSemanaProyecto.findMany({
    where: { proyectoId, estatus: "CERRADA", historicoImportado: false, semana: desde },
    select: { semanaId: true },
  });
  const semanas = new Set([
    ...conEstimacion.map((c) => c.estimacionCliente.semanaId),
    ...conImportada.map((e) => e.semanaId),
    ...conMovimientos.map((m) => m.semanaId),
    ...cerradas.map((c) => c.semanaId),
  ]);
  for (const semanaId of semanas) await sincronizarAdministracionInternaSemanaTx(tx, ctx, proyectoId, semanaId);
  return { cambio: true, semanasSincronizadas: semanas.size };
}

export type ResultadoSincronizacion = {
  base: number;
  creados: number;
  actualizados: number;
  cancelados: number;
  conDiferencia: number;
  enRevision: number;
  // Estimaciones General importadas de la semana cuya administración no se
  // pudo obtener (falta la base de algún concepto): no generan pago.
  importadasSinBase: number;
};

type MovimientoExistente = Prisma.MovimientoSemanalGetPayload<{
  include: { beneficiarioProyecto: { select: { beneficiarioId: true } }; _count: { select: { saldosTrasladados: true } } };
}>;

// Sin pagos y en una semana abierta: se puede actualizar o cancelar. Uno que
// se canceló porque alguien decidió que era el mismo pago que uno manual
// tampoco se reactiva solo.
function esEditable(m: MovimientoExistente, semanaCerrada: boolean): boolean {
  return (
    !semanaCerrada &&
    (m.estatusPago === "PENDIENTE_PAGO" || m.estatusPago === "SIN_MOVIMIENTO") &&
    m.montoPagado === null &&
    !m.cubiertoPorFondoPuente &&
    m._count.saldosTrasladados === 0 &&
    !(m.coincidenciaRevisada && m.estatusAprobacion === "CANCELADO")
  );
}

const importeDe = (m: { montoEntreSemana: Prisma.Decimal; montoFinSemana: Prisma.Decimal }) =>
  centavos(Number(m.montoEntreSemana) + Number(m.montoFinSemana));

// Estimaciones General de la obra en la semana: las emitidas en ARQENTO
// (administración de trabajos + de gastos, congelada al emitir) y las
// importadas de antes de ARQENTO (renglón Administración = importe antes de IVA
// − Σ importe base de sus conceptos importados de esa semana).
async function estimacionesGeneralDeSemanaTx(tx: Tx, proyectoId: string, semanaId: string) {
  const capas = await tx.estimacionClienteCapa.findMany({
    where: { capa: "OPERATIVO", estatus: "EMITIDA", estimacionCliente: { proyectoId, semanaId } },
    select: { id: true, numero: true, montoAdministracionTrabajos: true, montoAdministracionGastos: true },
    orderBy: { numero: "asc" },
  });
  const importadas = await tx.estimacionExterna.findMany({
    where: { proyectoId, semanaId, capa: "OPERATIVO" },
    select: { id: true, numero: true, importe: true },
    orderBy: { numero: "asc" },
  });
  const estimaciones: EstimacionOrigenAdministracion[] = capas.map((c) => ({
    id: c.id,
    tipo: "ARQENTO",
    numero: c.numero,
    administracion: centavos(Number(c.montoAdministracionTrabajos) + Number(c.montoAdministracionGastos)),
  }));
  let importadasSinBase = 0;
  if (importadas.length > 0) {
    const bases = await tx.estimadoCapaConcepto.findMany({
      where: { proyectoId, semanaId, capa: "OPERATIVO", historicoImportado: true },
      select: { importeBase: true },
    });
    for (const e of importadas) {
      const administracion = administracionImportada(
        Number(e.importe),
        bases.map((b) => (b.importeBase === null ? null : Number(b.importeBase)))
      );
      if (administracion === null) importadasSinBase++;
      else estimaciones.push({ id: e.id, tipo: "IMPORTADA", numero: e.numero, administracion });
    }
  }
  // Semana ya cerrada sin General emitida ni importada (diciembre 2026): la
  // administración se paga desde el cierre, con la General en borrador como
  // base preliminar. Al emitir se confirma con lo emitido.
  if (estimaciones.length === 0 && importadas.length === 0) {
    const cierre = await tx.cierreSemanaProyecto.findUnique({
      where: { proyectoId_semanaId: { proyectoId, semanaId } },
      select: { estatus: true, historicoImportado: true },
    });
    if (cierre?.estatus === "CERRADA" && !cierre.historicoImportado) {
      const { administracionPreliminarGeneralTx } = await import("@/lib/server/control-de-obra/estimacion-cliente");
      const preliminar = await administracionPreliminarGeneralTx(tx, proyectoId, semanaId);
      if (preliminar) estimaciones.push({ id: preliminar.capaId, tipo: "PRELIMINAR", numero: null, administracion: preliminar.administracion });
    }
  }
  return { estimaciones, importadasSinBase };
}

// Pago Manual que corresponde claramente a la misma administración: misma
// persona, obra y semana, y el mismo importe al centavo. Coincidir solo en
// persona, obra y semana no basta (puede ser una reposición, una supervisión u
// otro concepto).
async function pagoManualCoincidenteTx(tx: Tx, beneficiarioProyectoId: string, semanaId: string, importe: number) {
  const manuales = await tx.movimientoSemanal.findMany({
    where: { beneficiarioProyectoId, semanaId, origen: "MANUAL", estatusAprobacion: { notIn: ["CANCELADO", "RECHAZADO"] } },
    select: { id: true, montoEntreSemana: true, montoFinSemana: true },
    orderBy: { createdAt: "asc" },
  });
  return manuales.find((m) => importeDe(m) === importe) ?? null;
}

// Lleva los pagos de administración interna de una obra y semana a lo que
// corresponde hoy (estimaciones General + configuración vigente).
// Idempotente: repetirla no crea ni cambia nada. Toma el bloqueo del proyecto
// (el mismo que emitir una estimación) para que dos intentos simultáneos se
// serialicen.
export async function sincronizarAdministracionInternaSemanaTx(
  tx: Tx,
  ctx: Ctx,
  proyectoId: string,
  semanaId: string
): Promise<ResultadoSincronizacion> {
  await tx.$queryRaw`SELECT id FROM proyectos WHERE id = ${proyectoId} FOR UPDATE`;
  const semana = await tx.semana.findUniqueOrThrow({ where: { id: semanaId } });
  const semanaCerrada = semana.estado === "CERRADA";

  const { estimaciones, importadasSinBase } = await estimacionesGeneralDeSemanaTx(tx, proyectoId, semanaId);
  const versiones = await tx.administracionInternaVersion.findMany({ where: { proyectoId }, include: { participantes: true } });
  const existentes = await tx.movimientoSemanal.findMany({
    where: {
      semanaId,
      origen: "ADMINISTRACION_INTERNA",
      movimientoOrigenSaldoId: null,
      beneficiarioProyecto: { proyectoId },
    },
    include: { beneficiarioProyecto: { select: { beneficiarioId: true } }, _count: { select: { saldosTrasladados: true } } },
  });

  const version = versionVigente(versiones, semana.fechaInicio);
  const { base, reparto } = calcularReparto(estimaciones, version ? aParticipantes(version.participantes) : []);

  const resultado: ResultadoSincronizacion = { base, creados: 0, actualizados: 0, cancelados: 0, conDiferencia: 0, enRevision: 0, importadasSinBase };
  const porBeneficiario = new Map(existentes.map((m) => [m.beneficiarioProyecto.beneficiarioId, m]));
  const estimacionesOrigen = estimaciones as unknown as Prisma.InputJsonValue;
  const auditar = (entidadId: string, accion: "CREAR" | "EDITAR" | "CAMBIAR_ESTATUS", valorAnterior: Record<string, unknown> | null, valorNuevo: Record<string, unknown>) =>
    registrarAuditoriaTx(tx, { empresaId: ctx.empresaId, usuarioId: ctx.usuarioId, entidad: "MovimientoSemanal", entidadId, accion, valorAnterior, valorNuevo });
  // Movimiento con pagos: el importe no se toca; el cálculo vigente queda en
  // importeRecalculado cuando difiere (null = sin diferencia).
  const marcarRecalculado = async (m: MovimientoExistente, recalculado: number | null) => {
    const anterior = m.importeRecalculado === null ? null : Number(m.importeRecalculado);
    if (anterior === recalculado) return;
    await tx.movimientoSemanal.update({ where: { id: m.id }, data: { importeRecalculado: recalculado } });
    if (recalculado !== null) resultado.conDiferencia++;
    await auditar(m.id, "EDITAR", { importeRecalculado: anterior }, { importeRecalculado: recalculado, motivo: "movimiento con pagos: requiere revision" });
  };
  // Estado según la coincidencia con un pago manual: en revisión queda fuera
  // de totales (no está APROBADO) y sin Liquidar (no está PENDIENTE_PAGO).
  const estadoSegun = (coincidente: { id: string } | null, yaRevisada: boolean) =>
    coincidente && !yaRevisada
      ? ({ estatusAprobacion: "PENDIENTE_VALIDACION", estatusPago: "SIN_MOVIMIENTO", posibleDuplicado: true, pagoManualCoincidenteId: coincidente.id } as const)
      : ({ estatusAprobacion: "APROBADO", estatusPago: "PENDIENTE_PAGO", posibleDuplicado: false, pagoManualCoincidenteId: yaRevisada ? undefined : null } as const);

  for (const r of reparto) {
    const calculo = {
      baseAdministracion: base,
      porcentajeAdministracionInterna: r.porcentaje,
      estimacionesOrigen,
      administracionInternaVersionId: version!.id,
    };
    const existente = porBeneficiario.get(r.beneficiarioId);
    porBeneficiario.delete(r.beneficiarioId);

    if (!existente) {
      const bp = await tx.beneficiarioProyecto.upsert({
        where: { beneficiarioId_proyectoId: { beneficiarioId: r.beneficiarioId, proyectoId } },
        update: {},
        create: { beneficiarioId: r.beneficiarioId, proyectoId, activo: true },
      });
      const coincidente = await pagoManualCoincidenteTx(tx, bp.id, semanaId, r.importe);
      const estado = estadoSegun(coincidente, false);
      const creado = await tx.movimientoSemanal.create({
        data: {
          beneficiarioProyectoId: bp.id,
          semanaId,
          origen: "ADMINISTRACION_INTERNA",
          montoFinSemana: r.importe,
          enviadoPorId: ctx.usuarioId,
          aprobadoPorId: ctx.usuarioId,
          ...estado,
          ...calculo,
        },
      });
      resultado.creados++;
      if (estado.posibleDuplicado) resultado.enRevision++;
      await auditar(creado.id, "CREAR", null, { origen: "ADMINISTRACION_INTERNA", monto: r.importe, ...calculo, ...estado });
      continue;
    }

    const importeActual = importeDe(existente);
    if (esEditable(existente, semanaCerrada)) {
      const coincidente = existente.coincidenciaRevisada
        ? null
        : await pagoManualCoincidenteTx(tx, existente.beneficiarioProyectoId, semanaId, r.importe);
      const estado = estadoSegun(coincidente, existente.coincidenciaRevisada);
      const igual =
        existente.estatusAprobacion === estado.estatusAprobacion &&
        existente.estatusPago === estado.estatusPago &&
        existente.posibleDuplicado === estado.posibleDuplicado &&
        (estado.pagoManualCoincidenteId === undefined || existente.pagoManualCoincidenteId === estado.pagoManualCoincidenteId) &&
        importeActual === r.importe &&
        Number(existente.baseAdministracion) === base &&
        Number(existente.porcentajeAdministracionInterna) === r.porcentaje &&
        existente.administracionInternaVersionId === version!.id &&
        JSON.stringify(existente.estimacionesOrigen) === JSON.stringify(estimaciones);
      if (igual) {
        if (estado.posibleDuplicado) resultado.enRevision++;
        continue;
      }
      await tx.movimientoSemanal.update({
        where: { id: existente.id },
        data: { montoEntreSemana: 0, montoFinSemana: r.importe, importeRecalculado: null, ...estado, ...calculo },
      });
      resultado.actualizados++;
      if (estado.posibleDuplicado) resultado.enRevision++;
      await auditar(
        existente.id,
        "EDITAR",
        { monto: importeActual, estatusAprobacion: existente.estatusAprobacion, baseAdministracion: Number(existente.baseAdministracion), porcentaje: Number(existente.porcentajeAdministracionInterna) },
        { monto: r.importe, ...calculo, ...estado, motivo: "recalculo administracion interna" }
      );
      continue;
    }

    // Con pagos (o ya resuelto como el mismo pago manual): el importe no se
    // toca; la diferencia queda visible.
    await marcarRecalculado(existente, importeActual === r.importe ? null : r.importe);
  }

  // Personas que ya no reciben pago esta semana (se retiraron de la
  // configuración, o la estimación ya no tiene administración).
  for (const existente of porBeneficiario.values()) {
    if (esEditable(existente, semanaCerrada)) {
      if (existente.estatusAprobacion === "CANCELADO") continue;
      const importeActual = importeDe(existente);
      await tx.movimientoSemanal.update({
        where: { id: existente.id },
        data: { estatusAprobacion: "CANCELADO", estatusPago: "SIN_MOVIMIENTO", montoEntreSemana: 0, montoFinSemana: 0, importeRecalculado: null },
      });
      resultado.cancelados++;
      await auditar(existente.id, "CAMBIAR_ESTATUS", { estatusAprobacion: existente.estatusAprobacion, monto: importeActual }, { estatusAprobacion: "CANCELADO", monto: 0, motivo: "sin administracion interna para esta persona y semana" });
    } else if (!(existente.coincidenciaRevisada && existente.estatusAprobacion === "CANCELADO")) {
      await marcarRecalculado(existente, 0);
    }
  }

  return resultado;
}

// Revisión de una coincidencia con un pago manual (Administrador/Director,
// mismo permiso que liquidar):
// - MISMO_PAGO: el pago manual se conserva íntegro y el automático se cancela
//   (no se borra; queda en bitácora).
// - PAGOS_DISTINTOS: el automático pasa a Pendiente de pago y ya no se vuelve
//   a marcar.
export async function resolverCoincidenciaAdministracionInterna(
  usuario: UsuarioSesion,
  movimientoId: string,
  decision: "MISMO_PAGO" | "PAGOS_DISTINTOS"
) {
  if (!puedeLiquidarPagos(usuario) || !usuario.empresa) throw new SinPermisoError();
  if (decision !== "MISMO_PAGO" && decision !== "PAGOS_DISTINTOS") throw new ValidacionError("Decisión no válida.");
  const empresaId = usuario.empresa.id;
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM movimientos_semanales WHERE id = ${movimientoId} FOR UPDATE`;
    const m = await tx.movimientoSemanal.findFirst({
      where: { id: movimientoId, origen: "ADMINISTRACION_INTERNA", beneficiarioProyecto: { proyecto: { empresaId } } },
    });
    if (!m) throw new ValidacionError("El movimiento no existe o no es de administración interna.");
    // Reintento: ya resuelto, no cambia nada.
    if (m.coincidenciaRevisada) return m;
    if (!m.posibleDuplicado || m.estatusAprobacion !== "PENDIENTE_VALIDACION") {
      throw new ValidacionError("Este movimiento no está en revisión.");
    }
    const data =
      decision === "MISMO_PAGO"
        ? ({ estatusAprobacion: "CANCELADO", estatusPago: "SIN_MOVIMIENTO", coincidenciaRevisada: true } as const)
        : ({ estatusAprobacion: "APROBADO", estatusPago: "PENDIENTE_PAGO", posibleDuplicado: false, coincidenciaRevisada: true, aprobadoPorId: usuario.id } as const);
    const actualizado = await tx.movimientoSemanal.update({ where: { id: m.id }, data });
    await registrarAuditoriaTx(tx, {
      empresaId,
      usuarioId: usuario.id,
      entidad: "MovimientoSemanal",
      entidadId: m.id,
      accion: "CAMBIAR_ESTATUS",
      valorAnterior: { estatusAprobacion: m.estatusAprobacion, estatusPago: m.estatusPago, posibleDuplicado: true },
      valorNuevo: { ...data, decision, pagoManualCoincidenteId: m.pagoManualCoincidenteId },
    });
    return actualizado;
  });
}

// ---------------------------------------------------------------------------
// Lectura para el formulario del proyecto.
// ---------------------------------------------------------------------------

export type OpcionesAdministracionInterna = {
  beneficiarios: { id: string; nombre: string; activo: boolean }[];
  semanas: { valor: string; etiqueta: string }[];
  semanaActual: string;
};

export type ConfiguracionAdministracionInterna = OpcionesAdministracionInterna & {
  // Lo que rige en la semana actual (precarga del formulario).
  vigente: { semanaDesde: string; participantes: { beneficiarioId: string; porcentaje: string }[] } | null;
  historial: {
    id: string;
    semanaDesde: string;
    etiquetaSemana: string;
    participantes: { nombre: string; porcentaje: number }[];
    registradoPor: string;
    actualizadoEn: string;
  }[];
};

function requerirGestion(usuario: UsuarioSesion): string {
  if (!puedeGestionarAdministracionInterna(usuario) || !usuario.empresa) throw new SinPermisoError();
  return usuario.empresa.id;
}

export async function obtenerOpcionesAdministracionInterna(
  usuario: UsuarioSesion,
  incluirIds: string[] = [],
  semanasExtra: Date[] = []
): Promise<OpcionesAdministracionInterna> {
  const empresaId = requerirGestion(usuario);
  const beneficiarios = await db.beneficiario.findMany({
    where: {
      empresaId,
      tipo: "ADMINISTRACION",
      OR: [{ activo: true, mismaPersonaQueId: null }, { id: { in: incluirIds } }],
    },
    select: { id: true, nombre: true, activo: true, mismaPersonaQueId: true },
    orderBy: { nombre: "asc" },
  });
  const hoy = new Date();
  const semanas = semanasAlrededorDe(hoy, 26, 12);
  for (const fecha of semanasExtra) {
    const valor = fechaAParametro(fecha);
    if (!semanas.some((s) => s.valor === valor)) semanas.push(...semanasAlrededorDe(fecha, 0, 0));
  }
  semanas.sort((a, b) => a.valor.localeCompare(b.valor));
  return {
    beneficiarios: beneficiarios.map((b) => ({ id: b.id, nombre: b.nombre, activo: b.activo && !b.mismaPersonaQueId })),
    semanas,
    semanaActual: semanasAlrededorDe(hoy, 0, 0)[0].valor,
  };
}

export async function obtenerAdministracionInterna(
  usuario: UsuarioSesion,
  proyectoId: string
): Promise<ConfiguracionAdministracionInterna> {
  const empresaId = requerirGestion(usuario);
  const proyecto = await db.proyecto.findFirst({ where: { id: proyectoId, empresaId }, select: { id: true } });
  if (!proyecto) throw new ProyectoNoEncontradoError();
  const versiones = await db.administracionInternaVersion.findMany({
    where: { proyectoId },
    orderBy: { fechaDesde: "desc" },
    include: {
      semanaDesde: true,
      creadoPor: { select: { nombre: true } },
      participantes: { include: { beneficiario: { select: { nombre: true } } }, orderBy: { porcentaje: "desc" } },
    },
  });
  const opciones = await obtenerOpcionesAdministracionInterna(
    usuario,
    versiones.flatMap((v) => v.participantes.map((p) => p.beneficiarioId)),
    versiones.map((v) => v.fechaDesde)
  );
  const vigente = versionVigente(versiones, parametroAFecha(opciones.semanaActual));
  return {
    ...opciones,
    vigente: vigente
      ? {
          semanaDesde: fechaAParametro(vigente.fechaDesde),
          participantes: vigente.participantes.map((p) => ({ beneficiarioId: p.beneficiarioId, porcentaje: Number(p.porcentaje).toString() })),
        }
      : null,
    historial: versiones.map((v) => ({
      id: v.id,
      semanaDesde: fechaAParametro(v.fechaDesde),
      etiquetaSemana: formatearRangoSemana(v.semanaDesde),
      participantes: v.participantes.map((p) => ({ nombre: p.beneficiario.nombre, porcentaje: Number(p.porcentaje) })),
      registradoPor: v.creadoPor.nombre,
      actualizadoEn: v.updatedAt.toISOString(),
    })),
  };
}
