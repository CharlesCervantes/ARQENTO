"use client";

import { useActionState } from "react";
import { marcarContratoSoloPrivadoAction, type FormState } from "@/app/(proyecto)/control-de-obra/[id]/actions";

// «Solo privado» de un contrato (diciembre 2026): etiqueta para quien tiene
// permiso privado y, si además puede marcarlo, el botón para cambiarlo.
export function ContratoSoloPrivado({
  proyectoId,
  contratoId,
  soloPrivado,
  puedeMarcar,
}: {
  proyectoId: string;
  contratoId: string;
  soloPrivado: boolean;
  puedeMarcar: boolean;
}) {
  const [estado, accion, enviando] = useActionState<FormState, FormData>(
    marcarContratoSoloPrivadoAction.bind(null, proyectoId, contratoId, !soloPrivado),
    undefined
  );
  if (!soloPrivado && !puedeMarcar) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {soloPrivado && (
        <span className="rounded-full bg-orange-50 px-2 py-0.5 text-[11px] font-medium text-orange-800">Solo privado</span>
      )}
      {puedeMarcar && (
        <form action={accion}>
          <button
            type="submit"
            disabled={enviando}
            className="text-xs font-medium text-[var(--muted)] underline underline-offset-2 hover:text-[var(--foreground)] disabled:opacity-60"
          >
            {enviando ? "Guardando…" : soloPrivado ? "Quitar «solo privado»" : "Marcar como solo privado"}
          </button>
        </form>
      )}
      {estado?.error && <p className="w-full text-xs text-red-700">{estado.error}</p>}
    </div>
  );
}
