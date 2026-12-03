import { requireSession } from "@/lib/server/auth/dal";
import { puedeVerUtilidades } from "@/lib/server/permisos";
import { obtenerDetalleUtilidad } from "@/lib/server/utilidades";
import { ProyectoNoEncontradoError } from "@/lib/server/control-de-obra/proyectos";
import { hoyNegocio } from "@/lib/comercializacion/fechas";
import { Card } from "@/components/ui/card";
import { DetalleUtilidadView } from "@/components/utilidades/detalle-utilidad";

// Detalle de utilidades de una obra (diciembre 2026).
export default async function DetalleUtilidadPage({ params }: { params: Promise<{ id: string }> }) {
  const usuario = await requireSession();
  if (!puedeVerUtilidades(usuario)) {
    return <Card className="p-6 text-sm text-[var(--muted)]">No tienes acceso a Utilidades.</Card>;
  }
  const { id } = await params;
  const detalle = await obtenerDetalleUtilidad(usuario, id).catch((error) => {
    if (error instanceof ProyectoNoEncontradoError) return null;
    throw error;
  });
  if (!detalle) return <Card className="p-6 text-sm text-[var(--muted)]">La obra no existe.</Card>;
  return <DetalleUtilidadView detalle={detalle} hoy={hoyNegocio()} />;
}
