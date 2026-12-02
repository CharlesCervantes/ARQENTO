"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/dinero";
import { editarPUPrivadoAction } from "@/app/(proyecto)/control-de-obra/[id]/actions";

// Color del P.U. privado frente al del contratista (diciembre 2026, igual que
// Contrato General Priv.): gris si es el mismo (heredado, nadie lo tocó),
// verde si se subió a mano, rojo si se bajó a mano. Nunca sube solo.
function colorPU(privado: number | null, contratista: number | null): string {
  if (privado === null || contratista === null || privado === contratista) return "text-[var(--muted)]";
  return privado > contratista ? "text-emerald-600" : "text-red-600";
}

export function CeldaPUPrivado({
  proyectoId,
  conceptoId,
  puPrivado,
  puContratista,
  editable,
}: {
  proyectoId: string;
  conceptoId: string;
  // null = hereda el del contratista.
  puPrivado: number | null;
  puContratista: number | null;
  editable: boolean;
}) {
  const [editando, setEditando] = useState(false);
  const actual = puPrivado ?? puContratista;
  const texto = actual !== null ? formatMoney(actual) : "—";
  const clase = colorPU(actual, puContratista);

  if (editando) {
    return (
      <FormPU
        proyectoId={proyectoId}
        conceptoId={conceptoId}
        valorInicial={actual}
        puContratista={puContratista}
        onTerminar={() => setEditando(false)}
      />
    );
  }
  if (!editable) return <span className={clase}>{texto}</span>;
  return (
    <button
      type="button"
      onClick={() => setEditando(true)}
      title="Clic para cambiar el P.U. privado"
      className={cn("-my-1 rounded-md px-2 py-1 transition-colors duration-150 ease-out hover:bg-[var(--brand)]/[0.08]", clase)}
    >
      {texto}
    </button>
  );
}

// Sin <form>: esta celda vive dentro del formulario de captura de la partida
// (un formulario anidado enviaría el de afuera). Guarda con la acción directa.
function FormPU({
  proyectoId,
  conceptoId,
  valorInicial,
  puContratista,
  onTerminar,
}: {
  proyectoId: string;
  conceptoId: string;
  valorInicial: number | null;
  puContratista: number | null;
  onTerminar: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [texto, setTexto] = useState(valorInicial !== null ? String(valorInicial) : "");
  const nuevo = texto === "" ? null : Number(texto);

  function guardar() {
    const datos = new FormData();
    // Igual al del contratista = heredarlo (sigue en gris y lo sigue si cambia).
    datos.set("precioUnitarioContratistaPrivado", texto !== "" && Number(texto) === puContratista ? "" : texto);
    startTransition(async () => {
      const r = await editarPUPrivadoAction(conceptoId, proyectoId, undefined, datos);
      if (r?.error) setError(r.error);
      else onTerminar();
    });
  }

  return (
    <div className="flex flex-col items-end gap-1.5">
      <div className="flex items-center gap-2">
        <Input
          type="number"
          step="0.01"
          min="0"
          autoFocus
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              guardar();
            } else if (e.key === "Escape") onTerminar();
          }}
          className={cn("w-28 text-right tabular-nums", nuevo === null || Number.isNaN(nuevo) ? "" : colorPU(nuevo, puContratista))}
        />
        <Button type="button" onClick={guardar} disabled={pending} className="shrink-0">
          {pending ? "…" : "Guardar"}
        </Button>
        <button type="button" onClick={onTerminar} className="text-xs text-[var(--muted)] hover:text-[var(--foreground)]">
          Cancelar
        </button>
      </div>
      <p className="text-[11px] text-[var(--muted)]">Vacío = igual al del contratista</p>
      {error && <p className="text-xs text-red-700">{error}</p>}
    </div>
  );
}
