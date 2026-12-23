"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { formatMoney } from "@/lib/dinero";
import type { ConceptoContratadoFila, FuenteConceptos } from "@/lib/server/reporte-general/queries";

// «Ver concepto» del Reporte General (diciembre 2026): de qué conceptos sale
// el pago de la fila. Con corte (o un saldo que viene de un corte), solo las
// líneas de ese corte; sin corte, el contrato del contratista en la obra.
// Se abre en una ventana: dentro de la tabla, un desplegable quedaba
// recortado y obligaba a hacer scroll en un cuadro pequeño.
export function VerConcepto({
  nombre,
  conceptos,
  fuente,
  conceptoLegado,
}: {
  nombre: string;
  conceptos: ConceptoContratadoFila[];
  fuente: FuenteConceptos;
  conceptoLegado: string | null;
}) {
  const [abierto, setAbierto] = useState(false);
  if (conceptos.length === 0 && !conceptoLegado) {
    return <span className="text-[var(--muted)]">—</span>;
  }
  const resumen =
    fuente.tipo === "CORTE"
      ? conceptos.length === 1
        ? conceptos[0].descripcion
        : `${conceptos.length} conceptos`
      : "Ver concepto";
  return (
    <>
      <button
        type="button"
        onClick={() => setAbierto(true)}
        title={fuente.tipo === "CORTE" ? `Corte de la ${fuente.semana}` : undefined}
        className="max-w-56 cursor-pointer truncate text-left underline decoration-dotted underline-offset-4"
      >
        {resumen}
      </button>
      {abierto && (
        <Ventana nombre={nombre} conceptos={conceptos} fuente={fuente} conceptoLegado={conceptoLegado} onClose={() => setAbierto(false)} />
      )}
    </>
  );
}

function Ventana({
  nombre,
  conceptos,
  fuente,
  conceptoLegado,
  onClose,
}: {
  nombre: string;
  conceptos: ConceptoContratadoFila[];
  fuente: FuenteConceptos;
  conceptoLegado: string | null;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const total = conceptos.reduce((s, c) => s + Math.round(c.importe * 100), 0) / 100;
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      aria-label={`Conceptos · ${nombre}`}
      className="m-auto w-full max-w-xl rounded-2xl bg-[var(--surface)] p-0 text-[var(--foreground)] shadow-xl backdrop:bg-black/40"
    >
      <div className="flex max-h-[80vh] flex-col">
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border)] px-5 py-4">
          <div>
            <h2 className="text-base font-semibold">{nombre}</h2>
            <p className="mt-0.5 text-sm text-[var(--muted)]">
              {fuente.tipo === "CORTE"
                ? `Conceptos del corte de la ${fuente.semana}`
                : "Este pago no viene de un corte: conceptos de su contrato en la obra"}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="rounded-full p-2 hover:bg-black/5">
            <X size={18} aria-hidden />
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-3 text-sm">
          {conceptos.length === 0 ? (
            <p className="whitespace-normal">{conceptoLegado}</p>
          ) : (
            <ul className="divide-y divide-[var(--border)]">
              {conceptos.map((c, i) => (
                <li key={i} className="py-2.5">
                  <p className="whitespace-normal">{c.descripcion}</p>
                  <p className="mt-0.5 flex justify-between gap-4 tabular-nums text-[var(--muted)]">
                    <span>
                      {c.cantidad.toLocaleString("es-MX", { maximumFractionDigits: 3 })} {c.unidad}
                    </span>
                    <span className="text-[var(--foreground)]">{formatMoney(c.importe)}</span>
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
        {fuente.tipo === "CORTE" && conceptos.length > 1 && (
          <div className="flex justify-between border-t border-[var(--border)] px-5 py-3 text-sm font-semibold tabular-nums">
            <span>Total del corte</span>
            <span>{formatMoney(total)}</span>
          </div>
        )}
      </div>
    </dialog>
  );
}
