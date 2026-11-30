"use client";

import { useActionState } from "react";
import {
  resolverCoincidenciaAction,
  type ResolverCoincidenciaState,
} from "@/app/(app)/reporte-general/actions";

// Decisión sobre un pago de Administración interna en revisión por coincidir
// con un pago manual. El pago manual nunca se modifica.
export function RevisionCoincidencia({ movimientoId }: { movimientoId: string }) {
  const [state, formAction, pending] = useActionState<ResolverCoincidenciaState, FormData>(
    resolverCoincidenciaAction.bind(null, movimientoId),
    undefined
  );
  return (
    <form action={formAction} className="mt-1 flex flex-col items-start gap-0.5">
      <button
        type="submit"
        name="decision"
        value="MISMO_PAGO"
        disabled={pending}
        className="text-[11px] font-medium text-[var(--brand)] hover:underline disabled:opacity-60"
        title="Conserva el pago manual y cancela este movimiento automático."
      >
        Es el mismo pago
      </button>
      <button
        type="submit"
        name="decision"
        value="PAGOS_DISTINTOS"
        disabled={pending}
        className="text-[11px] font-medium text-[var(--brand)] hover:underline disabled:opacity-60"
        title="Ambos pagos proceden: este movimiento pasa a Pendiente de pago."
      >
        Son pagos distintos
      </button>
      {state?.error && <p className="text-[11px] text-red-700">{state.error}</p>}
    </form>
  );
}
