import "server-only";
import * as z from "zod";
import { db } from "@/lib/server/db";
import type { Prisma } from "@/lib/generated/prisma/client";
import { registrarAuditoriaTx } from "@/lib/server/auditoria";
import { puedeGestionarAdministracionInterna } from "@/lib/server/permisos";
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

  // Semanas desde la vigencia que ya tienen estimación General emitida o pagos
  // de administración interna: se generan o actualizan con la configuración
  // que rige cada una.
  const conEstimacion = await tx.estimacionClienteCapa.findMany({
    where: {
      capa: "OPERATIVO",
      estatus: "EMITIDA",
      estimacionCliente: { proyectoId, semana: { fechaInicio: { gte: semana.fechaInicio } } },
    },
    select: { estimacionCliente: { select: { semanaId: true } } },
  });
  const conMovimientos = await tx.movimientoSemanal.findMany({
    where: {
      origen: "ADMINISTRACION_INTERNA",
      beneficiarioProyecto: { proyectoId },
      semana: { fechaInicio: { gte: semana.fechaInicio } },
    },
    select: { semanaId: true },
  });
  const semanas = new Set([...conEstimacion.map((c) => c.estimacionCliente.semanaId), ...conMovimientos.map((m) => m.semanaId)]);
  for (const semanaId of semanas) await sincronizarAdministracionInternaSemanaTx(tx, ctx, proyectoId, semanaId);
  return { cambio: true, semanasSincronizadas: semanas.size };
}

export type ResultadoSincronizacion = {
  base: number;
  creados: number;
  actualizados: number;
  cancelados: number;
  conDiferencia: number;
};

type MovimientoExistente = Prisma.MovimientoSemanalGetPayload<{
  include: { beneficiarioProyecto: { select: { beneficiarioId: true } }; _count: { select: { saldosTrasladados: true } } };
}>;

// Sin pagos y en una semana abierta: se puede actualizar o cancelar.
function esEditable(m: MovimientoExistente, semanaCerrada: boolean): boolean {
  return (
    !semanaCerrada &&
    (m.estatusPago === "PENDIENTE_PAGO" || m.estatusPago === "SIN_MOVIMIENTO") &&
    m.montoPagado === null &&
    !m.cubiertoPorFondoPuente &&
    m._count.saldosTrasladados === 0
  );
}

const importeDe = (m: { montoEntreSemana: Prisma.Decimal; montoFinSemana: Prisma.Decimal }) =>
  centavos(Number(m.montoEntreSemana) + Number(m.montoFinSemana));

// Lleva los pagos de administración interna de una obra y semana a lo que
// corresponde hoy (estimaciones General emitidas + configuración vigente).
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

  const capas = await tx.estimacionClienteCapa.findMany({
    where: { capa: "OPERATIVO", estatus: "EMITIDA", estimacionCliente: { proyectoId, semanaId } },
    select: { id: true, numero: true, montoAdministracionTrabajos: true, montoAdministracionGastos: true },
    orderBy: { numero: "asc" },
  });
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

  const estimaciones: EstimacionOrigenAdministracion[] = capas.map((c) => ({
    capaId: c.id,
    numero: c.numero,
    administracion: centavos(Number(c.montoAdministracionTrabajos) + Number(c.montoAdministracionGastos)),
  }));
  const version = versionVigente(versiones, semana.fechaInicio);
  const { base, reparto } = calcularReparto(estimaciones, version ? aParticipantes(version.participantes) : []);

  const resultado: ResultadoSincronizacion = { base, creados: 0, actualizados: 0, cancelados: 0, conDiferencia: 0 };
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
      // Un pago manual a la misma persona en la misma obra y semana puede ser
      // esta misma administración capturada a mano: se señala, no se toca.
      const manual = await tx.movimientoSemanal.count({
        where: { beneficiarioProyectoId: bp.id, semanaId, origen: "MANUAL", estatusAprobacion: { notIn: ["CANCELADO", "RECHAZADO"] } },
      });
      const creado = await tx.movimientoSemanal.create({
        data: {
          beneficiarioProyectoId: bp.id,
          semanaId,
          origen: "ADMINISTRACION_INTERNA",
          montoFinSemana: r.importe,
          estatusAprobacion: "APROBADO",
          estatusPago: "PENDIENTE_PAGO",
          enviadoPorId: ctx.usuarioId,
          aprobadoPorId: ctx.usuarioId,
          posibleDuplicado: manual > 0,
          ...calculo,
        },
      });
      resultado.creados++;
      await auditar(creado.id, "CREAR", null, { origen: "ADMINISTRACION_INTERNA", monto: r.importe, ...calculo, posibleDuplicado: manual > 0 });
      continue;
    }

    const importeActual = importeDe(existente);
    if (esEditable(existente, semanaCerrada)) {
      const cancelado = existente.estatusAprobacion !== "APROBADO";
      const igual =
        !cancelado &&
        importeActual === r.importe &&
        Number(existente.baseAdministracion) === base &&
        Number(existente.porcentajeAdministracionInterna) === r.porcentaje &&
        existente.administracionInternaVersionId === version!.id &&
        JSON.stringify(existente.estimacionesOrigen) === JSON.stringify(estimaciones);
      if (igual) continue;
      await tx.movimientoSemanal.update({
        where: { id: existente.id },
        data: {
          montoEntreSemana: 0,
          montoFinSemana: r.importe,
          estatusAprobacion: "APROBADO",
          estatusPago: "PENDIENTE_PAGO",
          importeRecalculado: null,
          ...calculo,
        },
      });
      resultado.actualizados++;
      await auditar(
        existente.id,
        "EDITAR",
        { monto: importeActual, estatusAprobacion: existente.estatusAprobacion, baseAdministracion: Number(existente.baseAdministracion), porcentaje: Number(existente.porcentajeAdministracionInterna) },
        { monto: r.importe, estatusAprobacion: "APROBADO", ...calculo, motivo: "recalculo administracion interna" }
      );
      continue;
    }

    // Con pagos: el importe no se toca; la diferencia queda visible.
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
    } else {
      await marcarRecalculado(existente, 0);
    }
  }

  return resultado;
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
