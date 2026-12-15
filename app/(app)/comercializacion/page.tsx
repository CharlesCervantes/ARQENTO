import Link from "next/link";
import type { ReactNode } from "react";
import { requireSession } from "@/lib/server/auth/dal";
import { evaluarAccesoComercial } from "@/lib/server/comercializacion/acceso";
import { esAdministradorComercial } from "@/lib/server/permisos";
import { listarClientesYObras } from "@/lib/server/comercializacion/clientes";
import {
  contarCotizacionesPorEstatus,
  listarCotizacionesVenta,
  listarVendedoresConCotizaciones,
  type EstatusCotizacion,
  type FilaCotizacion,
} from "@/lib/server/comercializacion/cotizaciones";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { SinAccesoComercial } from "@/components/comercializacion/sin-acceso";
import { EstatusCotizacionBadge } from "@/components/comercializacion/cotizacion-emitida";
import { estadoCobroDeOrdenes, indicadoresCuentasEmpresa } from "@/lib/server/comercializacion/cuentas";
import { ETIQUETA_LIQUIDACION, ETIQUETA_SITUACION } from "@/lib/comercializacion/cuentas";
import { db } from "@/lib/server/db";
import { estadoEntregaDeOrdenes, resumenEntregasEmpresa } from "@/lib/server/comercializacion/entregas";
import { recordatoriosComerciales, type RecordatoriosComerciales } from "@/lib/server/comercializacion/recordatorios";
import { PorAtender } from "@/components/comercializacion/por-atender";
import { PanelPendientes } from "@/components/comercializacion/panel-pendientes";
import { ActualizarConsulta } from "@/components/comercializacion/actualizar-consulta";
import { ETIQUETA_ESTADO_ENTREGA } from "@/lib/comercializacion/entregas";
import { formatearImporte } from "@/lib/comercializacion/importes";
import { formatearFechaCalendario } from "@/lib/comercializacion/fechas";
import { ETIQUETA_SIN_VENDEDOR, FILTRO_SIN_VENDEDOR } from "@/lib/comercializacion/vendedor";
import { BOTON_PRIMARIO, BOTON_SECUNDARIO } from "@/components/comercializacion/estilos";

// Listado «Operaciones» (plan de rediseño §4; segunda versión visual dic-2026).
// Una fila por operación: la cotización y, si se aceptó, su OV. Mismas fuentes
// y alcances que antes:
// - Cobro, indicadores y «Por atender» (B5/B6B): solo administración; para el
//   vendedor no se calcula nada aunque mande parámetros por URL.
// - Entrega (B6A): administración y el vendedor de sus OV.
// - Filtros por GET, aplicados en servidor dentro del alcance del usuario. Los
//   atajos por estado muestran cuántas operaciones hay con los demás filtros.
// «Por atender» abre su detalle en un panel controlado por la URL
// (?avisos=…), así que sus enlaces siguen igual.

const claseSelect =
  "w-full min-h-11 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-sm text-[var(--foreground)] focus:outline-none focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand)]/15";

const texto = (v: string | string[] | undefined) => (typeof v === "string" && v.length <= 100 ? v : undefined);

const ESTADOS: [EstatusCotizacion, string][] = [
  ["BORRADOR", "Borrador"],
  ["EMITIDA", "Emitida"],
  ["ACEPTADA", "Aceptada (OV)"],
  ["RECHAZADA", "Rechazada"],
  ["CANCELADA", "Cancelada"],
];

type Cobro = { liquidacion: keyof typeof ETIQUETA_LIQUIDACION; situacion: keyof typeof ETIQUETA_SITUACION; saldo: string; vencido: string; total: string; aplicado: string };
type Entrega = { estado: keyof typeof ETIQUETA_ESTADO_ENTREGA; completas: number; total: number };

/** Proporción 0–100 para barras (solo presentación; los importes salen del servidor). */
function porcentaje(parte: string | number, todo: string | number): number {
  const t = Number(todo);
  if (!(t > 0)) return 0;
  return Math.max(0, Math.min(100, (Number(parte) / t) * 100));
}

function Barra({ partes, oscura = false }: { partes: { pct: number; color: string }[]; oscura?: boolean }) {
  return (
    <div className={`flex h-2 overflow-hidden rounded-full ${oscura ? "bg-white/15" : "bg-black/[0.06]"}`} aria-hidden="true">
      {partes.map((p, i) => (
        <div key={i} className={p.color} style={{ width: `${p.pct}%` }} />
      ))}
    </div>
  );
}

function Icono({ children, clase }: { children: ReactNode; clase: string }) {
  return (
    <span className={`flex size-8 shrink-0 items-center justify-center rounded-[10px] ${clase}`} aria-hidden="true">
      <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        {children}
      </svg>
    </span>
  );
}

function TarjetaSaldo({ etiqueta, quien, s, icono }: { etiqueta: string; quien: string; s: { saldo: string; vencido: string }; icono: ReactNode }) {
  const alCorriente = (Number(s.saldo) - Number(s.vencido)).toFixed(2);
  const hayVencido = s.vencido !== "0.00";
  return (
    <Card className="flex flex-col gap-3 px-5 py-4" data-indicador={etiqueta}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium text-[var(--muted)]">
          {etiqueta} <span className="text-xs font-normal">{quien}</span>
        </p>
        {icono}
      </div>
      <p className="text-[28px] font-semibold leading-none tracking-tight tabular-nums">{formatearImporte(s.saldo)}</p>
      <Barra
        partes={[
          { pct: porcentaje(s.vencido, s.saldo), color: "bg-red-600" },
          { pct: porcentaje(alCorriente, s.saldo), color: "bg-black/25" },
        ]}
      />
      <div className="flex flex-wrap justify-between gap-x-3 gap-y-0.5 text-xs">
        <span className={`tabular-nums ${hayVencido ? "font-semibold text-red-700" : "text-[var(--muted)]"}`}>Vencido {formatearImporte(s.vencido)}</span>
        <span className="tabular-nums text-[var(--muted)]">Al corriente {formatearImporte(alCorriente)}</span>
      </div>
    </Card>
  );
}

function CeldaCobro({ c, e }: { c: FilaCotizacion; e: Cobro | undefined }) {
  if (!c.ordenFolio) return <span className="text-[var(--muted)]">No aplica</span>;
  if (c.ordenCancelada) return <span className="text-[var(--muted)]">Cuenta anulada</span>;
  if (!e) return <span className="text-[var(--muted)]">—</span>;
  const liquidada = e.liquidacion === "LIQUIDADA";
  const vencida = e.situacion === "VENCIDA";
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Barra partes={[{ pct: porcentaje(e.aplicado, e.total), color: liquidada ? "bg-emerald-600" : vencida ? "bg-red-600" : "bg-[var(--foreground)]" }]} />
      {e.situacion === "SIN_CALENDARIO" ? (
        <span className="text-xs">
          <span className="tabular-nums">{formatearImporte(e.saldo)}</span> <span className="text-amber-900">· Condiciones por definir</span>
        </span>
      ) : liquidada ? (
        <span className="text-xs font-semibold text-emerald-800">Cobrada</span>
      ) : (
        <span className={`text-xs ${vencida ? "font-semibold text-red-700" : "text-[var(--muted)]"}`}>
          <span className="tabular-nums">{formatearImporte(e.saldo)}</span> · {ETIQUETA_LIQUIDACION[e.liquidacion]} · {ETIQUETA_SITUACION[e.situacion]}
        </span>
      )}
    </div>
  );
}

function CeldaEntrega({ c, e }: { c: FilaCotizacion; e: Entrega | undefined }) {
  if (!c.ordenFolio) return <span className="text-[var(--muted)]">No aplica</span>;
  if (c.ordenCancelada) return <span className="text-[var(--muted)]">OV cancelada</span>;
  if (!e) return <span className="text-[var(--muted)]">—</span>;
  const completa = e.estado === "COMPLETA";
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Barra partes={[{ pct: porcentaje(e.completas, e.total), color: completa ? "bg-sky-800" : "bg-amber-500" }]} />
      <span className={`text-xs ${completa ? "font-semibold text-sky-900" : e.estado === "PARCIAL" ? "text-amber-900" : "text-[var(--muted)]"}`}>
        {ETIQUETA_ESTADO_ENTREGA[e.estado]} · {e.completas} de {e.total} partidas
      </span>
    </div>
  );
}

function Iniciales({ nombre }: { nombre: string | null }) {
  // Solo palabras con letra o número inicial («[PRUEBA] Constructora» → «C»).
  const letras = (nombre ?? "")
    .split(/\s+/)
    .filter((p) => /^[\p{L}\p{N}]/u.test(p))
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
  return (
    <span className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-sky-50 text-xs font-bold text-sky-900" aria-hidden="true">
      {letras || "—"}
    </span>
  );
}

function PorAtenderAgenda({ datos, href }: { datos: RecordatoriosComerciales; href: (categoria: string) => string }) {
  const r = datos.resumen;
  const vencidas = r.VENCIDO.cobro.cuotas + r.VENCIDO.pago.cuotas;
  const cuotas = (n: number) => `${n} ${n === 1 ? "cuota" : "cuotas"}`;
  const cuentas = (n: number) => `${n} ${n === 1 ? "cuenta" : "cuentas"}`;

  const bloques = (
    [
      ["VENCIDO", "Vencidos", vencidas, true],
      ["HOY", "Vencen hoy", r.HOY.cobro.cuotas + r.HOY.pago.cuotas, false],
      ["PROXIMO", "Próximos 3 días", r.PROXIMO.cobro.cuotas + r.PROXIMO.pago.cuotas, false],
      ["SIN_CONDICIONES", "Sin condiciones", r.SIN_CONDICIONES.cobro.cuentas + r.SIN_CONDICIONES.pago.cuentas, false],
    ] as const
  ).map(([k, titulo, n, alerta]) => {
    const t = r[k];
    const rojo = alerta && n > 0;
    return (
      <Link
        key={k}
        href={href(k)}
        scroll={false}
        data-franja={k}
        className={`flex flex-col gap-2.5 rounded-2xl border px-4 py-3.5 transition-colors ${
          rojo ? "border-red-200 bg-red-50 hover:bg-red-100/70" : "border-[var(--border)] bg-[var(--c-suave)] hover:bg-black/[0.04]"
        }`}
      >
        <span className="flex items-baseline justify-between gap-2">
          <span className={`text-sm font-semibold ${rojo ? "text-red-700" : ""}`}>{titulo}</span>
          <span className={`text-2xl font-semibold tabular-nums ${rojo ? "text-red-700" : n > 0 ? "" : "text-[var(--muted)]"}`}>{n}</span>
        </span>
        {k === "SIN_CONDICIONES" ? (
          <span className={`text-xs ${rojo ? "text-red-900" : "text-[var(--muted)]"}`}>
            {n === 0 ? "Todas las cuentas tienen fechas." : `Cobrar: ${cuentas(t.cobro.cuentas)} · Pagar: ${cuentas(t.pago.cuentas)}`}
          </span>
        ) : n === 0 ? (
          <span className="text-xs text-[var(--muted)]">Nada por cobrar ni pagar.</span>
        ) : (
          <span className={`flex flex-col gap-1 text-xs ${rojo ? "text-red-900" : "text-[var(--muted)]"}`}>
            <span className="flex justify-between gap-2">
              <span>Cobrar · {cuotas(t.cobro.cuotas)}</span>
              <b className="tabular-nums">{formatearImporte(t.cobro.importe)}</b>
            </span>
            <span className="flex justify-between gap-2">
              <span>Pagar · {cuotas(t.pago.cuotas)}</span>
              <b className="tabular-nums">{formatearImporte(t.pago.importe)}</b>
            </span>
          </span>
        )}
      </Link>
    );
  });

  return (
    <Card className="flex flex-col gap-4 p-5" data-por-atender>
      <ActualizarConsulta hoy={datos.hoy} zona={datos.zona} generadoEn={datos.generadoEn} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <h2 className="text-base font-semibold">Por atender</h2>
          {vencidas > 0 && <span className="rounded-full bg-red-50 px-2.5 py-0.5 text-xs font-semibold text-red-700">{vencidas} vencidas</span>}
        </div>
        <Link href={href(datos.categoria)} scroll={false} className="text-sm font-semibold underline-offset-4 hover:underline">
          Ver pendientes →
        </Link>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">{bloques}</div>
    </Card>
  );
}

export default async function ComercializacionPage(props: PageProps<"/comercializacion">) {
  const usuario = await requireSession();
  const acceso = evaluarAccesoComercial(usuario);
  if (!acceso.permitido) return <SinAccesoComercial motivo={acceso.motivo} />;

  const esAdmin = esAdministradorComercial(usuario);
  const sp = await props.searchParams;
  const filtros = {
    busqueda: texto(sp.q),
    clienteId: texto(sp.cliente),
    obraId: texto(sp.obra),
    vendedorId: esAdmin ? texto(sp.vendedor) : undefined,
    estatus: texto(sp.estado),
  };

  const [cotizaciones, conteoEstados, { clientes, obras }, vendedores] = await Promise.all([
    listarCotizacionesVenta(usuario, filtros),
    contarCotizacionesPorEstatus(usuario, filtros),
    listarClientesYObras(usuario),
    listarVendedoresConCotizaciones(usuario),
  ]);
  // OV visibles en el listado (ya filtradas por el alcance del usuario).
  const ordenIds = await db.ordenVenta.findMany({
    where: { cotizacionId: { in: cotizaciones.filter((c) => c.ordenFolio).map((c) => c.id) } },
    select: { id: true, cotizacionId: true },
  });
  // B6A — estado de entrega: administración y vendedor (solo sus OV).
  const entregasPorOrden = await estadoEntregaDeOrdenes(usuario, ordenIds.map((o) => o.id));
  const entregaPorCotizacion = new Map(ordenIds.map((o) => [o.cotizacionId, entregasPorOrden.get(o.id)]));
  // B5 — cobranza e indicadores: solo administración (el vendedor no los recibe).
  const cobros: Awaited<ReturnType<typeof estadoCobroDeOrdenes>> = esAdmin ? await estadoCobroDeOrdenes(usuario, ordenIds.map((o) => o.id)) : new Map();
  const cobroPorCotizacion = new Map(ordenIds.map((o) => [o.cotizacionId, cobros.get(o.id)]));
  // B6B — indicadores, «Por atender» y entregas: SOLO administración.
  const [indicadores, avisos, entregas] = esAdmin
    ? await Promise.all([
        indicadoresCuentasEmpresa(usuario),
        recordatoriosComerciales(usuario, { categoria: texto(sp.avisos), visibles: texto(sp.ver) }),
        resumenEntregasEmpresa(usuario),
      ])
    : [null, null, null];
  const parametros = Object.fromEntries(Object.entries(sp).filter((e): e is [string, string] => typeof e[1] === "string" && e[1].length <= 100));
  const conParametros = (cambios: Record<string, string | null>, hash = "") => {
    const p = new URLSearchParams(parametros);
    for (const [k, v] of Object.entries(cambios)) {
      if (v === null) p.delete(k);
      else p.set(k, v);
    }
    const q = p.toString();
    return `/comercializacion${q ? `?${q}` : ""}${hash}`;
  };
  const pendientesAbierto = Boolean(avisos && (texto(sp.avisos) || texto(sp.ver)));
  const obrasFiltro = filtros.clienteId ? obras.filter((o) => o.clienteId === filtros.clienteId) : obras;
  const hayFiltros = Boolean(filtros.busqueda || filtros.clienteId || filtros.obraId || filtros.vendedorId || filtros.estatus);
  const masFiltrosActivos = [filtros.clienteId, filtros.obraId, filtros.vendedorId].filter(Boolean).length;
  const estadoActivo = ESTADOS.find((e) => e[0] === filtros.estatus)?.[0];
  const totalOperaciones = Object.values(conteoEstados).reduce((a, b) => a + b, 0);

  // Filtros activos (el estado ya se ve en los atajos), cada uno con su enlace para quitarlo.
  const activos: { etiqueta: string; quitar: string }[] = [];
  if (filtros.busqueda) activos.push({ etiqueta: `Búsqueda: «${filtros.busqueda}»`, quitar: "q" });
  if (filtros.clienteId) activos.push({ etiqueta: `Cliente: ${clientes.find((c) => c.id === filtros.clienteId)?.nombre ?? "—"}`, quitar: "cliente" });
  if (filtros.obraId) activos.push({ etiqueta: `Obra: ${obras.find((o) => o.id === filtros.obraId)?.nombre ?? "—"}`, quitar: "obra" });
  if (filtros.vendedorId) {
    const nombre = filtros.vendedorId === FILTRO_SIN_VENDEDOR ? ETIQUETA_SIN_VENDEDOR : (vendedores.find((v) => v.id === filtros.vendedorId)?.nombre ?? "—");
    activos.push({ etiqueta: `Vendedor: ${nombre}`, quitar: "vendedor" });
  }

  // Frase de resumen del encabezado (administración).
  const vencidas = avisos ? avisos.resumen.VENCIDO.cobro.cuotas + avisos.resumen.VENCIDO.pago.cuotas : 0;
  const resumenDia: ReactNode = avisos ? (
    vencidas === 0 && !entregas?.pendientes ? (
      "Sin pagos vencidos ni entregas pendientes."
    ) : (
      <>
        {vencidas > 0 ? (
          <>
            Tienes <b className="font-semibold text-red-700">{vencidas} {vencidas === 1 ? "cuota vencida" : "cuotas vencidas"}</b> por atender
          </>
        ) : (
          "Sin pagos vencidos"
        )}
        {entregas?.pendientes ? (
          <>
            {" "}y <b className="font-semibold text-[var(--foreground)]">{entregas.pendientes} OV con material por entregar</b>.
          </>
        ) : (
          "."
        )}
      </>
    )
  ) : (
    "Tus cotizaciones y las ventas (OV) que resultan de su aceptación."
  );

  const abrir = (c: FilaCotizacion) => `/comercializacion/cotizaciones/${c.id}`;
  const estiloAtajo = (activo: boolean) =>
    `inline-flex min-h-9 items-center gap-2 rounded-full border px-3.5 text-[13px] font-medium transition-colors ${
      activo ? "border-[var(--foreground)] bg-[var(--foreground)] text-white" : "border-[var(--border)] bg-[var(--surface)] text-[var(--foreground)] hover:border-black/25"
    }`;

  return (
    <div className="space-y-7">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          {avisos && <p className="mb-1 text-sm text-[var(--muted)]">Hoy {formatearFechaCalendario(avisos.hoy)}</p>}
          <h1 className="text-[28px] font-semibold leading-tight tracking-tight text-[var(--foreground)] sm:text-[34px]">Operaciones</h1>
          <p className="mt-1 text-sm text-[var(--muted)]" data-resumen-dia>
            {resumenDia}
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5 self-start sm:self-auto">
          {avisos && (
            <Link href={conParametros({ avisos: avisos.categoria, ver: null }, "#por-atender")} scroll={false} className={BOTON_SECUNDARIO}>
              Ver pendientes
            </Link>
          )}
          <Link href="/comercializacion/cotizaciones/nueva" className={BOTON_PRIMARIO}>
            + Nueva cotización
          </Link>
        </div>
      </div>

      {indicadores && entregas && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <TarjetaSaldo
            etiqueta="Por cobrar"
            quien="a clientes"
            s={indicadores.porCobrar}
            icono={
              <Icono clase="bg-emerald-50 text-emerald-800">
                <path d="M12 5v14M5 12l7 7 7-7" />
              </Icono>
            }
          />
          <TarjetaSaldo
            etiqueta="Por pagar"
            quien="a proveedores y gastos"
            s={indicadores.porPagar}
            icono={
              <Icono clase="bg-amber-50 text-amber-900">
                <path d="M12 19V5M5 12l7-7 7 7" />
              </Icono>
            }
          />
          {/* B6B — indicador operativo, separado de los importes. */}
          <Card className="flex flex-col gap-3 px-5 py-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-medium text-[var(--muted)]">Entregas pendientes</p>
              <Icono clase="bg-sky-50 text-sky-900">
                <path d="M3 7h11v9H3zM14 10h4l3 3v3h-7" />
                <circle cx="7" cy="18" r="1.6" />
                <circle cx="17" cy="18" r="1.6" />
              </Icono>
            </div>
            <p className="text-[28px] font-semibold leading-none tracking-tight tabular-nums">
              <span data-indicador="entregas-pendientes">{entregas.pendientes}</span> <span className="text-sm font-medium tracking-normal text-[var(--muted)]">OV</span>
            </p>
            <Barra partes={[{ pct: porcentaje(entregas.ordenes - entregas.pendientes, entregas.ordenes), color: "bg-sky-800" }]} />
            <p className="text-xs text-[var(--muted)]">
              {entregas.ordenes - entregas.pendientes} de {entregas.ordenes} OV vigentes entregadas por completo
            </p>
          </Card>
          {/* Vendido = importe de las cuentas por cobrar vigentes (una por OV vigente). */}
          {/* Fondo por estilo: Card ya trae bg-[var(--surface)] y cn() no fusiona clases. */}
          <Card className="flex flex-col gap-3 px-5 py-4 text-white" style={{ backgroundColor: "var(--foreground)", borderColor: "var(--foreground)" }} data-indicador="Vendido">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-medium text-white/75">Vendido (OV vigentes)</p>
              <span className="rounded-full bg-white/15 px-2 py-0.5 text-[11px] font-semibold">Acumulado</span>
            </div>
            <p className="text-[28px] font-semibold leading-none tracking-tight tabular-nums">{formatearImporte(indicadores.porCobrar.total)}</p>
            <Barra oscura partes={[{ pct: porcentaje(indicadores.porCobrar.aplicado, indicadores.porCobrar.total), color: "bg-white" }]} />
            <div className="flex flex-wrap justify-between gap-x-3 gap-y-0.5 text-xs text-white/75">
              <span>
                {indicadores.porCobrar.cuentas} OV
              </span>
              <span className="tabular-nums">Cobrado {formatearImporte(indicadores.porCobrar.aplicado)}</span>
            </div>
          </Card>
        </div>
      )}
      {indicadores && hayFiltros && (
        <p className="-mt-3 text-xs text-[var(--muted)]">Los indicadores y «Por atender» son de toda la empresa; no dependen de los filtros del listado.</p>
      )}

      {avisos && (
        <>
          <PorAtenderAgenda datos={avisos} href={(k) => conParametros({ avisos: k, ver: null }, "#por-atender")} />
          <PanelPendientes key={String(pendientesAbierto)} abierto={pendientesAbierto} hrefCerrar={conParametros({ avisos: null, ver: null })}>
            <PorAtender datos={avisos} parametros={parametros} />
          </PanelPendientes>
        </>
      )}

      <section className="space-y-3.5" aria-labelledby="titulo-operaciones">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="titulo-operaciones" className="text-base font-semibold">
            Todas las operaciones
          </h2>
          <nav aria-label="Filtrar por estado" className="flex flex-wrap gap-2" data-atajos-estado>
            <Link href={conParametros({ estado: null })} className={estiloAtajo(!estadoActivo)} aria-current={!estadoActivo ? "true" : undefined}>
              Todas <b className="font-semibold tabular-nums">{totalOperaciones}</b>
            </Link>
            {ESTADOS.map(([v, etiqueta]) => (
              <Link key={v} href={conParametros({ estado: v })} className={estiloAtajo(estadoActivo === v)} aria-current={estadoActivo === v ? "true" : undefined}>
                {etiqueta} <b className="font-semibold tabular-nums">{conteoEstados[v]}</b>
              </Link>
            ))}
          </nav>
        </div>

        <Card className="overflow-hidden">
          {/* Filtros por GET. «Más filtros» agrupa cliente, obra y vendedor (este
              último solo para administración). El estado viaja oculto para
              conservar el atajo elegido al buscar. */}
          <form method="get" className="space-y-3 border-b border-[var(--border)] p-4">
            {estadoActivo && <input type="hidden" name="estado" value={estadoActivo} />}
            <div className="flex flex-wrap items-center gap-3">
              <Input
                name="q"
                type="search"
                placeholder="Buscar por folio (COT, OV), OC del cliente, cliente u obra"
                defaultValue={filtros.busqueda}
                aria-label="Buscar"
                className="min-h-11 min-w-0 flex-[3_1_16rem] rounded-xl"
              />
              <button type="submit" className={BOTON_SECUNDARIO}>
                Buscar
              </button>
            </div>
            <details className="group" open={masFiltrosActivos > 0 || undefined}>
              <summary className="inline-flex min-h-9 cursor-pointer list-none items-center gap-1.5 rounded-lg text-sm font-medium text-[var(--foreground)] [&::-webkit-details-marker]:hidden">
                <svg viewBox="0 0 20 20" className="size-4 transition-transform group-open:rotate-90" aria-hidden="true">
                  <path d="M7 5l5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                Más filtros{masFiltrosActivos > 0 ? ` (${masFiltrosActivos})` : ""}
              </summary>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <select name="cliente" defaultValue={filtros.clienteId ?? ""} className={claseSelect} aria-label="Cliente">
                  <option value="">Todos los clientes</option>
                  {clientes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre}
                    </option>
                  ))}
                </select>
                <select name="obra" defaultValue={filtros.obraId ?? ""} className={claseSelect} aria-label="Obra">
                  <option value="">Todas las obras</option>
                  {obrasFiltro.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.nombre}
                    </option>
                  ))}
                </select>
                {esAdmin ? (
                  <select name="vendedor" defaultValue={filtros.vendedorId ?? ""} className={claseSelect} aria-label="Vendedor">
                    <option value="">Todos los vendedores</option>
                    <option value={FILTRO_SIN_VENDEDOR}>{ETIQUETA_SIN_VENDEDOR}</option>
                    {vendedores.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.nombre}
                      </option>
                    ))}
                  </select>
                ) : null}
              </div>
            </details>
            {activos.length > 0 && (
              <div className="flex flex-wrap items-center gap-2" data-filtros-activos>
                {activos.map((a) => (
                  <Link
                    key={a.quitar}
                    href={conParametros({ [a.quitar]: null, ...(a.quitar === "cliente" ? { obra: null } : {}) })}
                    className="inline-flex min-h-8 items-center gap-1.5 rounded-full bg-black/[0.06] px-3 text-xs font-medium text-[var(--foreground)] hover:bg-black/[0.1]"
                    aria-label={`Quitar filtro ${a.etiqueta}`}
                  >
                    {a.etiqueta}
                    <span aria-hidden="true">×</span>
                  </Link>
                ))}
                <Link href="/comercializacion" className="text-xs font-medium text-[var(--muted)] underline underline-offset-4 hover:text-[var(--foreground)]">
                  Limpiar filtros
                </Link>
              </div>
            )}
          </form>

          {cotizaciones.length === 0 ? (
            <p className="p-6 text-sm text-[var(--muted)]">
              {hayFiltros ? "Ninguna operación coincide con los filtros." : "Todavía no hay operaciones. Crea la primera con «Nueva cotización»."}
            </p>
          ) : (
            <>
              {/* Escritorio: tabla. Móvil: lista de tarjetas (sin desborde de página). */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-sm" data-listado-operaciones>
                  <thead className="bg-[var(--c-suave)]">
                    <tr className="text-left text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)]">
                      <th className="px-5 py-3">Operación</th>
                      <th className="px-4 py-3">Cliente / obra</th>
                      <th className="whitespace-nowrap px-4 py-3 text-right">Venta total</th>
                      <th className="px-4 py-3">Entrega</th>
                      {/* Cobranza: solo Administrador/Director (decisión confirmada, B3). */}
                      {esAdmin && <th className="px-4 py-3">Cobro</th>}
                      <th className="px-4 py-3">
                        <span className="sr-only">Acción</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {cotizaciones.map((c) => {
                      const cobro = cobroPorCotizacion.get(c.id);
                      const alerta = esAdmin && !c.ordenCancelada && cobro?.situacion === "VENCIDA";
                      return (
                        <tr
                          key={c.id}
                          className={`border-t border-[var(--border)] align-middle transition-colors hover:bg-black/[0.015] ${alerta ? "shadow-[inset_3px_0_0_0_#dc2626]" : ""}`}
                          data-operacion={c.ordenFolio ?? c.folio}
                        >
                          <td className="max-w-[26rem] px-5 py-4">
                            <Link href={abrir(c)} className="font-semibold text-[var(--foreground)] hover:underline">
                              {c.descripcion ?? <span className="font-normal italic text-[var(--muted)]">Sin descripción</span>}
                            </Link>
                            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--muted)]">
                              <EstatusCotizacionBadge estatus={c.estatus} vencida={c.vencida} ordenCancelada={c.ordenCancelada} />
                              <span className="whitespace-nowrap tabular-nums">
                                {c.ordenFolio ? `${c.ordenFolio} · ${c.folio}` : c.folio} · {formatearFechaCalendario(c.fecha)}
                              </span>
                            </div>
                          </td>
                          <td className="px-4 py-4">
                            <div className="flex items-center gap-3">
                              <Iniciales nombre={c.clienteNombre} />
                              <div className="min-w-0">
                                {c.clienteNombre ?? <span className="text-[var(--muted)]">Sin cliente</span>}
                                {c.obraNombre && <div className="text-xs text-[var(--muted)]">{c.obraNombre}</div>}
                              </div>
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-4 py-4 text-right text-[15px] font-semibold tabular-nums">
                            {c.partidas > 0 ? formatearImporte(c.total) : <span className="font-normal text-[var(--muted)]">—</span>}
                          </td>
                          <td className="min-w-[10rem] px-4 py-4">
                            <CeldaEntrega c={c} e={entregaPorCotizacion.get(c.id)} />
                          </td>
                          {esAdmin && (
                            <td className="min-w-[11rem] px-4 py-4">
                              <CeldaCobro c={c} e={cobro} />
                            </td>
                          )}
                          <td className="px-4 py-4 text-right">
                            <Link
                              href={abrir(c)}
                              className="inline-flex min-h-10 items-center whitespace-nowrap rounded-xl border border-[var(--border)] px-3.5 text-sm font-medium hover:bg-black/[0.04]"
                              aria-label={`Abrir ${c.ordenFolio ?? c.folio}`}
                            >
                              Abrir →
                            </Link>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <ul className="divide-y divide-[var(--border)] md:hidden" data-listado-movil>
                {cotizaciones.map((c) => (
                  <li key={c.id} className="space-y-3 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-3">
                        <Iniciales nombre={c.clienteNombre} />
                        <div className="min-w-0">
                          <Link href={abrir(c)} className="font-semibold text-[var(--foreground)]">
                            {c.descripcion ?? <span className="font-normal italic text-[var(--muted)]">Sin descripción</span>}
                          </Link>
                          <p className="text-sm text-[var(--muted)]">
                            {c.clienteNombre ?? "Sin cliente"}
                            {c.obraNombre && ` · ${c.obraNombre}`}
                          </p>
                        </div>
                      </div>
                      <span className="shrink-0 text-sm font-semibold tabular-nums">{c.partidas > 0 ? formatearImporte(c.total) : "—"}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]">
                      <EstatusCotizacionBadge estatus={c.estatus} vencida={c.vencida} ordenCancelada={c.ordenCancelada} />
                      <span>{c.ordenFolio ? `${c.ordenFolio} · ${c.folio}` : c.folio}</span>
                    </div>
                    <div className="grid grid-cols-2 gap-3 text-sm">
                      <div>
                        <p className="mb-1 text-xs text-[var(--muted)]">Entrega</p>
                        <CeldaEntrega c={c} e={entregaPorCotizacion.get(c.id)} />
                      </div>
                      {esAdmin && (
                        <div>
                          <p className="mb-1 text-xs text-[var(--muted)]">Cobro</p>
                          <CeldaCobro c={c} e={cobroPorCotizacion.get(c.id)} />
                        </div>
                      )}
                    </div>
                    <Link href={abrir(c)} className={`${BOTON_SECUNDARIO} w-full`}>
                      Abrir operación
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
      </section>
    </div>
  );
}
