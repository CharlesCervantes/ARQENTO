"use client";

import { useState, useTransition } from "react";
import { resolverNuevoAction } from "@/app/(proyecto)/control-de-obra/[id]/actions";

// Partidas y conceptos nuevos del Supervisor (diciembre 2026). Sin <form>:
// viven dentro del formulario de captura de la partida.

export function EtiquetaPorAprobar({ quien }: { quien: string | null }) {
  return (
    <span className="ml-2 inline-block rounded-full bg-amber-100 px-2 py-0.5 align-middle text-[11px] font-semibold whitespace-nowrap text-amber-900 ring-1 ring-amber-300">
      Por aprobar{quien ? ` · ${quien}` : ""}
    </span>
  );
}

// Para Admin/Director: concepto creado esta semana. A la siguiente ya no sale.
export function EtiquetaNuevo() {
  return (
    <span className="ml-2 inline-block rounded-full bg-sky-100 px-2 py-0.5 align-middle text-[11px] font-semibold whitespace-nowrap text-sky-800 ring-1 ring-sky-300">
      Nuevo
    </span>
  );
}

export function AccionesNuevo({
  proyectoId,
  tipo,
  id,
  puedeResolver,
  esCreador,
  conAvancePendiente = false,
}: {
  proyectoId: string;
  tipo: "CONCEPTO" | "PARTIDA";
  id: string;
  puedeResolver: boolean;
  esCreador: boolean;
  // Con avance por aprobar, el concepto se aprueba desde su avance (juntos).
  conAvancePendiente?: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [rechazando, setRechazando] = useState(false);
  const [motivo, setMotivo] = useState("");
  const que = tipo === "CONCEPTO" ? "concepto" : "partida";

  function resolver(decision: "APROBAR" | "RECHAZAR" | "RETIRAR") {
    if (decision === "RETIRAR" && !window.confirm(`¿Retirar esta ${que === "concepto" ? "propuesta de concepto" : "partida"}? Su avance capturado se rechaza.`)) return;
    startTransition(async () => {
      const r = await resolverNuevoAction(proyectoId, tipo, id, decision, decision === "RECHAZAR" ? motivo : undefined);
      if (r.error) setError(r.error);
      else {
        setError(null);
        setRechazando(false);
      }
    });
  }

  if (!puedeResolver && !esCreador) return null;
  if (rechazando) {
    return (
      <span className="mt-1 flex flex-wrap items-center gap-2 text-[11px]" onClick={(e) => e.stopPropagation()}>
        <input
          autoFocus
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          placeholder="Motivo del rechazo"
          className="w-48 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs"
        />
        <button type="button" disabled={pending || motivo.trim().length < 3} onClick={() => resolver("RECHAZAR")} className="font-medium text-red-700 hover:underline disabled:opacity-50">
          {pending ? "…" : `Rechazar ${que}`}
        </button>
        <button type="button" onClick={() => setRechazando(false)} className="text-[var(--muted)] hover:underline">
          Cancelar
        </button>
        {error && <span className="w-full text-red-700">{error}</span>}
      </span>
    );
  }
  return (
    <span className="mt-1 flex flex-wrap items-center gap-3 text-[11px] font-medium" onClick={(e) => e.stopPropagation()}>
      {puedeResolver && !conAvancePendiente && (
        <button type="button" disabled={pending} onClick={() => resolver("APROBAR")} className="text-emerald-700 hover:underline disabled:opacity-50">
          Aprobar {que}
        </button>
      )}
      {puedeResolver && (
        <button type="button" disabled={pending} onClick={() => setRechazando(true)} className="text-red-700 hover:underline disabled:opacity-50">
          Rechazar {que}…
        </button>
      )}
      {!puedeResolver && esCreador && (
        <button type="button" disabled={pending} onClick={() => resolver("RETIRAR")} className="text-red-700 hover:underline disabled:opacity-50">
          Retirar
        </button>
      )}
      {error && <span className="w-full text-red-700">{error}</span>}
    </span>
  );
}
