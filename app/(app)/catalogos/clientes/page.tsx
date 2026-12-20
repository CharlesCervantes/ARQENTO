import { requireSession } from "@/lib/server/auth/dal";
import { empresaTieneModulo, puedeAdministrarCatalogos, puedeVerInformacionPrivada } from "@/lib/server/permisos";
import { listarClientesObra } from "@/lib/server/clientes-obra";
import { ClientesObraView } from "@/components/catalogos/clientes-obra-view";
import { Card } from "@/components/ui/card";

export default async function ClientesPage() {
  const usuario = await requireSession();

  if (!usuario.empresa) {
    return <Card className="p-6 text-sm text-[var(--muted)]">Tu cuenta no tiene una empresa asignada.</Card>;
  }
  if (!empresaTieneModulo(usuario, "catalogos")) {
    return <Card className="p-6 text-sm text-[var(--muted)]">Tu plan no incluye el módulo de Catálogos.</Card>;
  }
  if (!puedeAdministrarCatalogos(usuario)) {
    return <Card className="p-6 text-sm text-[var(--muted)]">No tienes permiso para ver Catálogos.</Card>;
  }

  return <ClientesObraView clientes={await listarClientesObra(usuario)} puedeVerEstadoCuenta={puedeVerInformacionPrivada(usuario)} />;
}
