"use client";

import { useState } from "react";
import { useActionState } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  liquidarMovimientoAction,
  type LiquidarFormState,
} from "@/app/(app)/reporte-general/actions";
import { formatMoney } from "@/lib/dinero";
import { compararPago, diferenciaPago, leerMontoPagado } from "@/lib/reporte-general/liquidacion";
import type { ResumenReposicionFila } from "@/lib/server/reporte-general/queries";

const METODOS_PAGO = [
  { value: "EFECTIVO", label: "Efectivo" },
  { value: "TRANSFERENCIA", label: "Transferencia" },
  { value: "TARJETA_DEBITO", label: "Tarjeta débito" },
  { value: "TARJETA_CREDITO", label: "Tarjeta crédito" },
];

const CAMPO_CLASE =
  "w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-sm text-[var(--foreground)] focus:outline-none focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand)]/15";

// Botón discreto de texto — el modal solo se monta cuando se abre, así la
// mayoría de las filas (todas menos las PENDIENTE_PAGO con permiso) no
// pagan el costo de un modal fuera de pantalla (mismo criterio que
// FormularioGasto/FormularioOrdenCompra).
export function BotonLiquidar({
  movimientoId,
  reposicion = null,
  pendiente,
  importeOriginal,
  proyectoId,
}: {
  movimientoId: string;
  reposicion?: ResumenReposicionFila | null;
  // Saldo pendiente del movimiento (en una reposición con abonos, su saldo).
  pendiente: number;
  importeOriginal: number;
  proyectoId: string;
}) {
  const [abierto, setAbierto] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setAbierto(true)}
        className="mt-0.5 block text-[11px] font-medium text-[var(--brand)] hover:underline"
      >
        Liquidar
      </button>
      {abierto && (
        <ModalLiquidar
          movimientoId={movimientoId}
          reposicion={reposicion}
          pendiente={pendiente}
          importeOriginal={importeOriginal}
          proyectoId={proyectoId}
          onClose={() => setAbierto(false)}
        />
      )}
    </>
  );
}

function ModalLiquidar({
  movimientoId,
  reposicion,
  pendiente,
  importeOriginal,
  proyectoId,
  onClose,
}: {
  movimientoId: string;
  reposicion: ResumenReposicionFila | null;
  pendiente: number;
  importeOriginal: number;
  proyectoId: string;
  onClose: () => void;
}) {
  const rutaReposiciones = `/control-de-obra/${proyectoId}/ejecucion/gastos/reposiciones`;
  const avisoAbono = (
    <>
      Para pagar solo una parte de una reposición, registra un abono en{" "}
      <Link href={rutaReposiciones} className="font-medium text-[var(--brand)] hover:underline">
        Proyecto → Ejecución → Gastos → Reposiciones
      </Link>{" "}
      con «Registrar abono». El saldo queda pendiente en la reposición.
    </>
  );
  const action = liquidarMovimientoAction.bind(null, movimientoId);
  const [state, formAction, pending] = useActionState<LiquidarFormState, FormData>(
    action,
    undefined
  );
  const [stateAnterior, setStateAnterior] = useState(state);
  if (state !== stateAnterior) {
    setStateAnterior(state);
    if (state?.guardado) onClose();
  }

  const [montoTexto, setMontoTexto] = useState(pendiente.toFixed(2));
  // Aviso previo al guardar cuando el monto pagado es menor al pendiente.
  const [confirmandoMenor, setConfirmandoMenor] = useState(false);

  const leido = leerMontoPagado(montoTexto);
  const monto = "monto" in leido ? leido.monto : null;
  const comparacion = monto === null ? null : compararPago(pendiente, monto);
  const diferencia = monto === null ? null : diferenciaPago(pendiente, monto);

  const hoy = new Date().toISOString().slice(0, 10);

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <Card className="enter w-full max-w-sm p-6">
        <h2 className="text-lg font-semibold text-[var(--foreground)]">Liquidar pago</h2>
        <p className="mt-2 text-sm text-[var(--muted)]">
          Pendiente de pago:{" "}
          <span className="font-semibold text-[var(--foreground)]">{formatMoney(pendiente)}</span>
          {/* R2: en una reposición con abonos solo se paga el saldo. */}
          {reposicion && reposicion.abonado > 0 && (
            <>
              {" "}
              (importe original {formatMoney(reposicion.total)}, ya abonado {formatMoney(reposicion.abonado)})
            </>
          )}
          {!reposicion && importeOriginal !== pendiente && <> (importe original {formatMoney(importeOriginal)})</>}
        </p>
        {reposicion && <p className="mt-2 text-xs text-[var(--muted)]">{avisoAbono}</p>}

        <form
          action={formAction}
          onSubmit={(e) => {
            const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
            // Pagar menos exige elegir qué pasa con la diferencia antes de
            // guardar; sin elegir no se registra nada.
            if (comparacion === "MENOR" && submitter?.name !== "decision") {
              e.preventDefault();
              setConfirmandoMenor(true);
            }
          }}
          className="mt-4 space-y-3"
        >
          <input type="hidden" name="pendienteMostrado" value={pendiente.toFixed(2)} />

          <div className={confirmandoMenor ? "hidden" : "space-y-3"}>
            <Campo label="Monto pagado">
              <input
                name="montoPagado"
                inputMode="decimal"
                required
                value={montoTexto}
                onChange={(e) => setMontoTexto(e.target.value)}
                className={`${CAMPO_CLASE} tabular-nums`}
              />
              {"error" in leido && montoTexto.trim() !== "" && (
                <p className="mt-1 text-xs text-red-700">{leido.error}</p>
              )}
              {comparacion === "MAYOR" && diferencia !== null && (
                <p className="mt-1 text-xs text-amber-700">
                  Pagas {formatMoney(diferencia)} más que el pendiente. Se registra el monto completo que
                  salió y la diferencia queda visible; el saldo pendiente queda en $0.00.
                </p>
              )}
            </Campo>

            <Campo label="Fecha de pago">
              <input name="fechaPago" type="date" required defaultValue={hoy} className={CAMPO_CLASE} />
            </Campo>

            <Campo label="Método de pago">
              <select name="metodoPago" required defaultValue="" className={CAMPO_CLASE}>
                <option value="" disabled>
                  Selecciona…
                </option>
                {METODOS_PAGO.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </Campo>

            <Campo label="Referencia / comprobante (opcional)">
              <input name="referenciaPago" type="text" className={CAMPO_CLASE} />
            </Campo>

            <Campo label="Notas (opcional)">
              <textarea name="notasPago" rows={2} className={CAMPO_CLASE} />
            </Campo>

            <div className="flex items-center gap-3 pt-1">
              <Button type="submit" disabled={pending || monto === null}>
                {pending ? "Liquidando…" : "Liquidar"}
              </Button>
              <button
                type="button"
                onClick={onClose}
                className="text-sm text-[var(--muted)] transition-colors duration-150 ease-out hover:text-[var(--foreground)]"
              >
                Cancelar
              </button>
            </div>
          </div>

          {confirmandoMenor && monto !== null && diferencia !== null && (
            <div className="enter space-y-3">
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900">
                <p className="font-medium">El monto pagado es menor al pendiente.</p>
                <div className="mt-2 space-y-1 tabular-nums">
                  <Linea etiqueta="Importe pendiente" valor={formatMoney(pendiente)} />
                  <Linea etiqueta="Monto pagado" valor={formatMoney(monto)} />
                  <Linea etiqueta="Diferencia" valor={formatMoney(Math.abs(diferencia))} fuerte />
                </div>
              </div>
              {reposicion ? (
                <p className="text-sm text-[var(--muted)]">
                  No se puede liquidar una reposición por menos de su saldo. {avisoAbono}
                </p>
              ) : (
                <div className="space-y-2">
                  <button
                    type="submit"
                    name="decision"
                    value="LIQUIDAR_CON_MONTO"
                    disabled={pending}
                    className="w-full rounded-lg border border-[var(--border)] px-3.5 py-2.5 text-left text-sm transition-colors duration-150 ease-out hover:bg-black/[0.03] disabled:opacity-60"
                  >
                    <span className="block font-medium text-[var(--foreground)]">Liquidar con este monto</span>
                    <span className="block text-xs text-[var(--muted)]">
                      Registra {formatMoney(monto)} pagados y cierra el saldo. La diferencia queda en el
                      historial, no como dinero pagado.
                    </span>
                  </button>
                  <button
                    type="submit"
                    name="decision"
                    value="PASAR_SALDO"
                    disabled={pending}
                    className="w-full rounded-lg border border-[var(--border)] px-3.5 py-2.5 text-left text-sm transition-colors duration-150 ease-out hover:bg-black/[0.03] disabled:opacity-60"
                  >
                    <span className="block font-medium text-[var(--foreground)]">
                      Pasar saldo a la siguiente semana
                    </span>
                    <span className="block text-xs text-[var(--muted)]">
                      Registra {formatMoney(monto)} pagados y deja {formatMoney(Math.abs(diferencia))}{" "}
                      pendientes en la semana siguiente.
                    </span>
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={() => setConfirmandoMenor(false)}
                disabled={pending}
                className="text-sm text-[var(--muted)] transition-colors duration-150 ease-out hover:text-[var(--foreground)]"
              >
                Cancelar
              </button>
            </div>
          )}

          {state?.error && <p className="text-sm text-red-700">{state.error}</p>}
        </form>
      </Card>
    </div>,
    document.body
  );
}

function Linea({ etiqueta, valor, fuerte = false }: { etiqueta: string; valor: string; fuerte?: boolean }) {
  return (
    <div className={`flex items-center justify-between gap-4 ${fuerte ? "font-semibold" : ""}`}>
      <span>{etiqueta}</span>
      <span>{valor}</span>
    </div>
  );
}

function Campo({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="mb-1 block text-sm font-medium text-[var(--foreground)]">{label}</label>
      {children}
    </div>
  );
}
