import { NextResponse } from "next/server";
import { verifySession } from "@/lib/server/auth/dal";
import { obtenerVersionGastosSemana } from "@/lib/server/control-de-obra/gastos";
import { manejarErrorApi } from "../../../../_lib/manejar-error";

// Actualización automática del listado de Gastos de la obra (piloto,
// diciembre 2026). La pantalla pregunta cada 10 s, solo mientras está
// visible, si cambió algo de esa obra y semana; solo recarga cuando la
// versión cambia. GET y no Server Action, para no retrasar los guardados.
// Solo lectura: regresa una huella (conteos y fechas, sin importes),
// calculada con los mismos filtros y permisos que el listado.
export async function GET(
  request: Request,
  ctx: RouteContext<"/api/control-de-obra/proyectos/[id]/gastos/version">
) {
  const usuario = await verifySession();
  if (!usuario) {
    return NextResponse.json({ error: "No autenticado." }, { status: 401 });
  }
  const { id } = await ctx.params;
  const semanaId = new URL(request.url).searchParams.get("semanaId") ?? "";

  try {
    const version = await obtenerVersionGastosSemana(usuario, id, semanaId);
    return NextResponse.json({ version }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return manejarErrorApi(error);
  }
}
