import { Card } from "@/components/ui/card";
import { formatMoney } from "@/lib/dinero";
import { cn } from "@/lib/cn";
import type { ResumenContratoAvance } from "@/lib/server/control-de-obra/resumen-contrato-avance";

// Cuadro grande de arriba de Avance de obra y Avance de obra Priv. (diciembre
// 2026): el mismo acomodo en las dos pantallas, cada una con sus cifras, para
// compararlas rápido al cambiar de una a otra.
export function CuadroResumenContrato({ resumen }: { resumen: ResumenContratoAvance }) {
  const privado = resumen.capa === "privado";
  const cargo = resumen.esquemaContractual === "PRECIO_ALZADO" ? "Utilidad" : "Administración";
  const pct = (n: number) => n.toLocaleString("es-MX", { maximumFractionDigits: 2 });
  const avance = Math.max(0, Math.min(100, resumen.porcentajeAvance));
  return (
    <Card className={cn("enter p-6", privado ? "ring-2 ring-amber-200" : "ring-2 ring-emerald-200")}>
      <p className={cn("text-xs font-semibold tracking-wide uppercase", privado ? "text-amber-800" : "text-[var(--muted)]")}>
        {privado ? "Contrato privado" : "Contrato general"}
      </p>
      <div className="mt-4 grid grid-cols-2 gap-x-8 gap-y-4 sm:grid-cols-3 lg:grid-cols-6">
        <Cifra etiqueta="Contrato (sin adm.)" valor={formatMoney(resumen.subtotal)} />
        <Cifra
          etiqueta={resumen.porcentajeCargo !== null ? `${cargo} (${pct(resumen.porcentajeCargo)} %)` : cargo}
          valor={formatMoney(resumen.cargo)}
        />
        <Cifra etiqueta="Total del contrato" valor={formatMoney(resumen.total)} fuerte />
        <Cifra etiqueta="Estimado acumulado" valor={formatMoney(resumen.estimado)} />
        <Cifra etiqueta="Por ejercer" valor={formatMoney(resumen.porEjercer)} />
        <Cifra etiqueta="Avance" valor={`${pct(resumen.porcentajeAvance)} %`} />
      </div>
      <div className="mt-4 h-2 overflow-hidden rounded-full bg-black/[0.06]">
        <div className={cn("h-full rounded-full", privado ? "bg-amber-500" : "bg-emerald-500")} style={{ width: `${avance}%` }} />
      </div>
    </Card>
  );
}

function Cifra({ etiqueta, valor, fuerte = false }: { etiqueta: string; valor: string; fuerte?: boolean }) {
  return (
    <div>
      <p className="text-xs text-[var(--muted)]">{etiqueta}</p>
      <p className={cn("mt-0.5 tabular-nums text-[var(--foreground)]", fuerte ? "text-xl font-bold" : "text-lg font-semibold")}>{valor}</p>
    </div>
  );
}
