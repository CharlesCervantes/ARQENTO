"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { ArrowLeft, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/dinero";
import { NOMBRE_CATEGORIA, type PorCategoria } from "@/lib/utilidades/calculo";
import type { DetalleUtilidad, FilaEstimacionUtilidad, FilaRetiroUtilidad } from "@/lib/server/utilidades";
import {
  cancelarRetiroAction,
  guardarSaldoInicialAction,
  registrarPagoClienteAction,
  registrarRetiroAction,
  type EstadoFormUtilidad,
} from "@/app/(app)/utilidades/actions";
import { ANILLO_FOCO, PANEL } from "@/components/dashboard/inicio/comun";
import { fuenteInicio } from "@/components/dashboard/inicio/fuente";
import { BOTON_BORDE, BOTON_OSCURO, BOTON_PILDORA, CAMPO, ETIQUETA, Mensaje } from "@/components/personal-obra/comun";

// Detalle de utilidades de una obra (diciembre 2026): de dónde sale la
// utilidad, cobros del cliente (con registro de pago), pagos por semana,
// saldo inicial (obras migradas) y retiros de utilidad.

const dinero = (n: number) => (n <= -0.005 ? `-${formatMoney(Math.abs(n))}` : formatMoney(Math.abs(n) < 0.005 ? 0 : n));
const fechaCorta = (iso: string) => {
  const [a, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, d)).toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
};
const METODO: Record<string, string> = {
  TRANSFERENCIA: "Transferencia",
  EFECTIVO: "Efectivo",
  TARJETA_DEBITO: "Tarjeta de débito",
  TARJETA_CREDITO: "Tarjeta de crédito",
};
const TH = "px-3 py-2.5 text-left text-[11px] font-bold tracking-[0.04em] text-[var(--i-tinta-2)] uppercase";
const TD = "px-3 py-2.5 text-sm";
const NUM = "text-right tabular-nums whitespace-nowrap";
const BOTON_CHICO =
  "inline-flex min-h-9 items-center rounded-full border border-[var(--i-linea)] bg-[var(--i-tarjeta)] px-3 text-[13px] font-bold hover:bg-[var(--i-suave)] disabled:opacity-60";

function Chip({ tono, children }: { tono: "ok" | "aviso" | "neutro" | "alerta"; children: React.ReactNode }) {
  const estilos = {
    ok: "bg-[var(--i-ok-suave)] text-[var(--i-ok)]",
    aviso: "bg-[var(--i-aviso-suave)] text-[var(--i-aviso)]",
    alerta: "bg-[var(--i-alerta-suave)] text-[var(--i-alerta)]",
    neutro: "bg-[var(--i-suave)] text-[var(--i-tinta-2)]",
  };
  return <span className={cn("inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold", estilos[tono])}>{children}</span>;
}

export function DetalleUtilidadView({ detalle, hoy }: { detalle: DetalleUtilidad; hoy: string }) {
  const { proyecto, resumen: r } = detalle;
  const [pagando, setPagando] = useState<FilaEstimacionUtilidad | null>(null);
  const escala = Math.max(r.cobrado + r.saldoInicialCobrado, r.egresos, 1);
  const ancho = (n: number) => `${Math.min(Math.abs(n) / escala, 1) * 100}%`;
  const admNomina = (p: PorCategoria) => p.ADMINISTRACION + p.NOMINA;

  const barras: { etiqueta: string; valor: number; tipo: "ingreso" | "resta" | "neto" }[] = [
    { etiqueta: "Cobrado al cliente", valor: r.cobrado, tipo: "ingreso" },
    { etiqueta: "− IVA cobrado", valor: -r.ivaCobrado, tipo: "resta" },
    ...(r.saldoInicialCobrado ? [{ etiqueta: "+ Saldo inicial cobrado", valor: r.saldoInicialCobrado, tipo: "ingreso" as const }] : []),
    { etiqueta: "= Ingreso neto", valor: r.ingresoNeto, tipo: "neto" },
    ...(["MANO_OBRA", "GASTOS", "ADMINISTRACION", "NOMINA", "OTROS"] as const)
      .filter((c) => c !== "OTROS" || r.pagado.OTROS)
      .map((c) => ({ etiqueta: `− ${NOMBRE_CATEGORIA[c]}`, valor: -r.pagado[c], tipo: "resta" as const })),
    ...(r.saldoInicialPagado ? [{ etiqueta: "− Saldo inicial pagado", valor: -r.saldoInicialPagado, tipo: "resta" as const }] : []),
  ];

  return (
    <div className={cn("inicio font-medium", fuenteInicio.variable)}>
      <div className="flex flex-col gap-5">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <Link href="/utilidades" className={cn("inline-flex items-center gap-1 text-[13px] font-semibold text-[var(--i-tinta-2)] hover:underline", ANILLO_FOCO)}>
              <ArrowLeft size={14} aria-hidden /> Utilidades por obra
            </Link>
            <h1 className="mt-1 text-[30px] leading-9 font-extrabold tracking-[-0.02em] max-sm:text-[26px]">{proyecto.nombre}</h1>
            <p className="mt-1.5 text-sm text-[var(--i-tinta-2)]">
              Al {fechaCorta(hoy)}
              {detalle.migrada ? " · obra migrada de Excel" : " · histórico completo en ARQENTO"}
            </p>
          </div>
          <a href="#retiros" className={cn(BOTON_PILDORA, BOTON_OSCURO, ANILLO_FOCO)}>
            Registrar retiro de utilidad
          </a>
        </header>

        {detalle.historicoIncompleto && (
          <p role="note" className="rounded-2xl bg-[var(--i-aviso-suave)] px-4 py-3 text-sm font-semibold text-[var(--i-aviso)]">
            Histórico incompleto: esta obra viene de Excel y falta su saldo inicial. Las cifras de abajo son solo desde que
            entró a ARQENTO. <a href="#saldo-inicial" className="underline underline-offset-4">Capturar saldo inicial</a>
          </p>
        )}

        <div className="flex flex-wrap items-start gap-5">
          <section aria-label="De dónde sale la utilidad" className={cn(PANEL, "flex min-w-0 flex-[999_1_620px] flex-col gap-3.5 p-6")}>
            <h2 className="text-base font-extrabold">De dónde sale la utilidad</h2>
            <div className="grid grid-cols-[minmax(150px,230px)_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2.5 text-sm max-sm:grid-cols-[1fr_auto]">
              {barras.map((b) => (
                <div key={b.etiqueta} className="contents">
                  <span className={cn(b.tipo === "neto" ? "font-bold" : b.tipo === "resta" && "text-[var(--i-tinta-2)]")}>{b.etiqueta}</span>
                  <div className="h-[18px] rounded bg-[var(--i-suave)] max-sm:hidden" aria-hidden>
                    <div
                      className={cn(
                        "h-[18px] rounded",
                        b.tipo === "resta" ? "bg-[var(--i-alerta)] opacity-70" : "bg-[var(--i-grafito)]"
                      )}
                      style={{ width: ancho(b.valor) }}
                    />
                  </div>
                  <span className={cn(NUM, b.tipo === "neto" ? "font-bold" : b.tipo === "resta" && "text-[var(--i-tinta-2)]")}>
                    {dinero(b.valor)}
                  </span>
                </div>
              ))}
            </div>
            <div className="flex items-baseline justify-between border-t border-[var(--i-tinta)] pt-3">
              <span className="text-[15px] font-extrabold">Utilidad real</span>
              <span className={cn("text-2xl font-extrabold tabular-nums", r.utilidadReal < 0 && "text-[var(--i-alerta)]")}>
                {dinero(r.utilidadReal)}
              </span>
            </div>
            {r.utilidadReal < 0 && r.porCobrar > 0 && (
              <p className="text-[13px] text-[var(--i-tinta-2)]">
                Está en negativo porque hay estimaciones emitidas que el cliente todavía no paga ({dinero(r.porCobrar)} sin IVA).
              </p>
            )}
          </section>

          <aside aria-label="Resumen" className="flex min-w-0 flex-[1_1_320px] flex-col gap-4">
            <div className="rounded-[22px] bg-[var(--i-grafito)] p-5 text-[var(--i-grafito-tinta)] shadow-[var(--i-sombra)]">
              <p className="text-[13px] font-semibold opacity-80">Disponible para cobrar</p>
              <p className="mt-1.5 text-[26px] font-extrabold tabular-nums">{dinero(r.disponible)}</p>
              <p className="mt-1 text-xs opacity-75">
                Utilidad real {r.utilidadReal < 0 ? "(negativa: cuenta como $0)" : ""} − retiros ({dinero(r.retirado)})
              </p>
            </div>
            <div className={cn(PANEL, "flex flex-col gap-2 p-5 text-sm")}>
              <p className="text-[13px] font-semibold text-[var(--i-tinta-2)]">Proyección (informativa)</p>
              <Fila etiqueta="Utilidad real" valor={r.utilidadReal} />
              <Fila etiqueta="+ Por cobrar (sin IVA)" valor={r.porCobrar} />
              <Fila etiqueta="− Por pagar (Reporte General)" valor={-r.porPagar} />
              <div className="flex justify-between border-t border-[var(--i-linea)] pt-2 font-extrabold">
                <span>Utilidad proyectada</span>
                <span className="tabular-nums">{dinero(r.proyectada)}</span>
              </div>
              {r.margen !== null && r.utilidadReal >= 0 && (
                <p className="text-xs text-[var(--i-tinta-3)]">Margen real: {(r.margen * 100).toFixed(1)} % del ingreso neto</p>
              )}
            </div>
          </aside>
        </div>

        <div className="flex flex-wrap items-start gap-5">
          <section aria-label="Cobros del cliente" className={cn(PANEL, "min-w-0 flex-[1_1_520px] overflow-hidden")}>
            <h2 className="px-5 pt-4 pb-2 text-base font-extrabold">Cobros del cliente · estimaciones</h2>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse">
                <thead className="border-b border-[var(--i-linea)]">
                  <tr>
                    <th className={TH}>Estimación</th>
                    <th className={TH}>Estado</th>
                    <th className={cn(TH, "text-right")}>Importe</th>
                    <th className={cn(TH, "text-right")}>Cobrado</th>
                  </tr>
                </thead>
                <tbody>
                  {detalle.estimaciones.map((e) => (
                    <tr key={e.estimacionClienteId} className="border-b border-[var(--i-linea)] last:border-0">
                      <td className={TD}>
                        <span className="font-semibold">Est. {e.numero ?? "—"}</span>
                        <span className="block text-xs text-[var(--i-tinta-3)]">
                          S{e.semana} · {e.capa === "PRIVADO" ? "Priv." : "General"}
                        </span>
                      </td>
                      <td className={TD}>
                        {e.estado === "COBRADA" ? (
                          <Chip tono="ok">Cobrada</Chip>
                        ) : e.estado === "PARCIAL" ? (
                          <Chip tono="aviso">Parcial</Chip>
                        ) : (
                          <Chip tono="aviso">Por cobrar</Chip>
                        )}
                      </td>
                      <td className={cn(TD, NUM)}>{dinero(e.total)}</td>
                      <td className={cn(TD, NUM)}>
                        <span className="inline-flex items-center gap-2.5">
                          {dinero(e.cobrado)}
                          {e.porCobrar > 0 && (
                            <button type="button" onClick={() => setPagando(e)} className={cn(BOTON_CHICO, ANILLO_FOCO)}>
                              Registrar pago
                            </button>
                          )}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {detalle.estimaciones.length === 0 && (
                    <tr>
                      <td colSpan={4} className={cn(TD, "py-6 text-center text-[var(--i-tinta-2)]")}>
                        No hay estimaciones emitidas en ARQENTO.
                      </td>
                    </tr>
                  )}
                </tbody>
                {detalle.estimaciones.length > 0 && (
                  <tfoot className="border-t border-[var(--i-tinta)]">
                    <tr>
                      <td colSpan={2} className={cn(TD, "font-extrabold")}>
                        Total (con IVA)
                      </td>
                      <td className={cn(TD, NUM, "font-bold")}>{dinero(detalle.estimaciones.reduce((t, e) => t + e.total, 0))}</td>
                      <td className={cn(TD, NUM, "font-bold")}>{dinero(r.cobrado)}</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </section>

          <section aria-label="Pagos de la obra" className={cn(PANEL, "min-w-0 flex-[1_1_620px] overflow-hidden")}>
            <h2 className="px-5 pt-4 pb-2 text-base font-extrabold">Pagos de la obra · por semana</h2>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] border-collapse">
                <thead className="border-b border-[var(--i-linea)]">
                  <tr>
                    <th className={TH}>Semana</th>
                    <th className={cn(TH, "text-right")}>Mano de obra</th>
                    <th className={cn(TH, "text-right")}>Gastos</th>
                    <th className={cn(TH, "text-right")}>Adm. / Nómina</th>
                    {r.pagado.OTROS > 0 && <th className={cn(TH, "text-right")}>Otros</th>}
                    <th className={cn(TH, "text-right")}>Pagado</th>
                    <th className={cn(TH, "text-right")}>Pendiente</th>
                  </tr>
                </thead>
                <tbody>
                  {detalle.semanas.map((s) => {
                    const pagado = Object.values(s.pagado).reduce((t, x) => t + x, 0);
                    const pendiente = Object.values(s.pendiente).reduce((t, x) => t + x, 0);
                    return (
                      <tr key={s.semanaId} className="border-b border-[var(--i-linea)] last:border-0">
                        <td className={cn(TD, "font-semibold")}>S{s.numero}</td>
                        <td className={cn(TD, NUM)}>{dinero(s.pagado.MANO_OBRA)}</td>
                        <td className={cn(TD, NUM)}>{dinero(s.pagado.GASTOS)}</td>
                        <td className={cn(TD, NUM)}>{dinero(admNomina(s.pagado))}</td>
                        {r.pagado.OTROS > 0 && <td className={cn(TD, NUM)}>{dinero(s.pagado.OTROS)}</td>}
                        <td className={cn(TD, NUM, "font-semibold")}>{dinero(pagado)}</td>
                        <td className={cn(TD, NUM, pendiente > 0 ? "text-[var(--i-aviso)]" : "text-[var(--i-tinta-3)]")}>
                          {pendiente > 0 ? dinero(pendiente) : "—"}
                        </td>
                      </tr>
                    );
                  })}
                  {detalle.semanas.length === 0 && (
                    <tr>
                      <td colSpan={7} className={cn(TD, "py-6 text-center text-[var(--i-tinta-2)]")}>
                        Sin pagos en ARQENTO.
                      </td>
                    </tr>
                  )}
                </tbody>
                {detalle.semanas.length > 0 && (
                  <tfoot className="border-t border-[var(--i-tinta)]">
                    <tr>
                      <td className={cn(TD, "font-extrabold")}>Total</td>
                      <td className={cn(TD, NUM, "font-bold")}>{dinero(r.pagado.MANO_OBRA)}</td>
                      <td className={cn(TD, NUM, "font-bold")}>{dinero(r.pagado.GASTOS)}</td>
                      <td className={cn(TD, NUM, "font-bold")}>{dinero(admNomina(r.pagado))}</td>
                      {r.pagado.OTROS > 0 && <td className={cn(TD, NUM, "font-bold")}>{dinero(r.pagado.OTROS)}</td>}
                      <td className={cn(TD, NUM, "font-extrabold")}>{dinero(r.pagadoArqento)}</td>
                      <td className={cn(TD, NUM, "font-bold")}>{dinero(r.porPagar)}</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
            <p className="px-5 py-3 text-xs text-[var(--i-tinta-3)]">
              Solo cuenta lo pagado (liquidado o con fondo puente). Lo pendiente entra en la proyección.
            </p>
          </section>
        </div>

        <SaldoInicial detalle={detalle} hoy={hoy} />
        <Retiros proyectoId={proyecto.id} retiros={detalle.retiros} disponible={r.disponible} hoy={hoy} />
      </div>
      {pagando && <ModalPago proyectoId={proyecto.id} estimacion={pagando} hoy={hoy} onClose={() => setPagando(null)} />}
    </div>
  );
}

function Fila({ etiqueta, valor }: { etiqueta: string; valor: number }) {
  return (
    <div className="flex justify-between gap-3">
      <span>{etiqueta}</span>
      <span className="tabular-nums">{dinero(valor)}</span>
    </div>
  );
}

function ModalPago({ proyectoId, estimacion, hoy, onClose }: { proyectoId: string; estimacion: FilaEstimacionUtilidad; hoy: string; onClose: () => void }) {
  const [estado, accion, enviando] = useActionState<EstadoFormUtilidad, FormData>(
    registrarPagoClienteAction.bind(null, proyectoId, estimacion.capaRealId),
    undefined
  );
  const dialogo = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialogo.current?.showModal();
  }, []);
  const [visto, setVisto] = useState(estado);
  if (estado !== visto) {
    setVisto(estado);
    if (estado?.ok) onClose();
  }
  return (
    <dialog
      ref={dialogo}
      onClose={onClose}
      aria-labelledby="titulo-pago"
      className="inicio m-auto w-full max-w-md rounded-[22px] bg-[var(--i-tarjeta)] p-6 text-[var(--i-tinta)] shadow-[var(--i-sombra)] backdrop:bg-black/40"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="titulo-pago" className="text-lg font-extrabold">
            Registrar pago · Est. {estimacion.numero}
          </h2>
          <p className="mt-1 text-sm text-[var(--i-tinta-2)]">
            Saldo pendiente: {dinero(estimacion.porCobrar)} (con IVA). Puede ser un pago parcial.
          </p>
        </div>
        <button type="button" onClick={onClose} aria-label="Cerrar" className={cn("rounded-full p-2 hover:bg-[var(--i-suave)]", ANILLO_FOCO)}>
          <X size={18} aria-hidden />
        </button>
      </div>
      <form action={accion} className="mt-4 flex flex-col gap-3">
        <div>
          <label htmlFor="pago-monto" className={ETIQUETA}>
            Monto recibido
          </label>
          <input id="pago-monto" name="monto" type="number" step="0.01" min="0.01" max={estimacion.porCobrar} required className={CAMPO} />
        </div>
        <div>
          <label htmlFor="pago-fecha" className={ETIQUETA}>
            Fecha
          </label>
          <input id="pago-fecha" name="fecha" type="date" required defaultValue={hoy} className={CAMPO} />
        </div>
        <div>
          <label htmlFor="pago-referencia" className={ETIQUETA}>
            Referencia (opcional)
          </label>
          <input id="pago-referencia" name="referencia" className={CAMPO} />
        </div>
        <div>
          <label htmlFor="pago-notas" className={ETIQUETA}>
            Notas (opcional)
          </label>
          <input id="pago-notas" name="notas" className={CAMPO} />
        </div>
        <p className="text-xs text-[var(--i-tinta-3)]">
          Es el mismo pago que en Cliente Priv. de la obra; cuenta receptora y comprobante se completan desde Contabilidad.
        </p>
        <Mensaje estado={estado} />
        <div className="flex gap-2.5 pt-1">
          <button type="submit" disabled={enviando} className={cn(BOTON_PILDORA, BOTON_OSCURO, ANILLO_FOCO)}>
            {enviando ? "Registrando…" : "Registrar pago"}
          </button>
          <button type="button" onClick={onClose} className={cn(BOTON_PILDORA, BOTON_BORDE, ANILLO_FOCO)}>
            Cancelar
          </button>
        </div>
      </form>
    </dialog>
  );
}

function SaldoInicial({ detalle, hoy }: { detalle: DetalleUtilidad; hoy: string }) {
  const saldo = detalle.saldoInicial;
  const [editando, setEditando] = useState(false);
  const [estado, accion, enviando] = useActionState<EstadoFormUtilidad, FormData>(
    guardarSaldoInicialAction.bind(null, detalle.proyecto.id),
    undefined
  );
  const [visto, setVisto] = useState(estado);
  if (estado !== visto) {
    setVisto(estado);
    if (estado?.ok) setEditando(false);
  }
  // Solo obras migradas o que ya lo tienen; en las demás queda a un clic.
  if (!detalle.migrada && !saldo && !editando) {
    return (
      <p className="text-[13px] text-[var(--i-tinta-3)]">
        ¿Esta obra tuvo cobros o pagos antes de ARQENTO?{" "}
        <button type="button" onClick={() => setEditando(true)} className={cn("font-semibold underline underline-offset-4", ANILLO_FOCO)}>
          Capturar saldo inicial
        </button>
      </p>
    );
  }
  const ref = detalle.referenciaSaldoInicial;
  return (
    <section id="saldo-inicial" aria-label="Saldo inicial" className={cn(PANEL, "flex scroll-mt-6 flex-col gap-3 p-6")}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-extrabold">Saldo inicial · antes de ARQENTO</h2>
        {saldo && !editando && (
          <button type="button" onClick={() => setEditando(true)} className={cn(BOTON_CHICO, ANILLO_FOCO)}>
            Corregir
          </button>
        )}
      </div>
      {saldo && !editando ? (
        <div className="grid grid-cols-3 gap-4 text-sm max-sm:grid-cols-1">
          <Dato etiqueta="Cobrado sin IVA" valor={dinero(saldo.cobradoSinIva)} />
          <Dato etiqueta="Pagado" valor={dinero(saldo.pagado)} />
          <Dato etiqueta="Hasta" valor={fechaCorta(saldo.fechaCorte)} />
          {saldo.notas && <p className="col-span-full text-[13px] text-[var(--i-tinta-2)]">{saldo.notas}</p>}
          <p className="col-span-full text-xs text-[var(--i-tinta-3)]">
            Capturado por {saldo.actualizadoPor}. Cada corrección queda en la bitácora.
          </p>
        </div>
      ) : (
        <form action={accion} className="flex flex-col gap-3">
          <p className="text-[13px] text-[var(--i-tinta-2)]">
            Lo que el cliente pagó (sin IVA) y lo que se pagó en la obra hasta antes de usar ARQENTO, según los Excel.
            {ref && (
              <>
                {" "}
                Referencia: las {ref.estimaciones} estimaciones importadas con fecha de pago suman {dinero(ref.importe)} sin IVA.
              </>
            )}
          </p>
          <div className="grid grid-cols-[repeat(3,minmax(0,1fr))] gap-3 max-sm:grid-cols-1">
            <div>
              <label htmlFor="si-cobrado" className={ETIQUETA}>
                Cobrado sin IVA
              </label>
              <input id="si-cobrado" name="cobradoSinIva" type="number" step="0.01" min="0" required defaultValue={saldo?.cobradoSinIva} className={CAMPO} />
            </div>
            <div>
              <label htmlFor="si-pagado" className={ETIQUETA}>
                Pagado
              </label>
              <input id="si-pagado" name="pagado" type="number" step="0.01" min="0" required defaultValue={saldo?.pagado} className={CAMPO} />
            </div>
            <div>
              <label htmlFor="si-fecha" className={ETIQUETA}>
                Hasta (fecha de corte)
              </label>
              <input id="si-fecha" name="fechaCorte" type="date" required defaultValue={saldo?.fechaCorte ?? hoy} className={CAMPO} />
            </div>
          </div>
          <div>
            <label htmlFor="si-notas" className={ETIQUETA}>
              Notas (opcional)
            </label>
            <input id="si-notas" name="notas" defaultValue={saldo?.notas ?? ""} placeholder="De dónde salen las cifras" className={CAMPO} />
          </div>
          <Mensaje estado={estado} />
          <div className="flex gap-2.5">
            <button type="submit" disabled={enviando} className={cn(BOTON_PILDORA, BOTON_OSCURO, ANILLO_FOCO)}>
              {enviando ? "Guardando…" : "Guardar saldo inicial"}
            </button>
            {(saldo || !detalle.migrada) && (
              <button type="button" onClick={() => setEditando(false)} className={cn(BOTON_PILDORA, BOTON_BORDE, ANILLO_FOCO)}>
                Cancelar
              </button>
            )}
          </div>
        </form>
      )}
    </section>
  );
}

function Dato({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <div>
      <p className="text-[13px] text-[var(--i-tinta-2)]">{etiqueta}</p>
      <p className="mt-0.5 text-lg font-extrabold tabular-nums">{valor}</p>
    </div>
  );
}

function Retiros({ proyectoId, retiros, disponible, hoy }: { proyectoId: string; retiros: FilaRetiroUtilidad[]; disponible: number; hoy: string }) {
  const [estado, accion, enviando] = useActionState<EstadoFormUtilidad, FormData>(registrarRetiroAction.bind(null, proyectoId), undefined);
  const [monto, setMonto] = useState("");
  const [visto, setVisto] = useState(estado);
  if (estado !== visto) {
    setVisto(estado);
    if (estado?.ok) setMonto("");
  }
  const excede = Number(monto) > 0 && Number(monto) > Math.max(disponible, 0);
  return (
    <section id="retiros" aria-label="Retiros de utilidad" className={cn(PANEL, "flex scroll-mt-6 flex-col gap-4 p-6")}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-extrabold">Retiros de utilidad</h2>
        <p className="text-[13px] text-[var(--i-tinta-2)]">Cada retiro queda en la bitácora; se cancela, no se borra</p>
      </div>
      {retiros.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[var(--i-linea)] p-4 text-center text-sm text-[var(--i-tinta-2)]">
          Aún no hay retiros registrados en esta obra.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse">
            <thead className="border-b border-[var(--i-linea)]">
              <tr>
                <th className={TH}>Fecha</th>
                <th className={cn(TH, "text-right")}>Monto</th>
                <th className={TH}>Forma de pago</th>
                <th className={TH}>Notas</th>
                <th className={TH}>Registró</th>
                <th className={TH}>
                  <span className="sr-only">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {retiros.map((r) => (
                <FilaRetiro key={r.id} proyectoId={proyectoId} retiro={r} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      <form action={accion} className="grid grid-cols-[repeat(4,minmax(0,1fr))_auto] items-end gap-3 border-t border-[var(--i-linea)] pt-4 max-lg:grid-cols-2 max-sm:grid-cols-1">
        <div>
          <label htmlFor="retiro-fecha" className={ETIQUETA}>
            Fecha
          </label>
          <input id="retiro-fecha" name="fecha" type="date" required defaultValue={hoy} className={CAMPO} />
        </div>
        <div>
          <label htmlFor="retiro-monto" className={ETIQUETA}>
            Monto
          </label>
          <input
            id="retiro-monto"
            name="monto"
            type="number"
            step="0.01"
            min="0.01"
            required
            value={monto}
            onChange={(e) => setMonto(e.target.value)}
            className={CAMPO}
          />
        </div>
        <div>
          <label htmlFor="retiro-metodo" className={ETIQUETA}>
            Forma de pago
          </label>
          <select id="retiro-metodo" name="metodoPago" defaultValue="TRANSFERENCIA" className={CAMPO}>
            {Object.entries(METODO).map(([v, t]) => (
              <option key={v} value={v}>
                {t}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="retiro-notas" className={ETIQUETA}>
            Nota
          </label>
          <input id="retiro-notas" name="notas" placeholder="Opcional" className={CAMPO} />
        </div>
        <button type="submit" disabled={enviando} className={cn(BOTON_PILDORA, BOTON_OSCURO, ANILLO_FOCO)}>
          {enviando ? "Registrando…" : "Registrar"}
        </button>
      </form>
      {excede && (
        <p role="status" className="text-[13px] font-semibold text-[var(--i-aviso)]">
          El monto es mayor al disponible ({dinero(Math.max(disponible, 0))}). Se puede registrar, pero el disponible quedará en
          negativo.
        </p>
      )}
      <Mensaje estado={estado} />
    </section>
  );
}

function FilaRetiro({ proyectoId, retiro }: { proyectoId: string; retiro: FilaRetiroUtilidad }) {
  const [cancelando, setCancelando] = useState(false);
  const [estado, accion, enviando] = useActionState<EstadoFormUtilidad, FormData>(
    cancelarRetiroAction.bind(null, proyectoId, retiro.id),
    undefined
  );
  const cancelado = retiro.estatus === "CANCELADO";
  return (
    <>
      <tr className={cn("border-b border-[var(--i-linea)]", cancelado && "text-[var(--i-tinta-3)]")}>
        <td className={TD}>{fechaCorta(retiro.fecha)}</td>
        <td className={cn(TD, NUM, "font-semibold", cancelado && "line-through")}>{dinero(retiro.monto)}</td>
        <td className={TD}>{METODO[retiro.metodoPago] ?? retiro.metodoPago}</td>
        <td className={TD}>
          {retiro.notas ?? "—"}
          {cancelado && (
            <span className="mt-0.5 block text-xs">
              <Chip tono="neutro">Cancelado</Chip> {retiro.motivoCancelacion}
              {retiro.canceladoPor ? ` · ${retiro.canceladoPor}` : ""}
            </span>
          )}
        </td>
        <td className={TD}>{retiro.registradoPor}</td>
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
          <td colSpan={6} className={TD}>
            <form action={accion} className="flex flex-wrap items-end gap-2.5">
              <div className="min-w-[240px] flex-1">
                <label htmlFor={`motivo-${retiro.id}`} className={ETIQUETA}>
                  Motivo de la cancelación
                </label>
                <input id={`motivo-${retiro.id}`} name="motivo" required minLength={3} className={CAMPO} />
              </div>
              <button type="submit" disabled={enviando} className={cn(BOTON_PILDORA, BOTON_OSCURO, ANILLO_FOCO)}>
                {enviando ? "Cancelando…" : "Cancelar retiro"}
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
