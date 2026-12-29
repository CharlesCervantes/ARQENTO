import Link from "next/link";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/dinero";
import { importeFila, type FilaPago } from "@/lib/reporte-general/grupos";
import {
  sumaPar,
  utilidadResumen,
  type CeldaEstimacion,
  type CeldaGasto,
  type FilaHoja,
  type HojaObra,
  type MovimientoPrestamoObra,
  type Par,
} from "@/lib/reporte-general/hoja";
import type { SemanaHoja } from "@/lib/server/reporte-general/hoja";
import { CeldaEstado, VerGastosReposicion } from "./obra-card";
import { CeldaRecibo } from "./celda-recibo";
import { VerConcepto } from "./ver-concepto";
import { BotonPrestamosObra } from "@/components/prestamos/boton-prestamos-obra";
import { BotonGastoObra, type DatosGastoHoja } from "./boton-gasto-obra";

// Una obra del Reporte General en dos semanas (rediseño tipo Excel, diciembre
// 2026). Cerrada por default: el resumen dice cuánto salió cada semana, lo
// pendiente y la utilidad; al abrirla, la hoja completa.

export type PermisosHoja = {
  puedeLiquidar: boolean;
  puedeVerRecibos: boolean;
  puedeGenerarRecibos: boolean;
};

export const ARQ = {
  tinta: "#152420",
  verde: "#1d322c",
  oro: "#c99a63",
  linea: "#ebe7df",
  suave: "#f6f3ed",
  gris: "#5b5f5c",
};

const TH_SEMANA = "px-3 py-2 text-left text-[11px] font-semibold tracking-[0.04em] uppercase";
const CELDA = "border-b border-l border-[#f0ece4] px-3 py-1.5 align-top";
const BOTON_BARRA =
  "inline-flex min-h-9 items-center rounded-[10px] border border-[#d9d2c4] bg-white px-3 text-[13px] font-semibold text-[#152420] transition-colors hover:bg-[#f6f3ed] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1d322c]";
// Piezas de estado/acciones de un pago en un solo renglón que se parte si no
// cabe (sin los márgenes de cuando van apiladas).
const RENGLON_PAGO = "flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] [&_*]:mt-0";
const CELDA_ACTUAL = "bg-[#edf3ef] border-l-2 border-l-[#1d322c]";
const NUM = "font-semibold tabular-nums text-[#152420] whitespace-nowrap";

export function etiquetaSemana(s: SemanaHoja, rango: string) {
  return `S${s.numero} · ${rango}${s.esActual ? " · actual" : ""}`;
}

function Chip({ tono, children }: { tono: "ok" | "pen" | "pre" | "bor" | "cob"; children: React.ReactNode }) {
  const clases = {
    ok: "bg-[#dcf1e6] text-[#14532d]",
    pen: "bg-[#fde4e2] text-[#991b1b]",
    pre: "bg-[#f6e7d3] text-[#7c4a14]",
    bor: "bg-[#e9e6df] text-[#3f3f3a]",
    cob: "bg-[#e3ebe7] text-[#1d322c]",
  }[tono];
  return <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap", clases)}>{children}</span>;
}

const Guion = () => <span className="text-[#9a9d99]">—</span>;

function Monto({ valor, utilidad = false }: { valor: number | null; utilidad?: boolean }) {
  if (valor === null) return <Guion />;
  return (
    <span className={cn(NUM, utilidad && (valor < 0 ? "text-[#b91c1c]" : "text-[#047857]"))}>
      {valor < 0 ? "−" : ""}
      {formatMoney(Math.abs(valor))}
    </span>
  );
}

// --- celdas ----------------------------------------------------------------

function CeldaPago({ fila, proyectoId, permisos }: { fila: FilaPago; proyectoId: string; permisos: PermisosHoja }) {
  const aprobado = fila.estatusAprobacion === "APROBADO";
  const conRecibo = aprobado && fila.seccion === "contratistas" && permisos.puedeVerRecibos && (fila.corteId !== null || fila.reciboDeSaldo);
  return (
    <div className="space-y-0.5">
      <div className="flex min-w-0 items-baseline gap-x-2">
        <span className={cn(NUM, !aprobado && "text-[#9a9d99]")}>{formatMoney(importeFila(fila))}</span>
        {fila.reposicion && (
          <span className="min-w-0 text-[12px] text-[#3f3f3a]">
            <VerGastosReposicion gastos={fila.reposicion.gastos} />
          </span>
        )}
        {!aprobado && <Chip tono="bor">Por validar</Chip>}
      </div>
      {aprobado && (
        <div className={RENGLON_PAGO}>
          <CeldaEstado fila={fila} puedeLiquidar={permisos.puedeLiquidar} proyectoId={proyectoId} compacta />
          {conRecibo && (
            <CeldaRecibo
              proyectoId={proyectoId}
              corteId={fila.corteId}
              movimientoSaldoId={fila.reciboDeSaldo ? fila.movimientoId : null}
              reciboId={fila.reciboId}
              reciboFirmado={fila.reciboFirmado}
              puedeVerRecibos={permisos.puedeVerRecibos}
              puedeGenerarRecibos={permisos.puedeGenerarRecibos}
            />
          )}
        </div>
      )}
    </div>
  );
}

function CeldaGastoDirecto({ celda }: { celda: Extract<CeldaGasto, { tipo: "directo" }> }) {
  const g = celda.gasto;
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
      <span className="min-w-0 text-[12px] text-[#3f3f3a]">
        {g.descripcion}
        {g.soloPrivado && <span className="ml-1 text-[11px] text-[#7c4a14]">· solo privado</span>}
      </span>
      <span className="flex items-center gap-1.5">
        <span className={cn(NUM, !g.aprobado && "text-[#9a9d99]")}>{formatMoney(g.monto)}</span>
        {!g.aprobado && <Chip tono="bor">Por aprobar</Chip>}
      </span>
    </div>
  );
}

function CeldaPrestamo({ m }: { m: MovimientoPrestamoObra }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5" title={m.concepto}>
      <span className={NUM}>{formatMoney(m.monto)}</span>
      <Chip tono="pre">{m.contraparte}</Chip>
    </div>
  );
}

const COBRO: Record<string, { texto: string; tono: "ok" | "pen" | "pre" | "cob" }> = {
  COBRADA: { texto: "Cobrada", tono: "ok" },
  CUBIERTA_FONDO: { texto: "Cubierta con fondo", tono: "ok" },
  PARCIAL: { texto: "Cobro parcial", tono: "pre" },
  POR_COBRAR: { texto: "Por cobrar", tono: "cob" },
};

function CeldaEst({ celda }: { celda: CeldaEstimacion | null }) {
  if (!celda) return <span className="text-[12px] text-[#9a9d99]">Sin estimación</span>;
  if (celda.estatus === "BORRADOR") return <Chip tono="bor">Borrador · por emitir</Chip>;
  const cobro = COBRO[celda.cobro ?? "POR_COBRAR"];
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
      <span className={NUM}>{formatMoney(celda.importe)}</span>
      <span className="flex flex-wrap gap-1">
        {celda.numero !== null && <Chip tono="cob">Est. {celda.numero}</Chip>}
        <Chip tono={cobro.tono}>{cobro.texto}</Chip>
      </span>
    </div>
  );
}

// --- filas -----------------------------------------------------------------

function FilaSeccion({ titulo, actual }: { titulo: string; actual: 0 | 1 | null }) {
  return (
    <tr>
      <th scope="row" className="border-b border-[#ebe7df] bg-[#f6f3ed] px-3 py-1.5 text-left text-[11px] font-bold tracking-[0.05em] text-[#6b706c] uppercase">
        {titulo}
      </th>
      {[0, 1].map((i) => (
        <td key={i} className={cn(CELDA, "bg-[#f6f3ed]", actual === i && CELDA_ACTUAL)} />
      ))}
      <td className={cn(CELDA, "bg-[#f6f3ed]")} />
    </tr>
  );
}

function Fila<T>({
  fila,
  actual,
  render,
  extraNombre,
}: {
  fila: FilaHoja<T>;
  actual: 0 | 1 | null;
  render: (valor: T, i: number) => React.ReactNode;
  extraNombre?: React.ReactNode;
}) {
  return (
    <tr className="hover:bg-[#fbf9f5]">
      <th scope="row" className="border-b border-[#ebe7df] px-3 py-1.5 text-left align-top text-[13px] font-medium text-[#152420]">
        {fila.nombre}
        {fila.detalle && <span className="font-normal text-[#6b706c]"> · {fila.detalle}</span>}
        {extraNombre}
      </th>
      {[0, 1].map((i) => (
        <td key={i} className={cn(CELDA, actual === i && CELDA_ACTUAL)}>
          {fila.celdas[i].length === 0 ? <Guion /> : <div className="space-y-1.5">{fila.celdas[i].map((v, k) => <div key={k}>{render(v, k)}</div>)}</div>}
        </td>
      ))}
      <td className={cn(CELDA, "text-right")}>
        <Monto valor={fila.importes[0] + fila.importes[1]} />
      </td>
    </tr>
  );
}

function FilaValores({
  titulo,
  nota,
  valores,
  actual,
  clase,
  utilidad = false,
}: {
  titulo: string;
  nota?: string;
  valores: Par<number | null>;
  actual: 0 | 1 | null;
  clase: string;
  utilidad?: boolean;
}) {
  return (
    <tr>
      <th scope="row" className={cn("border-b border-[#ebe7df] px-3 py-1.5 text-left text-[13px] font-bold", clase)}>
        {titulo}
        {nota && <span className="font-medium text-[#5b5f5c]"> ({nota})</span>}
      </th>
      {[0, 1].map((i) => (
        <td key={i} className={cn(CELDA, clase, actual === i && CELDA_ACTUAL)}>
          <Monto valor={valores[i]} utilidad={utilidad} />
        </td>
      ))}
      <td className={cn(CELDA, clase, "text-right")}>
        <Monto valor={sumaPar(valores)} utilidad={utilidad} />
      </td>
    </tr>
  );
}

function FilaEstimacion({ titulo, celdas, actual }: { titulo: string; celdas: Par<CeldaEstimacion | null>; actual: 0 | 1 | null }) {
  const emitido = celdas.map((c) => (c?.estatus === "EMITIDA" ? c.importe : null)) as Par<number | null>;
  return (
    <tr className="hover:bg-[#fbf9f5]">
      <th scope="row" className="border-b border-[#ebe7df] px-3 py-1.5 text-left text-[13px] font-medium text-[#152420]">
        {titulo}
      </th>
      {[0, 1].map((i) => (
        <td key={i} className={cn(CELDA, actual === i && CELDA_ACTUAL)}>
          <CeldaEst celda={celdas[i]} />
        </td>
      ))}
      <td className={cn(CELDA, "text-right")}>
        <Monto valor={sumaPar(emitido)} />
      </td>
    </tr>
  );
}

// --- obra ------------------------------------------------------------------

export function HojaObraView({
  hoja,
  semanas,
  rangos,
  permisos,
  privado,
  verPrestamos,
  datosGasto = null,
}: {
  hoja: HojaObra;
  semanas: Par<SemanaHoja>;
  rangos: Par<string>;
  permisos: PermisosHoja;
  privado: boolean;
  verPrestamos: boolean;
  // Sin permiso de capturar gastos (null), «+ Gasto aquí» no aparece.
  datosGasto?: DatosGastoHoja | null;
}) {
  const actual: 0 | 1 | null = semanas[1].esActual ? 1 : semanas[0].esActual ? 0 : null;
  const proyectoId = hoja.proyecto.id;
  const utilidad = utilidadResumen(hoja);
  const hayPrivada = privado && hoja.privada.some(Boolean);
  // El botón de préstamos por obra trabaja sobre una semana: la actual si se
  // ve; si no, la de la derecha.
  const semanaPrestamos = semanas[actual ?? 1];

  return (
    <details data-obra className="group overflow-hidden rounded-[14px] border border-[#ebe7df] bg-white">
      <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3 px-4 py-3.5 [&::-webkit-details-marker]:hidden">
        <div className="flex min-w-0 items-center gap-2.5">
          <svg viewBox="0 0 24 24" className="h-[18px] w-[18px] shrink-0 text-[#5b5f5c] transition-transform duration-200 ease-out group-open:rotate-90" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M9 6l6 6-6 6" />
          </svg>
          <div className="min-w-0">
            <h2 className="text-[16px] font-bold text-[#152420]">
              {hoja.proyecto.nombre}
              {hoja.proyecto.estatus !== "ACTIVO" && (
                <span className="ml-1.5 text-[12px] font-medium text-[#6b706c]">· {hoja.proyecto.estatus.toLowerCase()}</span>
              )}
            </h2>
            <p className="mt-0.5 text-[12px] text-[#5b5f5c]">
              S{semanas[0].numero} <strong className="text-[#152420] tabular-nums">{formatMoney(hoja.total[0])}</strong> · S{semanas[1].numero}{" "}
              <strong className="text-[#152420] tabular-nums">{formatMoney(hoja.total[1])}</strong>
              {hoja.pendiente > 0 ? (
                <>
                  {" "}· pendiente <strong className="text-[#991b1b] tabular-nums">{formatMoney(hoja.pendiente)}</strong>
                </>
              ) : (
                " · todo pagado"
              )}
              {utilidad !== null && (
                <>
                  {" "}· utilidad <Monto valor={utilidad} utilidad />
                </>
              )}
            </p>
          </div>
        </div>
        {hoja.pagosPendientes > 0 ? (
          <Chip tono="pen">
            {hoja.pagosPendientes} pago{hoja.pagosPendientes === 1 ? "" : "s"} pendiente{hoja.pagosPendientes === 1 ? "" : "s"}
          </Chip>
        ) : (
          <Chip tono="ok">Sin pendientes</Chip>
        )}
      </summary>

      <div className="border-t border-[#ebe7df]">
        <div className="flex flex-wrap items-start gap-2 px-4 py-3">
          {datosGasto && <BotonGastoObra proyectoId={proyectoId} obraNombre={hoja.proyecto.nombre} datos={datosGasto} className={BOTON_BARRA} />}
          <Link href={`/control-de-obra/${proyectoId}`} className={BOTON_BARRA}>
            Abrir obra
          </Link>
          {verPrestamos && (
            <BotonPrestamosObra
              proyectoId={proyectoId}
              semanaId={semanaPrestamos.id}
              semanas={semanas.map((s) => ({ id: s.id, etiqueta: `Semana ${s.numero}${s.esActual ? " · actual" : ""}` }))}
              claseBoton={BOTON_BARRA}
            />
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] border-separate border-spacing-0 text-[13px]">
            <thead>
              <tr>
                <th scope="col" className={cn(TH_SEMANA, "w-[28%] bg-[#f6f3ed] text-[#5b5f5c]")}>Concepto</th>
                {[0, 1].map((i) => (
                  <th
                    key={i}
                    scope="col"
                    className={cn(TH_SEMANA, "w-[29%] border-l border-[#f0ece4]", actual === i ? "border-l-2 border-l-[#1d322c] bg-[#1d322c] text-white" : "bg-[#f6f3ed] text-[#5b5f5c]")}
                  >
                    {etiquetaSemana(semanas[i], rangos[i])}
                  </th>
                ))}
                <th scope="col" className={cn(TH_SEMANA, "w-[14%] border-l border-[#f0ece4] bg-[#f6f3ed] text-right text-[#5b5f5c]")}>Total</th>
              </tr>
            </thead>
            <tbody>
              <FilaSeccion titulo="Personas que cobraron" actual={actual} />
              {hoja.personas.length === 0 && <FilaVacia actual={actual} texto="Nadie cobró en estas semanas." />}
              {hoja.personas.map((f) => {
                const ultima = [...f.celdas[1], ...f.celdas[0]].find((x) => x.seccion === "contratistas");
                return (
                  <Fila
                    key={f.clave}
                    fila={f}
                    actual={actual}
                    render={(v) => <CeldaPago fila={v} proyectoId={proyectoId} permisos={permisos} />}
                    extraNombre={
                      ultima && ultima.seccion === "contratistas" ? (
                        <div className="mt-0.5 text-[12px] font-normal">
                          <VerConcepto nombre={ultima.nombre} conceptos={ultima.conceptos} fuente={ultima.fuenteConceptos} conceptoLegado={ultima.concepto} />
                        </div>
                      ) : null
                    }
                  />
                );
              })}

              <FilaSeccion titulo="Gastos" actual={actual} />
              {hoja.gastos.length === 0 && <FilaVacia actual={actual} texto="Sin gastos en estas semanas." />}
              {hoja.gastos.map((f) => (
                <Fila
                  key={f.clave}
                  fila={f}
                  actual={actual}
                  render={(v) => (v.tipo === "pago" ? <CeldaPago fila={v.fila} proyectoId={proyectoId} permisos={permisos} /> : <CeldaGastoDirecto celda={v} />)}
                />
              ))}

              {verPrestamos && (
                <>
                  <FilaSeccion titulo="Préstamos" actual={actual} />
                  {hoja.prestamos.length === 0 && <FilaVacia actual={actual} texto="Sin préstamos en estas semanas." />}
                  {hoja.prestamos.map((f) => (
                    <Fila key={f.clave} fila={f} actual={actual} render={(v) => <CeldaPrestamo m={v} />} />
                  ))}
                </>
              )}

              <FilaValores
                titulo="Total de la semana"
                nota="personas + gastos"
                valores={hoja.total}
                actual={actual}
                clase="border-t-2 border-t-[#d9d2c4] bg-[#efebe3] text-[#152420]"
              />

              <FilaSeccion titulo="Cobro al cliente" actual={actual} />
              <FilaEstimacion titulo="Estimación General" celdas={hoja.general} actual={actual} />
              {hayPrivada && <FilaEstimacion titulo="Estimación Privada" celdas={hoja.privada} actual={actual} />}

              <FilaSeccion titulo="Utilidad" actual={actual} />
              <FilaValores titulo="Utilidad General" nota="estimado General − salidas" valores={hoja.utilidadGeneral} actual={actual} clase="bg-[#eef4f1]" utilidad />
              {hayPrivada && (
                <FilaValores titulo="Utilidad Privada" nota="estimado Privado − total de la semana" valores={hoja.utilidadPrivada} actual={actual} clase="bg-[#eef4f1]" utilidad />
              )}
            </tbody>
          </table>
        </div>
        <p className="px-4 py-2.5 text-[11px] text-[#6b706c]">
          Los préstamos solo dicen quién puso el dinero de un pago o gasto que ya está arriba; no suman al total. La utilidad sale cuando la estimación de esa semana ya está emitida (sin IVA).
        </p>
      </div>
    </details>
  );
}

function FilaVacia({ actual, texto }: { actual: 0 | 1 | null; texto: string }) {
  return (
    <tr>
      <th scope="row" className="border-b border-[#ebe7df] px-3 py-1.5 text-left text-[12px] font-normal text-[#9a9d99]">
        {texto}
      </th>
      {[0, 1].map((i) => (
        <td key={i} className={cn(CELDA, actual === i && CELDA_ACTUAL)} />
      ))}
      <td className={CELDA} />
    </tr>
  );
}
