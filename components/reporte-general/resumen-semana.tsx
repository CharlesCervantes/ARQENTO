import { Card } from "@/components/ui/card";
import { formatMoney } from "@/lib/dinero";
import { CATEGORIA_GASTO_LABEL, type CategoriaGasto } from "@/lib/control-de-obra/categorias-gasto";
import type { ResumenGastosEmpresa } from "@/lib/server/control-de-obra/gastos";
import type { DesgloseObra } from "@/lib/reporte-general/grupos";

// Colores de cada tipo de pago, compartidos con la tabla de obras (azul y
// naranja se distinguen también en claridad, no solo en tono).
export const COLOR_TIPO = {
  contratistas: "#1d4ed8",
  administracionInterna: "#ea580c",
  administracionOtros: "#64748b",
  gastos: "#0f766e",
} as const;

const ETIQUETA_TIPO: Record<keyof DesgloseObra, string> = {
  contratistas: "Contratistas",
  administracionInterna: "Administración interna",
  administracionOtros: "Supervisión y otros",
  gastos: "Gastos y reposiciones",
};

// Resumen de la semana (rediseño, diciembre 2026): una sola cifra
// protagonista con su composición, en lugar de cuatro tarjetas que repetían
// el mismo número; aparte, lo pendiente de semanas anteriores y los gastos de
// empresa.
export function ResumenSemana({
  total,
  pendiente,
  desglose,
  obras,
  pagos,
  pendienteAnteriores,
  detalleAnteriores,
  gastosEmpresa,
}: {
  total: number;
  pendiente: number;
  desglose: DesgloseObra;
  obras: number;
  pagos: number;
  pendienteAnteriores: number;
  // «1 pago · MISSISSIPPI» — de dónde viene lo arrastrado.
  detalleAnteriores: string;
  gastosEmpresa: ResumenGastosEmpresa | null;
}) {
  const tipos = (Object.keys(ETIQUETA_TIPO) as (keyof DesgloseObra)[]).filter(
    (t) => desglose[t] !== 0 || t === "contratistas" || t === "administracionInterna"
  );
  const pagado = total - pendiente;
  const totalGastosEmpresa = gastosEmpresa?.total ?? 0;
  const descripcionBarra = tipos
    .map((t) => `${ETIQUETA_TIPO[t]} ${total > 0 ? Math.round((desglose[t] / total) * 100) : 0} %`)
    .join(", ");

  return (
    <section aria-label="Resumen de la semana" className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <Card className="enter flex flex-col gap-5 p-6 lg:col-span-2">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-semibold tracking-wide text-[var(--muted)] uppercase">Por pagar esta semana</p>
            <p className="mt-1 text-4xl font-bold tracking-tight tabular-nums text-[var(--foreground)]">{formatMoney(total)}</p>
          </div>
          <p className="text-sm text-[var(--muted)]">
            {obras} obra{obras === 1 ? "" : "s"} · {pagos} pago{pagos === 1 ? "" : "s"} ·{" "}
            <span className={pendiente > 0 ? "font-medium text-red-700" : undefined}>{formatMoney(pendiente)} pendiente</span>
            {pagado > 0 && <> · {formatMoney(pagado)} pagado</>}
          </p>
        </div>
        <div role="img" aria-label={`Composición: ${descripcionBarra}`} className="flex h-3 overflow-hidden rounded-full bg-black/[0.06]">
          {total > 0 &&
            tipos.map((t) => (
              <div key={t} style={{ width: `${(desglose[t] / total) * 100}%`, background: COLOR_TIPO[t] }} />
            ))}
        </div>
        <dl className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-3">
          {tipos.map((t) => (
            <div key={t}>
              <dt className="flex items-center gap-2 text-[13px] text-[var(--muted)]">
                <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: COLOR_TIPO[t] }} />
                {ETIQUETA_TIPO[t]}
              </dt>
              <dd className="mt-0.5 text-[17px] font-semibold tabular-nums text-[var(--foreground)]">{formatMoney(desglose[t])}</dd>
            </div>
          ))}
        </dl>
      </Card>

      <div className="flex flex-col gap-4">
        <Card className={pendienteAnteriores > 0 ? "enter p-5 ring-1 ring-red-200" : "enter p-5"}>
          <p className={pendienteAnteriores > 0 ? "text-[13px] font-semibold text-red-800" : "text-[13px] font-semibold text-[var(--muted)]"}>
            Pendiente de semanas anteriores
          </p>
          <p className={pendienteAnteriores > 0 ? "mt-1 text-2xl font-bold tabular-nums text-red-700" : "mt-1 text-2xl font-bold tabular-nums text-[var(--foreground)]"}>
            {formatMoney(pendienteAnteriores)}
          </p>
          {pendienteAnteriores > 0 && <p className="mt-0.5 text-[13px] text-[var(--muted)]">{detalleAnteriores}</p>}
        </Card>
        {gastosEmpresa && (
          <Card className="enter p-5">
            <p className="text-[13px] font-semibold text-[var(--muted)]">Gastos de empresa</p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-[var(--foreground)]">{formatMoney(totalGastosEmpresa)}</p>
            <p className="mt-0.5 text-[13px] text-[var(--muted)]">
              Salida total prevista: <span className="font-medium text-[var(--foreground)]">{formatMoney(total + totalGastosEmpresa + pendienteAnteriores)}</span>
            </p>
            {gastosEmpresa.categorias.length > 0 && (
              <details className="mt-2">
                <summary className="cursor-pointer text-xs font-medium text-[var(--brand)] select-none hover:underline">
                  Ver desglose por categoría
                </summary>
                <div className="mt-2 space-y-1.5">
                  {gastosEmpresa.categorias.map((c) => (
                    <div key={c.categoria} className="flex items-center justify-between text-sm">
                      <span className="text-[var(--muted)]">
                        {CATEGORIA_GASTO_LABEL[c.categoria as CategoriaGasto] ?? c.categoria}
                      </span>
                      <span className="tabular-nums text-[var(--foreground)]">{formatMoney(c.monto)}</span>
                    </div>
                  ))}
                </div>
              </details>
            )}
          </Card>
        )}
      </div>
    </section>
  );
}
