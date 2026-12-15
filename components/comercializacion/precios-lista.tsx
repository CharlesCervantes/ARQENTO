import { formatearImporte } from "@/lib/comercializacion/importes";

// Precio de una lista en tablas de catálogo: importe o «Pendiente» si esa
// lista no tiene precio capturado (dic-2026).
export function PrecioLista({ precio }: { precio: string | null }) {
  if (precio === null) {
    return <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-900">Pendiente</span>;
  }
  return <span className="tabular-nums">{formatearImporte(precio)}</span>;
}
