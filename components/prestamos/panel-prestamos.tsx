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
import { VistaPorCliente } from "@/components/prestamos/vista-por-cliente";
import { BOTON_BORDE, BOTON_OSCURO, BOTON_PILDORA, CAMPO, ETIQUETA, Mensaje } from "@/components/personal-obra/comun";

// Préstamos entre obras (diciembre 2026): quién le debe a quién, captura
// manual, liquidación (del par o de un préstamo), movimientos por mes y otras
// partes.

const dinero = (n: number) => formatMoney(Math.abs(n) < 0.005 ? 0 : Math.abs(n));
const fechaCorta = (iso: string) => {
  const [a, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, d)).toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
};
const TIPO_PARTE: Record<string, string> = { OBRA: "", PERSONA: "persona", CLIENTE: "cliente", OBRA_EXTERNA: "obra fuera de ARQENTO" };
const ORIGEN: Record<string, string> = { MANUAL: "Manual", REPORTE_GENERAL: "Reporte General", SALDO_INICIAL: "Saldo inicial", GASTO: "Gasto" };
const TH = "px-3 py-2.5 text-left text-[11px] font-bold tracking-[0.04em] text-[var(--i-tinta-2)] uppercase";
const TD = "px-3 py-2.5 text-sm";
const NUM = "text-right tabular-nums whitespace-nowrap";
const BOTON_CHICO =
  "inline-flex min-h-9 items-center rounded-full border border-[var(--i-linea)] bg-[var(--i-tarjeta)] px-3 text-[13px] font-bold hover:bg-[var(--i-suave)] disabled:opacity-60";

type PrestamoALiquidar = { id: string; concepto: string; deudor: string; acreedor: string; pendiente: number };
type Modal = { tipo: "prestamo" } | { tipo: "liquidar"; paga?: string; recibe?: string; saldo?: number; prestamo?: PrestamoALiquidar } | null;

type Mostrar = "" | "por-cobrar" | "liquidados" | "liquidaciones" | "cancelados";
const MOSTRAR: [Mostrar, string][] = [
  ["", "Todo"],
  ["por-cobrar", "Préstamos por cobrar"],
  ["liquidados", "Préstamos liquidados"],
  ["liquidaciones", "Liquidaciones"],
  ["cancelados", "Cancelados"],
];
const mesDe = (iso: string) => iso.slice(0, 7);
const nombreMes = (mes: string) => {
  const [a, m] = mes.split("-").map(Number);
  const t = new Date(Date.UTC(a, m - 1, 1)).toLocaleDateString("es-MX", { month: "long", year: "numeric", timeZone: "UTC" });
  return t.charAt(0).toUpperCase() + t.slice(1);
};
function cumple(m: FilaMovimientoPrestamo, mostrar: Mostrar) {
  const vigente = m.estatus === "VIGENTE";
  if (mostrar === "por-cobrar") return vigente && m.tipo === "PRESTAMO" && (m.pendiente ?? 0) > 0;
  if (mostrar === "liquidados") return vigente && m.tipo === "PRESTAMO" && m.pendiente === 0;
  if (mostrar === "liquidaciones") return vigente && m.tipo === "LIQUIDACION";
  if (mostrar === "cancelados") return !vigente;
  return true;
}

export function PanelPrestamosView({ panel, hoy }: { panel: PanelPrestamos; hoy: string }) {
  const [modal, setModal] = useState<Modal>(null);
  const [filtro, setFiltro] = useState("");
  const [par, setPar] = useState<{ a: string; b: string; nombre: string } | null>(null);
  const [mes, setMes] = useState("");
  const [mostrar, setMostrar] = useState<Mostrar>("");
  // Dos vistas (diciembre 2026): obra por obra o cliente por cliente.
  const [vista, setVista] = useState<"obra" | "cliente">("obra");
  const [grupo, setGrupo] = useState<{ partes: string[]; nombre: string } | null>(null);
  const meses = useMemo(() => [...new Set(panel.movimientos.map((m) => mesDe(m.fecha)))].sort().reverse(), [panel.movimientos]);
  const movimientos = useMemo(
    () =>
      panel.movimientos.filter(
        (m) =>
          (!filtro || m.acreedorId === filtro || m.deudorId === filtro) &&
          (!grupo || grupo.partes.includes(m.acreedorId) || grupo.partes.includes(m.deudorId)) &&
          (!par || (m.acreedorId === par.a && m.deudorId === par.b) || (m.acreedorId === par.b && m.deudorId === par.a)) &&
          (!mes || mesDe(m.fecha) === mes) &&
          cumple(m, mostrar)
      ),
    [filtro, par, grupo, mes, mostrar, panel.movimientos]
  );
  const porMes = useMemo(() => {
    const g = new Map<string, FilaMovimientoPrestamo[]>();
    for (const m of movimientos) g.set(mesDe(m.fecha), [...(g.get(mesDe(m.fecha)) ?? []), m]);
    return [...g];
  }, [movimientos]);
  const hayFiltros = Boolean(filtro || par || grupo || mes || mostrar);
  const quitarFiltros = () => {
    setFiltro("");
    setPar(null);
    setGrupo(null);
    setMes("");
    setMostrar("");
  };
  const verPar = (a: string, b: string, nombre: string) => {
    quitarFiltros();
    setPar({ a, b, nombre });
    document.getElementById("movimientos")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const verGrupo = (partes: string[], nombre: string) => {
    quitarFiltros();
    setGrupo({ partes, nombre });
    document.getElementById("movimientos")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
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

        <div role="tablist" aria-label="Vista" className="inline-flex w-fit rounded-full border border-[var(--i-linea)] bg-[var(--i-tarjeta)] p-1">
          {(
            [
              ["obra", "Por obra"],
              ["cliente", "Por cliente"],
            ] as const
          ).map(([v, t]) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={vista === v}
              onClick={() => setVista(v)}
              className={cn(
                "min-h-9 rounded-full px-4 text-[13px] font-bold transition-colors",
                vista === v ? "bg-[var(--i-tinta)] text-[var(--i-tarjeta)]" : "text-[var(--i-tinta-2)] hover:text-[var(--i-tinta)]",
                ANILLO_FOCO
              )}
            >
              {t}
            </button>
          ))}
        </div>

        {vista === "cliente" ? (
          <VistaPorCliente
            panel={panel}
            onVerPar={verPar}
            onVerGrupo={verGrupo}
            onLiquidarPar={(p) => setModal({ tipo: "liquidar", paga: p.deudorValor, recibe: p.acreedorValor, saldo: p.saldo })}
          />
        ) : (
        <>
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

        <section aria-label="Quién le debe a quién" className={cn(PANEL, "overflow-hidden")}>
          <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 pt-4 pb-2">
            <h2 className="text-base font-extrabold">Quién le debe a quién</h2>
            <p className="text-[13px] text-[var(--i-tinta-2)]">Ya compensado entre cada par · Liquidar acepta pagos parciales</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] border-collapse">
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
                    <td className={TD}>
                      <button
                        type="button"
                        onClick={() => verPar(p.deudorId, p.acreedorId, `${p.deudor} ↔ ${p.acreedor}`)}
                        className={cn("text-[13px] font-bold text-[var(--i-tinta-2)] underline underline-offset-2 hover:text-[var(--i-tinta)]", ANILLO_FOCO)}
                      >
                        Ver {p.movimientos}
                      </button>
                    </td>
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
                      Sin saldos pendientes: todos están a mano.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {panel.sugerencia.length > 0 && panel.sugerencia.length < panel.pares.length && (
            <details className="border-t border-[var(--i-linea)] px-5 py-3 text-sm">
              <summary className="cursor-pointer text-[13px] font-bold text-[var(--i-tinta-2)]">
                Atajo: quedar todos a mano con {panel.sugerencia.length} pago{panel.sugerencia.length === 1 ? "" : "s"} en lugar de {panel.pares.length}
              </summary>
              <p className="mt-2 text-[13px] text-[var(--i-tinta-2)]">
                Cruza deudas entre varias partes (si A le debe a B y B a C, A le paga directo a C). Solo es una sugerencia.
              </p>
              <ul className="mt-2 flex max-w-md flex-col gap-1.5">
                {panel.sugerencia.map((x) => (
                  <li key={`${x.deudorId}-${x.acreedorId}`} className="flex justify-between gap-3">
                    <span>
                      {x.deudor} → {x.acreedor}
                    </span>
                    <span className="tabular-nums">{dinero(x.monto)}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
        </>
        )}

        <section id="movimientos" aria-label="Movimientos" className={cn(PANEL, "scroll-mt-4 overflow-hidden")}>
          <div className="flex flex-col gap-3 px-5 pt-4 pb-3">
            <h2 className="text-base font-extrabold">Movimientos</h2>
            <div className="flex flex-wrap items-center gap-3">
              {grupo && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--i-suave)] py-1 pr-1.5 pl-3 text-[13px] font-bold">
                  {grupo.nombre}
                  <button type="button" onClick={() => setGrupo(null)} aria-label="Quitar filtro del cliente" className={cn("rounded-full p-1 hover:bg-[var(--i-linea)]", ANILLO_FOCO)}>
                    <X size={14} aria-hidden />
                  </button>
                </span>
              )}
              {par && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--i-suave)] py-1 pr-1.5 pl-3 text-[13px] font-bold">
                  {par.nombre}
                  <button type="button" onClick={() => setPar(null)} aria-label="Quitar filtro del par" className={cn("rounded-full p-1 hover:bg-[var(--i-linea)]", ANILLO_FOCO)}>
                    <X size={14} aria-hidden />
                  </button>
                </span>
              )}
              <label className="flex items-center gap-2 text-[13px] text-[var(--i-tinta-2)]">
                Mes
                <select value={mes} onChange={(e) => setMes(e.target.value)} className={cn(CAMPO, "min-h-10 w-auto")}>
                  <option value="">Todos</option>
                  {meses.map((m) => (
                    <option key={m} value={m}>
                      {nombreMes(m)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex items-center gap-2 text-[13px] text-[var(--i-tinta-2)]">
                Mostrar
                <select value={mostrar} onChange={(e) => setMostrar(e.target.value as Mostrar)} className={cn(CAMPO, "min-h-10 w-auto")}>
                  {MOSTRAR.map(([v, t]) => (
                    <option key={v} value={v}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>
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
              {hayFiltros && (
                <button type="button" onClick={quitarFiltros} className={cn(BOTON_CHICO, ANILLO_FOCO)}>
                  Quitar filtros
                </button>
              )}
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] border-collapse">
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
                {porMes.map(([m, filas]) => (
                  <GrupoMes key={m} mes={m} filas={filas}>
                    {filas.map((x) => (
                      <FilaMovimiento
                        key={x.id}
                        m={x}
                        onLiquidar={() =>
                          setModal({
                            tipo: "liquidar",
                            prestamo: { id: x.id, concepto: x.concepto, deudor: x.deudor, acreedor: x.acreedor, pendiente: x.pendiente ?? 0 },
                          })
                        }
                      />
                    ))}
                  </GrupoMes>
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
        <ModalLiquidar
          opciones={panel.opciones}
          hoy={hoy}
          paga={modal.paga}
          recibe={modal.recibe}
          saldo={modal.saldo}
          prestamo={modal.prestamo}
          onClose={() => setModal(null)}
        />
      )}
    </div>
  );
}

function GrupoMes({ mes, filas, children }: { mes: string; filas: FilaMovimientoPrestamo[]; children: React.ReactNode }) {
  const vigentes = filas.filter((x) => x.estatus === "VIGENTE");
  const suma = (tipo: FilaMovimientoPrestamo["tipo"]) => vigentes.filter((x) => x.tipo === tipo).reduce((t, x) => t + x.monto, 0);
  return (
    <>
      <tr className="border-b border-[var(--i-linea)] bg-[var(--i-suave)]">
        <th scope="rowgroup" colSpan={7} className="px-3 py-2 text-left text-[13px] font-medium">
          <b className="text-sm">{nombreMes(mes)}</b>
          <span className="text-[var(--i-tinta-2)]">
            {" "}
            · {filas.length} movimiento{filas.length === 1 ? "" : "s"} · Prestado {dinero(suma("PRESTAMO"))} · Liquidado {dinero(suma("LIQUIDACION"))}
          </span>
        </th>
      </tr>
      {children}
    </>
  );
}

function FilaMovimiento({ m, onLiquidar }: { m: FilaMovimientoPrestamo; onLiquidar: () => void }) {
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
          {m.abonaA && <span className="mt-0.5 block text-xs text-[var(--i-tinta-2)]">Abona a: {m.abonaA}</span>}
          {cancelado && <span className="mt-0.5 block text-xs">Cancelado: {m.motivoCancelacion}</span>}
        </td>
        <td className={cn(TD, NUM)}>
          <span className={cn("font-semibold", cancelado && "line-through")}>{dinero(m.monto)}</span>
          {!cancelado && m.pendiente !== null && (
            <span className={cn("mt-0.5 block text-xs font-bold", m.pendiente === 0 ? "text-[var(--i-ok)]" : "text-[var(--i-tinta-2)]")}>
              {m.pendiente === 0 ? "Liquidado" : m.pagado ? `Falta ${dinero(m.pendiente)}` : "Por cobrar"}
            </span>
          )}
        </td>
        <td className={cn(TD, "text-[var(--i-tinta-2)]")}>{m.registradoPor}</td>
        <td className={cn(TD, "text-right")}>
          {!cancelado && !cancelando && (
            <span className="inline-flex justify-end gap-1.5 whitespace-nowrap">
              {(m.pendiente ?? 0) > 0 && (
                <button type="button" onClick={onLiquidar} className={cn(BOTON_CHICO, ANILLO_FOCO)}>
                  Liquidar
                </button>
              )}
              <button type="button" onClick={() => setCancelando(true)} className={cn(BOTON_CHICO, ANILLO_FOCO)}>
                Cancelar
              </button>
            </span>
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

export function ModalPrestamo({ opciones, hoy, onClose }: { opciones: OpcionParte[]; hoy: string; onClose: () => void }) {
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
  prestamo,
  onClose,
}: {
  opciones: OpcionParte[];
  hoy: string;
  paga?: string;
  recibe?: string;
  saldo?: number;
  prestamo?: PrestamoALiquidar;
  onClose: () => void;
}) {
  const [estado, accion, enviando] = useActionState<EstadoFormPrestamo, FormData>(registrarLiquidacionAction, undefined);
  useCerrarAlTerminar(estado, onClose);
  const nombre = (v?: string) => opciones.find((o) => o.valor === v)?.nombre;
  return (
    <Dialogo
      titulo={prestamo ? "Liquidar préstamo" : "Liquidar saldo"}
      descripcion={
        prestamo
          ? `${prestamo.deudor} le paga a ${prestamo.acreedor} por «${prestamo.concepto}». Faltan ${dinero(prestamo.pendiente)}; puede ser un pago parcial.`
          : saldo !== undefined && paga && recibe
            ? `${nombre(paga)} le debe ${dinero(saldo)} a ${nombre(recibe)}. Puede ser un pago parcial.`
            : "Quién le pagó a quién y cuánto."
      }
      onClose={onClose}
    >
      <form action={accion} className="mt-6 flex flex-col gap-5">
        {prestamo ? (
          <input type="hidden" name="prestamoId" value={prestamo.id} />
        ) : (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <SelectParte id="l-paga" name="paga" opciones={opciones} defaultValue={paga} etiqueta="Paga (quien debía)" />
            <SelectParte id="l-recibe" name="recibe" opciones={opciones} defaultValue={recibe} etiqueta="Recibe" />
          </div>
        )}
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
            <input
              id="l-monto"
              name="monto"
              type="number"
              step="0.01"
              min="0.01"
              max={prestamo?.pendiente}
              required
              defaultValue={prestamo?.pendiente ?? saldo}
              className={CAMPO}
            />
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
