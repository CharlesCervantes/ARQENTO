import { requireSession } from "@/lib/server/auth/dal";
import { puedeVerPrestamos } from "@/lib/server/permisos";
import { obtenerPanelPrestamos } from "@/lib/server/prestamos";
import { hoyNegocio } from "@/lib/comercializacion/fechas";
import { Card } from "@/components/ui/card";
import { PanelPrestamosView } from "@/components/prestamos/panel-prestamos";

// Préstamos entre obras (diciembre 2026): solo Director y Administrador, si
// Master habilitó el módulo para la Empresa.
export default async function PrestamosPage() {
  const usuario = await requireSession();
  if (!puedeVerPrestamos(usuario)) {
    return <Card className="p-6 text-sm text-[var(--muted)]">No tienes acceso a Préstamos entre obras.</Card>;
  }
  const panel = await obtenerPanelPrestamos(usuario);
  return <PanelPrestamosView panel={panel} hoy={hoyNegocio()} />;
}
