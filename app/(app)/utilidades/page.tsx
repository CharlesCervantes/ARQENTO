import { requireSession } from "@/lib/server/auth/dal";
import { puedeVerUtilidades } from "@/lib/server/permisos";
import { obtenerUtilidadesPorObra } from "@/lib/server/utilidades";
import { Card } from "@/components/ui/card";
import { ListaUtilidades } from "@/components/utilidades/lista-utilidades";

// Utilidades por obra (diciembre 2026): solo Director y Administrador, si
// Master habilitó el módulo para la Empresa.
export default async function UtilidadesPage({ searchParams }: { searchParams: Promise<{ todas?: string }> }) {
  const usuario = await requireSession();
  if (!puedeVerUtilidades(usuario)) {
    return <Card className="p-6 text-sm text-[var(--muted)]">No tienes acceso a Utilidades.</Card>;
  }
  const incluirInactivas = (await searchParams).todas === "1";
  const obras = await obtenerUtilidadesPorObra(usuario, { incluirInactivas });
  return <ListaUtilidades obras={obras} incluirInactivas={incluirInactivas} />;
}
