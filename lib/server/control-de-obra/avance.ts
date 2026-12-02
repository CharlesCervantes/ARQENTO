import "server-only";
import * as z from "zod";
import { db } from "@/lib/server/db";
import { Prisma } from "@/lib/generated/prisma/client";
import { registrarAuditoriaTx } from "@/lib/server/auditoria";
import { puedeReportarAvance, puedeAdministrarProyectos, puedeAprobarExcedente, puedeVerContratoGeneralPrivado, puedeResolverPropuestas } from "@/lib/server/permisos";
import { aprobarConceptoPendienteTx } from "./conceptos-nuevos";
import type { UsuarioSesion } from "@/lib/server/session";
import type { EstatusAprobacionAvance } from "@/lib/generated/prisma/enums";
import { SinPermisoError, ValidacionError, obtenerProyecto } from "./proyectos";
import {
  partidasConConceptosOperativo,
  resolverContratistaPorConcepto,
  RegistroNoEncontradoError,
} from "./estructura-contractual";
import { verificarSemanaEditable } from "./cierre-semana";
import { ampliarContratadoTx, aprobadoEnOtrasSemanas, contratadoConExcedente } from "./excedente-avance";
import { sumaEjecutadaPorConcepto, sumaHistoricaImportadaPorConcepto } from "./avance-calculo";

export { sumaEjecutadaPorConcepto };

function requerirEmpresa(usuario: UsuarioSesion): string {
  if (!usuario.empresa) throw new SinPermisoError();
  return usuario.empresa.id;
}

// ---------------------------------------------------------------------------
// Cálculo (nada de esto se guarda — siempre se deriva de AvanceConcepto)
// ---------------------------------------------------------------------------

export type EstadoAvanceConcepto = "SIN_INICIAR" | "EN_PROCESO" | "TERMINADO";

export type AvanceCalculado = {
  cantidadTotal: number;
  acumulado: number;
  pendiente: number;
  avancePorcentaje: number;
  estado: EstadoAvanceConcepto;
};

function calcularEstado(acumulado: number, total: number): EstadoAvanceConcepto {
  if (acumulado <= 0) return "SIN_INICIAR";
  if (acumulado >= total) return "TERMINADO";
  return "EN_PROCESO";
}

function calcularAvance(cantidadTotal: number, acumulado: number): AvanceCalculado {
  return {
    cantidadTotal,
    acumulado,
    pendiente: cantidadTotal - acumulado,
    avancePorcentaje: cantidadTotal > 0 ? (acumulado / cantidadTotal) * 100 : 0,
    estado: calcularEstado(acumulado, cantidadTotal),
  };
}

// ---------------------------------------------------------------------------
// Lectura — pestaña Avance de obra (una semana específica)
// ---------------------------------------------------------------------------

type ConceptoBase = Awaited<
  ReturnType<typeof partidasConConceptosOperativo>
>[number]["conceptos"][number];

// Campos Decimal de Concepto (presupuesto de Contrato General, capa
// operativa) — se convierten explícitamente a number antes de devolverse,
// porque esta forma cruza hacia FormAvanceSemanal ("use client") y las
// instancias de Prisma.Decimal no son serializables de Server a Client
// Component. No afecta lo que se guarda en Postgres/Prisma, solo esta
// lectura. Indirectos/Herramienta/%Utilidad/P.U.Privado/CantidadPrivado ya NO
// se seleccionan de la base de datos (partidasConConceptosOperativo, no
// partidasConConceptos) — confirmado que Avance de obra nunca los usa ni los
// muestra (auditoría de rendimiento, agosto 2026): antes viajaban sin usarse,
// incluyendo hacia el navegador de un Supervisor.
type CamposDecimalConcepto =
  | "cantidadContratada"
  | "precioUnitarioContratista"
  | "precioUnitarioMateriales"
  | "porcentajeAdministracion";

export type ConceptoConAvance = Omit<ConceptoBase, CamposDecimalConcepto> &
  AvanceCalculado & {
    cantidadContratada: number;
    precioUnitarioContratista: number | null;
    precioUnitarioMateriales: number | null;
    porcentajeAdministracion: number | null;
    anterior: number;
    estaSemana: number;
    // Monto exacto ya guardado esta semana (AvanceConcepto.montoEjecutado) —
    // null = todavía no se capturó monto (fila nueva, o se capturó por
    // Cantidad directamente). La pantalla lo usa para mostrar el Monto tal
    // cual quedó guardado, nunca recalculado desde estaSemana × P.U.
    montoEstaSemana: number | null;
    // null = nada capturado todavía esta semana (no hay fila que aprobar).
    estatusAprobacion: EstatusAprobacionAvance | null;
    // Versión del avance de esta semana (updatedAt en ISO; "" = sin avance).
    // La pantalla la devuelve al guardar para no pisar un cambio ajeno.
    versionAvance: string;
    // P.U. CONTRATADO (resuelto vía ContratoConcepto) — distinto del
    // presupuesto `Concepto.precioUnitarioContratista` (Etapa B, Contrato
    // General) que ya viene incluido arriba. null si el concepto no tiene
    // contratista asignado o si tiene varios (no atribuible, sección 49.8).
    // Visible a los 4 roles (sección 49.9, sustituye el gate por
    // puedeAdministrarProyectos que tenía esta pantalla antes).
    precioUnitarioContratistaContratado: number | null;
    // Nombre del contratista asignado (mismo criterio: null sin contratista o
    // con varios). Se muestra debajo del P.U. (diciembre 2026).
    nombreContratista: string | null;
    // Lo guardado excede lo contratado: cantidad contratada que quedaría al
    // aprobarlo. null = no excede o no está pendiente.
    contratadoSiSeAprueba: number | null;
  };

function numOrNull(valor: { toNumber(): number } | null): number | null {
  return valor === null ? null : valor.toNumber();
}

// `incluirSoloPrivado`: solo lo pide Avance de obra Priv. (diciembre 2026). El
// Avance de obra normal nunca trae nada solo privado, ni al Administrador; y
// aunque se pida, sin permiso privado no sale.
export async function obtenerAvanceSemanal(
  usuario: UsuarioSesion,
  proyectoId: string,
  semana: { id: string; fechaInicio: Date },
  { incluirSoloPrivado = false }: { incluirSoloPrivado?: boolean } = {}
) {
  await obtenerProyecto(usuario, proyectoId);

  // resolverContratistaPorConcepto no depende de conceptoIds (filtra por
  // proyectoId directamente) — va en la primera fase junto con partidas, no
  // en la segunda, donde tendría que esperar sin necesidad.
  const [partidas, resolucionContratista] = await Promise.all([
    partidasConConceptosOperativo(proyectoId, { incluirSoloPrivado: incluirSoloPrivado && puedeVerContratoGeneralPrivado(usuario) }),
    resolverContratistaPorConcepto(proyectoId),
  ]);
  const conceptoIds = partidas.flatMap((p) => p.conceptos.map((c) => c.id));

  const [anteriorPorConcepto, aprobadoTotal, filasEstaSemana] = await Promise.all([
    sumaEjecutadaPorConcepto(conceptoIds, semana.fechaInicio),
    sumaEjecutadaPorConcepto(conceptoIds),
    db.avanceConcepto.findMany({
      where: { conceptoId: { in: conceptoIds }, semanaId: semana.id },
    }),
  ]);
  const estaSemanaPorConcepto = new Map(
    filasEstaSemana.map((f) => [f.conceptoId, Number(f.cantidadEjecutada)])
  );
  // Monto exacto ya guardado esta semana (AvanceConcepto.montoEjecutado) — la
  // pantalla lo usa para mostrar el mismo monto tal cual quedó guardado, en
  // vez de recalcularlo desde la cantidad (que solo guarda 3 decimales y
  // volvería a mostrar el monto impreciso al reabrir/recargar).
  const montoEstaSemanaPorConcepto = new Map(
    filasEstaSemana.map((f) => [f.conceptoId, f.montoEjecutado !== null ? Number(f.montoEjecutado) : null])
  );
  const estatusPorConcepto = new Map(
    filasEstaSemana.map((f) => [f.conceptoId, f.estatusAprobacion])
  );
  // Versión que la pantalla devuelve al guardar (protección contra
  // sobrescrituras, diciembre 2026): "" = todavía sin avance esta semana.
  const versionPorConcepto = new Map(filasEstaSemana.map((f) => [f.conceptoId, versionAvance(f.updatedAt)]));

  return partidas.map((partida) => ({
    ...partida,
    conceptos: partida.conceptos.map((concepto): ConceptoConAvance => {
      const anterior = anteriorPorConcepto.get(concepto.id) ?? 0;
      const estaSemana = estaSemanaPorConcepto.get(concepto.id) ?? 0;
      const montoEstaSemana = montoEstaSemanaPorConcepto.get(concepto.id) ?? null;
      // El acumulado "oficial" solo suma lo APROBADO. Mientras esta semana
      // esté pendiente/rechazada, Acumulado/Pendiente/% no se mueven todavía
      // — la vista de captura sigue mostrando lo tecleado, pero lo que cuenta
      // como oficial (aquí y en Contratistas) espera la aprobación.
      const estatusSemana = estatusPorConcepto.get(concepto.id) ?? null;
      const acumulado = anterior + (estatusSemana === "APROBADO" ? estaSemana : 0);
      return {
        ...concepto,
        cantidadContratada: Number(concepto.cantidadContratada),
        precioUnitarioContratista: numOrNull(concepto.precioUnitarioContratista),
        precioUnitarioMateriales: numOrNull(concepto.precioUnitarioMateriales),
        porcentajeAdministracion: numOrNull(concepto.porcentajeAdministracion),
        anterior,
        estaSemana,
        montoEstaSemana,
        estatusAprobacion: estatusSemana,
        versionAvance: versionPorConcepto.get(concepto.id) ?? "",
        precioUnitarioContratistaContratado:
          resolucionContratista.get(concepto.id)?.precioUnitarioContratista ?? null,
        nombreContratista: resolucionContratista.get(concepto.id)?.nombreContratista ?? null,
        contratadoSiSeAprueba:
          estatusSemana === "PENDIENTE"
            ? contratadoConExcedente(concepto.cantidadContratada, aprobadoTotal.get(concepto.id) ?? 0, estaSemana)
            : null,
        ...calcularAvance(Number(concepto.cantidadContratada), acumulado),
      };
    }),
  }));
}

// En semana cerrada, solo se muestran conceptos con avance real registrado
// ESA semana (estaSemana > 0) — una partida sin ningún concepto con
// movimiento tampoco se muestra. Compartido por Avance de obra y por Cliente/
// Cliente Priv. (misma regla, un solo lugar — sección 4/5 del diseño de
// Cliente, agosto 2026).
export function filtrarPartidasConMovimiento<
  P extends { conceptos: { estaSemana: number }[] },
>(partidas: P[]): P[] {
  return partidas
    .map((p) => ({ ...p, conceptos: p.conceptos.filter((c) => c.estaSemana > 0) }))
    .filter((p) => p.conceptos.length > 0);
}

// ---------------------------------------------------------------------------
// Lectura — enriquecer Contratistas con avance acumulado a la fecha
// ---------------------------------------------------------------------------

// Avance de un concepto visto desde su contratista. `historicoImportado` es
// la parte del ejecutado que viene de semanas históricas importadas: desde
// diciembre 2026 cuenta como ejecutada (y pagada fuera de ARQENTO) por el
// contratista asignado; se indica aparte solo como referencia.
export type AvanceContratista = AvanceCalculado & { historicoImportado: number };

export async function obtenerAvanceAcumuladoPorConcepto(
  usuario: UsuarioSesion,
  proyectoId: string
): Promise<Map<string, AvanceContratista>> {
  await obtenerProyecto(usuario, proyectoId);

  // Se resuelve por proyectoId, no a partir de la lista de conceptos de
  // `partidas` — así el caller no tiene que esperar a que esa consulta
  // termine primero y puede pedir todo en un solo Promise.all.
  const conceptos = await db.concepto.findMany({
    where: { partida: { proyectoId } },
    select: { id: true, cantidadContratada: true, asignaciones: { select: { cantidad: true } } },
  });
  const conceptoIds = conceptos.map((c) => c.id);
  const [acumuladoPorConcepto, historicoPorConcepto] = await Promise.all([
    sumaEjecutadaPorConcepto(conceptoIds),
    sumaHistoricaImportadaPorConcepto(proyectoId, conceptoIds),
  ]);

  const resultado = new Map<string, AvanceContratista>();
  for (const concepto of conceptos) {
    const historico = historicoPorConcepto.get(concepto.id) ?? 0;
    const acumulado = acumuladoPorConcepto.get(concepto.id) ?? 0;
    // Sin histórico importado: igual que siempre (total del concepto). Con
    // histórico: el total es la cantidad asignada al contratista (completa
    // desde diciembre 2026; las asignaciones anteriores se ajustaron).
    const asignada = concepto.asignaciones[0];
    const total = historico > 0 && asignada ? Number(asignada.cantidad) : Number(concepto.cantidadContratada);
    resultado.set(concepto.id, { ...calcularAvance(total, acumulado), historicoImportado: historico });
  }
  return resultado;
}

// ---------------------------------------------------------------------------
// Escritura — captura en lote
// ---------------------------------------------------------------------------

const FilaCapturaSchema = z.object({
  conceptoId: z.string().min(1),
  cantidadEjecutada: z.coerce.number().min(0, "La cantidad no puede ser negativa.").max(99_999_999, "La cantidad es demasiado grande."),
  // Monto exacto tecleado (cuando la captura fue por el campo Monto) — ver
  // comentario de AvanceConcepto.montoEjecutado en el schema.
  montoEjecutado: z.coerce.number().nonnegative().max(99_999_999_999, "El monto es demasiado grande.").optional().nullable(),
  // Versión que el usuario vio al empezar a editar (diciembre 2026): el
  // updatedAt del AvanceConcepto en ISO, o "" si todavía no existía. Si al
  // guardar ya no coincide, otra persona cambió ese concepto y la partida no
  // se guarda. undefined = sin verificación (solo llamadas internas; la
  // pantalla siempre la manda).
  version: z.string().optional().nullable(),
});

const CapturaAvanceSchema = z.object({
  semanaId: z.string().min(1),
  filas: z.array(FilaCapturaSchema),
});

// Lo que otra persona guardó en un concepto mientras el usuario lo editaba.
export type ConflictoAvance = {
  conceptoId: string;
  descripcion: string;
  cantidadGuardada: number;
  montoGuardado: number | null;
  estatusAprobacion: EstatusAprobacionAvance;
  guardadoPor: string | null;
  guardadoEn: string;
  // Versión vigente: con ella, un nuevo guardado (ya revisado) sí procede.
  version: string;
};

export class ConflictoAvanceError extends ValidacionError {
  constructor(public readonly conflictos: ConflictoAvance[]) {
    const n = conflictos.length;
    super(
      n === 1
        ? `Alguien más guardó «${conflictos[0].descripcion}» mientras lo editabas. No se guardó nada de esta partida: revisa el valor guardado y vuelve a guardar.`
        : `Alguien más guardó ${n} de estos conceptos mientras los editabas. No se guardó nada de esta partida: revisa los valores guardados y vuelve a guardar.`
    );
    this.name = "ConflictoAvanceError";
  }
}

export const versionAvance = (updatedAt: Date | null | undefined) => (updatedAt ? updatedAt.toISOString() : "");

const mismoValor = (a: number | null, b: number | null) => (a === null || b === null ? a === b : Math.abs(a - b) < 1e-9);

export async function guardarAvanceSemanal(
  usuario: UsuarioSesion,
  proyectoId: string,
  datosCrudos: unknown
): Promise<{ guardados: number; versiones: Record<string, string> }> {
  if (!puedeReportarAvance(usuario)) throw new SinPermisoError();
  const empresaId = requerirEmpresa(usuario);
  await obtenerProyecto(usuario, proyectoId);

  const datos = CapturaAvanceSchema.parse(datosCrudos);
  if (datos.filas.length === 0) return { guardados: 0, versiones: {} };

  const semana = await db.semana.findFirst({ where: { id: datos.semanaId, empresaId } });
  if (!semana) throw new RegistroNoEncontradoError("La semana");

  // Solo conceptos que en verdad pertenecen a este proyecto (protege contra
  // enviar ids de otro proyecto/empresa).
  // Un concepto solo privado no existe para quien no tiene permiso privado.
  const conceptos = await db.concepto.findMany({
    where: {
      id: { in: datos.filas.map((f) => f.conceptoId) },
      partida: { proyectoId },
      ...(puedeVerContratoGeneralPrivado(usuario) ? {} : { soloPrivado: false }),
    },
    select: { id: true, descripcion: true },
  });
  const conceptoPorId = new Map(conceptos.map((c) => [c.id, c]));
  const filas = datos.filas.filter((f) => conceptoPorId.has(f.conceptoId));
  if (filas.length === 0) return { guardados: 0, versiones: {} };

  // Validaciones que no dependen de lo guardado.
  for (const fila of filas) {
    // Un monto menor a 0.001 unidades daría cantidad 0: no contaría en nada.
    if (fila.cantidadEjecutada === 0 && (fila.montoEjecutado ?? 0) > 0) {
      throw new ValidacionError(`"${conceptoPorId.get(fila.conceptoId)!.descripcion}": el monto es muy pequeño para su precio unitario.`);
    }
  }

  type AuditoriaPendiente = {
    entidadId: string;
    accion: "CREAR" | "EDITAR";
    valorAnterior: Record<string, unknown> | null;
    valorNuevo: Record<string, unknown>;
  };

  try {
    return await db.$transaction(async (tx) => {
      // Bloqueo de los conceptos (mismo orden que aprobar: concepto, luego su
      // avance; ids ordenados para no cruzar bloqueos entre dos guardados).
      // Dos guardados, o un guardado y una aprobación, del mismo concepto se
      // ejecutan uno tras otro: la versión se verifica y se escribe sin que
      // otro cambio pueda entrar en medio, también cuando el avance todavía
      // no existía (dos capturas nuevas a la vez).
      const ids = [...new Set(filas.map((f) => f.conceptoId))].sort();
      await tx.$queryRaw`SELECT id FROM conceptos WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE`;

      // Semana cerrada: se revisa aquí, con los conceptos ya bloqueados (un
      // cierre que terminó mientras se capturaba también se detecta).
      await verificarSemanaEditable(proyectoId, semana.id, [], tx);

      const actuales = await tx.avanceConcepto.findMany({
        where: { conceptoId: { in: ids }, semanaId: semana.id },
      });
      const actualPorConcepto = new Map(actuales.map((a) => [a.conceptoId, a]));

      // Pase 1: versión, cambios reales y conflictos — nada se escribe si
      // algún concepto de la partida tiene conflicto.
      const conflictos: ConflictoAvance[] = [];
      const porGuardar: {
        conceptoId: string;
        cantidadEjecutada: number;
        montoEjecutado: number | null;
        existenteId?: string;
        valorPrevio: number;
        montoPrevio: number | null;
      }[] = [];
      for (const fila of filas) {
        const actual = actualPorConcepto.get(fila.conceptoId);
        const valorPrevio = actual ? Number(actual.cantidadEjecutada) : 0;
        const montoPrevio = actual?.montoEjecutado != null ? Number(actual.montoEjecutado) : null;
        const montoNuevo = fila.montoEjecutado ?? null;
        const sinCambio = mismoValor(fila.cantidadEjecutada, valorPrevio) && mismoValor(montoNuevo, montoPrevio);
        const versionVista = fila.version;
        const versionActual = versionAvance(actual?.updatedAt);
        // Si lo guardado ya es exactamente lo que el usuario quiere, no hay
        // nada que pisar aunque la versión haya cambiado.
        if (sinCambio) continue;
        if (versionVista !== undefined && (versionVista ?? "") !== versionActual && actual) {
          conflictos.push({
            conceptoId: fila.conceptoId,
            descripcion: conceptoPorId.get(fila.conceptoId)!.descripcion,
            cantidadGuardada: valorPrevio,
            montoGuardado: montoPrevio,
            estatusAprobacion: actual.estatusAprobacion,
            // Quién lo guardó (o lo aprobó/rechazó): se resuelve abajo, solo si hay conflicto.
            guardadoPor: (actual.estatusAprobacion !== "PENDIENTE" ? actual.aprobadoPorId : null) ?? actual.registradoPorId,
            guardadoEn: actual.updatedAt.toISOString(),
            version: versionActual,
          });
          continue;
        }
        porGuardar.push({
          conceptoId: fila.conceptoId,
          cantidadEjecutada: fila.cantidadEjecutada,
          montoEjecutado: montoNuevo,
          existenteId: actual?.id,
          valorPrevio,
          montoPrevio,
        });
      }
      if (conflictos.length > 0) {
        const usuarios = await tx.usuario.findMany({
          where: { id: { in: conflictos.map((c) => c.guardadoPor).filter((x): x is string => Boolean(x)) } },
          select: { id: true, nombre: true },
        });
        const nombre = new Map(usuarios.map((u) => [u.id, u.nombre]));
        throw new ConflictoAvanceError(conflictos.map((c) => ({ ...c, guardadoPor: c.guardadoPor ? (nombre.get(c.guardadoPor) ?? null) : null })));
      }

      const versiones: Record<string, string> = Object.fromEntries(
        actuales.map((a) => [a.conceptoId, versionAvance(a.updatedAt)])
      );
      if (porGuardar.length === 0) return { guardados: 0, versiones };

      // Candado fino: un concepto que ya forma parte de un corte LIQUIDADO o
      // con recibo firmado queda protegido aunque la semana esté abierta.
      await verificarSemanaEditable(
        proyectoId,
        semana.id,
        porGuardar.map((f) => f.conceptoId),
        tx
      );

      // Pase 2: escribir + auditar agrupado en un puñado de sentencias
      // (auditoría de rendimiento, agosto 2026, Etapa B). "Cualquier guardado
      // regresa el registro a PENDIENTE" se conserva igual.
      const paraCrear = porGuardar.filter((f) => !f.existenteId);
      const paraActualizar = porGuardar.filter(
        (f): f is typeof f & { existenteId: string } => f.existenteId !== undefined
      );
      const auditorias: AuditoriaPendiente[] = [];

      if (paraCrear.length > 0) {
        const creados = await tx.avanceConcepto.createManyAndReturn({
          data: paraCrear.map((f) => ({
            empresaId,
            conceptoId: f.conceptoId,
            semanaId: semana.id,
            cantidadEjecutada: f.cantidadEjecutada,
            montoEjecutado: f.montoEjecutado,
            registradoPorId: usuario.id,
            estatusAprobacion: "PENDIENTE",
          })),
          select: { id: true, conceptoId: true, updatedAt: true },
        });
        for (const c of creados) versiones[c.conceptoId] = versionAvance(c.updatedAt);
        const idPorConcepto = new Map(creados.map((c) => [c.conceptoId, c.id]));
        for (const f of paraCrear) {
          const id = idPorConcepto.get(f.conceptoId);
          if (!id) continue; // createManyAndReturn siempre regresa lo insertado; defensivo
          auditorias.push({
            entidadId: id,
            accion: "CREAR",
            valorAnterior: null,
            valorNuevo: { cantidadEjecutada: f.cantidadEjecutada, montoEjecutado: f.montoEjecutado },
          });
        }
      }

      // Existente: una sola sentencia UPDATE ... FROM (VALUES ...). Los ids
      // vienen de `existenteId` (resueltos server-side) y cada valor pasa por
      // parámetros de Prisma — nunca concatenación de texto.
      if (paraActualizar.length > 0) {
        const valores = Prisma.join(
          paraActualizar.map(
            (f) =>
              Prisma.sql`(${f.existenteId}::text, ${f.cantidadEjecutada}::numeric, ${f.montoEjecutado}::numeric)`
          ),
          ", "
        );
        const actualizados = await tx.$queryRaw<{ conceptoId: string; updatedAt: Date }[]>`
          UPDATE avance_conceptos AS a
          SET
            "cantidadEjecutada" = v.cantidad,
            "montoEjecutado" = v.monto,
            "registradoPorId" = ${usuario.id},
            "estatusAprobacion" = 'PENDIENTE'::"EstatusAprobacionAvance",
            "aprobadoPorId" = NULL,
            "fechaAprobacion" = NULL,
            "updatedAt" = now()
          FROM (VALUES ${valores}) AS v(id, cantidad, monto)
          WHERE a.id = v.id
          RETURNING a."conceptoId", a."updatedAt"
        `;
        for (const a of actualizados) versiones[a.conceptoId] = versionAvance(a.updatedAt);
        for (const f of paraActualizar) {
          auditorias.push({
            entidadId: f.existenteId,
            accion: "EDITAR",
            valorAnterior: { cantidadEjecutada: f.valorPrevio, montoEjecutado: f.montoPrevio },
            valorNuevo: { cantidadEjecutada: f.cantidadEjecutada, montoEjecutado: f.montoEjecutado },
          });
        }
      }

      if (auditorias.length > 0) {
        await tx.registroAuditoria.createMany({
          data: auditorias.map((a) => ({
            empresaId,
            usuarioId: usuario.id,
            entidad: "AvanceConcepto",
            entidadId: a.entidadId,
            accion: a.accion,
            valorAnterior: a.valorAnterior
              ? (JSON.parse(JSON.stringify(a.valorAnterior)) as Prisma.InputJsonValue)
              : undefined,
            valorNuevo: JSON.parse(JSON.stringify(a.valorNuevo)) as Prisma.InputJsonValue,
          })),
        });
      }

      return { guardados: porGuardar.length, versiones };
    });
  } catch (error) {
    // Defensivo: con el bloqueo por concepto dos capturas nuevas del mismo
    // concepto ya no pueden chocar en el índice único; si ocurriera, la
    // transacción completa se revierte (nunca una escritura parcial).
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ValidacionError(
        "Alguien más acaba de capturar avance para uno de estos conceptos en esta semana. Actualiza la página e intenta de nuevo."
      );
    }
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Aprobación
// ---------------------------------------------------------------------------

export async function cambiarEstatusAprobacionAvance(
  usuario: UsuarioSesion,
  conceptoId: string,
  semanaId: string,
  nuevoEstatus: "APROBADO" | "RECHAZADO",
  // Cantidad contratada que quien aprueba vio y aceptó. Obligatoria si el
  // avance excede: nunca se amplía un contrato sin confirmarlo, ni por una
  // cifra que cambió mientras se revisaba.
  contratadoConfirmado?: number
) {
  if (!puedeAdministrarProyectos(usuario)) throw new SinPermisoError();
  const empresaId = requerirEmpresa(usuario);

  const avance = await db.avanceConcepto.findFirst({
    where: { conceptoId, semanaId, empresaId },
    include: { concepto: { select: { aprobacion: true, partida: { select: { proyectoId: true } } } }, semana: { select: { id: true, fechaInicio: true } } },
  });
  if (!avance) throw new RegistroNoEncontradoError("El avance de este concepto");
  // Concepto nuevo del Supervisor (diciembre 2026): aprobar su avance aprueba
  // también el concepto, en un solo paso, y solo lo hace Admin/Director. Para
  // rechazarlo se rechaza el concepto (con motivo), no solo su avance.
  const conceptoNuevo = avance.concepto.aprobacion === "PENDIENTE";
  if (conceptoNuevo) {
    if (!puedeResolverPropuestas(usuario)) throw new SinPermisoError();
    if (nuevoEstatus === "RECHAZADO") throw new ValidacionError("Es un concepto nuevo: recházalo como concepto, con su motivo.");
  }

  await verificarSemanaEditable(avance.concepto.partida.proyectoId, semanaId, [conceptoId]);

  const proyectoId = avance.concepto.partida.proyectoId;

  return db.$transaction(async (tx) => {
    // Serializa con otra aprobación del mismo concepto y relee lo vigente.
    await tx.$queryRaw`SELECT id FROM conceptos WHERE id = ${conceptoId} FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM avance_conceptos WHERE id = ${avance.id} FOR UPDATE`;
    const vigente = await tx.avanceConcepto.findUniqueOrThrow({
      where: { id: avance.id },
      select: { cantidadEjecutada: true, estatusAprobacion: true, concepto: { select: { cantidadContratada: true } } },
    });

    if (nuevoEstatus === "APROBADO") {
      const estaSemana = Number(vigente.cantidadEjecutada);
      const nuevoContratado = contratadoConExcedente(
        vigente.concepto.cantidadContratada,
        await aprobadoEnOtrasSemanas(tx, conceptoId, semanaId),
        estaSemana
      );
      if (nuevoContratado !== null) {
        if (!puedeAprobarExcedente(usuario)) throw new SinPermisoError();
        if (contratadoConfirmado !== nuevoContratado) {
          throw new ValidacionError("Este avance excede lo contratado o cambió mientras lo revisabas. Actualiza la página y confirma la nueva cantidad.");
        }
        await ampliarContratadoTx(tx, { empresaId, usuarioId: usuario.id, proyectoId, conceptoId, semana: avance.semana, estaSemana, nuevoContratado });
      }
    }

    if (conceptoNuevo) await aprobarConceptoPendienteTx(tx, usuario, empresaId, conceptoId);

    const actualizado = await tx.avanceConcepto.update({
      where: { id: avance.id },
      data: { estatusAprobacion: nuevoEstatus, aprobadoPorId: usuario.id, fechaAprobacion: new Date() },
    });
    await registrarAuditoriaTx(tx, {
      empresaId,
      usuarioId: usuario.id,
      entidad: "AvanceConcepto",
      entidadId: actualizado.id,
      accion: nuevoEstatus === "APROBADO" ? "CONFIRMAR" : "RECHAZAR",
      valorAnterior: { estatusAprobacion: vigente.estatusAprobacion },
      valorNuevo: { estatusAprobacion: actualizado.estatusAprobacion },
    });
    return actualizado;
  });
}

// ---------------------------------------------------------------------------
// Aviso en el listado de Control de Obra
// ---------------------------------------------------------------------------

export async function contarPendientesPorProyecto(
  empresaId: string
): Promise<Map<string, number>> {
  const filas = await db.avanceConcepto.findMany({
    where: { empresaId, estatusAprobacion: "PENDIENTE" },
    select: { concepto: { select: { partida: { select: { proyectoId: true } } } } },
  });

  const conteo = new Map<string, number>();
  for (const fila of filas) {
    const proyectoId = fila.concepto.partida.proyectoId;
    conteo.set(proyectoId, (conteo.get(proyectoId) ?? 0) + 1);
  }
  return conteo;
}

// Aviso en el sidebar dentro de un proyecto ("Avance de obra") — a
// diferencia de contarPendientesPorProyecto (empresa completa, para la lista
// de Proyectos), este ya viene escopado a un solo proyecto: evita traer y
// agrupar el avance pendiente de toda la empresa solo para leer una entrada
// (sidebar con indicador de pendientes, septiembre 2026).
export async function hayAvancePendiente(proyectoId: string): Promise<boolean> {
  const total = await db.avanceConcepto.count({
    where: { estatusAprobacion: "PENDIENTE", concepto: { partida: { proyectoId } } },
  });
  return total > 0;
}

// ---------------------------------------------------------------------------
// Actualización automática (piloto, diciembre 2026)
// ---------------------------------------------------------------------------

// Huella de lo que muestra Avance de obra para una obra y semana: cambia con
// cualquier captura, edición, aprobación o rechazo de avance DE CUALQUIER
// SEMANA de la obra (aprobar una semana anterior cambia «Anterior» y
// «Acumulado» de la semana abierta), con cerrar o
// reabrir la semana, con altas, bajas o ediciones de partidas y conceptos, y
// con asignaciones de conceptos a contratistas (P.U. contratado).
// Una sola consulta de solo lectura (conteos y fechas, sin importes). La
// pantalla la consulta cada 10 s y solo recarga la tabla cuando cambia.
// Mismo control de acceso que la pantalla: empresa, obras visibles del
// Supervisor y semana de su empresa.
export async function obtenerVersionAvanceSemana(
  usuario: UsuarioSesion,
  proyectoId: string,
  semanaId: string
): Promise<string> {
  const empresaId = requerirEmpresa(usuario);
  await obtenerProyecto(usuario, proyectoId);
  const [fila] = await db.$queryRaw<
    { semana: number; avances: number; avance: Date | null; cierre: Date | null; estatus: string | null; conceptos: number; concepto: Date | null; partida: Date | null; asignaciones: number; asignacion: Date | null }[]
  >`
    SELECT
      (SELECT count(*)::int FROM semanas WHERE id = ${semanaId} AND "empresaId" = ${empresaId}) AS semana,
      count(a.id)::int AS avances,
      max(a."updatedAt") AS avance,
      (SELECT max(cs."updatedAt") FROM cierres_semana_proyecto cs WHERE cs."proyectoId" = ${proyectoId} AND cs."semanaId" = ${semanaId}) AS cierre,
      (SELECT max(cs.estatus::text) FROM cierres_semana_proyecto cs WHERE cs."proyectoId" = ${proyectoId} AND cs."semanaId" = ${semanaId}) AS estatus,
      (SELECT count(*)::int FROM conceptos c JOIN partidas p ON p.id = c."partidaId" WHERE p."proyectoId" = ${proyectoId}) AS conceptos,
      (SELECT max(c."updatedAt") FROM conceptos c JOIN partidas p ON p.id = c."partidaId" WHERE p."proyectoId" = ${proyectoId}) AS concepto,
      (SELECT max(p."updatedAt") FROM partidas p WHERE p."proyectoId" = ${proyectoId}) AS partida,
      (SELECT count(*)::int FROM contrato_conceptos cc JOIN conceptos c ON c.id = cc."conceptoId" JOIN partidas p ON p.id = c."partidaId" WHERE p."proyectoId" = ${proyectoId}) AS asignaciones,
      (SELECT max(cc."updatedAt") FROM contrato_conceptos cc JOIN conceptos c ON c.id = cc."conceptoId" JOIN partidas p ON p.id = c."partidaId" WHERE p."proyectoId" = ${proyectoId}) AS asignacion
    FROM avance_conceptos a
    JOIN conceptos c ON c.id = a."conceptoId"
    JOIN partidas p ON p.id = c."partidaId"
    WHERE p."proyectoId" = ${proyectoId}
  `;
  if (!fila || fila.semana !== 1) throw new RegistroNoEncontradoError("La semana");
  const t = (d: Date | null) => (d ? d.getTime().toString(36) : "-");
  return [fila.avances, t(fila.avance), t(fila.cierre), fila.estatus ?? "-", fila.conceptos, t(fila.concepto), t(fila.partida), fila.asignaciones, t(fila.asignacion)].join(".");
}
