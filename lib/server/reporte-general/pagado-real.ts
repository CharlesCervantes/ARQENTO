import "server-only";
import { db } from "@/lib/server/db";
import { aCentavos, deCentavos } from "@/lib/reporte-general/liquidacion";

// Dinero efectivamente pagado a contratistas por sus cortes (diciembre 2026),
// por participación (BeneficiarioProyecto):
// - cada corte liquidado cuenta por su monto pagado (incluye lo pagado de más);
//   uno liquidado antes del cambio, por su importe registrado;
// - cada saldo trasladado de un corte cuenta solo cuando se liquida, por lo
//   que se pagó de él (cada saldo apunta al movimiento anterior; se sube hasta
//   el corte original);
// - lo pendiente, lo cerrado sin pagar y los fondos puente no cuentan.
// Así lo pagado del corte original se cuenta una sola vez.
export async function pagadoRealDeCortesPorParticipacion(empresaId: string): Promise<Map<string, number>> {
  const movimientos = await db.movimientoSemanal.findMany({
    where: {
      origen: { in: ["CORTE_CONTRATISTA", "SALDO_TRASLADADO"] },
      beneficiarioProyecto: { proyecto: { empresaId } },
    },
    select: {
      id: true,
      origen: true,
      movimientoOrigenSaldoId: true,
      beneficiarioProyectoId: true,
      estatusAprobacion: true,
      estatusPago: true,
      montoPagado: true,
      montoEntreSemana: true,
      montoFinSemana: true,
    },
  });
  const porId = new Map(movimientos.map((m) => [m.id, m]));
  const raiz = (id: string) => {
    let actual = porId.get(id);
    for (let i = 0; i < 1000 && actual?.movimientoOrigenSaldoId; i++) {
      const anterior = porId.get(actual.movimientoOrigenSaldoId);
      if (!anterior) break;
      actual = anterior;
    }
    return actual;
  };
  const centavosPorParticipacion = new Map<string, number>();
  for (const m of movimientos) {
    if (m.estatusAprobacion !== "APROBADO" || m.estatusPago !== "LIQUIDADO") continue;
    if (raiz(m.id)?.origen !== "CORTE_CONTRATISTA") continue;
    const pagado =
      m.montoPagado === null ? Number(m.montoEntreSemana) + Number(m.montoFinSemana) : Number(m.montoPagado);
    centavosPorParticipacion.set(
      m.beneficiarioProyectoId,
      (centavosPorParticipacion.get(m.beneficiarioProyectoId) ?? 0) + aCentavos(pagado)
    );
  }
  return new Map([...centavosPorParticipacion].map(([k, c]) => [k, deCentavos(c)]));
}
