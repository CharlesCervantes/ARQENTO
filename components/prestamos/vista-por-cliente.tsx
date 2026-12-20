"use client";

import { useState } from "react";
import { ChevronLeft } from "lucide-react";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/dinero";
import type { PanelPrestamos } from "@/lib/server/prestamos";
import { ANILLO_FOCO, PANEL } from "@/components/dashboard/inicio/comun";

// Préstamos por cliente (diciembre 2026). Primero lo simple: una tarjeta por
// cliente con cuánto le deben o debe contra los demás. Al entrar, sus obras,
// lo que deben con otros obra por obra (con Liquidar) y lo interno entre sus
// propias obras, que no cuenta contra otros clientes.

type Par = PanelPrestamos["pares"][number];
type Grupo = PanelPrestamos["grupos"][number];

const dinero = (n: number) => formatMoney(Math.abs(n) < 0.005 ? 0 : Math.abs(n));
// Con signo (diciembre 2026): + le deben, − debe; así se ve que el total del
// cliente es la suma de sus obras.
const conSigno = (n: number) => (Math.abs(n) < 0.005 ? formatMoney(0) : `${n > 0 ? "+" : "−"}${formatMoney(Math.abs(n))}`);
const TH = "px-3 py-2.5 text-left text-[11px] font-bold tracking-[0.04em] text-[var(--i-tinta-2)] uppercase";
const TD = "px-3 py-2.5 text-sm";
const NUM = "text-right tabular-nums whitespace-nowrap";
const BOTON_CHICO =
  "inline-flex min-h-9 items-center rounded-full border border-[var(--i-linea)] bg-[var(--i-tarjeta)] px-3 text-[13px] font-bold hover:bg-[var(--i-suave)]";
const ENLACE = "text-[13px] font-bold text-[var(--i-tinta-2)] underline underline-offset-2 hover:text-[var(--i-tinta)]";
const TIPO: Record<string, string> = { PERSONA: "persona", CLIENTE: "cliente", OBRA_EXTERNA: "obra fuera de ARQENTO", OBRA: "obra sin cliente" };

function TextoSaldo({ saldo }: { saldo: number }) {
  if (Math.abs(saldo) < 0.005) return <span className="text-[var(--i-tinta-2)]">A mano con los demás</span>;
  return <span>{saldo > 0 ? "le deben" : "debe"}</span>;
}

export function VistaPorCliente({
  panel,
  onVerPar,
  onVerGrupo,
  onLiquidarPar,
}: {
  panel: PanelPrestamos;
  onVerPar: (a: string, b: string, nombre: string) => void;
  onVerGrupo: (partes: string[], nombre: string) => void;
  onLiquidarPar: (p: Par) => void;
}) {
  const [elegido, setElegido] = useState<string | null>(null);
  const grupoDe = (parteId: string) => panel.grupoDeParte[parteId] ?? `parte:${parteId}`;
  const internoDe = (gid: string) =>
    panel.pares.filter((p) => grupoDe(p.deudorId) === gid && grupoDe(p.acreedorId) === gid).reduce((t, p) => t + p.saldo, 0);
  const grupo = panel.grupos.find((g) => g.grupoId === elegido) ?? null;

  if (grupo) {
    return <DetalleGrupo grupo={grupo} panel={panel} grupoDe={grupoDe} onVolver={() => setElegido(null)} onVerPar={onVerPar} onVerGrupo={onVerGrupo} onLiquidarPar={onLiquidarPar} />;
  }

  return (
    <>
      <section aria-label="Posición de cada cliente" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-base font-extrabold">Posición de cada cliente</h2>
          <p className="text-[13px] text-[var(--i-tinta-2)]">Suma de todas sus obras · entra para ver el detalle</p>
        </div>
        {panel.grupos.length === 0 ? (
          <p className={cn(PANEL, "p-5 text-sm text-[var(--i-tinta-2)]")}>Todos están a mano: nadie le debe a nadie.</p>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-3">
            {panel.grupos.map((g) => {
              const interno = internoDe(g.grupoId);
              return (
                <button
                  key={g.grupoId}
                  type="button"
                  onClick={() => setElegido(g.grupoId)}
                  className={cn(PANEL, "p-4 text-left transition-colors hover:bg-[var(--i-suave)]", ANILLO_FOCO)}
                >
                  <p className="truncate text-[13px] font-bold">
                    {g.nombre}
                    {!g.esCliente && TIPO[g.tipo] && <span className="font-medium text-[var(--i-tinta-3)]"> · {TIPO[g.tipo]}</span>}
                  </p>
                  {g.razonSocial && <p className="truncate text-xs text-[var(--i-tinta-3)]">{g.razonSocial}</p>}
                  <p className={cn("mt-1.5 text-xl font-extrabold tabular-nums", g.saldo > 0 ? "text-[var(--i-ok)]" : g.saldo < 0 ? "text-[var(--i-alerta)]" : "")}>
                    {dinero(g.saldo)}
                  </p>
                  <p className="text-xs text-[var(--i-tinta-2)]">
                    <TextoSaldo saldo={g.saldo} />
                  </p>
                  {interno > 0 && <p className="mt-1 text-xs text-[var(--i-tinta-3)]">Entre sus obras: {dinero(interno)}</p>}
                </button>
              );
            })}
          </div>
        )}
      </section>

      <section aria-label="Quién le debe a quién, por cliente" className={cn(PANEL, "overflow-hidden")}>
        <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 pt-4 pb-2">
          <h2 className="text-base font-extrabold">Quién le debe a quién</h2>
          <p className="text-[13px] text-[var(--i-tinta-2)]">Cliente contra cliente, ya compensado · se liquida obra por obra en el detalle</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] border-collapse">
            <thead className="border-b border-[var(--i-linea)]">
              <tr>
                <th className={TH}>Debe</th>
                <th className={TH}>A</th>
                <th className={cn(TH, "text-right")}>Saldo</th>
                <th className={TH}>
                  <span className="sr-only">Detalle</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {panel.paresGrupo.map((p) => (
                <tr key={`${p.deudorId}-${p.acreedorId}`} className="border-b border-[var(--i-linea)] last:border-0">
                  <td className={cn(TD, "font-bold")}>{p.deudor}</td>
                  <td className={cn(TD, "font-bold")}>{p.acreedor}</td>
                  <td className={cn(TD, NUM, "font-extrabold")}>{dinero(p.saldo)}</td>
                  <td className={cn(TD, "text-right")}>
                    <button type="button" onClick={() => setElegido(p.deudorId)} className={cn(BOTON_CHICO, ANILLO_FOCO)}>
                      Ver detalle
                    </button>
                  </td>
                </tr>
              ))}
              {panel.paresGrupo.length === 0 && (
                <tr>
                  <td colSpan={4} className={cn(TD, "py-6 text-center text-[var(--i-tinta-2)]")}>
                    Entre clientes nadie le debe a nadie.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

function DetalleGrupo({
  grupo,
  panel,
  grupoDe,
  onVolver,
  onVerPar,
  onVerGrupo,
  onLiquidarPar,
}: {
  grupo: Grupo;
  panel: PanelPrestamos;
  grupoDe: (parteId: string) => string;
  onVolver: () => void;
  onVerPar: (a: string, b: string, nombre: string) => void;
  onVerGrupo: (partes: string[], nombre: string) => void;
  onLiquidarPar: (p: Par) => void;
}) {
  const gid = grupo.grupoId;
  const posicion = new Map(panel.posiciones.map((p) => [p.parteId, p]));
  const conOtros = panel.pares.filter((p) => (grupoDe(p.deudorId) === gid) !== (grupoDe(p.acreedorId) === gid));
  const internos = panel.pares.filter((p) => grupoDe(p.deudorId) === gid && grupoDe(p.acreedorId) === gid);
  const conSaldo = grupo.partes.filter((id) => posicion.has(id)).sort((a, b) => posicion.get(b)!.saldo - posicion.get(a)!.saldo);
  // Lo interno entre sus obras se compensa al sumar: la suma de sus partes es
  // exactamente su saldo contra los demás.
  const suma = conSaldo.map((id) => posicion.get(id)!);

  return (
    <>
      <section className="flex flex-col gap-3">
        <button type="button" onClick={onVolver} className={cn("inline-flex w-fit items-center gap-1 text-[13px] font-bold text-[var(--i-tinta-2)] hover:text-[var(--i-tinta)]", ANILLO_FOCO)}>
          <ChevronLeft size={16} aria-hidden /> Todos los clientes
        </button>
        <div className={cn(PANEL, "flex flex-wrap items-end justify-between gap-4 p-5")}>
          <div>
            <h2 className="text-xl font-extrabold">{grupo.nombre}</h2>
            {grupo.razonSocial && <p className="text-[13px] text-[var(--i-tinta-2)]">{grupo.razonSocial}</p>}
            <p className={cn("mt-2 text-2xl font-extrabold tabular-nums", grupo.saldo > 0 ? "text-[var(--i-ok)]" : grupo.saldo < 0 ? "text-[var(--i-alerta)]" : "")}>
              {dinero(grupo.saldo)} <span className="text-sm font-bold text-[var(--i-tinta-2)]"><TextoSaldo saldo={grupo.saldo} /></span>
            </p>
            {suma.length > 1 && (
              <p className="mt-1.5 max-w-3xl text-[13px] leading-6 text-[var(--i-tinta-2)] tabular-nums">
                {suma.map((p, i) => (
                  <span key={p.parteId}>
                    {i > 0 && " "}
                    {p.nombre} <span className={p.saldo > 0 ? "font-bold text-[var(--i-ok)]" : "font-bold text-[var(--i-alerta)]"}>{conSigno(p.saldo)}</span>
                  </span>
                ))}
                {" = "}
                <span className="font-bold text-[var(--i-tinta)]">{conSigno(grupo.saldo)}</span>
              </p>
            )}
          </div>
          <button type="button" onClick={() => onVerGrupo(grupo.partes, grupo.nombre)} className={cn(BOTON_CHICO, ANILLO_FOCO)}>
            Ver todos sus movimientos
          </button>
        </div>
        {conSaldo.length > 0 && (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-3">
            {conSaldo.map((id) => {
              const p = posicion.get(id)!;
              return (
                <div key={id} className={cn(PANEL, "p-4")}>
                  <p className="truncate text-[13px] font-bold">{p.nombre}</p>
                  <p className={cn("mt-1 text-lg font-extrabold tabular-nums", p.saldo > 0 ? "text-[var(--i-ok)]" : "text-[var(--i-alerta)]")}>{conSigno(p.saldo)}</p>
                  <p className="text-xs text-[var(--i-tinta-2)]">{p.saldo > 0 ? "le deben" : "debe"}{internos.length > 0 ? " (incluye lo interno)" : ""}</p>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <TablaPares
        titulo="Con otros clientes y personas"
        nota="Obra por obra · Liquidar acepta pagos parciales"
        pares={conOtros}
        vacio="No debe ni le deben fuera de sus obras."
        onVerPar={onVerPar}
        onLiquidarPar={onLiquidarPar}
      />
      <TablaPares
        titulo="Entre sus propias obras"
        nota="No cuenta contra otros clientes · se liquida igual, obra por obra"
        pares={internos}
        vacio="Sus obras están a mano entre ellas."
        onVerPar={onVerPar}
        onLiquidarPar={onLiquidarPar}
      />
    </>
  );
}

function TablaPares({
  titulo,
  nota,
  pares,
  vacio,
  onVerPar,
  onLiquidarPar,
}: {
  titulo: string;
  nota: string;
  pares: Par[];
  vacio: string;
  onVerPar: (a: string, b: string, nombre: string) => void;
  onLiquidarPar: (p: Par) => void;
}) {
  return (
    <section aria-label={titulo} className={cn(PANEL, "overflow-hidden")}>
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 pt-4 pb-2">
        <h3 className="text-base font-extrabold">{titulo}</h3>
        <p className="text-[13px] text-[var(--i-tinta-2)]">{nota}</p>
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
            {pares.map((p) => (
              <tr key={`${p.deudorId}-${p.acreedorId}`} className="border-b border-[var(--i-linea)] last:border-0">
                <td className={cn(TD, "font-bold")}>{p.deudor}</td>
                <td className={cn(TD, "font-bold")}>{p.acreedor}</td>
                <td className={cn(TD, NUM, "font-extrabold")}>{dinero(p.saldo)}</td>
                <td className={TD}>
                  <button type="button" onClick={() => onVerPar(p.deudorId, p.acreedorId, `${p.deudor} ↔ ${p.acreedor}`)} className={cn(ENLACE, ANILLO_FOCO)}>
                    Ver {p.movimientos}
                  </button>
                </td>
                <td className={cn(TD, "text-right")}>
                  <button type="button" onClick={() => onLiquidarPar(p)} className={cn(BOTON_CHICO, ANILLO_FOCO)}>
                    Liquidar
                  </button>
                </td>
              </tr>
            ))}
            {pares.length === 0 && (
              <tr>
                <td colSpan={5} className={cn(TD, "py-6 text-center text-[var(--i-tinta-2)]")}>
                  {vacio}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
