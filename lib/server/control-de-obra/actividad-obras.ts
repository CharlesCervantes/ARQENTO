import "server-only";
import { db } from "@/lib/server/db";

// Actividad reciente por obra (diciembre 2026): ordena Proyectos con lo que
// más se mueve arriba. Cuenta, en las semanas que empezaron en los últimos
// SEMANAS_ACTIVIDAD × 7 días, los avances capturados (con cantidad), los
// gastos no cancelados y los pagos del Reporte General no cancelados.
export const SEMANAS_ACTIVIDAD = 8;

export async function actividadRecientePorProyecto(empresaId: string, proyectoIds: string[], hoy: Date = new Date()): Promise<Map<string, number>> {
  const resultado = new Map<string, number>();
  if (proyectoIds.length === 0) return resultado;
  const desde = new Date(hoy.getTime() - SEMANAS_ACTIVIDAD * 7 * 24 * 60 * 60 * 1000);
  const filas = await db.$queryRaw<{ proyectoId: string; total: bigint }[]>`
    WITH sem AS (
      SELECT id FROM semanas WHERE "empresaId" = ${empresaId} AND "fechaInicio" >= ${desde} AND "fechaInicio" <= ${hoy}
    ), act AS (
      SELECT pa."proyectoId" AS pid
      FROM avance_conceptos a
      JOIN conceptos c ON c.id = a."conceptoId"
      JOIN partidas pa ON pa.id = c."partidaId"
      WHERE a."semanaId" IN (SELECT id FROM sem) AND a."cantidadEjecutada" > 0
      UNION ALL
      SELECT g."proyectoId" FROM gastos_obra g
      WHERE g."semanaId" IN (SELECT id FROM sem) AND g.estatus <> 'CANCELADO'
      UNION ALL
      SELECT bp."proyectoId" FROM movimientos_semanales m
      JOIN beneficiario_proyectos bp ON bp.id = m."beneficiarioProyectoId"
      WHERE m."semanaId" IN (SELECT id FROM sem) AND m."estatusAprobacion" <> 'CANCELADO'
    )
    SELECT pid AS "proyectoId", COUNT(*) AS total FROM act WHERE pid = ANY(${proyectoIds}) GROUP BY pid`;
  for (const f of filas) resultado.set(f.proyectoId, Number(f.total));
  return resultado;
}
