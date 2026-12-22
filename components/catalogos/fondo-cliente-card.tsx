"use client";

import { useActionState, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CampoDinero } from "@/components/ui/campo-dinero";
import { formatMoney } from "@/lib/dinero";
import {
  configurarFondoClienteAction,
  pagarPendientesFondoClienteAction,
  registrarAbonoClienteAction,
  type FondoClienteFormState,
} from "@/app/(app)/catalogos/actions";
import type { FondoClienteVista } from "@/lib/server/fondo-cliente";

// Fondo por cliente (diciembre 2026): un solo fondo para todas las obras del
// cliente. Activarlo, registrar abonos y pagar lo pendiente con su fondo.
export function FondoClienteCard({ clienteId, vista }: { clienteId: string; vista: FondoClienteVista }) {
  const [configurando, setConfigurando] = useState(false);
  const [abonando, setAbonando] = useState(false);
  const pendienteTotal = vista.pendientes.reduce((t, p) => t + p.saldo, 0);

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-[var(--foreground)]">Fondo del cliente</h3>
          <p className="mt-0.5 text-xs text-[var(--muted)]">
            {vista.activo
              ? `Un solo fondo para todas sus obras. Al emitir, cada estimación se paga sola con su fondo hasta donde alcance. Sus abonos se registran en ${vista.obraFondo?.nombre ?? "—"}.`
              : "Hoy cada obra tiene su propio fondo y sus estimaciones se cobran una por una."}
          </p>
        </div>
        {vista.puedeGestionar && (
          <div className="flex gap-2">
            {vista.activo && (
              <Button type="button" onClick={() => setAbonando((x) => !x)}>
                Registrar abono
              </Button>
            )}
            <button
              type="button"
              onClick={() => setConfigurando((x) => !x)}
              className="rounded-lg border border-[var(--border)] px-3 py-2 text-sm text-[var(--foreground)] hover:bg-black/[0.03]"
            >
              {vista.activo ? "Configurar" : "Usar su fondo en todas sus obras"}
            </button>
          </div>
        )}
      </div>

      {vista.fondo && (
        <dl className="mt-4 grid grid-cols-3 gap-4 sm:max-w-xl">
          <Dato etiqueta="Fondo aportado" valor={formatMoney(vista.fondo.aportado)} />
          <Dato etiqueta="Aplicado a estimaciones" valor={formatMoney(vista.fondo.aplicado)} />
          <Dato etiqueta="Disponible" valor={formatMoney(vista.fondo.disponible)} resaltar={vista.fondo.disponible < 0} />
        </dl>
      )}

      {configurando && <FormularioConfiguracion clienteId={clienteId} vista={vista} />}
      {abonando && <FormularioAbono clienteId={clienteId} />}

      {vista.activo && vista.pendientes.length > 0 && (
        <div className="mt-4 border-t border-[var(--border)] pt-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-[var(--foreground)]">
              {vista.pendientes.length} estimaciones con saldo por {formatMoney(pendienteTotal)}: su fondo no alcanzó o se emitieron antes.
            </p>
            {vista.puedeGestionar && <BotonPagarPendientes clienteId={clienteId} />}
          </div>
          <ul className="mt-2 space-y-1 text-xs text-[var(--muted)]">
            {vista.pendientes.map((p, i) => (
              <li key={i}>
                {p.obra} · {p.capa === "PRIVADO" ? "Privada" : "General"} {p.numero ?? ""} · {formatMoney(p.saldo)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

function Aviso({ state }: { state: FondoClienteFormState }) {
  if (state?.error) return <p className="text-sm text-red-700">{state.error}</p>;
  if (state?.aviso) return <p className="text-sm text-emerald-700">{state.aviso}</p>;
  return null;
}

function FormularioConfiguracion({ clienteId, vista }: { clienteId: string; vista: FondoClienteVista }) {
  const [state, formAction, pending] = useActionState<FondoClienteFormState, FormData>(
    configurarFondoClienteAction.bind(null, clienteId),
    undefined
  );
  const [activo, setActivo] = useState(vista.activo);
  return (
    <form action={formAction} className="mt-4 space-y-3 rounded-lg border border-[var(--border)] p-4">
      <label className="flex items-center gap-2 text-sm text-[var(--foreground)]">
        <input type="checkbox" name="activo" checked={activo} onChange={(e) => setActivo(e.target.checked)} />
        Su fondo paga las estimaciones de todas sus obras
      </label>
      {activo && (
        <label className="block text-sm text-[var(--foreground)]">
          Obra donde se registran sus abonos
          <select
            name="obraFondoId"
            defaultValue={vista.obraFondo?.id ?? ""}
            required
            className="mt-1 block w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm sm:max-w-sm"
          >
            <option value="" disabled>
              Elige una obra…
            </option>
            {vista.obras.map((o) => (
              <option key={o.id} value={o.id}>
                {o.nombre}
              </option>
            ))}
          </select>
        </label>
      )}
      {activo && !vista.activo && (
        <p className="text-xs text-[var(--muted)]">
          Al guardar, las estimaciones ya emitidas que tengan saldo se pagan con su fondo, en orden de semana y hasta donde alcance.
        </p>
      )}
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Guardando…" : "Guardar"}
        </Button>
        <Aviso state={state} />
      </div>
    </form>
  );
}

function FormularioAbono({ clienteId }: { clienteId: string }) {
  const [state, formAction, pending] = useActionState<FondoClienteFormState, FormData>(
    registrarAbonoClienteAction.bind(null, clienteId),
    undefined
  );
  return (
    <form action={formAction} className="mt-4 grid gap-3 rounded-lg border border-[var(--border)] p-4 sm:grid-cols-2">
      <label className="text-sm text-[var(--foreground)]">
        Monto
        <CampoDinero name="monto" placeholder="$0.00" className="mt-1" />
      </label>
      <label className="text-sm text-[var(--foreground)]">
        Fecha
        <Input type="date" name="fecha" required defaultValue={new Date().toISOString().slice(0, 10)} className="mt-1" />
      </label>
      <label className="text-sm text-[var(--foreground)]">
        Referencia
        <Input name="referencia" placeholder="Transferencia, depósito de…" className="mt-1" />
      </label>
      <label className="text-sm text-[var(--foreground)]">
        Nota
        <Input name="notas" placeholder="Opcional" className="mt-1" />
      </label>
      <div className="flex items-center gap-3 sm:col-span-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Registrando…" : "Registrar abono"}
        </Button>
        <Aviso state={state} />
      </div>
      <p className="text-xs text-[var(--muted)] sm:col-span-2">
        La cuenta receptora y el comprobante se completan después desde Contabilidad.
      </p>
    </form>
  );
}

function BotonPagarPendientes({ clienteId }: { clienteId: string }) {
  const [state, formAction, pending] = useActionState<FondoClienteFormState, FormData>(
    pagarPendientesFondoClienteAction.bind(null, clienteId),
    undefined
  );
  return (
    <form action={formAction} className="flex items-center gap-3">
      <Button type="submit" disabled={pending}>
        {pending ? "Pagando…" : "Pagar pendientes con su fondo"}
      </Button>
      <Aviso state={state} />
    </form>
  );
}

function Dato({ etiqueta, valor, resaltar }: { etiqueta: string; valor: string; resaltar?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-[var(--muted)]">{etiqueta}</dt>
      <dd className={`mt-0.5 text-sm font-semibold tabular-nums ${resaltar ? "text-red-600" : "text-[var(--foreground)]"}`}>{valor}</dd>
    </div>
  );
}
