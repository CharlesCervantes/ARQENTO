"use client";

import { cn } from "@/lib/cn";

// «¿Para quién es?» al agregar una partida o un concepto con la Vista privada
// prendida (diciembre 2026). Obligatoria: no hay opción marcada de inicio y
// el servidor rechaza el formulario sin respuesta.
export function PreguntaDestino({
  que,
  destino,
  onCambiar,
}: {
  que: "partida" | "concepto";
  destino: "general" | "privado" | null;
  onCambiar: (d: "general" | "privado") => void;
}) {
  const opciones = [
    { valor: "general" as const, titulo: "Contrato general", detalle: "Lo ve todo el equipo, incluido el Supervisor." },
    { valor: "privado" as const, titulo: "Solo privado", detalle: "Solo con la Vista privada; nunca en el general ni en Cliente." },
  ];
  return (
    <fieldset>
      <input type="hidden" name="preguntaDestino" value="1" />
      <legend className="mb-1.5 text-sm font-medium text-[var(--foreground)]">¿Para quién es {que === "partida" ? "esta partida" : "este concepto"}?</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {opciones.map((o) => (
          <label
            key={o.valor}
            className={cn(
              "flex cursor-pointer gap-2.5 rounded-lg border px-3 py-2.5 text-sm transition-colors duration-150",
              destino === o.valor
                ? o.valor === "privado"
                  ? "border-amber-400 bg-amber-50"
                  : "border-[var(--brand)] bg-[var(--brand)]/[0.04]"
                : "border-[var(--border)] hover:bg-black/[0.02]"
            )}
          >
            <input type="radio" name="destino" value={o.valor} required checked={destino === o.valor} onChange={() => onCambiar(o.valor)} className="mt-0.5" />
            <span>
              <span className="block font-medium text-[var(--foreground)]">{o.titulo}</span>
              <span className="block text-xs text-[var(--muted)]">{o.detalle}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
