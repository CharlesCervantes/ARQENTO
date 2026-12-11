import { renderToBuffer } from "@react-pdf/renderer";
import { verifySession } from "@/lib/server/auth/dal";
import { obtenerDatosPdfReciboPersonal } from "@/lib/server/reporte-general/recibos-personal";
import { ReciboPersonalDocumento } from "@/lib/pdf/recibo-personal";
import { nombreArchivoPdf } from "@/lib/pdf/nombre-archivo";
import { manejarErrorApi } from "@/app/api/control-de-obra/_lib/manejar-error";

// Recibo de pagos de Personal / Administración (diciembre 2026).
export async function GET(_request: Request, ctx: RouteContext<"/api/reporte-general/recibos-personal/[reciboId]/pdf">) {
  const usuario = await verifySession();
  if (!usuario) return Response.json({ error: "No autenticado." }, { status: 401 });
  const { reciboId } = await ctx.params;
  try {
    const datos = await obtenerDatosPdfReciboPersonal(usuario, reciboId);
    const buffer = await renderToBuffer(ReciboPersonalDocumento({ recibo: datos }));
    return new Response(new Uint8Array(buffer), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${nombreArchivoPdf(datos.folio, datos.persona)}"` },
    });
  } catch (error) {
    return manejarErrorApi(error);
  }
}
