import { verifySession } from "@/lib/server/auth/dal";
import { empresaTieneModulo } from "@/lib/server/permisos";
import { limitadoASusObras } from "@/lib/server/control-de-obra/obras-visibles";
import { obtenerHojaReporte } from "@/lib/server/reporte-general/hoja";
import { hojaACsv } from "@/lib/reporte-general/hoja-csv";
import { manejarErrorApi } from "@/app/api/control-de-obra/_lib/manejar-error";

// Descargar Excel del Reporte General (diciembre 2026): la misma hoja de dos
// semanas en CSV (Excel lo abre directo). Mismo filtro de lo privado que la
// pantalla.
export async function GET(request: Request) {
  const usuario = await verifySession();
  if (!usuario) return Response.json({ error: "No autenticado." }, { status: 401 });
  if (!usuario.empresa || !empresaTieneModulo(usuario, "reporte_general") || limitadoASusObras(usuario)) {
    return Response.json({ error: "Sin acceso." }, { status: 403 });
  }
  try {
    const fecha = new URL(request.url).searchParams.get("fecha") ?? undefined;
    const hoja = await obtenerHojaReporte(usuario, fecha);
    const [a, b] = hoja.semanas;
    const nombre = `reporte-general-S${a.numero}-S${b.numero}-${b.anio}.csv`;
    return new Response(hojaACsv(hoja), {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${nombre}"` },
    });
  } catch (error) {
    return manejarErrorApi(error);
  }
}
