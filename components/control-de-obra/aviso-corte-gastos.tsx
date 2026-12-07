"use client";

import { useState, useSyncExternalStore } from "react";
import { CheckCircle2, Clock, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { asignacionPorCorte, describirCorte, describirSemana, semanaFueraDeCorte, type CorteGastos } from "@/lib/control-de-obra/corte-gastos";

function suscribirReloj(avisar: () => void) {
  const id = setInterval(avisar, 15_000);
  return () => clearInterval(id);
}
const minutoActual = () => Math.floor(Date.now() / 60_000);
const sinReloj = () => null;

// Confirmación al terminar de registrar: la semana que asignó el servidor.
export function ConfirmacionGastoGuardado({ mensaje, onCerrar }: { mensaje: string; onCerrar: () => void }) {
  return (
    <div role="status" className="flex items-start gap-2 rounded-lg border border-[var(--success)]/30 bg-[var(--success)]/10 px-3 py-2 text-sm text-[var(--foreground)]">
      <CheckCircle2 size={16} aria-hidden className="mt-0.5 shrink-0 text-[var(--success)]" />
      <span className="flex-1">{mensaje}</span>
      <button type="button" onClick={onCerrar} aria-label="Cerrar aviso" className="text-[var(--muted)] hover:text-[var(--foreground)]">
        <X size={16} aria-hidden />
      </button>
    </div>
  );
}

// Horario vigente del corte semanal de gastos junto al registro (noviembre
// 2026). Calcula en el navegador con la misma lógica pura que aplica el
// servidor y se actualiza cada minuto, para que el aviso siga siendo cierto
// si la pantalla queda abierta y pasa el corte. Quien decide es el servidor.
// - compacto: una línea junto al botón de registrar.
// - detalle: dentro del formulario, antes de guardar.
export function AvisoCorteGastos({
  corte,
  semanaDestino,
  variante,
  puedeFueraDeCorte = false,
}: {
  corte: CorteGastos | null;
  // Administrador/Director: casilla para registrar fuera de corte.
  puedeFueraDeCorte?: boolean;
  // Semana en la que el formulario pide registrar (Proyecto → Gastos: la que
  // se está viendo). Sin ella, la semana actual (módulo Gastos).
  semanaDestino?: { numero: number; anio: number };
  variante: "compacto" | "detalle";
}) {
  // Reloj por minuto; en el servidor (y al hidratar) es null, así el texto
  // dependiente de la hora solo se pinta en el navegador.
  const minuto = useSyncExternalStore(suscribirReloj, minutoActual, sinReloj);
  const [fuera, setFuera] = useState(false);
  const ahora = minuto === null ? null : new Date(minuto * 60_000);

  if (!corte) {
    return variante === "compacto" ? (
      <p className="flex items-center gap-1.5 text-xs text-[var(--muted)]">
        <Clock size={13} aria-hidden /> Corte de gastos: sin configurar
      </p>
    ) : null;
  }

  const horario = `${describirCorte(corte)} (${corte.zona})`;
  if (variante === "compacto") {
    return (
      <p className="flex items-center gap-1.5 text-xs text-[var(--muted)]">
        <Clock size={13} aria-hidden /> Corte de gastos: {horario}
      </p>
    );
  }
  if (!ahora) return null;

  const a = asignacionPorCorte(ahora, corte);
  const orden = (s: { anio: number; numero: number }) => s.anio * 100 + s.numero;
  const destino = semanaDestino ?? a.semanaActual;
  const pasada = orden(destino) < orden(a.semanaActual);
  const seMueve = orden(destino) === orden(a.semanaActual) && a.despuesDelCorte;

  let texto: string;
  if (pasada) {
    texto = `Esta semana ya pasó su corte de gastos (${horario}) y no admite gastos nuevos. Regístralo en la ${describirSemana(a.semanaAsignable)} o una posterior.`;
  } else if (seMueve) {
    texto = `Ya pasó el corte de esta semana (${horario}): este gasto quedará pendiente de aprobación en la ${describirSemana(a.semanaAsignable)}.`;
  } else {
    texto = `Corte de gastos: ${horario}. Si lo guardas antes del corte, entra en la semana actual; se toma la hora de registro, no la fecha del comprobante.`;
  }
  // Excepción de Administrador/Director: solo si la semana de excepción es la
  // que pide el formulario (o, en el módulo Gastos, siempre: ahí se elige con
  // la casilla). Desmarcada por default: sin marcarla manda la regla normal.
  const excepcion = semanaFueraDeCorte(ahora, corte);
  const casilla =
    puedeFueraDeCorte && (!semanaDestino || orden(semanaDestino) === orden(excepcion)) && (semanaDestino ? pasada || seMueve : true);
  const esActual = orden(excepcion) === orden(a.semanaActual);
  if (casilla && fuera) {
    texto = `Se registrará en la ${describirSemana(excepcion)} fuera de corte. Queda en bitácora.`;
  }
  const alerta = pasada || seMueve;
  const aviso = (
    <p
      role={alerta ? "status" : undefined}
      className={cn(
        "flex items-start gap-2 rounded-lg px-3 py-2 text-xs",
        alerta ? "bg-[var(--warning)]/10 text-[var(--foreground)]" : "bg-black/[0.03] text-[var(--muted)]"
      )}
    >
      <Clock size={14} aria-hidden className={cn("mt-0.5 shrink-0", alerta && "text-[var(--warning)]")} />
      <span>{texto}</span>
    </p>
  );
  if (!casilla) return aviso;
  return (
    <div className="flex flex-col gap-2">
      {aviso}
      <label className="flex items-start gap-2 rounded-lg border border-[var(--border)] px-3 py-2 text-sm text-[var(--foreground)]">
        <input type="checkbox" name="fueraDeCorte" checked={fuera} onChange={(e) => setFuera(e.target.checked)} className="mt-0.5" />
        <span>
          {esActual
            ? `Registrar en la semana actual (${describirSemana(excepcion)}) aunque ya pasó el corte`
            : `Registrar en la semana pasada (${describirSemana(excepcion)}); se permite hasta el corte de esta semana`}
          <span className="block text-xs text-[var(--muted)]">Solo Administrador y Director.</span>
        </span>
      </label>
    </div>
  );
}
