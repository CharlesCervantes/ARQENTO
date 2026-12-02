import "server-only";
import { db } from "@/lib/server/db";

// «Cierre de semana pendiente» en Proyectos (diciembre 2026): obras con avance
// APROBADO en alguna semana (la actual o anteriores) que todavía no se cierra.
// Una semana histórica importada ya está cerrada, así que nunca aparece. Lo ve
// también el Supervisor: el caller solo consulta obras que el usuario ve.
export type SemanaPendiente = { numero: number; anio: number };

export async function semanasConCierrePendiente(empresaId: string, proyectoIds: string[]): Promise<Map<string, SemanaPendiente[]>> {
  const resultado = new Map<string, SemanaPendiente[]>();
  if (proyectoIds.length === 0) return resultado;
  const filas = await db.$queryRaw<{ proyectoId: string; numero: number; anio: number }[]>`
    SELECT pa."proyectoId" AS "proyectoId", s.numero, s.anio
    FROM avance_conceptos a
    JOIN conceptos c ON c.id = a."conceptoId"
    JOIN partidas pa ON pa.id = c."partidaId"
    JOIN semanas s ON s.id = a."semanaId"
    LEFT JOIN cierres_semana_proyecto cs ON cs."proyectoId" = pa."proyectoId" AND cs."semanaId" = s.id
    WHERE s."empresaId" = ${empresaId}
      AND pa."proyectoId" = ANY(${proyectoIds})
      AND a."estatusAprobacion" = 'APROBADO'
      AND a."cantidadEjecutada" > 0
      AND (cs.id IS NULL OR cs.estatus <> 'CERRADA')
    GROUP BY pa."proyectoId", s.numero, s.anio, s."fechaInicio"
    ORDER BY s."fechaInicio" ASC`;
  for (const f of filas) {
    const lista = resultado.get(f.proyectoId) ?? [];
    lista.push({ numero: Number(f.numero), anio: Number(f.anio) });
    resultado.set(f.proyectoId, lista);
  }
  return resultado;
}
