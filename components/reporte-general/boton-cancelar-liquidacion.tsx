"use client";

import { useEffect, useState } from "react";
import { useActionState } from "react";
import { createPortal } from "react-dom";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { cancelarLiquidacionAction, type CancelarLiquidacionState } from "@/app/(app)/reporte-general/actions";
import { formatMoney } from "@/lib/dinero";

// Cancelar liquidación (diciembre 2026): el pago regresa a pendiente para
// volver a liquidarlo. Enlace discreto debajo de un pago liquidado; el modal
// solo se monta al abrirlo (mismo criterio que BotonLiquidar).
export function BotonCancelarLiquidacion({ movimientoId, montoPagado }: { movimientoId: string; montoPagado: number | null }) {
  const [abierto, setAbierto] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setAbierto(true)}
        className="mt-0.5 block text-[11px] text-[var(--muted)] underline decoration-dotted underline-offset-4 hover:text-red-700"
      >
        Cancelar liquidación
      </button>
      {abierto && <ModalCancelarLiquidacion movimientoId={movimientoId} montoPagado={montoPagado} onClose={() => setAbierto(false)} />}
    </>
  );
}

function ModalCancelarLiquidacion({
  movimientoId,
  montoPagado,
  onClose,
}: {
  movimientoId: string;
  montoPagado: number | null;
  onClose: () => void;
}) {
  const action = cancelarLiquidacionAction.bind(null, movimientoId);
  const [state, formAction, pending] = useActionState<CancelarLiquidacionState, FormData>(action, undefined);
  const [stateAnterior, setStateAnterior] = useState(state);
  if (state !== stateAnterior) {
    setStateAnterior(state);
    if (state?.cancelada) onClose();
  }

  useEffect(() => {
    function alTecla(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", alTecla);
    return () => document.removeEventListener("keydown", alTecla);
  }, [onClose]);

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <Card className="enter w-full max-w-md p-6 text-left whitespace-normal">
        <h2 className="text-lg font-semibold text-[var(--foreground)]">Cancelar liquidación</h2>
        <p className="mt-2 text-sm text-[var(--muted)]">
          El pago regresa a pendiente{montoPagado !== null ? ` (se había liquidado con ${formatMoney(montoPagado)})` : ""} para que lo
          vuelvas a liquidar. Si al liquidar se pasó un saldo a otra semana y sigue pendiente, también se cancela. Si ya
          generaste el recibo, vuelve a generarlo después de liquidar: el anterior queda reemplazado. Queda registrado en la
          bitácora.
        </p>
        <form action={formAction} className="mt-4 space-y-3">
          <label className="block text-sm text-[var(--foreground)]">
            Motivo
            <textarea
              name="motivo"
              required
              minLength={3}
              maxLength={500}
              rows={3}
              placeholder="Por ejemplo: se liquidó con una cantidad equivocada"
              className="mt-1 w-full rounded-lg border border-[var(--border)] bg-white px-3 py-2 text-sm"
            />
          </label>
          <div className="flex items-center gap-3">
            <Button type="submit" disabled={pending}>
              {pending ? "Cancelando…" : "Sí, cancelar liquidación"}
            </Button>
            <button
              type="button"
              onClick={onClose}
              className="text-sm text-[var(--muted)] transition-colors duration-150 ease-out hover:text-[var(--foreground)]"
            >
              No, regresar
            </button>
          </div>
        </form>
        {state?.error && <p className="mt-3 text-sm text-red-700">{state.error}</p>}
      </Card>
    </div>,
    document.body
  );
}
