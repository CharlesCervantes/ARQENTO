"use client";

import { useState, useTransition } from "react";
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

// P.U. privado editable ahí mismo en la celda (diciembre 2026): se teclea,
// el color cambia mientras se escribe y se guarda solo con Enter o al salir
// del campo, sin botón. Escape regresa al valor guardado. Vacío o igual al
// del contratista = heredarlo.
//
// Sin <form> ni `name`: la celda vive dentro del formulario de captura de la
// partida; Enter no debe enviar ese formulario ni el valor viajar en él.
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
  const actual = puPrivado ?? puContratista;
  const [texto, setTexto] = useState(actual !== null ? String(actual) : "");
  const [enfocado, setEnfocado] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  // Si el valor guardado cambia desde el servidor, el campo lo sigue (salvo
  // mientras se está escribiendo).
  const [actualPrevio, setActualPrevio] = useState(actual);
  if (actual !== actualPrevio) {
    setActualPrevio(actual);
    if (!enfocado) setTexto(actual !== null ? String(actual) : "");
  }

  if (!editable) {
    return <span className={colorPU(actual, puContratista)}>{actual !== null ? formatMoney(actual) : "—"}</span>;
  }

  const nuevo = texto.trim() === "" ? null : Number(texto);
  const valido = nuevo === null || (!Number.isNaN(nuevo) && nuevo >= 0);

  function guardar() {
    setEnfocado(false);
    if (!valido) {
      setError("P.U. no válido.");
      return;
    }
    // Vacío o igual al del contratista = heredarlo.
    const heredar = nuevo === null || nuevo === puContratista;
    if ((heredar ? null : nuevo) === puPrivado) {
      setError(null);
      if (nuevo === null) setTexto(actual !== null ? String(actual) : "");
      return; // sin cambios
    }
    const datos = new FormData();
    datos.set("precioUnitarioContratistaPrivado", heredar ? "" : String(nuevo));
    startTransition(async () => {
      const r = await editarPUPrivadoAction(conceptoId, proyectoId, undefined, datos);
      setError(r?.error ?? null);
    });
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <input
        type="text"
        inputMode="decimal"
        aria-label="P.U. privado"
        title="P.U. privado: Enter o clic afuera para guardar; vacío = igual al del contratista"
        value={enfocado ? texto : nuevo !== null && valido ? formatMoney(nuevo) : texto}
        onFocus={(e) => {
          const campo = e.currentTarget;
          setEnfocado(true);
          requestAnimationFrame(() => campo.select());
        }}
        onChange={(e) => setTexto(e.target.value.replace(/[^0-9.]/g, ""))}
        onBlur={guardar}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            e.currentTarget.blur();
          } else if (e.key === "Escape") {
            e.preventDefault();
            const campo = e.currentTarget;
            setTexto(actual !== null ? String(actual) : "");
            setError(null);
            requestAnimationFrame(() => campo.blur());
          }
        }}
        disabled={pending}
        placeholder={puContratista !== null ? formatMoney(puContratista) : "$0.00"}
        className={cn(
          "w-28 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-right text-sm tabular-nums transition-colors duration-150 ease-out focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand)]/15 focus:outline-none",
          pending && "opacity-60",
          valido ? colorPU(nuevo ?? puContratista, puContratista) : "border-red-300 text-red-700"
        )}
      />
      {error && <p className="text-xs text-red-700">{error}</p>}
    </div>
  );
}
