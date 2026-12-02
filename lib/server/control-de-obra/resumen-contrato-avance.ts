import "server-only";
import { puedeVerContratoGeneralPrivado } from "@/lib/server/permisos";
import type { UsuarioSesion } from "@/lib/server/session";
import type { EsquemaContractual } from "@/lib/generated/prisma/enums";
import { SinPermisoError, obtenerProyecto } from "./proyectos";
import { calcularDesgloseContrato, obtenerControlContractual, type CapaValorizacion } from "./financiero-cliente";

// Cuadro grande de Avance de obra / Avance de obra Priv. (diciembre 2026):
// el mismo cuadro con las cifras de cada capa, para compararlas al cambiar de
// pantalla. La capa general la ve quien tiene acceso a la obra (Supervisor
// incluido, como en Contrato General); la privada exige permiso privado.
export type ResumenContratoAvance = {
  capa: CapaValorizacion;
  esquemaContractual: EsquemaContractual | null;
  subtotal: number;
  cargo: number;
  porcentajeCargo: number | null;
  total: number;
  // Trabajos estimados (emitidos en ARQENTO + emitidos antes), con cargo.
  estimado: number;
  porEjercer: number;
  porcentajeAvance: number;
};

const num = (v: { toNumber(): number } | null) => (v === null ? null : v.toNumber());

export async function obtenerResumenContratoAvance(
  usuario: UsuarioSesion,
  proyectoId: string,
  capa: CapaValorizacion
): Promise<ResumenContratoAvance> {
  if (capa === "privado" && !puedeVerContratoGeneralPrivado(usuario)) throw new SinPermisoError();
  const proyecto = await obtenerProyecto(usuario, proyectoId);
  const [desglose, control] = await Promise.all([
    calcularDesgloseContrato(
      proyectoId,
      proyecto.esquemaContractual,
      {
        utilidad: num(proyecto.porcentajeUtilidadDefault),
        administracion: num(proyecto.porcentajeAdministracionDefault),
        administracionPrivado: num(proyecto.porcentajeAdministracionPrivadoDefault),
      },
      capa
    ),
    obtenerControlContractual(usuario, proyectoId, capa),
  ]);
  return {
    capa,
    esquemaContractual: proyecto.esquemaContractual,
    subtotal: desglose.subtotal,
    cargo: desglose.cargo,
    porcentajeCargo: desglose.porcentajeUnico,
    total: desglose.total,
    estimado: control.avanceContractual.trabajosEstimados,
    porEjercer: control.avanceContractual.saldoPorEjercer,
    porcentajeAvance: control.avanceContractual.porcentajeEjercido,
  };
}
