"use client";

import { useState, useTransition } from "react";
import { elegirContratistaConceptoAction } from "@/app/(proyecto)/control-de-obra/[id]/actions";
import type { OpcionContrato } from "@/lib/server/control-de-obra/conceptos-nuevos";
import { cn } from "@/lib/cn";

// Debajo del P.U. en Avance de obra (diciembre 2026): «Sin contratista» o el
// contratista propuesto de un concepto por aprobar, con la lista de
// contratistas de la obra para asignarlo ahí mismo. En un concepto aprobado,
// elegir asigna de inmediato; en uno por aprobar queda propuesto y se asigna
// al aprobarlo. Sin <form>: vive dentro del formulario de captura.
export function ContratistaDelConcepto({
  proyectoId,
  conceptoId,
  porAprobar,
  propuesto,
  opciones,
  editable,
}: {
  proyectoId: string;
  conceptoId: string;
  porAprobar: boolean;
  propuesto: { id: string; nombre: string } | null;
  opciones: OpcionContrato[];
  editable: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function elegir(contratoId: string) {
    setError(null);
    startTransition(async () => {
      const r = await elegirContratistaConceptoAction(proyectoId, conceptoId, contratoId || null);
      if (r.error) setError(r.error);
    });
  }

  return (
    <span className="block text-[11px]">
      {propuesto ? (
        <span className="block font-medium text-amber-800" title="Se asigna al aprobar el concepto">
          {propuesto.nombre} · propuesto
        </span>
      ) : (
        <span className="block">Sin contratista</span>
      )}
      {editable && opciones.length > 0 && (
        <select
          aria-label="Contratista del concepto"
          // Sin name: no viaja con el formulario de captura.
          value={propuesto?.id ?? ""}
          disabled={pending}
          onChange={(e) => elegir(e.target.value)}
          className={cn(
            "mt-1 w-44 rounded-md border border-[var(--border)] bg-[var(--surface)] px-1.5 py-1 text-left text-[11px] text-[var(--foreground)]",
            "focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand)]/15 focus:outline-none disabled:opacity-50"
          )}
        >
          <option value="">{propuesto ? "Quitar contratista" : pending ? "Asignando…" : porAprobar ? "Proponer contratista…" : "Asignar contratista…"}</option>
          {opciones.map((o) => (
            <option key={o.id} value={o.id}>
              {o.etiqueta}
            </option>
          ))}
        </select>
      )}
      {error && <span className="mt-1 block text-left text-red-700">{error}</span>}
    </span>
  );
}
