import "server-only";
import { db } from "@/lib/server/db";
import { puedeVerContratoGeneralPrivado } from "@/lib/server/permisos";
import type { UsuarioSesion } from "@/lib/server/session";
import { calcularPrecioConcepto, type PorcentajesDefaultProyecto } from "@/lib/control-de-obra/contrato-general";
import { SinPermisoError, obtenerProyecto } from "./proyectos";
import { calcularMontoContrato } from "./financiero-cliente";

// Capa privada de Avance de obra (diciembre 2026): lo que Avance muestra con
// la Vista privada prendida. Se decide aquí, en el servidor, ANTES de leer:
// sin permiso privado no sale ningún dato (ni el Supervisor ni un
// Administrador con la Vista privada apagada).

export type PrivadoConceptoAvance = {
  // P.U. privado sin cargo (copia privada o, sin ella, el de Contrato General).
  precioUnitario: number;
  // % de administración/utilidad que se le aplica; null = sin cargo.
  porcentajeAplicado: number | null;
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
      select: {
        id: true,
        descripcionPrivado: true,
        precioUnitarioContratista: true,
        precioUnitarioContratistaPrivado: true,
        precioUnitarioMateriales: true,
        precioUnitarioIndirectos: true,
        precioUnitarioHerramienta: true,
        porcentajeUtilidad: true,
        porcentajeAdministracion: true,
      },
    }),
    calcularMontoContrato(proyectoId, proyecto.esquemaContractual, porcentajes, "privado"),
  ]);
  const porConcepto: Record<string, PrivadoConceptoAvance> = {};
  for (const c of conceptos) {
    const precio = calcularPrecioConcepto(
      {
        precioUnitarioContratista: num(c.precioUnitarioContratista),
        precioUnitarioContratistaPrivado: num(c.precioUnitarioContratistaPrivado),
        precioUnitarioMateriales: num(c.precioUnitarioMateriales),
        precioUnitarioIndirectos: num(c.precioUnitarioIndirectos),
        precioUnitarioHerramienta: num(c.precioUnitarioHerramienta),
        porcentajeUtilidad: num(c.porcentajeUtilidad),
        porcentajeAdministracion: num(c.porcentajeAdministracion),
      },
      proyecto.esquemaContractual,
      porcentajes
    );
    porConcepto[c.id] = {
      precioUnitario: precio.costoBase,
      porcentajeAplicado: precio.porcentajeAplicado,
      descripcionPrivado: c.descripcionPrivado,
    };
  }
  return { porConcepto, montoContratoPrivado };
}
