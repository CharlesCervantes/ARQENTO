"use client";

import { useActionState } from "react";
import { cn } from "@/lib/cn";
import {
  generarReciboPersonalAction,
  type GenerarReciboPersonalState,
} from "@/app/(app)/reporte-general/actions";
import type { EstadoReciboPersonal } from "@/lib/server/reporte-general/recibos-personal";

// Recibo de Personal / Administración en la vista Por persona (diciembre
// 2026): generar con lo ya liquidado, descargar el vigente y, si cambió algún
// pago desde que se generó, regenerarlo. Vive dentro del <summary> de la
// persona: los clics no abren ni cierran el desglose.
export function ReciboPersonalControl({
  beneficiarioId,
  semanaId,
  recibo,
  pagados,
  puedeGenerar,
}: {
  beneficiarioId: string;
  semanaId: string;
  recibo: EstadoReciboPersonal | null;
  pagados: number;
  puedeGenerar: boolean;
}) {
  const action = generarReciboPersonalAction.bind(null, beneficiarioId, semanaId);
  const [state, formAction, pending] = useActionState<GenerarReciboPersonalState, FormData>(action, undefined);
  const detener = (e: React.MouseEvent) => e.stopPropagation();

  const boton = (texto: string, principal: boolean) => (
    <button
      type="submit"
      disabled={pending}
      onClick={detener}
      className={cn(
        "inline-flex min-h-9 items-center rounded-lg px-3 text-[13px] font-semibold transition-colors duration-150 ease-out disabled:opacity-50",
        principal
          ? "bg-[var(--foreground)] text-[var(--surface)] hover:opacity-90"
          : "border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
      )}
    >
      {pending ? "Generando…" : texto}
    </button>
  );

  return (
    <form action={formAction} onClick={detener} className="flex flex-wrap items-center justify-end gap-2">
      {recibo && (
        <a
          href={`/api/reporte-general/recibos-personal/${recibo.id}/pdf`}
          target="_blank"
          rel="noopener noreferrer"
          onClick={detener}
          className="inline-flex min-h-9 items-center rounded-lg border border-[var(--border)] px-3 text-[13px] font-medium text-[var(--foreground)] hover:bg-black/[0.03]"
          title={recibo.desactualizado ? "Algún pago cambió desde que se generó este recibo." : "Descargar el recibo"}
        >
          Recibo {recibo.folio}
          {recibo.desactualizado && <span className="ml-1.5 text-[11px] font-semibold text-amber-700">· desactualizado</span>}
        </a>
      )}
      {puedeGenerar &&
        (recibo ? (recibo.desactualizado ? boton("Regenerar recibo", false) : null) : pagados > 0 ? boton("Generar recibo", true) : (
          <span className="text-xs text-[var(--muted)]" title="El recibo se genera con los pagos ya liquidados.">
            Sin pagos liquidados
          </span>
        ))}
      {state?.error && <p className="w-full text-right text-xs text-red-700">{state.error}</p>}
    </form>
  );
}
