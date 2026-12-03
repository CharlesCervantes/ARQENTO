"use client";

import { useState } from "react";
import {
  porcentajeDisponible,
  totalAsignado,
  validarParticipantes,
} from "@/lib/reporte-general/administracion-interna";

export type AdministracionInternaFormulario = {
  beneficiarios: { id: string; nombre: string; activo: boolean }[];
  semanas: { valor: string; etiqueta: string }[];
  semanaActual: string;
  vigente: { semanaDesde: string; participantes: { beneficiarioId: string; porcentaje: string }[] } | null;
  historial: {
    id: string;
    etiquetaSemana: string;
    participantes: { nombre: string; porcentaje: number }[];
    registradoPor: string;
  }[];
};

type Renglon = { clave: number; beneficiarioId: string; porcentaje: string };

const CAMPO =
  "w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-sm text-[var(--foreground)] focus:outline-none focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand)]/15";

const formatoPorcentaje = (n: number) => `${n.toLocaleString("es-MX", { maximumFractionDigits: 4 })} %`;

// Sección del formulario de proyecto. Se envía como un solo campo JSON
// (administracionInterna); el servidor vuelve a validar todo.
export function AdministracionInternaCampos({ datos }: { datos: AdministracionInternaFormulario }) {
  const [semanaDesde, setSemanaDesde] = useState(datos.semanaActual);
  const [renglones, setRenglones] = useState<Renglon[]>(
    (datos.vigente?.participantes ?? []).map((p, i) => ({ clave: i, ...p }))
  );
  const [siguiente, setSiguiente] = useState(renglones.length);

  const participantes = renglones.map((r) => ({ beneficiarioId: r.beneficiarioId, porcentaje: Number(r.porcentaje) }));
  const completos = renglones.every((r) => r.beneficiarioId && r.porcentaje.trim() !== "");
  const error = completos ? validarParticipantes(participantes) : null;
  const asignado = totalAsignado(participantes.filter((p) => Number.isFinite(p.porcentaje)));
  const disponible = porcentajeDisponible(participantes.filter((p) => Number.isFinite(p.porcentaje)));

  const actualizar = (clave: number, cambio: Partial<Renglon>) =>
    setRenglones((rs) => rs.map((r) => (r.clave === clave ? { ...r, ...cambio } : r)));

  return (
    <div>
      <input
        type="hidden"
        name="administracionInterna"
        value={JSON.stringify({ semanaDesde, participantes: renglones.map((r) => ({ beneficiarioId: r.beneficiarioId, porcentaje: r.porcentaje.trim() })) })}
      />
      <p className="mb-3 text-sm text-[var(--muted)]">
        Cada porcentaje se aplica sobre el importe de administración de la estimación General de la
        semana y genera un pago pendiente en Reporte General. Es independiente del porcentaje de
        administración del contrato. Lo que no se asigna no genera ningún pago.
      </p>

      <div className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
        <div>
          <label className="mb-1.5 block text-sm font-medium text-[var(--foreground)]">Entra en vigor desde</label>
          <select value={semanaDesde} onChange={(e) => setSemanaDesde(e.target.value)} className={CAMPO}>
            {datos.semanas.map((s) => (
              <option key={s.valor} value={s.valor}>
                {s.etiqueta}
              </option>
            ))}
          </select>
          <p className="mt-1.5 text-xs text-[var(--muted)]">
            Las semanas anteriores conservan la configuración que ya tenían.
          </p>
        </div>
      </div>

      <div className="mt-4 space-y-2">
        {renglones.length === 0 && (
          <p className="rounded-lg border border-dashed border-[var(--border)] px-3.5 py-2.5 text-sm text-[var(--muted)]">
            Sin participantes. La obra no reparte administración interna.
          </p>
        )}
        {renglones.map((r) => (
          <div key={r.clave} className="flex items-center gap-2">
            <select
              aria-label="Persona"
              value={r.beneficiarioId}
              onChange={(e) => actualizar(r.clave, { beneficiarioId: e.target.value })}
              className={`${CAMPO} flex-1`}
            >
              <option value="">Selecciona una persona…</option>
              {datos.beneficiarios
                .filter((b) => b.activo || b.id === r.beneficiarioId)
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.nombre}
                    {b.activo ? "" : " (inactivo)"}
                  </option>
                ))}
            </select>
            <div className="relative w-32 shrink-0">
              <input
                aria-label="Porcentaje"
                inputMode="decimal"
                value={r.porcentaje}
                onChange={(e) => actualizar(r.clave, { porcentaje: e.target.value })}
                placeholder="0.00"
                className={`${CAMPO} pr-8 text-right tabular-nums`}
              />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-[var(--muted)]">%</span>
            </div>
            <button
              type="button"
              onClick={() => setRenglones((rs) => rs.filter((x) => x.clave !== r.clave))}
              className="shrink-0 rounded-lg px-2 py-2 text-xs text-[var(--muted)] transition-colors duration-150 ease-out hover:bg-black/[0.04] hover:text-red-700"
            >
              Retirar
            </button>
          </div>
        ))}
      </div>

      {/* Un porcentaje menor a 1 % casi siempre es una fracción mal capturada
          (0.285 en lugar de 28.5; caso real, diciembre 2026). Solo avisa. */}
      {participantes.some((p) => Number.isFinite(p.porcentaje) && p.porcentaje > 0 && p.porcentaje < 1) && (
        <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900">
          Hay un porcentaje menor a 1 %:{" "}
          {participantes
            .filter((p) => p.porcentaje > 0 && p.porcentaje < 1)
            .map((p) => `${formatoPorcentaje(p.porcentaje)} (¿quisiste decir ${formatoPorcentaje(p.porcentaje * 100)}?)`)
            .join(", ")}
          . Escribe el porcentaje, no la fracción: 28.5 para 28.5 %.
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => {
            setRenglones((rs) => [...rs, { clave: siguiente, beneficiarioId: "", porcentaje: "" }]);
            setSiguiente((n) => n + 1);
          }}
          className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm font-medium text-[var(--foreground)] transition-colors duration-150 ease-out hover:bg-black/[0.03]"
        >
          Agregar persona
        </button>
        <p className="text-sm tabular-nums text-[var(--muted)]">
          Asignado <span className="font-medium text-[var(--foreground)]">{formatoPorcentaje(asignado)}</span> · Disponible{" "}
          <span className={disponible < 0 ? "font-medium text-red-700" : "font-medium text-[var(--foreground)]"}>
            {formatoPorcentaje(disponible)}
          </span>
        </p>
      </div>
      {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
      {datos.beneficiarios.length === 0 && (
        <p className="mt-2 text-xs text-[var(--muted)]">
          No hay beneficiarios activos de Administración. Agrégalos en Catálogos → Personal.
        </p>
      )}

      {datos.historial.length > 0 && (
        <details className="mt-4">
          <summary className="cursor-pointer text-xs font-medium text-[var(--muted)] hover:text-[var(--foreground)]">
            Historial de configuración ({datos.historial.length})
          </summary>
          <ul className="mt-2 space-y-1.5 text-xs text-[var(--muted)]">
            {datos.historial.map((v) => (
              <li key={v.id}>
                <span className="font-medium text-[var(--foreground)]">Desde {v.etiquetaSemana}:</span>{" "}
                {v.participantes.length === 0
                  ? "sin participantes"
                  : v.participantes.map((p) => `${p.nombre} ${formatoPorcentaje(p.porcentaje)}`).join(", ")}{" "}
                · {v.registradoPor}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
