"use client";

import { useActionState, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { guardarCorteGastosAction, type CorteGastosFormState } from "@/app/(app)/configuracion/actions";
import { DIAS_SEMANA, describirCorte, horaATexto, type CorteGastos } from "@/lib/control-de-obra/corte-gastos";

const TEXTO_AYUDA =
  "Los gastos registrados después del corte se guardan como pendientes de aprobación para la siguiente semana. El sistema toma la fecha y hora del registro, aunque el comprobante tenga otra fecha.";

// Configuración → Gastos → Corte semanal de gastos. Todos los usuarios de la
// empresa lo consultan; solo Administrador/Director ven el formulario (el
// servidor vuelve a validar el permiso al guardar).
export function CorteGastosCard({ corte, zona, puedeEditar }: { corte: CorteGastos | null; zona: string; puedeEditar: boolean }) {
  const [state, formAction, pending] = useActionState<CorteGastosFormState, FormData>(guardarCorteGastosAction, undefined);
  const [editando, setEditando] = useState(false);
  const [stateAnterior, setStateAnterior] = useState(state);
  if (state !== stateAnterior) {
    setStateAnterior(state);
    if (state?.guardado) setEditando(false);
  }

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-[var(--foreground)]">Corte semanal de gastos</h3>
          <p className="mt-1 max-w-2xl text-sm text-[var(--muted)]">{TEXTO_AYUDA}</p>
        </div>
        {puedeEditar && !editando && (
          <Button variant="outline" onClick={() => setEditando(true)}>
            {corte ? "Cambiar" : "Configurar"}
          </Button>
        )}
      </div>

      {!editando && (
        <dl className="mt-4 grid gap-3 sm:grid-cols-2">
          <div>
            <dt className="text-xs font-medium tracking-wide text-[var(--muted)] uppercase">Corte vigente</dt>
            <dd className="mt-0.5 text-sm font-semibold text-[var(--foreground)]">
              {corte ? <span className="capitalize">{describirCorte(corte)}</span> : "Sin configurar"}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium tracking-wide text-[var(--muted)] uppercase">Zona horaria</dt>
            <dd className="mt-0.5 text-sm text-[var(--foreground)]">{zona}</dd>
          </div>
          {!corte && (
            <p className="text-sm text-[var(--muted)] sm:col-span-2">
              Mientras no se configure, los gastos se registran igual que hoy.
            </p>
          )}
          {!puedeEditar && <p className="text-xs text-[var(--muted)] sm:col-span-2">Solo Administración o Dirección pueden cambiarlo.</p>}
        </dl>
      )}

      {puedeEditar && editando && (
        <form action={formAction} className="mt-4 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="font-medium text-[var(--foreground)]">Día de corte</span>
              <select
                name="dia"
                defaultValue={corte?.dia ?? 4}
                className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-sm capitalize text-[var(--foreground)] focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand)]/15 focus:outline-none"
              >
                {DIAS_SEMANA.map((d) => (
                  <option key={d.dia} value={d.dia}>
                    {d.nombre}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm">
              <span className="font-medium text-[var(--foreground)]">Hora de corte</span>
              <Input type="time" name="hora" required defaultValue={corte ? horaATexto(corte.minuto) : "16:00"} className="mt-1" />
            </label>
          </div>
          <p className="text-xs text-[var(--muted)]">
            Hora local de {zona}. El corte se repite cada semana y aplica a los gastos que se registren desde ahora; los ya capturados conservan su semana.
          </p>
          {state?.error && (
            <p role="alert" className="text-sm text-[var(--danger)]">
              {state.error}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" name="accion" value="guardar" disabled={pending}>
              {pending ? "Guardando…" : "Guardar corte"}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setEditando(false)} disabled={pending}>
              Cancelar
            </Button>
            {corte && (
              <Button type="submit" name="accion" value="quitar" variant="ghost" formNoValidate disabled={pending} className="ml-auto">
                Quitar corte
              </Button>
            )}
          </div>
        </form>
      )}
      {state?.guardado && !editando && (
        <p role="status" className="mt-3 text-sm text-[var(--success)]">
          Corte guardado. Aplica a los gastos que se registren desde ahora.
        </p>
      )}
    </Card>
  );
}
