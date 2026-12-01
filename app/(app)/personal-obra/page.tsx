import { requireSession } from "@/lib/server/auth/dal";
import { puedeConfirmarBajaImss, puedeVerDatosReservadosPersonal, puedeVerPersonalObra } from "@/lib/server/permisos";
import { listarBajasPendientes, listarObrasFiltro, listarTrabajadores } from "@/lib/server/personal-obra";
import { aFiltroEstatus, type EstadoDirectorio } from "@/lib/personal-obra/reglas";
import { hoyNegocio } from "@/lib/comercializacion/fechas";
import { Card } from "@/components/ui/card";
import { DirectorioView } from "@/components/personal-obra/directorio-view";

// Personal de obra (diciembre 2026): directorio de trabajadores. Filtros,
// búsqueda y vista viajan en la URL, como en Proyectos.
export default async function PersonalObraPage({
  searchParams,
}: {
  searchParams: Promise<{ estatus?: string; obra?: string; q?: string; vista?: string }>;
}) {
  const usuario = await requireSession();
  if (!puedeVerPersonalObra(usuario)) {
    return <Card className="p-6 text-sm text-[var(--muted)]">No tienes acceso a Personal de obra.</Card>;
  }
  const p = await searchParams;
  const obras = await listarObrasFiltro(usuario);
  const q = (p.q ?? "").trim().slice(0, 80);
  const estado: EstadoDirectorio = {
    // Una búsqueda nueva (sin estatus elegido) busca en todos: a quien se
    // busca por NSS o CURP puede estar ya en baja.
    estatus: p.estatus ? aFiltroEstatus(p.estatus) : q ? "todos" : "activos",
    // Solo una obra que el usuario puede ver; cualquier otro valor se ignora.
    obra: obras.some((o) => o.id === p.obra) ? p.obra! : null,
    q,
    vista: p.vista === "lista" ? "lista" : "tarjetas",
  };
  const [{ trabajadores, conteo }, bajas] = await Promise.all([
    listarTrabajadores(usuario, { estatus: estado.estatus, obraId: estado.obra, q: estado.q }),
    listarBajasPendientes(usuario),
  ]);
  return (
    <DirectorioView
      estado={estado}
      trabajadores={trabajadores}
      conteo={conteo}
      obras={obras}
      bajas={bajas}
      puedeConfirmar={puedeConfirmarBajaImss(usuario)}
      buscaReservados={puedeVerDatosReservadosPersonal(usuario)}
      hoy={hoyNegocio()}
    />
  );
}
