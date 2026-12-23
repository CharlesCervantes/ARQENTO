import "server-only";
import { db } from "@/lib/server/db";
import { sumarMontos } from "@/lib/dinero";
import { pagadoRealDeCortesPorParticipacion } from "./pagado-real";
import { sumarContratoVigentePorBeneficiario } from "@/lib/server/control-de-obra/estructura-contractual";
import { importeHistoricoPorBeneficiario } from "@/lib/server/control-de-obra/avance-calculo";
import type {
  EstatusAprobacion,
  EstatusPago,
  OrigenMovimientoSemanal,
  ResultadoLiquidacion,
} from "@/lib/generated/prisma/enums";
import { aCentavos, deCentavos, importeEnTotales } from "@/lib/reporte-general/liquidacion";
import { estadoDeReposicion, type EstadoReposicion } from "@/lib/control-de-obra/reposicion-estado";

// R2 (octubre 2026) — estado de pago de la reposición que paga un movimiento
// de origen REPOSICION_GASTOS. Solo informativo: los montos y totales de
// Reporte General siguen leyendo el importe original del movimiento (nunca
// se suman abonos al movimiento). Ver reposicion-estado.ts.
export type ResumenReposicionFila = {
  total: number;
  abonado: number;
  saldoPendiente: number;
  estado: EstadoReposicion;
  requiereRevision: boolean;
  // De qué es la reposición: los gastos que incluye (noviembre 2026).
  gastos: { descripcion: string; fecha: string; monto: number }[];
};

// Un beneficiario puede tener más de un MovimientoSemanal la misma semana
// desde que existen Gastos de Obra (p. ej. un contratista con su corte Y una
// reposición de gastos que él mismo pagó) — cada `origen` es su propia fila
// aquí, nunca se combinan en un solo monto (evita que se pisen entre sí y
// deja claro en la UI de dónde sale cada importe). `id` sigue siendo el
// beneficiarioProyectoId (agrupa lo contractual); `movimientoId` distingue
// cada fila cuando hay más de una para el mismo beneficiario.
// Concepto de «Ver concepto»: una línea del corte del pago o, si el pago no
// viene de un corte, un concepto del contrato del contratista en esta obra.
export type ConceptoContratadoFila = {
  descripcion: string;
  unidad: string;
  cantidad: number;
  importe: number;
};

// De dónde salen los conceptos de «Ver concepto» (diciembre 2026): del corte
// que originó el pago (un saldo trasladado sube por la cadena hasta su corte)
// o, sin corte, del contrato completo.
export type FuenteConceptos =
  | { tipo: "CORTE"; semana: string; importeCorte: number }
  | { tipo: "CONTRATO" };

// Detalle del pago de un movimiento (diciembre 2026): importe original, lo
// que realmente se pagó, la diferencia y dónde quedó el saldo.
export type DetallePagoFila = {
  importeOriginal: number;
  montoPagado: number | null;
  // montoPagado − importe original; null mientras no se liquida.
  diferencia: number | null;
  saldoPendiente: number;
  resultado: ResultadoLiquidacion | null;
  saldoTrasladado: number | null;
  // Semana a la que pasó el saldo («Semana 50 · 2026»).
  trasladadoA: string | null;
  // Solo en un saldo trasladado: de qué semana viene y su importe original.
  saldoDe: { semana: string; importeOriginal: number } | null;
};

// Solo en ADMINISTRACION_INTERNA: de dónde sale el importe.
export type DetalleAdministracionInternaFila = {
  base: number;
  porcentaje: number;
  estimaciones: { numero: number | null; administracion: number; importada: boolean; preliminar: boolean }[];
  // Cálculo vigente distinto del importe en un movimiento que ya tiene pagos.
  importeRecalculado: number | null;
  posibleDuplicado: boolean;
  // En revisión por coincidir con un pago Manual (misma persona, obra, semana
  // e importe): fuera de totales y sin Liquidar hasta decidir.
  enRevision: boolean;
  pagoManual: { importe: number; estatusPago: EstatusPago; fechaPago: string | null } | null;
};

type CamposPago = {
  // Beneficiario y su tipo (recibo de Personal / Administración, diciembre 2026).
  beneficiarioId: string;
  tipoBeneficiario: string;
  pago: DetallePagoFila;
  administracionInterna: DetalleAdministracionInternaFila | null;
  // Pago de una semana anterior que sigue sin hacerse y se muestra en la
  // semana actual (diciembre 2026): etiqueta de su semana, p. ej.
  // "Semana 48 · 2026". null = movimiento de esta semana.
  deSemana: string | null;
};

export type FilaContratista = CamposPago & {
  id: string; // beneficiarioProyectoId
  movimientoId: string | null;
  origen: OrigenMovimientoSemanal | null;
  nombre: string;
  concepto: string | null;
  conceptos: ConceptoContratadoFila[];
  fuenteConceptos: FuenteConceptos;
  // Corte de contratista ligado a este movimiento y su recibo vigente, si ya
  // se generó (columna «Recibo»).
  corteId: string | null;
  reciboId: string | null;
  reciboFirmado: boolean;
  // Saldo trasladado de un corte de contratista (diciembre 2026): lleva su
  // propio recibo; reciboId/reciboFirmado son entonces los del saldo.
  reciboDeSaldo: boolean;
  montoContrato: number;
  aditivasAutorizadas: number;
  montoContractualVigente: number;
  // Σ importe de los cortes aprobados (pagados o no), más el histórico
  // importado de una obra migrada (estimado y pagado fuera de ARQENTO). Es lo
  // que se resta al contrato vigente para el Saldo contractual; en pantalla,
  // «Acumulado aprobado».
  acumuladoAprobado: number;
  // Dinero efectivamente pagado por sus cortes (ver pagadoRealDeCortesPorParticipacion).
  pagadoAcumulado: number;
  saldo: number;
  montoEntreSemana: number;
  montoFinSemana: number;
  estatusAprobacion: EstatusAprobacion | null;
  estatusPago: EstatusPago | null;
  fechaPago: string | null;
  reposicion: ResumenReposicionFila | null;
};

export type FilaProveedor = CamposPago & {
  id: string;
  movimientoId: string | null;
  origen: OrigenMovimientoSemanal | null;
  nombre: string;
  giro: string | null;
  montoEntreSemana: number;
  montoFinSemana: number;
  estatusAprobacion: EstatusAprobacion | null;
  estatusPago: EstatusPago | null;
  fechaPago: string | null;
  reposicion: ResumenReposicionFila | null;
};

export type FilaAdministracion = CamposPago & {
  id: string;
  movimientoId: string | null;
  origen: OrigenMovimientoSemanal | null;
  nombre: string;
  puesto: string | null;
  // Concepto del beneficiario en esta obra (texto libre de Reporte General).
  concepto: string | null;
  montoEntreSemana: number;
  montoFinSemana: number;
  estatusAprobacion: EstatusAprobacion | null;
  estatusPago: EstatusPago | null;
  fechaPago: string | null;
  reposicion: ResumenReposicionFila | null;
};

export type ReporteObra = {
  proyecto: {
    id: string;
    nombre: string;
    tipo: string;
    estatus: string;
  };
  contratistas: FilaContratista[];
  proveedores: FilaProveedor[];
  administracion: FilaAdministracion[];
  totalEntreSemana: number;
  totalFinSemana: number;
  totalSemana: number;
  // Suma de los movimientos en estatusPago PENDIENTE_PAGO (dinero que falta
  // por pagar esta semana; no incluye lo ya cubierto por fondo puente).
  pendienteSemana: number;
  // Pagos de semanas anteriores aún sin hacer (pendiente o con puente) que se
  // muestran en la semana actual; nunca entran en los totales de esta semana.
  pendienteAnteriores: number;
};

export async function obtenerReporteSemana(
  empresaId: string,
  semanaId: string,
  // Inyectable para pruebas. Solo la semana que contiene «hoy» recibe los
  // pagos pendientes de semanas anteriores.
  hoy: Date = new Date()
): Promise<ReporteObra[]> {
  const semana = await db.semana.findFirst({ where: { id: semanaId, empresaId }, select: { fechaInicio: true } });
  const esSemanaActual =
    !!semana && hoy >= semana.fechaInicio && hoy < new Date(semana.fechaInicio.getTime() + 7 * 86_400_000);
  // Pagos de semanas anteriores que siguen sin hacerse (diciembre 2026): se
  // muestran en la semana actual con su semana de origen, sin moverlos. Al
  // liquidarse dejan de aparecer. Pendientes de pago (rojo) y con puente
  // (naranja); los sin validar no se arrastran.
  const arrastrado = esSemanaActual
    ? [
        {
          semana: { fechaInicio: { lt: semana!.fechaInicio } },
          estatusAprobacion: "APROBADO" as const,
          estatusPago: { in: ["PENDIENTE_PAGO" as const, "PAGADO_PUENTE" as const] },
        },
      ]
    : [];
  const [proyectos, pagosHistoricos, contratosNuevaEstructura, pagadoReal] = await Promise.all([
    db.proyecto.findMany({
      where: { empresaId, estatus: { in: ["ACTIVO", "PAUSADO"] } },
      orderBy: { nombre: "asc" },
      include: {
        beneficiarios: {
          // Una participación inactiva con movimientos esta semana también se
          // muestra: un pago real nunca debe quedar fuera de los totales.
          where: { OR: [{ activo: true }, { movimientos: { some: { semanaId } } }, ...arrastrado.map((a) => ({ movimientos: { some: a } }))] },
          orderBy: { beneficiario: { nombre: "asc" } },
          include: {
            beneficiario: { include: { proveedor: true } },
            movimientos: {
              // Un pago de administración interna cancelado (la persona salió
              // del reparto antes de pagarse) no se muestra; queda en bitácora.
              where: { OR: [{ semanaId }, ...arrastrado], NOT: { origen: "ADMINISTRACION_INTERNA", estatusAprobacion: "CANCELADO" } },
              orderBy: { createdAt: "asc" },
              include: {
                semana: { select: { numero: true, anio: true } },
                saldosTrasladados: { select: { semana: { select: { numero: true, anio: true } } }, orderBy: { createdAt: "asc" } },
                pagoManualCoincidente: { select: { montoEntreSemana: true, montoFinSemana: true, estatusPago: true, fechaPago: true } },
                movimientoOrigenSaldo: {
                  select: { montoEntreSemana: true, montoFinSemana: true, semana: { select: { numero: true, anio: true } }, origen: true, corte: { select: { estatus: true } } },
                },
                // Recibo del pago de este saldo (diciembre 2026).
                recibosSaldo: { where: { estatus: "VIGENTE" }, select: { id: true, archivoEvidenciaRef: true } },
                corte: {
                  select: {
                    id: true,
                    estatus: true,
                    montoBruto: true,
                    detalle: DETALLE_CORTE,
                    recibos: {
                      where: { estatus: "VIGENTE", movimientoSaldoId: null },
                      select: { id: true, archivoEvidenciaRef: true },
                    },
                  },
                },
                reposicionGastos: {
                  select: {
                    cerrada: true,
                    gastos: { select: { monto: true, descripcion: true, fecha: true }, orderBy: { fecha: "asc" } },
                    abonos: { select: { monto: true } },
                  },
                },
              },
            },
            aditivas: { where: { estatus: "AUTORIZADA" } },
          },
        },
      },
    }),
    // Solo origen CORTE_CONTRATISTA cuenta contra el saldo contractual — una
    // reposición de gastos o una orden de compra no es un pago contra el
    // contrato del beneficiario, aunque comparta el mismo BeneficiarioProyecto.
    db.movimientoSemanal.groupBy({
      by: ["beneficiarioProyectoId"],
      where: {
        beneficiarioProyecto: { proyecto: { empresaId } },
        estatusAprobacion: "APROBADO",
        origen: "CORTE_CONTRATISTA",
      },
      _sum: { montoEntreSemana: true, montoFinSemana: true },
    }),
    // Contrato vigente real de un contratista con la estructura nueva — ver
    // sumarContratoVigentePorBeneficiario. Un beneficiarioProyectoId presente
    // aquí (con 0 o más conceptos) ya usa la estructura nueva; uno ausente
    // todavía depende del campo legacy BeneficiarioProyecto.montoContrato.
    db.contratoContratista.findMany({
      where: { beneficiarioProyecto: { proyecto: { empresaId } } },
      select: {
        beneficiarioProyectoId: true,
        // Un concepto eliminado/cancelado (Eliminar Partidas/Conceptos,
        // septiembre 2026) deja de contar en "Contrato vigente" — mismo
        // criterio que estructura-contractual.ts:contratosConConceptos.
        conceptos: {
          where: { concepto: { estatus: "ACTIVO" } },
          orderBy: [
            { concepto: { partida: { orden: "asc" } } },
            { concepto: { partida: { createdAt: "asc" } } },
            { concepto: { orden: "asc" } },
            { concepto: { createdAt: "asc" } },
          ],
          select: {
            cantidad: true,
            precioUnitarioContratista: true,
            concepto: { select: { descripcion: true, unidad: true } },
          },
        },
      },
    }),
    pagadoRealDeCortesPorParticipacion(empresaId),
  ]);
  // Obra migrada: histórico importado ya estimado y pagado fuera de ARQENTO
  // (mismo cálculo que Contratistas, ver importeHistoricoPorBeneficiario).
  const historicoPorParticipacion = await importeHistoricoPorBeneficiario(proyectos.map((p) => p.id));
  // «Ver concepto» de un saldo trasladado: el corte de donde viene el saldo.
  const cortePorSaldo = await cortesOrigenDeSaldos(
    proyectos.flatMap((p) => p.beneficiarios.flatMap((bp) => bp.movimientos.filter((m) => m.origen === "SALDO_TRASLADADO")))
  );

  const pagadoPorParticipacion = new Map<string, number>();
  for (const fila of pagosHistoricos) {
    pagadoPorParticipacion.set(
      fila.beneficiarioProyectoId,
      sumarMontos(fila._sum.montoEntreSemana, fila._sum.montoFinSemana)
    );
  }

  const contratoVigentePorBeneficiario = sumarContratoVigentePorBeneficiario(contratosNuevaEstructura);
  const conceptosPorBeneficiario = new Map<string, ConceptoContratadoFila[]>();
  for (const contrato of contratosNuevaEstructura) {
    const lista = conceptosPorBeneficiario.get(contrato.beneficiarioProyectoId) ?? [];
    for (const cc of contrato.conceptos) {
      const cantidad = Number(cc.cantidad);
      lista.push({
        descripcion: cc.concepto.descripcion,
        unidad: cc.concepto.unidad,
        cantidad,
        importe: cantidad * Number(cc.precioUnitarioContratista),
      });
    }
    conceptosPorBeneficiario.set(contrato.beneficiarioProyectoId, lista);
  }

  return proyectos.map((proyecto) => {
    const contratistas: FilaContratista[] = [];
    const proveedores: FilaProveedor[] = [];
    const administracion: FilaAdministracion[] = [];

    for (const bp of proyecto.beneficiarios) {
      // Normalmente hay a lo más un movimiento (el corte de siempre). Si hay
      // más de uno (p. ej. corte + reposición la misma semana), cada uno se
      // muestra en su propia fila — nunca se combinan en un solo monto. Sin
      // ningún movimiento, se muestra una fila vacía (comportamiento actual:
      // el beneficiario siempre aparece, aunque no tenga nada esta semana).
      const movimientosSemana = bp.movimientos.length > 0 ? bp.movimientos : [null];

      for (const movimiento of movimientosSemana) {
        const montoEntreSemana = movimiento
          ? Number(movimiento.montoEntreSemana)
          : 0;
        const importeOriginal = movimiento ? deCentavos(aCentavos(montoEntreSemana + Number(movimiento.montoFinSemana))) : 0;
        const estatusAprobacion = movimiento?.estatusAprobacion ?? null;
        const estatusPago = movimiento?.estatusPago ?? null;
        const movimientoId = movimiento?.id ?? null;
        const origen = movimiento?.origen ?? null;
        const fechaPago = movimiento?.fechaPago ? movimiento.fechaPago.toISOString() : null;
        const reposicion = resumirReposicion(movimiento, importeOriginal);
        const montoPagado = movimiento?.montoPagado == null ? null : Number(movimiento.montoPagado);
        // «Fin de semana» y los totales usan lo realmente pagado una vez
        // liquidado con monto (ver importeEnTotales): un saldo trasladado
        // cuenta una sola vez, en la semana a la que pasó.
        const montoFinSemana = deCentavos(
          aCentavos(importeEnTotales({ importe: importeOriginal, montoPagado, estatusPago })) - aCentavos(montoEntreSemana)
        );
        const { pago, administracionInterna } = detallePago(movimiento, importeOriginal, montoPagado, reposicion);
        const deSemana = movimiento && movimiento.semanaId !== semanaId ? etiquetaSemana(movimiento.semana) : null;

        if (bp.beneficiario.tipo === "CONTRATISTA") {
          // Fuente de verdad: si el contratista ya tiene ContratoContratista
          // (estructura nueva), su Contrato vigente es exactamente el mismo
          // que muestra Contratistas — nunca el campo legacy
          // BeneficiarioProyecto.montoContrato, que para estos beneficiarios
          // nunca se llena y quedaría en $0. Las Aditivas pertenecen al flujo
          // legacy (ver nota en recibos.ts): un contratista con estructura
          // nueva ajusta su contrato editando ContratoConcepto directamente,
          // así que no se sobreponen aquí. Solo un beneficiario SIN ningún
          // ContratoContratista (proyecto antiguo no migrado) sigue leyendo
          // montoContrato + aditivas, igual que siempre.
          const tieneEstructuraNueva = contratoVigentePorBeneficiario.has(bp.id);
          const montoContrato = tieneEstructuraNueva
            ? contratoVigentePorBeneficiario.get(bp.id)!
            : Number(bp.montoContrato ?? 0);
          const aditivasAutorizadas = tieneEstructuraNueva
            ? 0
            : sumarMontos(...bp.aditivas.map((a) => a.monto));
          const montoContractualVigente = montoContrato + aditivasAutorizadas;
          const acumuladoAprobado = (pagadoPorParticipacion.get(bp.id) ?? 0) + (historicoPorParticipacion.get(bp.id) ?? 0);
          // Solo un corte vigente (no anulado) tiene recibo que descargar o generar.
          const corte = movimiento?.corte?.estatus === "GENERADO" ? movimiento.corte : null;
          // Saldo trasladado: su recibo es el del pago del saldo, si viene de
          // un corte vigente (o de otro saldo; el servidor sube por la cadena).
          const origenSaldo = movimiento?.origen === "SALDO_TRASLADADO" ? movimiento.movimientoOrigenSaldo : null;
          const reciboDeSaldo = Boolean(
            origenSaldo && (origenSaldo.origen === "SALDO_TRASLADADO" || (origenSaldo.origen === "CORTE_CONTRATISTA" && origenSaldo.corte?.estatus === "GENERADO"))
          );
          const recibo = reciboDeSaldo ? (movimiento?.recibosSaldo[0] ?? null) : (corte?.recibos[0] ?? null);
          // «Ver concepto»: solo lo del corte de este pago; sin corte, el contrato.
          const corteConceptos =
            movimiento?.origen === "SALDO_TRASLADADO"
              ? (cortePorSaldo.get(movimiento.id) ?? null)
              : movimiento?.corte && movimiento.corte.detalle.length > 0
                ? { semana: etiquetaSemana(movimiento.semana), corte: movimiento.corte }
                : null;
          const conceptos = corteConceptos
            ? corteConceptos.corte.detalle.map(lineaDeCorte)
            : (conceptosPorBeneficiario.get(bp.id) ?? []);
          const fuenteConceptos: FuenteConceptos = corteConceptos
            ? { tipo: "CORTE", semana: corteConceptos.semana, importeCorte: Number(corteConceptos.corte.montoBruto) }
            : { tipo: "CONTRATO" };

          contratistas.push({
            id: bp.id,
            movimientoId,
            origen,
            nombre: bp.beneficiario.nombre,
            beneficiarioId: bp.beneficiarioId,
            tipoBeneficiario: bp.beneficiario.tipo,
            concepto: bp.concepto,
            conceptos,
            fuenteConceptos,
            corteId: corte?.id ?? null,
            reciboId: recibo?.id ?? null,
            reciboFirmado: Boolean(recibo?.archivoEvidenciaRef),
            reciboDeSaldo,
            montoContrato,
            aditivasAutorizadas,
            montoContractualVigente,
            acumuladoAprobado,
            pagadoAcumulado: pagadoReal.get(bp.id) ?? 0,
            saldo: montoContractualVigente - acumuladoAprobado,
            montoEntreSemana,
            montoFinSemana,
            estatusAprobacion,
            estatusPago,
            fechaPago,
            reposicion,
            pago,
            administracionInterna,
            deSemana,
          });
        } else if (bp.beneficiario.tipo === "PROVEEDOR") {
          proveedores.push({
            id: bp.id,
            movimientoId,
            origen,
            nombre: bp.beneficiario.nombre,
            beneficiarioId: bp.beneficiarioId,
            tipoBeneficiario: bp.beneficiario.tipo,
            giro: bp.beneficiario.proveedor?.giro ?? null,
            montoEntreSemana,
            montoFinSemana,
            estatusAprobacion,
            estatusPago,
            fechaPago,
            reposicion,
            pago,
            administracionInterna,
            deSemana,
          });
        } else {
          administracion.push({
            id: bp.id,
            movimientoId,
            origen,
            nombre: bp.beneficiario.nombre,
            beneficiarioId: bp.beneficiarioId,
            tipoBeneficiario: bp.beneficiario.tipo,
            puesto: bp.puesto,
            concepto: bp.concepto,
            montoEntreSemana,
            montoFinSemana,
            estatusAprobacion,
            estatusPago,
            fechaPago,
            reposicion,
            pago,
            administracionInterna,
            deSemana,
          });
        }
      }
    }

    // Totales de ESTA semana: los pagos arrastrados de semanas anteriores ya
    // cuentan en su propia semana y aquí van aparte (pendienteAnteriores).
    const propias = <T extends { deSemana: string | null }>(filas: T[]) => filas.filter((f) => f.deSemana === null);
    const arrastradas = [...contratistas, ...proveedores, ...administracion].filter((f) => f.deSemana !== null);
    const totalEntreSemana =
      sumaAprobadaPorGrupo(propias(contratistas), "montoEntreSemana") +
      sumaAprobadaPorGrupo(propias(proveedores), "montoEntreSemana") +
      sumaAprobadaPorGrupo(propias(administracion), "montoEntreSemana");
    const totalFinSemana =
      sumaAprobadaPorGrupo(propias(contratistas), "montoFinSemana") +
      sumaAprobadaPorGrupo(propias(proveedores), "montoFinSemana") +
      sumaAprobadaPorGrupo(propias(administracion), "montoFinSemana");
    const pendienteSemana =
      sumaPendientePorGrupo(propias(contratistas)) +
      sumaPendientePorGrupo(propias(proveedores)) +
      sumaPendientePorGrupo(propias(administracion));
    const pendienteAnteriores = arrastradas.reduce((t, f) => t + f.montoEntreSemana + f.montoFinSemana, 0);

    return {
      proyecto: {
        id: proyecto.id,
        nombre: proyecto.nombre,
        tipo: proyecto.tipo,
        estatus: proyecto.estatus,
      },
      contratistas,
      proveedores,
      administracion,
      totalEntreSemana,
      totalFinSemana,
      totalSemana: totalEntreSemana + totalFinSemana,
      pendienteSemana,
      pendienteAnteriores,
    };
  });
}

const etiquetaSemana = (s: { numero: number; anio: number }) => `Semana ${s.numero} · ${s.anio}`;

// Líneas del corte para «Ver concepto», en el orden del catálogo.
const DETALLE_CORTE = {
  orderBy: [
    { concepto: { partida: { orden: "asc" as const } } },
    { concepto: { orden: "asc" as const } },
    { concepto: { createdAt: "asc" as const } },
  ],
  select: { descripcionConcepto: true, unidad: true, cantidadEjecutada: true, importe: true },
};

type LineaCorte = { descripcionConcepto: string; unidad: string; cantidadEjecutada: unknown; importe: unknown };
type CorteConDetalle = { montoBruto: unknown; detalle: LineaCorte[] };

const lineaDeCorte = (l: LineaCorte): ConceptoContratadoFila => ({
  descripcion: l.descripcionConcepto,
  unidad: l.unidad,
  cantidad: Number(l.cantidadEjecutada),
  importe: Number(l.importe),
});

// Para cada saldo trasladado, el corte de contratista de donde viene: sube por
// movimientoOrigenSaldo (un saldo puede venir de otro saldo) hasta el primer
// movimiento con corte. Sin corte al final de la cadena (p. ej. un pago
// manual), el saldo no aparece en el mapa.
async function cortesOrigenDeSaldos(
  saldos: { id: string; movimientoOrigenSaldoId: string | null }[]
): Promise<Map<string, { semana: string; corte: CorteConDetalle }>> {
  const resultado = new Map<string, { semana: string; corte: CorteConDetalle }>();
  // saldo → movimiento de la cadena que falta revisar
  let pendientes = new Map(saldos.filter((m) => m.movimientoOrigenSaldoId).map((m) => [m.id, m.movimientoOrigenSaldoId!]));
  for (let salto = 0; salto < 20 && pendientes.size > 0; salto++) {
    const origenes = await db.movimientoSemanal.findMany({
      where: { id: { in: [...new Set(pendientes.values())] } },
      select: {
        id: true,
        movimientoOrigenSaldoId: true,
        semana: { select: { numero: true, anio: true } },
        corte: { select: { montoBruto: true, detalle: DETALLE_CORTE } },
      },
    });
    const porId = new Map(origenes.map((o) => [o.id, o]));
    const siguientes = new Map<string, string>();
    for (const [saldoId, origenId] of pendientes) {
      const origen = porId.get(origenId);
      if (!origen) continue;
      if (origen.corte && origen.corte.detalle.length > 0) {
        resultado.set(saldoId, { semana: etiquetaSemana(origen.semana), corte: origen.corte });
      } else if (origen.movimientoOrigenSaldoId) {
        siguientes.set(saldoId, origen.movimientoOrigenSaldoId);
      }
    }
    pendientes = siguientes;
  }
  return resultado;
}

function detallePago(
  movimiento: {
    estatusPago: EstatusPago;
    resultadoLiquidacion: ResultadoLiquidacion | null;
    saldoTrasladado: unknown;
    saldosTrasladados: { semana: { numero: number; anio: number } }[];
    movimientoOrigenSaldo: { montoEntreSemana: unknown; montoFinSemana: unknown; semana: { numero: number; anio: number } } | null;
    origen: OrigenMovimientoSemanal;
    baseAdministracion: unknown;
    porcentajeAdministracionInterna: unknown;
    estimacionesOrigen: unknown;
    importeRecalculado: unknown;
    posibleDuplicado: boolean;
    estatusAprobacion: EstatusAprobacion;
    pagoManualCoincidente: { montoEntreSemana: unknown; montoFinSemana: unknown; estatusPago: EstatusPago; fechaPago: Date | null } | null;
  } | null,
  importeOriginal: number,
  montoPagado: number | null,
  reposicion: ResumenReposicionFila | null
): Omit<CamposPago, "deSemana" | "beneficiarioId" | "tipoBeneficiario"> {
  if (!movimiento) {
    return {
      pago: { importeOriginal: 0, montoPagado: null, diferencia: null, saldoPendiente: 0, resultado: null, saldoTrasladado: null, trasladadoA: null, saldoDe: null },
      administracionInterna: null,
    };
  }
  const liquidado = movimiento.estatusPago === "LIQUIDADO";
  // Liquidado antes de este cambio (sin monto): se pagó su importe.
  const pagado = liquidado ? (montoPagado ?? importeOriginal) : null;
  const saldoPendiente =
    movimiento.estatusPago === "PENDIENTE_PAGO" ? (reposicion ? reposicion.saldoPendiente : importeOriginal) : 0;
  const origenSaldo = movimiento.movimientoOrigenSaldo;
  const trasladado = movimiento.saldosTrasladados[0]?.semana ?? null;
  const pago: DetallePagoFila = {
    importeOriginal,
    montoPagado: pagado,
    diferencia: pagado === null ? null : deCentavos(aCentavos(pagado) - aCentavos(importeOriginal)),
    saldoPendiente,
    resultado: movimiento.resultadoLiquidacion,
    saldoTrasladado: movimiento.saldoTrasladado == null ? null : Number(movimiento.saldoTrasladado),
    trasladadoA: trasladado ? etiquetaSemana(trasladado) : null,
    saldoDe: origenSaldo
      ? {
          semana: etiquetaSemana(origenSaldo.semana),
          importeOriginal: deCentavos(aCentavos(Number(origenSaldo.montoEntreSemana) + Number(origenSaldo.montoFinSemana))),
        }
      : null,
  };
  const administracionInterna: DetalleAdministracionInternaFila | null =
    movimiento.origen === "ADMINISTRACION_INTERNA"
      ? {
          base: Number(movimiento.baseAdministracion ?? 0),
          porcentaje: Number(movimiento.porcentajeAdministracionInterna ?? 0),
          estimaciones: Array.isArray(movimiento.estimacionesOrigen)
            ? (movimiento.estimacionesOrigen as { numero: number | null; administracion: number; tipo?: string }[]).map((e) => ({
                numero: e.numero,
                importada: e.tipo === "IMPORTADA",
                preliminar: e.tipo === "PRELIMINAR",
                administracion: Number(e.administracion),
              }))
            : [],
          importeRecalculado: movimiento.importeRecalculado == null ? null : Number(movimiento.importeRecalculado),
          posibleDuplicado: movimiento.posibleDuplicado,
          enRevision: movimiento.posibleDuplicado && movimiento.estatusAprobacion === "PENDIENTE_VALIDACION",
          pagoManual: movimiento.pagoManualCoincidente
            ? {
                importe: deCentavos(aCentavos(Number(movimiento.pagoManualCoincidente.montoEntreSemana) + Number(movimiento.pagoManualCoincidente.montoFinSemana))),
                estatusPago: movimiento.pagoManualCoincidente.estatusPago,
                fechaPago: movimiento.pagoManualCoincidente.fechaPago?.toISOString() ?? null,
              }
            : null,
        }
      : null;
  return { pago, administracionInterna };
}

function resumirReposicion(
  movimiento: {
    origen: OrigenMovimientoSemanal;
    estatusPago: EstatusPago;
    reposicionGastos: {
      cerrada: boolean;
      gastos: { monto: unknown; descripcion: string; fecha: Date }[];
      abonos: { monto: unknown }[];
    } | null;
  } | null,
  montoMovimiento: number
): ResumenReposicionFila | null {
  if (!movimiento || movimiento.origen !== "REPOSICION_GASTOS" || !movimiento.reposicionGastos) return null;
  const r = movimiento.reposicionGastos;
  const total = r.gastos.reduce((t: number, g) => t + Number(g.monto), 0);
  const abonado = r.abonos.reduce((t: number, a) => t + Number(a.monto), 0);
  const { estado, saldoPendiente } = estadoDeReposicion({
    total,
    abonado,
    cerrada: r.cerrada,
    estatusPago: movimiento.estatusPago,
    montoMovimiento,
  });
  return {
    total,
    abonado,
    saldoPendiente,
    estado,
    requiereRevision: estado === "REQUIERE_REVISION",
    gastos: r.gastos.map((g) => ({ descripcion: g.descripcion, fecha: g.fecha.toISOString(), monto: Number(g.monto) })),
  };
}

// Solo los movimientos ya Aprobados cuentan en los totales oficiales
// (docs/negocio/03-modulo-reporte-general.md, sección 2.6).
function sumaAprobadaPorGrupo<
  T extends {
    montoEntreSemana: number;
    montoFinSemana: number;
    estatusAprobacion: EstatusAprobacion | null;
  }
>(filas: T[], campo: "montoEntreSemana" | "montoFinSemana"): number {
  return filas
    .filter((f) => f.estatusAprobacion === "APROBADO")
    .reduce((total, f) => total + f[campo], 0);
}

// Dinero aprobado que todavía no se paga (estatusPago = PENDIENTE_PAGO). No
// incluye lo cubierto por fondo puente, que ya se considera pagado al
// beneficiario aunque la empresa deba reponer el fondo.
function sumaPendientePorGrupo<
  T extends {
    montoEntreSemana: number;
    montoFinSemana: number;
    estatusAprobacion: EstatusAprobacion | null;
    estatusPago: EstatusPago | null;
  }
>(filas: T[]): number {
  return filas
    .filter(
      (f) => f.estatusAprobacion === "APROBADO" && f.estatusPago === "PENDIENTE_PAGO"
    )
    .reduce((total, f) => total + f.montoEntreSemana + f.montoFinSemana, 0);
}
