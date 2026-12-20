"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  cambiarActivoClienteObraAction,
  crearClienteObraAction,
  editarClienteObraAction,
  type CatalogoFormState,
} from "@/app/(app)/catalogos/actions";
import type { FilaClienteObra } from "@/lib/server/clientes-obra";

// Clientes de obra (diciembre 2026): quién es dueño de cada obra. La obra se
// asigna a su cliente desde Editar proyecto; aquí se ven sus obras.
export function ClientesObraView({ clientes, puedeVerEstadoCuenta = false }: { clientes: FilaClienteObra[]; puedeVerEstadoCuenta?: boolean }) {
  const [editando, setEditando] = useState<string | null>(null);
  const [creando, setCreando] = useState(false);

  return (
    <div className="space-y-3">
      {clientes.length === 0 && !creando && (
        <Card className="p-6 text-sm text-[var(--muted)]">Todavía no hay clientes en el catálogo.</Card>
      )}

      {clientes.map((c) => (
        <Card key={c.id} className="p-5">
          {editando === c.id ? (
            <FormularioCliente cliente={c} onListo={() => setEditando(null)} />
          ) : (
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-semibold text-[var(--foreground)]">{c.nombre}</h3>
                  {!c.activo && (
                    <span className="rounded-full bg-black/[0.06] px-2 py-0.5 text-[11px] font-medium text-[var(--muted)]">
                      Inactivo
                    </span>
                  )}
                </div>
                {c.razonSocial && <p className="mt-0.5 text-xs text-[var(--muted)]">{c.razonSocial}</p>}
                <p className="mt-1.5 text-xs text-[var(--muted)]">
                  {c.obras.length === 0 ? (
                    "Sin obras todavía"
                  ) : (
                    <>
                      {c.obras.length} obra{c.obras.length === 1 ? "" : "s"}:{" "}
                      {c.obras.map((o, i) => (
                        <span key={o.id}>
                          {i > 0 && ", "}
                          <Link href={`/control-de-obra/${o.id}`} className="text-[var(--foreground)] hover:underline">
                            {o.nombre}
                          </Link>
                          {o.estatus !== "ACTIVO" && <span> ({o.estatus.toLowerCase()})</span>}
                        </span>
                      ))}
                    </>
                  )}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {puedeVerEstadoCuenta && c.obras.length > 0 && (
                  <Link href={`/catalogos/clientes/${c.id}`} className="text-sm font-medium text-[var(--brand)] hover:underline">
                    Estado de cuenta
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => setEditando(c.id)}
                  className="text-sm font-medium text-[var(--brand)] hover:underline"
                >
                  Editar
                </button>
                <button
                  type="button"
                  onClick={() => cambiarActivoClienteObraAction(c.id, !c.activo)}
                  className="text-sm text-[var(--muted)] hover:text-[var(--foreground)]"
                >
                  {c.activo ? "Desactivar" : "Activar"}
                </button>
              </div>
            </div>
          )}
        </Card>
      ))}

      {creando ? (
        <Card className="enter p-5">
          <FormularioCliente onListo={() => setCreando(false)} />
        </Card>
      ) : (
        <button
          type="button"
          onClick={() => setCreando(true)}
          className="inline-flex w-fit items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-sm font-medium text-[var(--foreground)] transition-colors duration-150 ease-out hover:bg-black/[0.03]"
        >
          + Nuevo cliente
        </button>
      )}
      <p className="text-xs text-[var(--muted)]">
        Para asignar una obra a su cliente, entra a la obra → Editar proyecto → Cliente.
      </p>
    </div>
  );
}

function FormularioCliente({ cliente, onListo }: { cliente?: FilaClienteObra; onListo: () => void }) {
  const action = cliente ? editarClienteObraAction.bind(null, cliente.id) : crearClienteObraAction;
  const [state, formAction, pending] = useActionState<CatalogoFormState, FormData>(action, undefined);
  const [stateAnterior, setStateAnterior] = useState(state);
  if (state !== stateAnterior) {
    setStateAnterior(state);
    if (state?.guardado) onListo();
  }

  return (
    <form action={formAction} className="space-y-3">
      <Input name="nombre" placeholder="Nombre del cliente (ej. Sr Arturo)" required defaultValue={cliente?.nombre} />
      <Input name="razonSocial" placeholder="Empresa o razón social (opcional)" defaultValue={cliente?.razonSocial ?? ""} />
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Guardando…" : cliente ? "Guardar cambios" : "Guardar cliente"}
        </Button>
        <button
          type="button"
          onClick={onListo}
          className="text-sm text-[var(--muted)] transition-colors duration-150 ease-out hover:text-[var(--foreground)]"
        >
          Cancelar
        </button>
        {state?.error && <p className="text-sm text-red-700">{state.error}</p>}
      </div>
    </form>
  );
}
