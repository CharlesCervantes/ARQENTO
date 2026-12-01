import { NextResponse } from "next/server";
import { verifySession } from "@/lib/server/auth/dal";
import { obtenerVersionAvanceSemana } from "@/lib/server/control-de-obra/avance";
import { manejarErrorApi } from "../../../../_lib/manejar-error";

// Actualización automática de Avance de obra (piloto, diciembre 2026). La
// pantalla pregunta cada 10 s, solo mientras está visible, si cambió algo de
// esa obra y semana; solo recarga la tabla cuando la versión cambia. Es una
// ruta GET y no una Server Action a propósito: las Server Actions del
// navegador se ejecutan una a la vez y esta consulta nunca debe retrasar un
// guardado. Regresa solo una huella (conteos y fechas), nunca importes.
export async function GET(
  request: Request,
  ctx: RouteContext<"/api/control-de-obra/proyectos/[id]/avance/version">
) {
  const usuario = await verifySession();
  if (!usuario) {
    return NextResponse.json({ error: "No autenticado." }, { status: 401 });
  }
  const { id } = await ctx.params;
  const semanaId = new URL(request.url).searchParams.get("semanaId") ?? "";

  try {
    const version = await obtenerVersionAvanceSemana(usuario, id, semanaId);
    return NextResponse.json({ version }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return manejarErrorApi(error);
  }
}
