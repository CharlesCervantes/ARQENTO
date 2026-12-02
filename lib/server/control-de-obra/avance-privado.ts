import "server-only";
import { db } from "@/lib/server/db";
import { puedeVerContratoGeneralPrivado } from "@/lib/server/permisos";
import type { UsuarioSesion } from "@/lib/server/session";
import { SinPermisoError, obtenerProyecto } from "./proyectos";
import { ajustesEstimadoCapa } from "./estimado-capa";

// Capa privada de Avance de obra Priv. (diciembre 2026). Se decide aquí, en
// el servidor, ANTES de leer: sin permiso privado no sale ningún dato (ni el
// Supervisor ni un Administrador con la Vista privada apagada).
//
// Cantidades: el Privado hereda el avance físico y puede ajustarlo por semana
// (EstimadoCapaConcepto PRIVADO). Solo cambia lo que se estima al cliente en
// Cliente Priv.; nunca el avance físico, los contratistas ni sus pagos.

export type PrivadoConceptoAvance = {
  // P.U. privado capturado a mano; null = hereda el del contratista. Nunca se
  // calcula ni sube solo: el % de administración se aplica al estimar.
  precioUnitarioPrivado: number | null;
  // Descripción propia de Privado, si se editó (null = la misma del general).
  descripcionPrivado: string | null;
  // Total contratado propio de Privado (null = el mismo del general).
  cantidadContratadaPrivado: number | null;
  // Diferencia (privado − físico) acumulada en semanas anteriores.
  deltaAnterior: number;
  // Cantidad privada propia de esta semana; null = hereda el físico.
  cantidadSemana: number | null;
  // Importe fijo de esta semana (cobrar un monto exacto); null = cantidad × P.U.
  importeFijoSemana: number | null;
};

export type CapaPrivadaAvance = {
  porConcepto: Record<string, PrivadoConceptoAvance>;
};

const num = (v: { toNumber(): number } | null) => (v === null ? null : v.toNumber());

export async function obtenerCapaPrivadaAvance(
  usuario: UsuarioSesion,
  proyectoId: string,
  semana: { id: string; fechaInicio: Date }
): Promise<CapaPrivadaAvance> {
  if (!puedeVerContratoGeneralPrivado(usuario)) throw new SinPermisoError();
  await obtenerProyecto(usuario, proyectoId);
  const [conceptos, ajustes] = await Promise.all([
    db.concepto.findMany({
      where: { partida: { proyectoId, estatus: "ACTIVA" }, estatus: "ACTIVO" },
      select: { id: true, descripcionPrivado: true, precioUnitarioContratistaPrivado: true, cantidadContratadaPrivado: true },
    }),
    ajustesEstimadoCapa(db, { proyectoId, capa: "PRIVADO", semana }),
  ]);
  const porConcepto: Record<string, PrivadoConceptoAvance> = {};
  for (const c of conceptos) {
    const a = ajustes.get(c.id);
    porConcepto[c.id] = {
      precioUnitarioPrivado: num(c.precioUnitarioContratistaPrivado),
      descripcionPrivado: c.descripcionPrivado,
      cantidadContratadaPrivado: num(c.cantidadContratadaPrivado),
      deltaAnterior: a?.deltaAnterior ?? 0,
      cantidadSemana: a?.estaSemana ? a.estaSemana.cantidad : null,
      importeFijoSemana: a?.estaSemana?.importeBase ?? null,
    };
  }
  return { porConcepto };
}
