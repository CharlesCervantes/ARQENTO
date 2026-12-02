import "server-only";
import { db } from "@/lib/server/db";
import type { Prisma } from "@/lib/generated/prisma/client";

type Cliente = Prisma.TransactionClient;

// Separado de avance.ts (que importa de cierre-semana.ts) para que
// estimacion-cliente.ts pueda reutilizar esta agregación sin crear un
// import circular (cierre-semana.ts → estimacion-cliente.ts → avance.ts →
// cierre-semana.ts). Este módulo no depende de ningún otro de Control de
// Obra a propósito.

// Suma cantidadEjecutada por concepto — solo lo APROBADO cuenta como oficial
// (lo PENDIENTE/RECHAZADO no suma hasta que un Director/Administrador lo
// apruebe explícitamente; decisión de sesión, agosto 2026, ver 49.9). Si
// `antesDe` se indica, solo cuenta semanas anteriores a esa fecha (para
// calcular "Anterior"); sin `antesDe`, suma todo el histórico aprobado (para
// el acumulado a la fecha que usa Contratistas). `cliente` opcional para
// poder llamarse dentro de una transacción (p. ej. al cerrar semana).
export async function sumaEjecutadaPorConcepto(
  conceptoIds: string[],
  antesDe?: Date,
  cliente: Cliente = db
): Promise<Map<string, number>> {
  if (conceptoIds.length === 0) return new Map();

  const filas = await cliente.avanceConcepto.groupBy({
    by: ["conceptoId"],
    where: {
      conceptoId: { in: conceptoIds },
      estatusAprobacion: "APROBADO",
      ...(antesDe ? { semana: { fechaInicio: { lt: antesDe } } } : {}),
    },
    _sum: { cantidadEjecutada: true },
  });

  return new Map(filas.map((f) => [f.conceptoId, Number(f._sum.cantidadEjecutada ?? 0)]));
}

// Avance aprobado en semanas HISTÓRICAS IMPORTADAS de este proyecto
// (CierreSemanaProyecto.historicoImportado). Es obra ejecutada antes de
// operar en ARQENTO (migración de obras desde Excel, noviembre 2026). Desde
// diciembre 2026 cuenta como ejecutado, estimado y ya pagado fuera de ARQENTO
// por el contratista al que se asigne el concepto (ver
// importeHistoricoPorBeneficiario); nunca genera cortes ni saldo por pagar.
// Proyecto sin semanas históricas → mapa vacío (comportamiento sin cambios).
export async function sumaHistoricaImportadaPorConcepto(
  proyectoId: string,
  conceptoIds: string[],
  cliente: Cliente = db
): Promise<Map<string, number>> {
  if (conceptoIds.length === 0) return new Map();

  const filas = await cliente.avanceConcepto.groupBy({
    by: ["conceptoId"],
    where: {
      conceptoId: { in: conceptoIds },
      estatusAprobacion: "APROBADO",
      semana: { cierresSemana: { some: { proyectoId, historicoImportado: true } } },
    },
    _sum: { cantidadEjecutada: true },
  });

  return new Map(filas.map((f) => [f.conceptoId, Number(f._sum.cantidadEjecutada ?? 0)]));
}

// Importe del histórico importado atribuido a cada contratista
// (beneficiarioProyectoId), en una o varias obras. Por cada concepto asignado
// y activo: lo ejecutado en semanas históricas (a lo más la cantidad
// asignada) × P.U. de la asignación. Es estimado y pagado fuera de ARQENTO:
// se suma al "estimado acumulado" para que el saldo contractual no lo cobre
// otra vez, pero no es un corte ni un movimiento (diciembre 2026).
export async function importeHistoricoPorBeneficiario(
  proyectoIds: string[],
  cliente: Cliente = db
): Promise<Map<string, number>> {
  const resultado = new Map<string, number>();
  if (proyectoIds.length === 0) return resultado;

  const cierres = await cliente.cierreSemanaProyecto.findMany({
    where: { proyectoId: { in: proyectoIds }, historicoImportado: true },
    select: { proyectoId: true, semanaId: true },
  });
  if (cierres.length === 0) return resultado;

  const semanasPorProyecto = new Map<string, string[]>();
  for (const c of cierres) semanasPorProyecto.set(c.proyectoId, [...(semanasPorProyecto.get(c.proyectoId) ?? []), c.semanaId]);

  const filas = await cliente.avanceConcepto.groupBy({
    by: ["conceptoId"],
    where: {
      estatusAprobacion: "APROBADO",
      OR: [...semanasPorProyecto].map(([proyectoId, semanaIds]) => ({
        semanaId: { in: semanaIds },
        concepto: { partida: { proyectoId } },
      })),
    },
    _sum: { cantidadEjecutada: true },
  });
  const historico = new Map(filas.map((f) => [f.conceptoId, Number(f._sum.cantidadEjecutada ?? 0)]));
  if (historico.size === 0) return resultado;

  const asignaciones = await cliente.contratoConcepto.findMany({
    where: { conceptoId: { in: [...historico.keys()] }, concepto: { estatus: "ACTIVO" } },
    select: {
      conceptoId: true,
      cantidad: true,
      precioUnitarioContratista: true,
      contratoContratista: { select: { beneficiarioProyectoId: true } },
    },
  });
  for (const a of asignaciones) {
    const cantidad = Math.min(historico.get(a.conceptoId) ?? 0, Number(a.cantidad));
    if (cantidad <= 0) continue;
    const importe = Math.round(cantidad * Number(a.precioUnitarioContratista) * 100) / 100;
    const id = a.contratoContratista.beneficiarioProyectoId;
    resultado.set(id, Math.round(((resultado.get(id) ?? 0) + importe) * 100) / 100);
  }
  return resultado;
}
