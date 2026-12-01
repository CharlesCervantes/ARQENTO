import { NextResponse } from "next/server";
import { verifySession } from "@/lib/server/auth/dal";
import { obtenerUrlTemporal } from "@/lib/server/archivos";
import { referenciaDocumento } from "@/lib/server/personal-obra";
import { aTipoDocumento } from "@/lib/personal-obra/reglas";
import { manejarErrorApi } from "../../../../control-de-obra/_lib/manejar-error";

// Documentos del expediente de un trabajador (foto, INE, CSF, comprobante de
// domicilio y contrato). El
// bucket es privado: antes de redirigir a una URL firmada de corta duración
// se verifica sesión, Empresa, rol y obra (referenciaDocumento). Nunca se
// guarda en caché compartida.
export async function GET(_request: Request, ctx: RouteContext<"/api/personal-obra/[id]/archivo/[tipo]">) {
  const usuario = await verifySession();
  if (!usuario) return NextResponse.json({ error: "No autenticado." }, { status: 401 });
  const { id, tipo } = await ctx.params;
  const documento = aTipoDocumento(tipo);
  if (!documento) return NextResponse.json({ error: "Documento no válido." }, { status: 404 });
  try {
    const ref = await referenciaDocumento(usuario, id, documento);
    if (!ref) return NextResponse.json({ error: "Este documento no se ha cargado." }, { status: 404 });
    const url = await obtenerUrlTemporal(ref, 60);
    return NextResponse.redirect(url, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return manejarErrorApi(error);
  }
}
