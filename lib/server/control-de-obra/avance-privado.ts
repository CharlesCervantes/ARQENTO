import "server-only";
import { db } from "@/lib/server/db";
import { puedeVerContratoGeneralPrivado } from "@/lib/server/permisos";
import type { UsuarioSesion } from "@/lib/server/session";
import type { PorcentajesDefaultProyecto } from "@/lib/control-de-obra/contrato-general";
import { SinPermisoError, obtenerProyecto } from "./proyectos";
import { calcularMontoContrato } from "./financiero-cliente";

// Capa privada de Avance de obra Priv. (diciembre 2026). Se decide aquí, en
// el servidor, ANTES de leer: sin permiso privado no sale ningún dato (ni el
// Supervisor ni un Administrador con la Vista privada apagada).

export type PrivadoConceptoAvance = {
  // P.U. privado capturado a mano; null = hereda el del contratista. Nunca se
  // calcula ni sube solo: el % de administración se aplica al estimar.
  precioUnitarioPrivado: number | null;
  // Descripción propia de Privado, si se editó (null = la misma del general).
  descripcionPrivado: string | null;
};

export type CapaPrivadaAvance = {
  porConcepto: Record<string, PrivadoConceptoAvance>;
  montoContratoPrivado: number;
};

const num = (v: { toNumber(): number } | null) => (v === null ? null : v.toNumber());

export async function obtenerCapaPrivadaAvance(usuario: UsuarioSesion, proyectoId: string): Promise<CapaPrivadaAvance> {
  if (!puedeVerContratoGeneralPrivado(usuario)) throw new SinPermisoError();
  const proyecto = await obtenerProyecto(usuario, proyectoId);
  const porcentajes: PorcentajesDefaultProyecto = {
    utilidad: num(proyecto.porcentajeUtilidadDefault),
    administracion: num(proyecto.porcentajeAdministracionDefault),
    administracionPrivado: num(proyecto.porcentajeAdministracionPrivadoDefault),
  };
  const [conceptos, montoContratoPrivado] = await Promise.all([
    db.concepto.findMany({
      where: { partida: { proyectoId, estatus: "ACTIVA" }, estatus: "ACTIVO" },
      select: { id: true, descripcionPrivado: true, precioUnitarioContratistaPrivado: true },
    }),
    calcularMontoContrato(proyectoId, proyecto.esquemaContractual, porcentajes, "privado"),
  ]);
  const porConcepto: Record<string, PrivadoConceptoAvance> = {};
  for (const c of conceptos) {
    porConcepto[c.id] = { precioUnitarioPrivado: num(c.precioUnitarioContratistaPrivado), descripcionPrivado: c.descripcionPrivado };
  }
  return { porConcepto, montoContratoPrivado };
}
