import { Table, Thead, Tr, Th, Td } from "@/components/ui/table";
import { EstadoPagoBadge } from "./estado-pago-badge";
import { BotonLiquidar } from "./boton-liquidar";
import { BotonCancelarLiquidacion } from "./boton-cancelar-liquidacion";
import { CeldaRecibo } from "./celda-recibo";
import { RevisionCoincidencia } from "./revision-coincidencia";
import { GRID_PROYECTOS } from "./grid-proyectos";
import { COLOR_TIPO } from "./resumen-semana";
import { agruparObra, desgloseObra, importeFila, type FilaPago } from "@/lib/reporte-general/grupos";
import { cn } from "@/lib/cn";
import { formatMoney, formatMoneyOrDash } from "@/lib/dinero";
import { formatearFecha } from "@/lib/fecha";
import { calcularEstadoProyecto } from "@/lib/reporte-general/estado";
import type {
  ConceptoContratadoFila,
  DetalleAdministracionInternaFila,
  DetallePagoFila,
  FilaContratista,
  ReporteObra,
  ResumenReposicionFila,
} from "@/lib/server/reporte-general/queries";
import type { EstatusPago } from "@/lib/generated/prisma/enums";
import { BotonPrestamosObra } from "@/components/prestamos/boton-prestamos-obra";

function formatFechaCorta(iso: string): string {
  return new Date(iso).toLocaleDateString("es-MX", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

// Celda de Estado compartida por las 3 secciones (Contratistas/Proveedores/
// Administración) — un movimiento LIQUIDADO muestra su fecha discreta debajo
// del badge; uno PENDIENTE_PAGO ofrece "Liquidar" solo si el usuario tiene
// permiso, sin llenar la tabla de botones para el resto de los estados.
// R2: una reposición con abonos parciales muestra, discreto, lo abonado y el
// saldo (lo que realmente se liquidará); una con inconsistencias históricas
// (clase B) muestra "Revisar abonos" en lugar de "Liquidar". El importe de la
// fila y los totales no cambian.
export function CeldaEstado({
  fila,
  puedeLiquidar,
  proyectoId,
}: {
  fila: {
    estatusPago: EstatusPago | null;
    fechaPago: string | null;
    movimientoId: string | null;
    reposicion: ResumenReposicionFila | null;
    pago: DetallePagoFila;
    administracionInterna: DetalleAdministracionInternaFila | null;
  };
  puedeLiquidar: boolean;
  proyectoId: string;
}) {
  const enRevision = fila.administracionInterna?.enRevision ?? false;
  if (enRevision) {
    return (
      <div>
        <span className="inline-flex items-center rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 ring-1 ring-amber-200">
          En revisión
        </span>
        <p className="mt-0.5 max-w-[200px] whitespace-normal text-[11px] text-[var(--muted)]">
          Coincide con un pago manual. No cuenta en el pendiente ni se puede liquidar hasta revisarlo.
        </p>
        {puedeLiquidar && fila.movimientoId && <RevisionCoincidencia movimientoId={fila.movimientoId} />}
      </div>
    );
  }
  const reposicion = fila.reposicion;
  const requiereRevision = reposicion?.requiereRevision ?? false;
  const conAbonosParciales =
    fila.estatusPago === "PENDIENTE_PAGO" &&
    reposicion !== null &&
    !requiereRevision &&
    reposicion.abonado > 0 &&
    reposicion.saldoPendiente > 0;
  return (
    <div>
      <EstadoPagoBadge estatus={fila.estatusPago} />
      {fila.estatusPago === "LIQUIDADO" && fila.fechaPago && (
        <p className="mt-0.5 text-[11px] text-[var(--muted)]">
          {formatFechaCorta(fila.fechaPago)}
        </p>
      )}
      {fila.pago.saldoDe && (
        <p className="mt-0.5 text-[11px] text-[var(--muted)]">Saldo de {fila.pago.saldoDe.semana}</p>
      )}
      {fila.estatusPago === "LIQUIDADO" && <DetallePago pago={fila.pago} />}
      {fila.estatusPago === "LIQUIDADO" && puedeLiquidar && fila.movimientoId && reposicion === null && (
        <BotonCancelarLiquidacion movimientoId={fila.movimientoId} montoPagado={fila.pago.montoPagado} />
      )}
      {conAbonosParciales && (
        <p className="mt-0.5 text-[11px] text-[var(--muted)]">
          Abonado {formatMoney(reposicion.abonado)} · Saldo {formatMoney(reposicion.saldoPendiente)}
        </p>
      )}
      {requiereRevision && (
        <p
          className="mt-0.5 text-[11px] font-medium text-amber-700"
          title="Los abonos, el cierre o el importe de esta reposición no coinciden. Revísala en Reposiciones antes de liquidar."
        >
          Revisar abonos
        </p>
      )}
      {fila.estatusPago === "PENDIENTE_PAGO" && puedeLiquidar && fila.movimientoId && !requiereRevision && (
        <BotonLiquidar
          movimientoId={fila.movimientoId}
          reposicion={reposicion}
          pendiente={fila.pago.saldoPendiente}
          importeOriginal={fila.pago.importeOriginal}
          proyectoId={proyectoId}
        />
      )}
    </div>
  );
}

const RESULTADO_LABEL: Record<string, string> = {
  EXACTO: "Liquidado por el pendiente",
  MAYOR: "Se pagó más que el pendiente",
  MENOR_CERRADO: "Se pagó menos y el saldo se cerró",
  MENOR_TRASLADADO: "Se pagó menos y el saldo pasó a otra semana",
};

const signo = (n: number) => (n > 0 ? "+" : n < 0 ? "−" : "") + formatMoney(Math.abs(n));

// Detalle del pago de un movimiento liquidado: importe original, monto
// realmente pagado, diferencia y saldo pendiente. Un movimiento liquidado por
// su importe exacto solo muestra el enlace discreto.
function DetallePago({ pago }: { pago: DetallePagoFila }) {
  const conDiferencia = pago.diferencia !== null && pago.diferencia !== 0;
  return (
    <details className="mt-0.5 text-left">
      <summary
        className={cn(
          "cursor-pointer list-none text-[11px] underline decoration-dotted underline-offset-4 [&::-webkit-details-marker]:hidden",
          conDiferencia ? "font-medium text-amber-700" : "text-[var(--muted)]"
        )}
      >
        {conDiferencia ? `Pagado ${formatMoney(pago.montoPagado ?? 0)}` : "Ver pago"}
      </summary>
      <div className="mt-1.5 w-64 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 text-xs shadow-[0_1px_2px_rgba(0,0,0,0.04),0_8px_24px_-12px_rgba(0,0,0,0.16)]">
        <Renglon etiqueta="Importe original" valor={formatMoney(pago.importeOriginal)} />
        <Renglon etiqueta="Monto pagado" valor={formatMoney(pago.montoPagado ?? 0)} />
        <Renglon etiqueta="Diferencia" valor={pago.diferencia ? signo(pago.diferencia) : "—"} />
        <Renglon etiqueta="Saldo pendiente" valor={formatMoney(pago.saldoPendiente)} fuerte />
        {pago.resultado && <p className="mt-2 text-[var(--muted)]">{RESULTADO_LABEL[pago.resultado]}</p>}
        {pago.resultado === "MENOR_CERRADO" && (
          <p className="mt-1 text-[var(--muted)]">
            La diferencia no se registró como dinero pagado.
          </p>
        )}
        {pago.saldoTrasladado !== null && (
          <p className="mt-1 text-[var(--muted)]">
            {formatMoney(pago.saldoTrasladado)} quedaron pendientes en {pago.trasladadoA ?? "la semana siguiente"}.
          </p>
        )}
        {pago.saldoDe && (
          <p className="mt-1 text-[var(--muted)]">
            Saldo de {pago.saldoDe.semana} (importe original {formatMoney(pago.saldoDe.importeOriginal)}).
          </p>
        )}
      </div>
    </details>
  );
}

function Renglon({ etiqueta, valor, fuerte = false }: { etiqueta: string; valor: string; fuerte?: boolean }) {
  return (
    <div className={cn("mt-1 flex items-center justify-between gap-4 first:mt-0", fuerte ? "font-semibold text-[var(--foreground)]" : "text-[var(--muted)]")}>
      <span>{etiqueta}</span>
      <span className="tabular-nums text-[var(--foreground)]">{valor}</span>
    </div>
  );
}

// Concepto de un pago de Administración interna: de qué estimaciones General
// sale, la base de administración y el porcentaje aplicado.
function VerAdministracionInterna({ detalle }: { detalle: DetalleAdministracionInternaFila }) {
  const folios = detalle.estimaciones.filter((e) => !e.preliminar).map((e) => (e.numero === null ? "s/n" : String(e.numero))).join(", ");
  return (
    <div>
      <details className="text-left">
        <summary className="cursor-pointer list-none underline decoration-dotted underline-offset-4 [&::-webkit-details-marker]:hidden">
          {detalle.porcentaje.toLocaleString("es-MX", { maximumFractionDigits: 4 })} % de {formatMoney(detalle.base)}
        </summary>
        <div className="mt-1.5 w-72 whitespace-normal rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 text-xs shadow-[0_1px_2px_rgba(0,0,0,0.04),0_8px_24px_-12px_rgba(0,0,0,0.16)]">
          {detalle.estimaciones.map((e, i) => (
            <Renglon
              key={i}
              etiqueta={e.preliminar ? "Administración General (borrador, sin emitir)" : `Administración Est. General ${e.numero ?? "s/n"}${e.importada ? " (anterior a ARQENTO)" : ""}`}
              valor={formatMoney(e.administracion)}
            />
          ))}
          {detalle.estimaciones.length > 1 && <Renglon etiqueta="Base" valor={formatMoney(detalle.base)} />}
          <Renglon etiqueta="Porcentaje" valor={`${detalle.porcentaje.toLocaleString("es-MX", { maximumFractionDigits: 4 })} %`} />
          <p className="mt-2 whitespace-normal text-[var(--muted)]">
            {formatMoney(detalle.base)} × {detalle.porcentaje.toLocaleString("es-MX", { maximumFractionDigits: 4 })} %
            {folios ? ` · Est. General ${folios}` : ""}
          </p>
        </div>
      </details>
      {detalle.importeRecalculado !== null && (
        <p className="mt-0.5 text-[11px] font-medium text-amber-700" title="El movimiento ya tiene pagos y no se actualizó.">
          Requiere revisión: el cálculo vigente es {formatMoney(detalle.importeRecalculado)}
        </p>
      )}
      {detalle.enRevision && detalle.pagoManual && (
        <p className="mt-0.5 max-w-[260px] whitespace-normal text-[11px] font-medium text-amber-700">
          Coincide con un pago manual de {formatMoney(detalle.pagoManual.importe)}
          {detalle.pagoManual.estatusPago === "LIQUIDADO" ? " ya liquidado" : ""} a esta persona en la semana.
        </p>
      )}
    </div>
  );
}

const TIPO_LABEL: Record<string, string> = {
  FORMAL: "Obra",
  MOMENTANEA: "Obra momentánea",
  OFICINA: "Oficina",
};

// Solo se muestra cuando el origen NO es el corte de contratista de siempre
// — la fila normal (95%+ de los casos) no cambia visualmente en nada; esto
// solo aparece cuando un beneficiario tiene más de un movimiento la misma
// semana (p. ej. corte + reposición de gastos).
const ORIGEN_LABEL: Record<string, string> = {
  REPOSICION_GASTOS: "Reposición",
  ORDEN_COMPRA: "Orden de compra",
  MANUAL: "Manual",
  ADMINISTRACION_INTERNA: "Administración interna",
  SALDO_TRASLADADO: "Saldo trasladado",
  NOMINA: "Nómina",
};

// Pago de una semana anterior que sigue sin hacerse (diciembre 2026): se ve
// en la semana actual con su semana de origen; no suma en los totales de esta
// semana.
function EtiquetaSemanaAnterior({ deSemana }: { deSemana: string | null }) {
  if (!deSemana) return null;
  return (
    <span className="ml-1.5 rounded-full bg-red-50 px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap text-red-800 ring-1 ring-red-200">
      de {deSemana}
    </span>
  );
}

function EtiquetaOrigen({ origen }: { origen: string | null }) {
  if (!origen || origen === "CORTE_CONTRATISTA") return null;
  return (
    <span className="ml-1.5 rounded-full bg-black/[0.04] px-1.5 py-0.5 text-[10px] font-medium text-[var(--muted)]">
      {ORIGEN_LABEL[origen] ?? origen}
    </span>
  );
}

// Concepto de una reposición: los gastos que la forman (noviembre 2026). El
// resumen muestra el primero y cuántos más hay; al abrirlo, cada gasto con su
// fecha e importe. Se despliega dentro de la celda (no flota): la tabla recorta
// lo que sobresale y la reposición suele ser la última fila.
function VerGastosReposicion({ gastos }: { gastos: ResumenReposicionFila["gastos"] }) {
  if (gastos.length === 0) return <span className="text-[var(--muted)]">—</span>;
  const resumen = gastos.length === 1 ? gastos[0].descripcion : `${gastos[0].descripcion} y ${gastos.length - 1} más`;
  return (
    <details className="max-w-[280px] text-left">
      <summary className="cursor-pointer list-none truncate underline decoration-dotted underline-offset-4 [&::-webkit-details-marker]:hidden">
        {resumen}
      </summary>
      <div className="mt-2 max-h-72 overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 text-xs">
        <p className="mb-2 font-medium text-[var(--muted)]">
          Reposición de {gastos.length} gasto{gastos.length === 1 ? "" : "s"}
        </p>
        <ul className="space-y-2">
          {gastos.map((g, i) => (
            <li key={i} className="whitespace-normal">
              <p className="text-[var(--foreground)]">{g.descripcion}</p>
              <p className="mt-0.5 flex justify-between gap-4 tabular-nums text-[var(--muted)]">
                <span>{formatearFecha(new Date(g.fecha))}</span>
                <span>{formatMoney(g.monto)}</span>
              </p>
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}

// «Ver concepto»: mismo estilo que el desglose de Contrato vigente. Muestra
// los conceptos del contrato del contratista en esta obra; un beneficiario
// antiguo sin contrato por conceptos muestra su texto de concepto.
function VerConcepto({
  conceptos,
  conceptoLegado,
}: {
  conceptos: ConceptoContratadoFila[];
  conceptoLegado: string | null;
}) {
  if (conceptos.length === 0 && !conceptoLegado) {
    return <span className="text-[var(--muted)]">—</span>;
  }
  return (
    <details className="relative inline-block text-left">
      <summary className="cursor-pointer list-none underline decoration-dotted underline-offset-4 [&::-webkit-details-marker]:hidden">
        Ver concepto
      </summary>
      <div className="absolute left-0 z-20 mt-1.5 max-h-72 w-80 overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 text-xs shadow-[0_1px_2px_rgba(0,0,0,0.04),0_8px_24px_-12px_rgba(0,0,0,0.16)]">
        {conceptos.length === 0 ? (
          <p className="whitespace-normal text-[var(--foreground)]">{conceptoLegado}</p>
        ) : (
          <ul className="space-y-2">
            {conceptos.map((c, i) => (
              <li key={i} className="whitespace-normal">
                <p className="text-[var(--foreground)]">{c.descripcion}</p>
                <p className="mt-0.5 flex justify-between gap-4 tabular-nums text-[var(--muted)]">
                  <span>
                    {c.cantidad.toLocaleString("es-MX", { maximumFractionDigits: 3 })} {c.unidad}
                  </span>
                  <span>{formatMoney(c.importe)}</span>
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}

// «Ver contrato»: los datos contractuales del contratista (antes eran cuatro
// columnas) en un desplegable, para que la fila se lea de un vistazo.
function VerContrato({ fila }: { fila: FilaContratista }) {
  return (
    <details className="group/contrato relative inline-block text-left">
      <summary className="cursor-pointer list-none text-[13px] underline decoration-dotted underline-offset-4 [&::-webkit-details-marker]:hidden">
        Saldo {formatMoney(fila.saldo)}
      </summary>
      <div className="absolute left-0 z-20 mt-1.5 w-64 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 text-xs shadow-[0_1px_2px_rgba(0,0,0,0.04),0_8px_24px_-12px_rgba(0,0,0,0.16)]">
        <Renglon etiqueta="Contrato base" valor={formatMoney(fila.montoContrato)} />
        <Renglon etiqueta="Aditivas autorizadas" valor={formatMoneyOrDash(fila.aditivasAutorizadas)} />
        <Renglon etiqueta="Total vigente" valor={formatMoney(fila.montoContractualVigente)} fuerte />
        <div className="my-2 border-t border-[var(--border)]" />
        <Renglon etiqueta="Acumulado aprobado" valor={formatMoneyOrDash(fila.acumuladoAprobado)} />
        <Renglon etiqueta="Saldo del contrato" valor={formatMoney(fila.saldo)} fuerte />
        <Renglon etiqueta="Pagado acumulado" valor={formatMoneyOrDash(fila.pagadoAcumulado)} />
        <p className="mt-2 whitespace-normal text-[var(--muted)]">
          Saldo = total vigente − acumulado aprobado. Pagado acumulado: dinero efectivamente pagado por sus cortes.
        </p>
      </div>
    </details>
  );
}

const esPreliminar = (f: { administracionInterna: DetalleAdministracionInternaFila | null }) =>
  f.administracionInterna?.estimaciones.some((e) => e.preliminar) ?? false;

const ETIQUETA_SECCION: Record<FilaPago["seccion"], string> = {
  contratistas: "Contratista",
  proveedores: "Proveedor",
  administracion: "Administración",
};

export function ObraCard({
  obra,
  index,
  puedeLiquidar,
  puedeVerRecibos,
  puedeGenerarRecibos,
  prestamos,
}: {
  obra: ReporteObra;
  index: number;
  puedeLiquidar: boolean;
  puedeVerRecibos: boolean;
  puedeGenerarRecibos: boolean;
  /** Préstamos entre obras (diciembre 2026): solo Director/Administrador con el módulo. */
  prestamos?: { semanaId: string; resumen?: string };
}) {
  const grupos = agruparObra(obra);
  const desglose = desgloseObra(obra);
  const administracion = desglose.administracionInterna + desglose.administracionOtros;
  const sinParticipantes =
    obra.contratistas.length === 0 && obra.proveedores.length === 0 && obra.administracion.length === 0;
  // Tiene participantes, pero nadie con pago esta semana (los de $0 no se listan).
  const sinPagos =
    !sinParticipantes &&
    grupos.contratistas.length + grupos.administracionInterna.length + grupos.administracionOtros.length + grupos.gastos.length + grupos.anteriores.length === 0;
  const estadoProyecto = calcularEstadoProyecto(obra);
  const contratistasCuenta = new Set(grupos.contratistas.filter((f) => importeFila(f) > 0).map((f) => f.id)).size;
  const conReparto = grupos.administracionInterna.length > 0;
  const detalle = [
    TIPO_LABEL[obra.proyecto.tipo] ?? obra.proyecto.tipo,
    obra.proyecto.estatus === "PAUSADO" ? "Pausada" : null,
    contratistasCuenta > 0 ? `${contratistasCuenta} contratista${contratistasCuenta === 1 ? "" : "s"}` : null,
    conReparto ? "administración interna" : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const celda = (f: Parameters<typeof CeldaEstado>[0]["fila"]) => (
    <CeldaEstado fila={f} puedeLiquidar={puedeLiquidar} proyectoId={obra.proyecto.id} />
  );

  return (
    <div className="enter border-b border-[var(--border)] last:border-b-0" style={{ transitionDelay: `${Math.min(index, 6) * 30}ms` }}>
      <details className="group">
        <summary
          className={cn(
            GRID_PROYECTOS,
            "cursor-pointer list-none px-6 py-4 select-none transition-colors duration-150 ease-out hover:bg-black/[0.015] group-open:bg-black/[0.02] [&::-webkit-details-marker]:hidden"
          )}
        >
          <div className="flex min-w-0 items-center gap-3">
            <svg
              viewBox="0 0 24 24"
              className="h-3.5 w-3.5 shrink-0 text-[var(--muted)] transition-transform duration-200 ease-out group-open:rotate-90"
              fill="none"
              stroke="currentColor"
              strokeWidth={2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M9 6l6 6-6 6" />
            </svg>
            <div className="min-w-0">
              <h3 className="truncate text-[15px] font-semibold text-[var(--foreground)]">{obra.proyecto.nombre}</h3>
              <p className="truncate text-xs text-[var(--muted)]">{detalle}</p>
            </div>
          </div>
          <span className="text-right text-sm tabular-nums text-[var(--foreground)]/80">{formatMoneyOrDash(desglose.contratistas)}</span>
          <span className="text-right text-sm tabular-nums text-[var(--foreground)]/80">{formatMoneyOrDash(administracion)}</span>
          <span className="text-right text-sm tabular-nums text-[var(--foreground)]/80">{formatMoneyOrDash(desglose.gastos)}</span>
          <span className="text-right text-base font-bold tabular-nums text-[var(--foreground)]">{formatMoney(obra.totalSemana)}</span>
          <span className={cn("text-right text-sm tabular-nums", obra.pendienteSemana > 0 ? "font-semibold text-red-700" : "text-[var(--muted)]")}>
            {formatMoneyOrDash(obra.pendienteSemana)}
            {obra.pendienteAnteriores > 0 && (
              <span className="block text-xs font-semibold text-red-700">+ {formatMoney(obra.pendienteAnteriores)} anterior</span>
            )}
          </span>
          <span className="flex justify-end">
            <EstadoPagoBadge estatus={estadoProyecto} />
          </span>
        </summary>

        <div className="space-y-5 bg-black/[0.015] px-6 pt-2 pb-6 pl-12">
          {sinParticipantes ? (
            <p className="py-2 text-sm text-[var(--muted)]">
              Todavía no hay contratistas, proveedores ni personal asignado a esta obra.
            </p>
          ) : sinPagos ? (
            <p className="py-2 text-sm text-[var(--muted)]">Nadie tiene pagos en esta semana.</p>
          ) : (
            <>
              {grupos.contratistas.length > 0 && (
                <Grupo titulo="Contratistas" nota="cortes de la semana" color={COLOR_TIPO.contratistas} subtotal={desglose.contratistas}>
                  <Table>
                    <Thead>
                      <Tr>
                        <Th>Contratista</Th>
                        <Th>Concepto</Th>
                        <Th>Contrato</Th>
                        <Th className="text-right">Esta semana</Th>
                        <Th>Recibo</Th>
                        <Th>Estado</Th>
                      </Tr>
                    </Thead>
                    <tbody>
                      {grupos.contratistas.map((fila) => (
                        <Tr key={fila.movimientoId ?? fila.id}>
                          <Td className="font-medium">
                            {fila.nombre}
                            <EtiquetaOrigen origen={fila.origen} />
                          </Td>
                          <Td>
                            <VerConcepto conceptos={fila.conceptos} conceptoLegado={fila.concepto} />
                          </Td>
                          <Td>
                            <VerContrato fila={fila} />
                          </Td>
                          <Td className="text-right font-semibold tabular-nums">{formatMoneyOrDash(importeFila(fila))}</Td>
                          <Td>
                            <CeldaRecibo
                              proyectoId={obra.proyecto.id}
                              corteId={fila.corteId}
                              movimientoSaldoId={fila.reciboDeSaldo ? fila.movimientoId : null}
                              reciboId={fila.reciboId}
                              reciboFirmado={fila.reciboFirmado}
                              puedeVerRecibos={puedeVerRecibos}
                              puedeGenerarRecibos={puedeGenerarRecibos}
                            />
                          </Td>
                          <Td>{celda(fila)}</Td>
                        </Tr>
                      ))}
                    </tbody>
                  </Table>
                </Grupo>
              )}

              {grupos.administracionInterna.length > 0 && (
                <Grupo
                  titulo="Administración interna"
                  nota={grupos.administracionInterna.some(esPreliminar) ? "preliminar hasta emitir la estimación General" : "de la estimación General"}
                  color={COLOR_TIPO.administracionInterna}
                  subtotal={desglose.administracionInterna}
                >
                  <Table>
                    <Thead>
                      <Tr>
                        <Th>Persona</Th>
                        <Th>Cálculo</Th>
                        <Th className="text-right">Esta semana</Th>
                        <Th>Estado</Th>
                      </Tr>
                    </Thead>
                    <tbody>
                      {grupos.administracionInterna.map((fila) => (
                        <Tr key={fila.movimientoId ?? fila.id}>
                          <Td className="font-medium">
                            {fila.nombre}
                            {esPreliminar(fila) && (
                              <span
                                className="ml-1.5 rounded-full bg-orange-50 px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap text-orange-800 ring-1 ring-orange-200"
                                title="Calculada con la estimación General en borrador; se confirma al emitirla."
                              >
                                Preliminar · se confirma al emitir
                              </span>
                            )}
                          </Td>
                          <Td className="text-[var(--muted)]">
                            {fila.administracionInterna && <VerAdministracionInterna detalle={fila.administracionInterna} />}
                          </Td>
                          <Td className="text-right font-semibold tabular-nums">{formatMoneyOrDash(importeFila(fila))}</Td>
                          <Td>{celda(fila)}</Td>
                        </Tr>
                      ))}
                    </tbody>
                  </Table>
                </Grupo>
              )}

              {grupos.administracionOtros.length > 0 && (
                <Grupo titulo="Supervisión y otros pagos" nota="personal de administración" color={COLOR_TIPO.administracionOtros} subtotal={desglose.administracionOtros}>
                  <Table>
                    <Thead>
                      <Tr>
                        <Th>Persona</Th>
                        <Th>Puesto</Th>
                        <Th>Concepto</Th>
                        <Th className="text-right">Esta semana</Th>
                        <Th>Estado</Th>
                      </Tr>
                    </Thead>
                    <tbody>
                      {grupos.administracionOtros.map((fila) => (
                        <Tr key={fila.movimientoId ?? fila.id}>
                          <Td className="font-medium">
                            {fila.nombre}
                            <EtiquetaOrigen origen={fila.origen} />
                          </Td>
                          <Td className="text-[var(--muted)]">{fila.puesto ?? "—"}</Td>
                          <Td className="text-[var(--muted)]">
                            {fila.concepto ? <span className="line-clamp-2 max-w-[260px] whitespace-normal">{fila.concepto}</span> : "—"}
                          </Td>
                          <Td className="text-right font-semibold tabular-nums">{formatMoneyOrDash(importeFila(fila))}</Td>
                          <Td>{celda(fila)}</Td>
                        </Tr>
                      ))}
                    </tbody>
                  </Table>
                </Grupo>
              )}

              {grupos.gastos.length > 0 && (
                <Grupo titulo="Gastos y reposiciones" nota="proveedores y gastos de obra pagados por alguien" color={COLOR_TIPO.gastos} subtotal={desglose.gastos}>
                  <TablaFilasPago filas={grupos.gastos} celda={celda} />
                </Grupo>
              )}

              {grupos.anteriores.length > 0 && (
                <Grupo titulo="De semanas anteriores" nota="sin pagar; no suma en el total de esta semana" color="#b91c1c" subtotal={obra.pendienteAnteriores}>
                  <TablaFilasPago filas={grupos.anteriores} celda={celda} conSemana />
                </Grupo>
              )}

              {prestamos && obra.totalSemana > 0 && (
                <BotonPrestamosObra proyectoId={obra.proyecto.id} semanaId={prestamos.semanaId} resumen={prestamos.resumen} />
              )}
            </>
          )}
        </div>
      </details>
    </div>
  );
}

// Tabla genérica de pagos (gastos y semanas anteriores): beneficiario, de
// qué es, importe y estado.
function TablaFilasPago({
  filas,
  celda,
  conSemana = false,
}: {
  filas: FilaPago[];
  celda: (f: FilaPago) => React.ReactNode;
  conSemana?: boolean;
}) {
  return (
    <Table>
      <Thead>
        <Tr>
          <Th>Beneficiario</Th>
          <Th>Detalle</Th>
          <Th className="text-right">Importe</Th>
          <Th>Estado</Th>
        </Tr>
      </Thead>
      <tbody>
        {filas.map((fila) => (
          <Tr key={fila.movimientoId ?? fila.id}>
            <Td className="font-medium">
              {fila.nombre}
              {conSemana && <EtiquetaSemanaAnterior deSemana={fila.deSemana} />}
              <EtiquetaOrigen origen={fila.origen} />
            </Td>
            <Td className="text-[var(--muted)]">
              {fila.reposicion ? (
                <VerGastosReposicion gastos={fila.reposicion.gastos} />
              ) : fila.seccion === "proveedores" ? (
                (fila.giro ?? "Proveedor")
              ) : fila.administracionInterna ? (
                <VerAdministracionInterna detalle={fila.administracionInterna} />
              ) : (
                ETIQUETA_SECCION[fila.seccion]
              )}
            </Td>
            <Td className="text-right font-semibold tabular-nums">{formatMoneyOrDash(importeFila(fila))}</Td>
            <Td>{celda(fila)}</Td>
          </Tr>
        ))}
      </tbody>
    </Table>
  );
}

function Grupo({
  titulo,
  nota,
  color,
  subtotal,
  children,
}: {
  titulo: string;
  nota: string;
  color: string;
  subtotal: number;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h4 className="flex items-center gap-2 text-[13px] font-semibold text-[var(--foreground)]">
          <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: color }} />
          {titulo}
          <span className="text-xs font-normal text-[var(--muted)]">{nota}</span>
        </h4>
        <span className="text-[13px] font-semibold tabular-nums text-[var(--foreground)]">{formatMoney(subtotal)}</span>
      </div>
      <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]">{children}</div>
    </section>
  );
}
