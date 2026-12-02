import { Card } from "@/components/ui/card";
import { Table, Thead, Tr, Th, Td } from "@/components/ui/table";
import { formatMoney } from "@/lib/dinero";
import { aplanarGastosCobrables } from "@/lib/control-de-obra/lineas-gasto-estimacion";
import { IconoPartida } from "@/components/control-de-obra/icono-partida";

// Tabla plana de conceptos cobrables — cada línea de GastoObraDetalle
// aparece directamente como fila (sin acordeón, sin "Ver detalle"), igual
// que una partida de conceptos de una estimación de obra. El GastoObra
// padre (ej. "Gastos de la semana") nunca se muestra como fila propia
// cuando tiene detalle — solo es el contenedor administrativo (Estimación
// semanal: presentación plana de gastos cobrables, agosto 2026).
export type FilaGastoTabla = {
  id: string;
  descripcion: string;
  categoria: string;
  monto: number;
  detalle: { descripcion: string; unidad: string; cantidad: number; precioUnitario: number }[];
};

export function TablaGastosEstimacion({ gastos }: { gastos: FilaGastoTabla[] }) {
  // Siempre visible, aunque la semana no tenga gastos cobrables: es la
  // penúltima sección, antes de ADITIVAS (diciembre 2026).
  const lineas = aplanarGastosCobrables(gastos);
  const subtotal = lineas.reduce((t, l) => t + l.importe, 0);

  // Cerrada al entrar y se abre con un clic (diciembre 2026), igual que las
  // partidas.
  return (
    <Card className="enter overflow-hidden">
      <details>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 select-none [&::-webkit-details-marker]:hidden">
        <span className="flex items-center gap-3">
          <IconoPartida icono="carrito" color="amarillo" />
          <span className="text-sm font-semibold text-[var(--foreground)]">Gastos de obra / Materiales</span>
        </span>
        <span className="text-sm text-[var(--muted)]">
          Subtotal gastos{" "}
          <span className="text-base font-semibold tabular-nums text-[var(--foreground)]">{formatMoney(subtotal)}</span>
        </span>
      </summary>
      <div className="border-t border-[var(--border)]">
        <Table>
          <Thead>
            <Tr>
              <Th className="w-[46%]">Descripción</Th>
              <Th className="w-[13%]">Unidad</Th>
              <Th className="w-[13%] text-right">Cantidad</Th>
              <Th className="w-[14%] text-right">P.U.</Th>
              <Th className="w-[14%] text-right">Importe</Th>
            </Tr>
          </Thead>
          <tbody>
            {lineas.length === 0 && (
              <Tr>
                <Td className="text-[var(--muted)]" colSpan={5}>
                  Sin gastos cobrables esta semana.
                </Td>
              </Tr>
            )}
            {lineas.map((l, i) => (
              <Tr key={i}>
                <Td className="text-[var(--foreground)]">{l.descripcion}</Td>
                <Td className="text-[var(--muted)]">{l.unidad}</Td>
                <Td className="text-right tabular-nums text-[var(--foreground)]">
                  {l.cantidad.toLocaleString("es-MX", { maximumFractionDigits: 3 })}
                </Td>
                <Td className="text-right tabular-nums text-[var(--foreground)]">
                  {formatMoney(l.precioUnitario)}
                </Td>
                <Td className="text-right tabular-nums text-[var(--foreground)]">
                  {formatMoney(l.importe)}
                </Td>
              </Tr>
            ))}
          </tbody>
          <tfoot>
            <Tr className="border-b-0 bg-black/[0.015] font-semibold text-[var(--foreground)]">
              <Td className="text-xs" colSpan={4}>
                Subtotal gastos
              </Td>
              <Td className="text-right text-xs tabular-nums">{formatMoney(subtotal)}</Td>
            </Tr>
          </tfoot>
        </Table>
      </div>
      </details>
    </Card>
  );
}
