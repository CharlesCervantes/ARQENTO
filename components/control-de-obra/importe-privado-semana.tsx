"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatMoney } from "@/lib/dinero";
import { guardarEstimadoPrivadoAction } from "@/app/(proyecto)/control-de-obra/[id]/actions";

// Importe privado de la semana en Avance de obra Priv. (diciembre 2026):
// cantidad × P.U. privado, o un «importe fijo» (cobrar un monto exacto,
// poco usado). Sin <form>: vive dentro del formulario de captura de la
// partida. El importe fijo pide motivo, como el estimado privado de siempre.
export function ImportePrivadoSemana({
  proyectoId,
  semanaId,
  conceptoId,
  cantidad,
  importe,
  esFijo,
  editable,
  editando,
  onEditar,
}: {
  proyectoId: string;
  semanaId: string;
  conceptoId: string;
  cantidad: string;
  importe: number | null;
  esFijo: boolean;
  editable: boolean;
  editando: boolean;
  onEditar: (v: boolean) => void;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [texto, setTexto] = useState(esFijo && importe !== null ? String(importe) : "");
  const [motivo, setMotivo] = useState("");

  function guardar(importeBase: string) {
    const datos = new FormData();
    datos.set("conceptoId", conceptoId);
    datos.set("cantidad", cantidad === "" ? "0" : cantidad);
    datos.set("importeBase", importeBase);
    datos.set("motivo", motivo || (importeBase === "" ? "Sin importe fijo (Avance de obra Priv.)" : ""));
    startTransition(async () => {
      const r = await guardarEstimadoPrivadoAction(proyectoId, semanaId, undefined, datos);
      if (r?.error) setError(r.error);
      else {
        setError(null);
        onEditar(false);
      }
    });
  }

  if (editando) {
    return (
      <div className="flex w-56 flex-col items-end gap-1.5">
        <Input type="number" step="0.01" min="0" autoFocus placeholder="Importe fijo" value={texto} onChange={(e) => setTexto(e.target.value)} className="text-right tabular-nums" />
        <Input placeholder="Motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
        <div className="flex items-center gap-2">
          {esFijo && (
            <button type="button" disabled={pending} onClick={() => guardar("")} className="text-xs text-red-700 hover:underline">
              Quitar
            </button>
          )}
          <button type="button" onClick={() => onEditar(false)} className="text-xs text-[var(--muted)] hover:text-[var(--foreground)]">
            Cancelar
          </button>
          <Button type="button" disabled={pending || texto === ""} onClick={() => guardar(texto)}>
            {pending ? "…" : "Guardar"}
          </Button>
        </div>
        {error && <p className="text-xs text-red-700">{error}</p>}
      </div>
    );
  }
  return (
    <div className="text-right">
      <span className="block text-sm tabular-nums text-[var(--foreground)]">{importe !== null ? formatMoney(importe) : "—"}</span>
      {esFijo && <span className="block text-[11px] font-medium text-amber-800">Importe fijo</span>}
      {/* El enlace solo donde hay algo que cobrar (o ya hay importe fijo). */}
      {editable && (esFijo || Number(cantidad || 0) > 0) && (
        <button type="button" onClick={() => onEditar(true)} className="text-[11px] text-[var(--muted)] hover:text-[var(--foreground)] hover:underline">
          {esFijo ? "Cambiar importe fijo" : "Importe fijo…"}
        </button>
      )}
    </div>
  );
}
