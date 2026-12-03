import { Card } from "@/components/ui/card";
import { Table, Thead, Tr, Th, Td } from "@/components/ui/table";
import { cn } from "@/lib/cn";
import { formatMoney, formatMoneyOrDash } from "@/lib/dinero";
import { importeFila, type GrupoPersona } from "@/lib/reporte-general/grupos";
import { CeldaEstado } from "./obra-card";
import { ReciboPersonalControl } from "./recibo-personal-control";
import type { EstadoReciboPersonal } from "@/lib/server/reporte-general/recibos-personal";

const TIPO_PAGO: Record<string, string> = {
  CORTE_CONTRATISTA: "Corte de contratista",
  REPOSICION_GASTOS: "Reposición de gastos",
  ORDEN_COMPRA: "Orden de compra",
  MANUAL: "Pago manual",
  ADMINISTRACION_INTERNA: "Administración interna",
  SALDO_TRASLADADO: "Saldo trasladado",
  NOMINA: "Nómina",
};

// Vista «Por persona» (rediseño, diciembre 2026): todo lo que se le paga a
// cada persona en la semana, sumando todas sus obras, para pagar de una vez.
export function VistaPersonas({
  personas,
  puedeLiquidar,
  semanaId,
  recibos = {},
  puedeGenerarRecibos = false,
}: {
  personas: GrupoPersona[];
  puedeLiquidar: boolean;
  semanaId: string;
  // Recibo vigente de Personal / Administración por beneficiarioId.
  recibos?: Record<string, EstadoReciboPersonal>;
  puedeGenerarRecibos?: boolean;
}) {
  if (personas.length === 0) {
    return <Card className="p-6 text-sm text-[var(--muted)]">No hay pagos esta semana con el filtro actual.</Card>;
  }
  return (
    <div className="space-y-3">
      {personas.map((p, i) => (
        <Card key={p.nombre} className="enter overflow-hidden" style={{ transitionDelay: `${Math.min(i, 6) * 30}ms` }}>
          <details className="group">
            <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3 px-6 py-4 select-none hover:bg-black/[0.015] [&::-webkit-details-marker]:hidden">
              <span className="flex min-w-0 items-center gap-3">
                <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 shrink-0 text-[var(--muted)] transition-transform duration-200 ease-out group-open:rotate-90" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M9 6l6 6-6 6" />
                </svg>
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-[15px] font-semibold text-[var(--foreground)]">{p.nombre}</span>
                    {p.esPersonal && (
                      <span className="rounded-full bg-orange-50 px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap text-orange-800 ring-1 ring-orange-200">
                        Personal / Administración
                      </span>
                    )}
                  </span>
                  <span className="block text-xs text-[var(--muted)]">
                    {p.pagos.length} pago{p.pagos.length === 1 ? "" : "s"} · {new Set(p.pagos.map((x) => x.obra.id)).size} obra
                    {new Set(p.pagos.map((x) => x.obra.id)).size === 1 ? "" : "s"}
                  </span>
                </span>
              </span>
              <span className="flex flex-wrap items-center justify-end gap-x-5 gap-y-2">
                {p.esPersonal && p.beneficiarioPersonalId && (
                  <ReciboPersonalControl
                    beneficiarioId={p.beneficiarioPersonalId}
                    semanaId={semanaId}
                    recibo={recibos[p.beneficiarioPersonalId] ?? null}
                    pagados={p.pagados}
                    puedeGenerar={puedeGenerarRecibos}
                  />
                )}
                <span className={cn("text-sm tabular-nums", p.pendiente > 0 ? "font-semibold text-red-700" : "text-[var(--muted)]")}>
                  {formatMoneyOrDash(p.pendiente)} pendiente
                </span>
                <span className="text-base font-bold tabular-nums text-[var(--foreground)]">{formatMoney(p.total)}</span>
              </span>
            </summary>
            <div className="border-t border-[var(--border)]">
              <Table>
                <Thead>
                  <Tr>
                    <Th>Obra</Th>
                    <Th>Pago</Th>
                    <Th className="text-right">Importe</Th>
                    <Th>Estado</Th>
                  </Tr>
                </Thead>
                <tbody>
                  {p.pagos.map((f) => (
                    <Tr key={f.movimientoId ?? `${f.obra.id}-${f.id}`}>
                      <Td className="font-medium">{f.obra.nombre}</Td>
                      <Td className="text-[var(--muted)]">
                        {TIPO_PAGO[f.origen ?? ""] ?? "Pago"}
                        {f.deSemana && (
                          <span className="ml-1.5 rounded-full bg-red-50 px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap text-red-800 ring-1 ring-red-200">
                            de {f.deSemana}
                          </span>
                        )}
                      </Td>
                      <Td className="text-right font-semibold tabular-nums">{formatMoneyOrDash(importeFila(f))}</Td>
                      <Td>
                        <CeldaEstado fila={f} puedeLiquidar={puedeLiquidar} proyectoId={f.obra.id} />
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </div>
          </details>
        </Card>
      ))}
    </div>
  );
}
