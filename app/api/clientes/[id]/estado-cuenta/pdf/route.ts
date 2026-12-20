import { renderToBuffer } from "@react-pdf/renderer";
import { verifySession } from "@/lib/server/auth/dal";
import { db } from "@/lib/server/db";
import { obtenerArchivo } from "@/lib/server/archivos";
import { obtenerEstadoCuentaCliente } from "@/lib/server/estado-cuenta-cliente";
import { EstadoCuentaClienteDocumento } from "@/lib/pdf/estado-cuenta-cliente";
import { nombreArchivoPdf } from "@/lib/pdf/nombre-archivo";
import { manejarErrorApi } from "@/app/api/control-de-obra/_lib/manejar-error";

// PDF del estado de cuenta para el cliente: sin Préstamos entre obras.
export async function GET(_request: Request, ctx: RouteContext<"/api/clientes/[id]/estado-cuenta/pdf">) {
  const usuario = await verifySession();
  if (!usuario) return Response.json({ error: "No autenticado." }, { status: 401 });
  const { id } = await ctx.params;
  try {
    const estado = await obtenerEstadoCuentaCliente(usuario, id);
    const empresa = await db.empresa.findUniqueOrThrow({
      where: { id: usuario.empresa!.id },
      select: { nombre: true, razonSocial: true, reciboRazonSocial: true, logoRef: true },
    });
    const logoBuffer = empresa.logoRef ? await obtenerArchivo(empresa.logoRef).catch(() => null) : null;
    const buffer = await renderToBuffer(
      EstadoCuentaClienteDocumento({
        estado: { ...estado, interno: null },
        razonSocial: empresa.reciboRazonSocial ?? empresa.razonSocial ?? empresa.nombre,
        logoBuffer,
      })
    );
    return new Response(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${nombreArchivoPdf("Estado de cuenta", estado.cliente.nombre)}"`,
      },
    });
  } catch (error) {
    return manejarErrorApi(error);
  }
}
