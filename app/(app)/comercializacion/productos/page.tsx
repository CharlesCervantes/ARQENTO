import { requireSession } from "@/lib/server/auth/dal";
import { evaluarAccesoComercial } from "@/lib/server/comercializacion/acceso";
import { esAdministradorComercial } from "@/lib/server/permisos";
import { listarProductosAdministracion, listarProductosParaVenta } from "@/lib/server/comercializacion/productos";
import { obtenerListasPrecio } from "@/lib/server/comercializacion/listas-precio";
import { SinAccesoComercial } from "@/components/comercializacion/sin-acceso";
import { ProductosAdministracionView } from "@/components/comercializacion/productos-administracion-view";
import { ProductosVentaView } from "@/components/comercializacion/productos-venta-view";

// Panel de Productos (§5.1, acceso secundario dentro del módulo). Dos vistas
// alimentadas por DOS consultas distintas: el vendedor recibe solo productos
// activos y campos de venta desde el servidor — el costo de referencia nunca
// viaja a su navegador, ni siquiera oculto. Ambas muestran los precios de las
// tres listas con sus nombres (dic-2026).
export default async function ProductosComercialesPage() {
  const usuario = await requireSession();
  const acceso = evaluarAccesoComercial(usuario);
  if (!acceso.permitido) return <SinAccesoComercial motivo={acceso.motivo} />;

  const listas = await obtenerListasPrecio(usuario);
  if (esAdministradorComercial(usuario)) {
    const productos = await listarProductosAdministracion(usuario);
    return <ProductosAdministracionView productos={productos} listas={listas} />;
  }

  const productos = await listarProductosParaVenta(usuario);
  return <ProductosVentaView productos={productos} listas={listas} />;
}
