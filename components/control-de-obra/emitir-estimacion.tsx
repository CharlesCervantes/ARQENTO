"use client";

import { useState, useEffect } from "react";
import { useActionState } from "react";
import { createPortal } from "react-dom";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/dinero";
import {
  cancelarEmisionAction,
  emitirEstimacionAction,
  type CancelarEmisionFormState,
  type EmitirEstimacionFormState,
} from "@/app/(proyecto)/control-de-obra/[id]/actions";

// Bloque de estado/emisión de Cliente Priv. para una semana cerrada — mismo
// patrón de modal propio (no window.confirm()) que CierreSemanaAbierta: emitir
// congela la estimación (desde diciembre 2026 se puede cancelar la emisión,
// con motivo, mientras sea la última y no tenga cobros).
export function EmitirEstimacion({
  proyectoId,
  estimacionId,
  numero,
  estatus,
  total,
  generadoPorNombre,
  emitidoPorNombre,
  emitidoEn,
  puedeEmitir,
  fondoDisponible,
  fondoCliente = null,
  emiteGeneral = false,
  cancelacion = null,
}: {
  proyectoId: string;
  estimacionId: string;
  numero: number | null;
  estatus: "BORRADOR" | "EMITIDA";
  total: number;
  generadoPorNombre: string;
  emitidoPorNombre: string | null;
  emitidoEn: string | null;
  puedeEmitir: boolean;
  fondoDisponible: number;
  // Fondo por cliente: nombre del cliente si su fondo paga todas sus obras.
  // Entonces la estimación se paga sola con el fondo (sin casilla).
  fondoCliente?: string | null;
  // Solo Cliente Priv.: la General de la semana sigue en borrador y se
  // emitirá junto con esta.
  emiteGeneral?: boolean;
  // Cancelar emisión (diciembre 2026): null = no se ofrece (no emitida o sin
  // permiso). general: solo en la Privada, la General emitida de la semana.
  cancelacion?: { cancelable: boolean; motivo: string | null; general: { numero: number; cancelable: boolean } | null } | null;
}) {
  const [modalAbierto, setModalAbierto] = useState(false);
  const [modalCancelar, setModalCancelar] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);

  return (
    <Card className="enter p-5">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-xs font-semibold tracking-wide text-[var(--muted)] uppercase">
            {numero !== null ? `Estimación ${numero}` : "Estimación · borrador"}
          </p>
          <p className="mt-1 text-sm text-[var(--muted)]">
            {estatus === "EMITIDA"
              ? `Emitida por ${emitidoPorNombre} · ${emitidoEn ? new Date(emitidoEn).toLocaleDateString("es-MX") : ""}`
              : `Borrador, generada al cerrar la semana por ${generadoPorNombre} — el folio se asigna al emitir`}
          </p>
        </div>
        <span
          className={
            estatus === "EMITIDA"
              ? "rounded-full bg-emerald-100 px-3 py-1 text-xs font-medium text-emerald-700"
              : "rounded-full bg-amber-100 px-3 py-1 text-xs font-medium text-amber-800"
          }
        >
          {estatus === "EMITIDA" ? "Emitida" : "Borrador"}
        </span>
      </div>

      {aviso && (
        <p role="status" className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          {aviso}
        </p>
      )}

      {estatus === "BORRADOR" && puedeEmitir && (
        <div className="mt-4">
          <Button disabled={total <= 0} onClick={() => setModalAbierto(true)}>
            Emitir estimación
          </Button>
          {total <= 0 && (
            <p className="mt-2 text-xs text-[var(--muted)]">
              No hay importe en esta estimación todavía.
            </p>
          )}
        </div>
      )}

      {estatus === "EMITIDA" && cancelacion && (
        <div className="mt-4">
          <button
            type="button"
            disabled={!cancelacion.cancelable}
            onClick={() => setModalCancelar(true)}
            className="rounded-lg border border-red-200 px-3 py-1.5 text-sm font-medium text-red-700 transition-colors duration-150 ease-out hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Cancelar emisión
          </button>
          {!cancelacion.cancelable && cancelacion.motivo && (
            <p className="mt-2 text-xs text-[var(--muted)]">{cancelacion.motivo}</p>
          )}
        </div>
      )}

      {modalCancelar && cancelacion && numero !== null && (
        <ModalCancelarEmision
          proyectoId={proyectoId}
          estimacionId={estimacionId}
          numero={numero}
          general={cancelacion.general}
          onCancelada={setAviso}
          onClose={() => setModalCancelar(false)}
        />
      )}

      {modalAbierto && (
        <ModalConfirmarEmision
          proyectoId={proyectoId}
          estimacionId={estimacionId}
          numero={numero}
          total={total}
          fondoDisponible={fondoDisponible}
          fondoCliente={fondoCliente}
          emiteGeneral={emiteGeneral}
          onEmitida={setAviso}
          onClose={() => setModalAbierto(false)}
        />
      )}
    </Card>
  );
}

function ModalConfirmarEmision({
  proyectoId,
  estimacionId,
  numero,
  total,
  fondoDisponible,
  fondoCliente,
  emiteGeneral,
  onEmitida,
  onClose,
}: {
  proyectoId: string;
  estimacionId: string;
  numero: number | null;
  total: number;
  fondoDisponible: number;
  fondoCliente: string | null;
  emiteGeneral: boolean;
  onEmitida: (aviso: string | null) => void;
  onClose: () => void;
}) {
  const action = emitirEstimacionAction.bind(null, proyectoId, estimacionId);
  const [state, formAction, pending] = useActionState<EmitirEstimacionFormState, FormData>(
    action,
    undefined
  );
  const [stateAnterior, setStateAnterior] = useState(state);
  if (state !== stateAnterior) {
    setStateAnterior(state);
    if (state?.emitida) {
      onEmitida(state.aviso ?? null);
      onClose();
    }
  }

  // Activada por default cuando hay fondo disponible — normalmente sí se
  // usa (ajuste de sesión, agosto 2026: Administrador/Director decide en
  // este momento, no automático).
  // Con fondo por cliente siempre se aplica (el servidor también lo fuerza).
  const [aplicarFondoElegido, setAplicarFondo] = useState(fondoDisponible > 0);
  const aplicarFondo = fondoCliente ? fondoDisponible > 0 : aplicarFondoElegido;
  const fondoQueSeAplicara = aplicarFondo ? Math.min(fondoDisponible, total) : 0;
  const pendienteDespues = total - fondoQueSeAplicara;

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
      <Card className="enter w-full max-w-md p-6">
        <h2 className="text-lg font-semibold text-[var(--foreground)]">
          {numero !== null ? `Emitir estimación ${numero}` : "Emitir estimación"}
        </h2>
        <p className="mt-2 text-sm text-[var(--muted)]">
          Esto congela la estimación por {formatMoney(total)}: ninguna edición posterior de
          precios la vuelve a modificar. Si te equivocas, puedes cancelar la emisión mientras sea
          la última, no tenga cobros ni fondo aplicado y no esté en Contabilidad.
        </p>
        {emiteGeneral && (
          <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
            También se emitirá la estimación <strong>General</strong> de esta semana, con su propio IVA.
          </p>
        )}

        {fondoDisponible > 0 && (
          <div className="mt-4 rounded-lg border border-[var(--border)] bg-black/[0.02] p-3.5">
            <p className="text-sm text-[var(--foreground)]">
              {fondoCliente ? `Fondo del cliente (${fondoCliente}): ` : "Fondo disponible: "}
              <strong>{formatMoney(fondoDisponible)}</strong>
            </p>
            {fondoCliente ? (
              <p className="mt-2 text-sm text-[var(--muted)]">Se paga sola con el fondo del cliente, hasta donde alcance.</p>
            ) : (
              <label className="mt-2 flex items-center gap-2 text-sm text-[var(--foreground)]">
                <input
                  type="checkbox"
                  checked={aplicarFondo}
                  onChange={(e) => setAplicarFondo(e.target.checked)}
                />
                Aplicar fondo disponible a esta estimación
              </label>
            )}

            <dl className="mt-3 space-y-1 border-t border-[var(--border)] pt-2.5 text-sm">
              <div className="flex justify-between">
                <dt className="text-[var(--muted)]">Total estimación</dt>
                <dd className="tabular-nums text-[var(--foreground)]">{formatMoney(total)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[var(--muted)]">Fondo que se aplicará</dt>
                <dd className="tabular-nums text-[var(--foreground)]">
                  {formatMoney(fondoQueSeAplicara)}
                </dd>
              </div>
              <div className="flex justify-between font-semibold">
                <dt className="text-[var(--foreground)]">Pendiente después de aplicar fondo</dt>
                <dd className="tabular-nums text-[var(--foreground)]">
                  {formatMoney(pendienteDespues)}
                </dd>
              </div>
            </dl>
          </div>
        )}

        <form action={formAction} className="mt-5 flex items-center gap-3">
          {aplicarFondo && <input type="hidden" name="aplicarFondo" value="on" />}
          <Button type="submit" disabled={pending}>
            {pending ? "Emitiendo…" : "Sí, emitir estimación"}
          </Button>
          <button
            type="button"
            onClick={onClose}
            className="text-sm text-[var(--muted)] transition-colors duration-150 ease-out hover:text-[var(--foreground)]"
          >
            Cancelar
          </button>
        </form>
        {state?.error && <p className="mt-3 text-sm text-red-700">{state.error}</p>}
      </Card>
    </div>,
    document.body
  );
}

function ModalCancelarEmision({
  proyectoId,
  estimacionId,
  numero,
  general,
  onCancelada,
  onClose,
}: {
  proyectoId: string;
  estimacionId: string;
  numero: number;
  general: { numero: number; cancelable: boolean } | null;
  onCancelada: (aviso: string | null) => void;
  onClose: () => void;
}) {
  const action = cancelarEmisionAction.bind(null, proyectoId, estimacionId);
  const [state, formAction, pending] = useActionState<CancelarEmisionFormState, FormData>(action, undefined);
  const [stateAnterior, setStateAnterior] = useState(state);
  if (state !== stateAnterior) {
    setStateAnterior(state);
    if (state?.cancelada) {
      onCancelada(state.aviso ?? null);
      onClose();
    }
  }
  const [incluirGeneral, setIncluirGeneral] = useState(general?.cancelable ?? false);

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
      <Card className="enter w-full max-w-md p-6">
        <h2 className="text-lg font-semibold text-[var(--foreground)]">Cancelar emisión de la estimación {numero}</h2>
        <p className="mt-2 text-sm text-[var(--muted)]">
          La estimación regresa a borrador para que la completes. Al volver a emitirla toma el mismo número ({numero}).
          La semana sigue cerrada; si te falta avance, después la puedes reabrir. Queda registrado en la bitácora.
        </p>
        <form action={formAction} className="mt-4 space-y-3">
          {general && (
            <label className="flex items-start gap-2 text-sm text-[var(--foreground)]">
              <input
                type="checkbox"
                name="incluirGeneral"
                checked={incluirGeneral}
                disabled={!general.cancelable}
                onChange={(e) => setIncluirGeneral(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                Cancelar también la estimación General {general.numero} de esta semana
                {!general.cancelable && " (no se puede: tiene cobros, está en Contabilidad o ya hay una posterior)"}
              </span>
            </label>
          )}
          <label className="block text-sm text-[var(--foreground)]">
            Motivo
            <textarea
              name="motivo"
              required
              minLength={3}
              maxLength={500}
              rows={3}
              placeholder="Por ejemplo: se emitió antes de capturar los precios"
              className="mt-1 w-full rounded-lg border border-[var(--border)] bg-white px-3 py-2 text-sm"
            />
          </label>
          <div className="flex items-center gap-3">
            <Button type="submit" disabled={pending}>
              {pending ? "Cancelando…" : "Sí, cancelar emisión"}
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
