"use client";

import { useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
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
  nombre,
  contratista = null,
  avanceSemana = null,
  puedeResolver,
  esCreador,
  conAvancePendiente = false,
}: {
  proyectoId: string;
  tipo: "CONCEPTO" | "PARTIDA";
  id: string;
  // Para la ventana de confirmación del rechazo.
  nombre: string;
  contratista?: string | null;
  avanceSemana?: string | null;
  puedeResolver: boolean;
  esCreador: boolean;
  // Con avance por aprobar, el concepto se aprueba desde su avance (juntos).
  conAvancePendiente?: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [rechazando, setRechazando] = useState(false);
  const que = tipo === "CONCEPTO" ? "concepto" : "partida";

  function resolver(decision: "APROBAR" | "RETIRAR") {
    if (decision === "RETIRAR" && !window.confirm(`¿Retirar esta ${que === "concepto" ? "propuesta de concepto" : "partida"}? Su avance capturado se rechaza.`)) return;
    startTransition(async () => {
      const r = await resolverNuevoAction(proyectoId, tipo, id, decision);
      setError(r.error ?? null);
    });
  }

  if (!puedeResolver && !esCreador) return null;
  return (
    <span className="mt-1 flex flex-wrap items-center gap-3 text-[11px] font-medium" onClick={(e) => e.stopPropagation()}>
      {puedeResolver && !conAvancePendiente && (
        <button type="button" disabled={pending} onClick={() => resolver("APROBAR")} className="text-emerald-700 hover:underline disabled:opacity-50">
          Aprobar {que}
        </button>
      )}
      {puedeResolver && (
        <button
          type="button"
          disabled={pending}
          onClick={(e) => {
            // La partida vive en un <summary>: sin esto el clic la abre o cierra.
            e.preventDefault();
            setRechazando(true);
          }}
          className="text-red-700 hover:underline disabled:opacity-50"
        >
          Rechazar {que}…
        </button>
      )}
      {!puedeResolver && esCreador && (
        <button type="button" disabled={pending} onClick={() => resolver("RETIRAR")} className="text-red-700 hover:underline disabled:opacity-50">
          Retirar
        </button>
      )}
      {error && <span className="w-full text-red-700">{error}</span>}
      {rechazando && (
        <ModalRechazar
          proyectoId={proyectoId}
          tipo={tipo}
          id={id}
          nombre={nombre}
          contratista={contratista}
          avanceSemana={avanceSemana}
          onClose={() => setRechazando(false)}
        />
      )}
    </span>
  );
}

// Ventana de confirmación del rechazo (diciembre 2026): dice qué se quita
// (concepto, su contratista propuesto y su avance) y pide el motivo, que queda
// en la bitácora. En un portal: fuera del formulario de captura y del <summary>.
function ModalRechazar({
  proyectoId,
  tipo,
  id,
  nombre,
  contratista,
  avanceSemana,
  onClose,
}: {
  proyectoId: string;
  tipo: "CONCEPTO" | "PARTIDA";
  id: string;
  nombre: string;
  contratista: string | null;
  avanceSemana: string | null;
  onClose: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [motivo, setMotivo] = useState("");
  const esConcepto = tipo === "CONCEPTO";
  const motivoValido = motivo.trim().length >= 3;

  function rechazar() {
    startTransition(async () => {
      const r = await resolverNuevoAction(proyectoId, tipo, id, "RECHAZAR", motivo);
      if (r.error) setError(r.error);
      else onClose();
    });
  }

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={esConcepto ? "Rechazar concepto" : "Rechazar partida"}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 text-left font-normal"
      onClick={(e) => {
        if (e.target === e.currentTarget && !pending) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !pending) onClose();
      }}
    >
      <Card className="enter w-full max-w-lg p-6">
        <h2 className="text-lg font-semibold text-[var(--foreground)]">{esConcepto ? "¿Rechazar este concepto?" : "¿Rechazar esta partida?"}</h2>
        <p className="mt-2 text-sm font-medium whitespace-pre-line text-[var(--foreground)]">{nombre}</p>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-[var(--muted)]">
          {esConcepto ? (
            <>
              <li>El concepto se quita del contrato.</li>
              {contratista && <li>Se quita la asignación a {contratista}.</li>}
              {avanceSemana && <li>Su avance capturado ({avanceSemana}) queda rechazado.</li>}
            </>
          ) : (
            <li>Se rechazan también sus conceptos por aprobar, con su contratista y su avance.</li>
          )}
          <li>Queda en la bitácora con el motivo; no se borra la historia.</li>
        </ul>
        <label className="mt-4 mb-1 block text-sm font-medium text-[var(--foreground)]" htmlFor={`motivo-rechazo-${id}`}>
          Motivo del rechazo
        </label>
        <textarea
          id={`motivo-rechazo-${id}`}
          autoFocus
          rows={2}
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-sm text-[var(--foreground)] focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand)]/15 focus:outline-none"
        />
        {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
        <div className="mt-4 flex items-center justify-end gap-3">
          <button type="button" disabled={pending} onClick={onClose} className="text-sm text-[var(--muted)] hover:text-[var(--foreground)] disabled:opacity-50">
            Cancelar
          </button>
          <Button type="button" disabled={pending || !motivoValido} onClick={rechazar} className="bg-red-700! text-white hover:bg-red-800!">
            {pending ? "Rechazando…" : esConcepto ? "Sí, rechazar concepto" : "Sí, rechazar partida"}
          </Button>
        </div>
      </Card>
    </div>,
    document.body
  );
}
