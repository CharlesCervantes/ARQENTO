"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Plus, Trash2, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/dinero";
import type { DatosPrestamoObraSemana, OpcionParte } from "@/lib/server/prestamos";
import { cargarPagosPrestamoAction, guardarPrestamosObraAction } from "@/app/(app)/prestamos/actions";

// Reporte General → «Registrar préstamos de esta obra» (diciembre 2026): con
// dinero de quién se pagó cada pago de la obra en la semana. Un pago puede
// repartirse entre varios. Al guardar se crea un préstamo por quien puso el
// dinero (lib/server/prestamos.ts, guardarPrestamosObraSemana).

type Linea = { valorParte: string; monto: string };
const PROPIO = "";
const DIVIDIR = "__dividir";
const centavos = (s: string | number) => Math.round(Number(s) * 100);

// claseBoton: la hoja del Reporte General lo pinta igual que sus demás botones.
export function BotonPrestamosObra({
  proyectoId,
  semanaId,
  resumen,
  claseBoton,
  semanas,
}: {
  proyectoId: string;
  semanaId: string;
  resumen?: string;
  claseBoton?: string;
  // Semanas entre las que se puede cambiar dentro del diálogo (las que se ven
  // en la hoja del Reporte General).
  semanas?: { id: string; etiqueta: string }[];
}) {
  const [abierto, setAbierto] = useState(false);
  const boton = (
    <button
      type="button"
      onClick={() => setAbierto(true)}
      className={
        claseBoton ??
        "min-h-11 w-full rounded-lg border border-dashed border-[var(--brand)] bg-[var(--brand)]/[0.06] text-sm font-semibold text-[var(--brand)] transition-colors hover:bg-[var(--brand)]/[0.1] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)]"
      }
    >
      Registrar préstamos de esta obra
    </button>
  );
  if (claseBoton) {
    return (
      <>
        {boton}
        {abierto && <Dialogo proyectoId={proyectoId} semanaInicial={semanaId} semanas={semanas} onClose={() => setAbierto(false)} />}
      </>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      {resumen && <p className="text-xs font-semibold text-[var(--brand)]">{resumen}</p>}
      {boton}
      {abierto && <Dialogo proyectoId={proyectoId} semanaInicial={semanaId} semanas={semanas} onClose={() => setAbierto(false)} />}
    </div>
  );
}

function Dialogo({
  proyectoId,
  semanaInicial,
  semanas,
  onClose,
}: {
  proyectoId: string;
  semanaInicial: string;
  semanas?: { id: string; etiqueta: string }[];
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [semanaId, setSemanaId] = useState(semanaInicial);
  const [datos, setDatos] = useState<DatosPrestamoObraSemana | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lineas, setLineas] = useState<Record<string, Linea[]>>({});
  const [seleccion, setSeleccion] = useState<Set<string>>(new Set());
  const [masivo, setMasivo] = useState("");
  const [guardando, iniciar] = useTransition();

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  // Cambiar de semana descarta lo capturado sin guardar y carga sus pagos.
  const cambiarSemana = (id: string) => {
    setSemanaId(id);
    setDatos(null);
    setError(null);
    setLineas({});
    setSeleccion(new Set());
    setMasivo("");
  };

  useEffect(() => {
    let vigente = true;
    cargarPagosPrestamoAction(proyectoId, semanaId).then((r) => {
      if (!vigente) return;
      if (r.error || !r.datos) return setError(r.error ?? "No se pudo cargar.");
      setDatos(r.datos);
      setLineas(
        Object.fromEntries(r.datos.pagos.map((p) => [p.movimientoSemanalId, p.asignaciones.map((a) => ({ valorParte: a.valorParte, monto: String(a.monto) }))]))
      );
    });
    return () => {
      vigente = false;
    };
  }, [proyectoId, semanaId]);

  const opciones = datos?.opciones ?? [];
  const nombre = (v: string) => opciones.find((o) => o.valor === v)?.nombre ?? "—";
  const pagado = (id: string) => datos?.pagos.find((p) => p.movimientoSemanalId === id)?.pagado ?? 0;

  const elegir = (id: string, valor: string) =>
    setLineas((l) => ({
      ...l,
      [id]:
        valor === PROPIO
          ? []
          : valor === DIVIDIR
            ? [...(l[id]?.length ? l[id] : [{ valorParte: "", monto: String(pagado(id)) }]), { valorParte: "", monto: "" }]
            : [{ valorParte: valor, monto: String(pagado(id)) }],
    }));
  const aplicarMasivo = () => {
    if (!masivo) return;
    setLineas((l) => ({ ...l, ...Object.fromEntries([...seleccion].map((id) => [id, masivo === PROPIO ? [] : [{ valorParte: masivo, monto: String(pagado(id)) }]])) }));
    setSeleccion(new Set());
  };

  // Resumen: un préstamo por quien puso el dinero.
  const porParte = new Map<string, { monto: number; pagos: number }>();
  for (const ls of Object.values(lineas))
    for (const x of ls)
      if (x.valorParte && Number(x.monto) > 0) {
        const r = porParte.get(x.valorParte) ?? { monto: 0, pagos: 0 };
        r.monto = (centavos(r.monto) + centavos(x.monto)) / 100;
        r.pagos += 1;
        porParte.set(x.valorParte, r);
      }
  const excedidos = Object.entries(lineas).filter(([id, ls]) => ls.reduce((t, x) => t + centavos(x.monto || 0), 0) > centavos(pagado(id)));
  const incompletas = Object.values(lineas).some((ls) => ls.some((x) => !x.valorParte || !(Number(x.monto) > 0)));

  const guardar = () =>
    iniciar(async () => {
      const asignaciones = Object.entries(lineas).flatMap(([movimientoSemanalId, ls]) =>
        ls.map((x) => ({ movimientoSemanalId, valorParte: x.valorParte, monto: Number(x.monto) }))
      );
      const r = await guardarPrestamosObraAction(proyectoId, semanaId, asignaciones);
      if (r?.error) setError(r.error);
      else onClose();
    });

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-label="Préstamos de la obra"
      className="m-auto w-full max-w-5xl rounded-2xl bg-[var(--surface)] p-6 text-[var(--foreground)] shadow-xl backdrop:bg-black/40"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">
            Préstamos · {datos?.obra.nombre ?? "…"} · Semana {datos?.semana.numero ?? ""}
          </h2>
          {semanas && semanas.length > 1 && (
            <div role="radiogroup" aria-label="Semana" className="mt-2 inline-flex rounded-lg border border-[var(--border)] p-0.5">
              {semanas.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  role="radio"
                  aria-checked={s.id === semanaId}
                  disabled={guardando}
                  onClick={() => s.id !== semanaId && cambiarSemana(s.id)}
                  className={cn(
                    "min-h-8 rounded-md px-3 text-[13px] font-semibold transition-colors",
                    s.id === semanaId ? "bg-[#1d322c] text-white" : "text-[var(--foreground)] hover:bg-black/5"
                  )}
                >
                  {s.etiqueta}
                </button>
              ))}
            </div>
          )}
          <p className="mt-1 text-sm text-[var(--muted)]">
            Elige con dinero de quién se pagó cada pago. Por omisión, con su propio dinero (no es préstamo).
          </p>
        </div>
        <button type="button" onClick={onClose} aria-label="Cerrar" className="rounded-full p-2 hover:bg-black/5">
          <X size={18} aria-hidden />
        </button>
      </div>

      {!datos && !error && <p className="py-8 text-center text-sm text-[var(--muted)]">Cargando pagos…</p>}
      {datos && datos.pagos.length === 0 && (
        <p className="py-8 text-center text-sm text-[var(--muted)]">Esta obra no tiene pagos liquidados en la semana.</p>
      )}
      {datos && datos.manuales.length > 0 && (
        <p role="note" className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-[13px] text-amber-900 ring-1 ring-amber-200">
          Ya hay préstamos de esta obra en la semana capturados en el módulo: {datos.manuales.map((m) => `${m.acreedor} ${formatMoney(m.monto)} (${m.concepto})`).join("; ")}. No los vuelvas a registrar aquí.
        </p>
      )}

      {datos && datos.pagos.length > 0 && (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-2 rounded-lg bg-black/[0.03] px-3 py-2 text-sm">
            <span className="font-semibold">{seleccion.size} seleccionados</span>
            <span className="text-[var(--muted)]">→ marcar como dinero de</span>
            <SelectParte valor={masivo} opciones={opciones} onChange={setMasivo} etiqueta="Dinero de, para los seleccionados" />
            <button
              type="button"
              onClick={aplicarMasivo}
              disabled={seleccion.size === 0}
              className="min-h-9 rounded-lg bg-[var(--brand)] px-3 text-sm font-semibold text-[var(--brand-foreground)] disabled:opacity-50"
            >
              Aplicar
            </button>
          </div>
          <div className="mt-3 max-h-[52vh] overflow-auto">
            <table className="w-full border-collapse text-sm">
              <thead className="sticky top-0 bg-[var(--surface)] text-left text-xs font-semibold tracking-wide text-[var(--muted)] uppercase">
                <tr className="border-b border-[var(--border)]">
                  <th className="w-8 py-2">
                    <input
                      type="checkbox"
                      aria-label="Seleccionar todos"
                      checked={seleccion.size === datos.pagos.length}
                      onChange={(e) => setSeleccion(e.target.checked ? new Set(datos.pagos.map((p) => p.movimientoSemanalId)) : new Set())}
                    />
                  </th>
                  <th className="py-2">Pago</th>
                  <th className="py-2 text-right">Pagado</th>
                  <th className="py-2 pl-4">Se pagó con dinero de</th>
                </tr>
              </thead>
              <tbody>
                {datos.pagos.map((p) => {
                  const ls = lineas[p.movimientoSemanalId] ?? [];
                  const dividido = ls.length > 1;
                  const excedido = excedidos.some(([id]) => id === p.movimientoSemanalId);
                  return (
                    <tr key={p.movimientoSemanalId} className="border-b border-[var(--border)] align-top">
                      <td className="py-2.5">
                        <input
                          type="checkbox"
                          aria-label={`Seleccionar ${p.nombre}`}
                          checked={seleccion.has(p.movimientoSemanalId)}
                          onChange={(e) =>
                            setSeleccion((s) => {
                              const n = new Set(s);
                              if (e.target.checked) n.add(p.movimientoSemanalId);
                              else n.delete(p.movimientoSemanalId);
                              return n;
                            })
                          }
                        />
                      </td>
                      <td className="py-2.5">
                        <span className="font-medium">{p.nombre}</span>
                        <span className="block text-xs text-[var(--muted)]">{p.concepto}</span>
                      </td>
                      <td className="py-2.5 text-right tabular-nums">{formatMoney(p.pagado)}</td>
                      <td className="py-2 pl-4">
                        {!dividido ? (
                          <SelectParte
                            valor={ls[0]?.valorParte ?? PROPIO}
                            opciones={opciones}
                            conDividir
                            onChange={(v) => elegir(p.movimientoSemanalId, v)}
                            etiqueta={`Dinero de, ${p.nombre}`}
                          />
                        ) : (
                          <div className="flex flex-col gap-1.5">
                            {ls.map((x, i) => (
                              <div key={i} className="flex items-center gap-2">
                                <SelectParte
                                  valor={x.valorParte}
                                  opciones={opciones}
                                  sinPropio
                                  onChange={(v) =>
                                    setLineas((l) => ({ ...l, [p.movimientoSemanalId]: l[p.movimientoSemanalId].map((y, j) => (j === i ? { ...y, valorParte: v } : y)) }))
                                  }
                                  etiqueta={`Parte ${i + 1}, ${p.nombre}`}
                                />
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0.01"
                                  aria-label={`Monto ${i + 1}, ${p.nombre}`}
                                  value={x.monto}
                                  onChange={(e) =>
                                    setLineas((l) => ({
                                      ...l,
                                      [p.movimientoSemanalId]: l[p.movimientoSemanalId].map((y, j) => (j === i ? { ...y, monto: e.target.value } : y)),
                                    }))
                                  }
                                  className="w-32 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-right tabular-nums"
                                />
                                <button
                                  type="button"
                                  aria-label="Quitar"
                                  onClick={() => setLineas((l) => ({ ...l, [p.movimientoSemanalId]: l[p.movimientoSemanalId].filter((_, j) => j !== i) }))}
                                  className="rounded p-1.5 text-[var(--muted)] hover:bg-black/5"
                                >
                                  <Trash2 size={15} aria-hidden />
                                </button>
                              </div>
                            ))}
                            <button
                              type="button"
                              onClick={() => setLineas((l) => ({ ...l, [p.movimientoSemanalId]: [...l[p.movimientoSemanalId], { valorParte: "", monto: "" }] }))}
                              className="inline-flex w-fit items-center gap-1 text-xs font-semibold text-[var(--brand)]"
                            >
                              <Plus size={13} aria-hidden /> Agregar otra parte
                            </button>
                            {excedido && <span className="text-xs font-semibold text-red-700">Suma más de lo pagado.</span>}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-3 rounded-lg bg-black/[0.03] px-3 py-2.5 text-sm">
            {porParte.size === 0 ? (
              "Ningún pago con dinero de otra parte: al guardar no queda ningún préstamo de esta obra en la semana."
            ) : (
              <>
                Quedará:{" "}
                {[...porParte].map(([v, r], i) => (
                  <span key={v}>
                    {i > 0 && " · "}
                    <b>
                      {datos.obra.nombre} le debe {formatMoney(r.monto)} a {nombre(v)}
                    </b>{" "}
                    ({r.pagos} pago{r.pagos === 1 ? "" : "s"})
                  </span>
                ))}
              </>
            )}
          </p>
        </>
      )}
      {error && (
        <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">
          {error}
        </p>
      )}
      <div className="mt-4 flex gap-2.5">
        <button
          type="button"
          onClick={guardar}
          disabled={!datos || guardando || excedidos.length > 0 || incompletas}
          className="min-h-11 rounded-lg bg-[var(--brand)] px-4 text-sm font-semibold text-[var(--brand-foreground)] disabled:opacity-50"
        >
          {guardando ? "Guardando…" : "Guardar préstamos"}
        </button>
        <button type="button" onClick={onClose} className="min-h-11 rounded-lg border border-[var(--border)] px-4 text-sm font-semibold">
          Cancelar
        </button>
      </div>
    </dialog>
  );
}

function SelectParte({
  valor,
  opciones,
  onChange,
  etiqueta,
  conDividir,
  sinPropio,
}: {
  valor: string;
  opciones: OpcionParte[];
  onChange: (v: string) => void;
  etiqueta: string;
  conDividir?: boolean;
  sinPropio?: boolean;
}) {
  const obras = opciones.filter((o) => o.tipo === "OBRA");
  const otras = opciones.filter((o) => o.tipo !== "OBRA");
  return (
    <select
      aria-label={etiqueta}
      value={valor}
      onChange={(e) => onChange(e.target.value)}
      className={cn(
        "min-w-[200px] rounded-lg border bg-[var(--surface)] px-2.5 py-1.5 text-sm",
        valor ? "border-[var(--brand)] font-medium" : "border-[var(--border)] text-[var(--muted)]"
      )}
    >
      {sinPropio ? <option value="">Elige…</option> : <option value={PROPIO}>Su propio dinero</option>}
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
      {conDividir && <option value={DIVIDIR}>Dividir entre varios…</option>}
    </select>
  );
}
