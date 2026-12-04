"use client";

import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeftRight, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/dinero";
import type { FilaMovimientoPrestamo, OpcionParte, PanelPrestamos } from "@/lib/server/prestamos";
import {
  cancelarMovimientoPrestamoAction,
  crearParteAction,
  registrarLiquidacionAction,
  registrarPrestamoAction,
  type EstadoFormPrestamo,
} from "@/app/(app)/prestamos/actions";
import { ANILLO_FOCO, PANEL } from "@/components/dashboard/inicio/comun";
import { fuenteInicio } from "@/components/dashboard/inicio/fuente";
import { BOTON_BORDE, BOTON_OSCURO, BOTON_PILDORA, CAMPO, ETIQUETA, Mensaje } from "@/components/personal-obra/comun";

// Préstamos entre obras (diciembre 2026): quién le debe a quién, captura
// manual, liquidación, movimientos y otras partes.

const dinero = (n: number) => formatMoney(Math.abs(n) < 0.005 ? 0 : Math.abs(n));
const fechaCorta = (iso: string) => {
  const [a, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, d)).toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
};
const TIPO_PARTE: Record<string, string> = { OBRA: "", PERSONA: "persona", CLIENTE: "cliente", OBRA_EXTERNA: "obra fuera de ARQENTO" };
const ORIGEN: Record<string, string> = { MANUAL: "Manual", REPORTE_GENERAL: "Reporte General", SALDO_INICIAL: "Saldo inicial" };
const TH = "px-3 py-2.5 text-left text-[11px] font-bold tracking-[0.04em] text-[var(--i-tinta-2)] uppercase";
const TD = "px-3 py-2.5 text-sm";
const NUM = "text-right tabular-nums whitespace-nowrap";
const BOTON_CHICO =
  "inline-flex min-h-9 items-center rounded-full border border-[var(--i-linea)] bg-[var(--i-tarjeta)] px-3 text-[13px] font-bold hover:bg-[var(--i-suave)] disabled:opacity-60";

type Modal = { tipo: "prestamo" } | { tipo: "liquidar"; paga?: string; recibe?: string; saldo?: number } | null;

export function PanelPrestamosView({ panel, hoy }: { panel: PanelPrestamos; hoy: string }) {
  const [modal, setModal] = useState<Modal>(null);
  const [filtro, setFiltro] = useState("");
  const movimientos = useMemo(
    () => (filtro ? panel.movimientos.filter((m) => m.acreedorId === filtro || m.deudorId === filtro) : panel.movimientos),
    [filtro, panel.movimientos]
  );
  const partesEnMovimientos = useMemo(() => {
    const m = new Map<string, string>();
    for (const x of panel.movimientos) {
      m.set(x.acreedorId, x.acreedor);
      m.set(x.deudorId, x.deudor);
    }
    return [...m].sort((a, b) => a[1].localeCompare(b[1]));
  }, [panel.movimientos]);

  return (
    <div className={cn("inicio font-medium", fuenteInicio.variable)}>
      <div className="flex flex-col gap-5">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[13px] text-[var(--i-tinta-2)]">Dirección · Director y Administrador</p>
            <h1 className="mt-1 text-[30px] leading-9 font-extrabold tracking-[-0.02em] max-sm:text-[26px]">Préstamos entre obras</h1>
            <p className="mt-1.5 text-sm text-[var(--i-tinta-2)]">
              Dinero de una obra o persona que se usó para pagar algo de otra. Saldo al día, sin hojas por periodo.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setModal({ tipo: "liquidar" })} className={cn(BOTON_PILDORA, BOTON_BORDE, ANILLO_FOCO)}>
              Liquidar saldo
            </button>
            <button type="button" onClick={() => setModal({ tipo: "prestamo" })} className={cn(BOTON_PILDORA, BOTON_OSCURO, ANILLO_FOCO)}>
              Nuevo préstamo
            </button>
          </div>
        </header>

        <section aria-label="Posición de cada parte" className="flex flex-col gap-3">
          <h2 className="text-base font-extrabold">Posición de cada parte</h2>
          {panel.posiciones.length === 0 ? (
            <p className={cn(PANEL, "p-5 text-sm text-[var(--i-tinta-2)]")}>Todos están a mano: nadie le debe a nadie.</p>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-3">
              {panel.posiciones.map((p) => (
                <div key={p.parteId} className={cn(PANEL, "p-4")}>
                  <p className="truncate text-[13px] font-bold">
                    {p.nombre}
                    {TIPO_PARTE[p.tipo] && <span className="font-medium text-[var(--i-tinta-3)]"> · {TIPO_PARTE[p.tipo]}</span>}
                  </p>
                  <p className={cn("mt-1.5 text-xl font-extrabold tabular-nums", p.saldo > 0 ? "text-[var(--i-ok)]" : "text-[var(--i-alerta)]")}>
                    {dinero(p.saldo)}
                  </p>
                  <p className="text-xs text-[var(--i-tinta-2)]">{p.saldo > 0 ? "le deben" : "debe"}</p>
                </div>
              ))}
            </div>
          )}
        </section>

        <div className="flex flex-wrap items-start gap-5">
          <section aria-label="Quién le debe a quién" className={cn(PANEL, "min-w-0 flex-[999_1_620px] overflow-hidden")}>
            <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 pt-4 pb-2">
              <h2 className="text-base font-extrabold">Quién le debe a quién</h2>
              <p className="text-[13px] text-[var(--i-tinta-2)]">Ya compensado entre cada par</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] border-collapse">
                <thead className="border-b border-[var(--i-linea)]">
                  <tr>
                    <th className={TH}>Debe</th>
                    <th className={TH}>A</th>
                    <th className={cn(TH, "text-right")}>Saldo</th>
                    <th className={TH}>Movimientos</th>
                    <th className={TH}>
                      <span className="sr-only">Acciones</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {panel.pares.map((p) => (
                    <tr key={`${p.deudorId}-${p.acreedorId}`} className="border-b border-[var(--i-linea)] last:border-0">
                      <td className={cn(TD, "font-bold")}>{p.deudor}</td>
                      <td className={cn(TD, "font-bold")}>{p.acreedor}</td>
                      <td className={cn(TD, NUM, "font-extrabold")}>{dinero(p.saldo)}</td>
                      <td className={cn(TD, "text-[var(--i-tinta-2)]")}>{p.movimientos}</td>
                      <td className={cn(TD, "text-right")}>
                        <button
                          type="button"
                          onClick={() => setModal({ tipo: "liquidar", paga: p.deudorValor, recibe: p.acreedorValor, saldo: p.saldo })}
                          className={cn(BOTON_CHICO, ANILLO_FOCO)}
                        >
                          Liquidar
                        </button>
                      </td>
                    </tr>
                  ))}
                  {panel.pares.length === 0 && (
                    <tr>
                      <td colSpan={5} className={cn(TD, "py-6 text-center text-[var(--i-tinta-2)]")}>
                        Sin saldos pendientes.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <aside aria-label="Para quedar a mano" className={cn(PANEL, "flex min-w-0 flex-[1_1_320px] flex-col gap-2.5 p-5")}>
            <h2 className="text-base font-extrabold">Para quedar a mano</h2>
            {panel.sugerencia.length === 0 ? (
              <p className="text-[13px] text-[var(--i-tinta-2)]">No hay nada que liquidar.</p>
            ) : (
              <>
                <p className="text-[13px] text-[var(--i-tinta-2)]">Con estos pagos todos quedan en cero. Solo es una sugerencia.</p>
                {panel.sugerencia.map((s) => (
                  <div key={`${s.deudorId}-${s.acreedorId}`} className="flex justify-between gap-3 text-sm">
                    <span>
                      {s.deudor} → {s.acreedor}
                    </span>
                    <span className="tabular-nums">{dinero(s.monto)}</span>
                  </div>
                ))}
              </>
            )}
          </aside>
        </div>

        <section aria-label="Movimientos" className={cn(PANEL, "overflow-hidden")}>
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4 pb-2">
            <h2 className="text-base font-extrabold">Movimientos</h2>
            <label className="flex items-center gap-2 text-[13px] text-[var(--i-tinta-2)]">
              Parte
              <select value={filtro} onChange={(e) => setFiltro(e.target.value)} className={cn(CAMPO, "min-h-10 w-auto")}>
                <option value="">Todas</option>
                {partesEnMovimientos.map(([id, n]) => (
                  <option key={id} value={id}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] border-collapse">
              <thead className="border-b border-[var(--i-linea)]">
                <tr>
                  <th className={TH}>Fecha</th>
                  <th className={TH}>Tipo</th>
                  <th className={TH}>De → para</th>
                  <th className={TH}>Concepto</th>
                  <th className={cn(TH, "text-right")}>Monto</th>
                  <th className={TH}>Registró</th>
                  <th className={TH}>
                    <span className="sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {movimientos.map((m) => (
                  <FilaMovimiento key={m.id} m={m} />
                ))}
                {movimientos.length === 0 && (
                  <tr>
                    <td colSpan={7} className={cn(TD, "py-6 text-center text-[var(--i-tinta-2)]")}>
                      Sin movimientos.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="px-5 py-3 text-xs text-[var(--i-tinta-3)]">Nada se borra: un movimiento equivocado se cancela con motivo.</p>
        </section>

        <OtrasPartes partes={panel.partesExternas} />
      </div>
      {modal?.tipo === "prestamo" && <ModalPrestamo opciones={panel.opciones} hoy={hoy} onClose={() => setModal(null)} />}
      {modal?.tipo === "liquidar" && (
        <ModalLiquidar opciones={panel.opciones} hoy={hoy} paga={modal.paga} recibe={modal.recibe} saldo={modal.saldo} onClose={() => setModal(null)} />
      )}
    </div>
  );
}

function FilaMovimiento({ m }: { m: FilaMovimientoPrestamo }) {
  const [cancelando, setCancelando] = useState(false);
  const [estado, accion, enviando] = useActionState<EstadoFormPrestamo, FormData>(cancelarMovimientoPrestamoAction.bind(null, m.id), undefined);
  const cancelado = m.estatus === "CANCELADO";
  const liquidacion = m.tipo === "LIQUIDACION";
  return (
    <>
      <tr className={cn("border-b border-[var(--i-linea)]", cancelado && "text-[var(--i-tinta-3)]")}>
        <td className={cn(TD, "whitespace-nowrap")}>{fechaCorta(m.fecha)}</td>
        <td className={TD}>
          <span
            className={cn(
              "inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold",
              liquidacion ? "bg-[var(--i-ok-suave)] text-[var(--i-ok)]" : "bg-[var(--i-suave)] text-[var(--i-tinta-2)]"
            )}
          >
            {liquidacion ? "Liquidación" : "Préstamo"}
          </span>
          <span className="mt-0.5 block text-xs text-[var(--i-tinta-3)]">
            {ORIGEN[m.origen]}
            {m.semana !== null ? ` · S${m.semana}` : ""}
          </span>
        </td>
        <td className={TD}>
          {liquidacion ? (
            <>
              <b>{m.deudor}</b> pagó a <b>{m.acreedor}</b>
            </>
          ) : (
            <>
              <b>{m.acreedor}</b> prestó a <b>{m.deudor}</b>
            </>
          )}
        </td>
        <td className={TD}>
          {m.concepto}
          {cancelado && <span className="mt-0.5 block text-xs">Cancelado: {m.motivoCancelacion}</span>}
        </td>
        <td className={cn(TD, NUM, "font-semibold", cancelado && "line-through")}>{dinero(m.monto)}</td>
        <td className={cn(TD, "text-[var(--i-tinta-2)]")}>{m.registradoPor}</td>
        <td className={cn(TD, "text-right")}>
          {!cancelado && !cancelando && (
            <button type="button" onClick={() => setCancelando(true)} className={cn(BOTON_CHICO, ANILLO_FOCO)}>
              Cancelar
            </button>
          )}
        </td>
      </tr>
      {cancelando && !cancelado && (
        <tr className="border-b border-[var(--i-linea)] bg-[var(--i-suave)]">
          <td colSpan={7} className={TD}>
            <form action={accion} className="flex flex-wrap items-end gap-2.5">
              <div className="min-w-[260px] flex-1">
                <label htmlFor={`motivo-${m.id}`} className={ETIQUETA}>
                  Motivo de la cancelación
                </label>
                <input id={`motivo-${m.id}`} name="motivo" required minLength={3} className={CAMPO} />
              </div>
              <button type="submit" disabled={enviando} className={cn(BOTON_PILDORA, BOTON_OSCURO, ANILLO_FOCO)}>
                {enviando ? "Cancelando…" : "Cancelar movimiento"}
              </button>
              <button type="button" onClick={() => setCancelando(false)} className={cn(BOTON_PILDORA, BOTON_BORDE, ANILLO_FOCO)}>
                Volver
              </button>
              <Mensaje estado={estado} />
            </form>
          </td>
        </tr>
      )}
    </>
  );
}

function SelectParte({ id, name, opciones, defaultValue, etiqueta }: { id: string; name: string; opciones: OpcionParte[]; defaultValue?: string; etiqueta: string }) {
  const obras = opciones.filter((o) => o.tipo === "OBRA");
  const otras = opciones.filter((o) => o.tipo !== "OBRA");
  return (
    <div>
      <label htmlFor={id} className={ETIQUETA}>
        {etiqueta}
      </label>
      <select id={id} name={name} required defaultValue={defaultValue ?? ""} className={CAMPO}>
        <option value="" disabled>
          Elige…
        </option>
        <optgroup label="Obras">
          {obras.map((o) => (
            <option key={o.valor} value={o.valor}>
              {o.nombre}
            </option>
          ))}
        </optgroup>
        {otras.length > 0 && (
          <optgroup label="Otras partes">
            {otras.map((o) => (
              <option key={o.valor} value={o.valor}>
                {o.nombre}
              </option>
            ))}
          </optgroup>
        )}
      </select>
    </div>
  );
}

function Dialogo({ titulo, descripcion, onClose, children }: { titulo: string; descripcion: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-label={titulo}
      className={cn(
        "inicio m-auto max-h-[92vh] w-[calc(100%-2rem)] max-w-3xl overflow-y-auto rounded-[24px] bg-[var(--i-tarjeta)] p-6 text-[var(--i-tinta)] shadow-[var(--i-sombra)] backdrop:bg-black/50 sm:p-9",
        // Letra y campos más grandes que en el resto de la pantalla: aquí se captura con calma.
        "[&_label]:text-base [&_legend]:text-base [&_select]:min-h-13 [&_select]:text-base [&_button]:text-base",
        "[&_input:not([type=radio])]:min-h-13 [&_input:not([type=radio])]:text-base",
      )}
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold">{titulo}</h2>
          <p className="mt-1.5 text-base text-[var(--i-tinta-2)]">{descripcion}</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Cerrar" className={cn("rounded-full p-2 hover:bg-[var(--i-suave)]", ANILLO_FOCO)}>
          <X size={22} aria-hidden />
        </button>
      </div>
      {children}
    </dialog>
  );
}

function useCerrarAlTerminar(estado: EstadoFormPrestamo, onClose: () => void) {
  const [visto, setVisto] = useState(estado);
  if (estado !== visto) {
    setVisto(estado);
    if (estado?.ok) onClose();
  }
}

function ModalPrestamo({ opciones, hoy, onClose }: { opciones: OpcionParte[]; hoy: string; onClose: () => void }) {
  const [estado, accion, enviando] = useActionState<EstadoFormPrestamo, FormData>(registrarPrestamoAction, undefined);
  useCerrarAlTerminar(estado, onClose);
  const formulario = useRef<HTMLFormElement>(null);
  const intercambiar = () => {
    const f = formulario.current;
    if (!f) return;
    const a = f.elements.namedItem("presta") as HTMLSelectElement;
    const b = f.elements.namedItem("recibe") as HTMLSelectElement;
    [a.value, b.value] = [b.value, a.value];
  };
  return (
    <Dialogo titulo="Nuevo préstamo" descripcion="El dinero de una parte que se usó para pagar algo de otra." onClose={onClose}>
      <form ref={formulario} action={accion} className="mt-6 flex flex-col gap-5">
        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-3">
          <SelectParte id="p-presta" name="presta" opciones={opciones} etiqueta="Presta (de quién es el dinero)" />
          <button type="button" onClick={intercambiar} aria-label="Intercambiar" className={cn("mb-0.5 rounded-xl border border-[var(--i-linea)] p-3.5 hover:bg-[var(--i-suave)]", ANILLO_FOCO)}>
            <ArrowLeftRight size={20} aria-hidden />
          </button>
          <SelectParte id="p-recibe" name="recibe" opciones={opciones} etiqueta="Recibe (quién lo debe)" />
        </div>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <div>
            <label htmlFor="p-fecha" className={ETIQUETA}>
              Fecha
            </label>
            <input id="p-fecha" name="fecha" type="date" required defaultValue={hoy} className={CAMPO} />
          </div>
          <div>
            <label htmlFor="p-monto" className={ETIQUETA}>
              Monto
            </label>
            <input id="p-monto" name="monto" type="number" step="0.01" min="0.01" required className={CAMPO} />
          </div>
        </div>
        <div>
          <label htmlFor="p-concepto" className={ETIQUETA}>
            Concepto
          </label>
          <input id="p-concepto" name="concepto" required minLength={2} maxLength={300} placeholder="Ej. Material La Noria" className={CAMPO} />
        </div>
        <Mensaje estado={estado} />
        <div className="flex gap-2.5 pt-1">
          <button type="submit" disabled={enviando} className={cn(BOTON_PILDORA, BOTON_OSCURO, ANILLO_FOCO)}>
            {enviando ? "Registrando…" : "Registrar préstamo"}
          </button>
          <button type="button" onClick={onClose} className={cn(BOTON_PILDORA, BOTON_BORDE, ANILLO_FOCO)}>
            Cancelar
          </button>
        </div>
      </form>
    </Dialogo>
  );
}

function ModalLiquidar({
  opciones,
  hoy,
  paga,
  recibe,
  saldo,
  onClose,
}: {
  opciones: OpcionParte[];
  hoy: string;
  paga?: string;
  recibe?: string;
  saldo?: number;
  onClose: () => void;
}) {
  const [estado, accion, enviando] = useActionState<EstadoFormPrestamo, FormData>(registrarLiquidacionAction, undefined);
  useCerrarAlTerminar(estado, onClose);
  const nombre = (v?: string) => opciones.find((o) => o.valor === v)?.nombre;
  return (
    <Dialogo
      titulo="Liquidar saldo"
      descripcion={saldo !== undefined && paga && recibe ? `${nombre(paga)} le debe ${dinero(saldo)} a ${nombre(recibe)}. Puede ser un pago parcial.` : "Quién le pagó a quién y cuánto."}
      onClose={onClose}
    >
      <form action={accion} className="mt-6 flex flex-col gap-5">
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <SelectParte id="l-paga" name="paga" opciones={opciones} defaultValue={paga} etiqueta="Paga (quien debía)" />
          <SelectParte id="l-recibe" name="recibe" opciones={opciones} defaultValue={recibe} etiqueta="Recibe" />
        </div>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <div>
            <label htmlFor="l-fecha" className={ETIQUETA}>
              Fecha
            </label>
            <input id="l-fecha" name="fecha" type="date" required defaultValue={hoy} className={CAMPO} />
          </div>
          <div>
            <label htmlFor="l-monto" className={ETIQUETA}>
              Monto que se paga
            </label>
            <input id="l-monto" name="monto" type="number" step="0.01" min="0.01" required defaultValue={saldo} className={CAMPO} />
          </div>
        </div>
        <fieldset className="flex flex-col gap-3">
          <legend className={ETIQUETA}>Cómo se pagó</legend>
          {[
            ["TRANSFERENCIA", "Transferencia"],
            ["EFECTIVO", "Efectivo"],
            ["COMPENSACION", "Compensación (se cruzó contra otra deuda, sin mover dinero)"],
          ].map(([v, t], i) => (
            <label key={v} className="flex items-center gap-3">
              <input type="radio" className="size-5" name="forma" value={v} defaultChecked={i === 0} required /> {t}
            </label>
          ))}
        </fieldset>
        <div>
          <label htmlFor="l-nota" className={ETIQUETA}>
            Nota (opcional)
          </label>
          <input id="l-nota" name="nota" maxLength={300} className={CAMPO} />
        </div>
        <Mensaje estado={estado} />
        <div className="flex gap-2.5 pt-1">
          <button type="submit" disabled={enviando} className={cn(BOTON_PILDORA, BOTON_OSCURO, ANILLO_FOCO)}>
            {enviando ? "Registrando…" : "Registrar liquidación"}
          </button>
          <button type="button" onClick={onClose} className={cn(BOTON_PILDORA, BOTON_BORDE, ANILLO_FOCO)}>
            Cancelar
          </button>
        </div>
      </form>
    </Dialogo>
  );
}

function OtrasPartes({ partes }: { partes: PanelPrestamos["partesExternas"] }) {
  const [estado, accion, enviando] = useActionState<EstadoFormPrestamo, FormData>(crearParteAction, undefined);
  return (
    <section aria-label="Otras partes" className={cn(PANEL, "flex flex-col gap-3 p-5")}>
      <div>
        <h2 className="text-base font-extrabold">Otras partes</h2>
        <p className="mt-1 text-[13px] text-[var(--i-tinta-2)]">
          Quien presta o debe y no es una obra de ARQENTO: Sergio, el cliente, obras que no se llevan aquí…
        </p>
      </div>
      {partes.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {partes.map((p) => (
            <li key={p.id} className="rounded-full bg-[var(--i-suave)] px-3 py-1 text-[13px]">
              <b>{p.nombre}</b> <span className="text-[var(--i-tinta-3)]">· {TIPO_PARTE[p.tipo]}</span>
            </li>
          ))}
        </ul>
      )}
      <form action={accion} className="flex flex-wrap items-end gap-2.5">
        <div className="min-w-[220px] flex-1">
          <label htmlFor="parte-nombre" className={ETIQUETA}>
            Nombre
          </label>
          <input id="parte-nombre" name="nombre" required minLength={2} maxLength={80} className={CAMPO} />
        </div>
        <div>
          <label htmlFor="parte-tipo" className={ETIQUETA}>
            Tipo
          </label>
          <select id="parte-tipo" name="tipo" defaultValue="PERSONA" className={CAMPO}>
            <option value="PERSONA">Persona</option>
            <option value="CLIENTE">Cliente</option>
            <option value="OBRA_EXTERNA">Obra fuera de ARQENTO</option>
          </select>
        </div>
        <button type="submit" disabled={enviando} className={cn(BOTON_PILDORA, BOTON_BORDE, ANILLO_FOCO)}>
          {enviando ? "Agregando…" : "Agregar parte"}
        </button>
      </form>
      <Mensaje estado={estado} />
    </section>
  );
}
