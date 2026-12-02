import { Card } from "@/components/ui/card";
import { Table, Thead, Tr, Th, Td } from "@/components/ui/table";
import { EstadoPagoBadge } from "./estado-pago-badge";
import { BotonLiquidar } from "./boton-liquidar";
import { CeldaRecibo } from "./celda-recibo";
import { RevisionCoincidencia } from "./revision-coincidencia";
import { GRID_PROYECTOS } from "./grid-proyectos";
import { cn } from "@/lib/cn";
import { formatMoney, formatMoneyOrDash } from "@/lib/dinero";
import { formatearFecha } from "@/lib/fecha";
import { calcularEstadoProyecto } from "@/lib/reporte-general/estado";
import type {
  ConceptoContratadoFila,
  DetalleAdministracionInternaFila,
  DetallePagoFila,
  ReporteObra,
  ResumenReposicionFila,
} from "@/lib/server/reporte-general/queries";
import type { EstatusPago } from "@/lib/generated/prisma/enums";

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
function CeldaEstado({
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
  const folios = detalle.estimaciones.map((e) => (e.numero === null ? "s/n" : String(e.numero))).join(", ");
  return (
    <div>
      <details className="text-left">
        <summary className="cursor-pointer list-none underline decoration-dotted underline-offset-4 [&::-webkit-details-marker]:hidden">
          Administración interna
        </summary>
        <div className="mt-1.5 w-72 whitespace-normal rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 text-xs shadow-[0_1px_2px_rgba(0,0,0,0.04),0_8px_24px_-12px_rgba(0,0,0,0.16)]">
          {detalle.estimaciones.map((e, i) => (
            <Renglon
              key={i}
              etiqueta={`Administración Est. General ${e.numero ?? "s/n"}${e.importada ? " (anterior a ARQENTO)" : ""}`}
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

export function ObraCard({
  obra,
  index,
  puedeLiquidar,
  puedeVerRecibos,
  puedeGenerarRecibos,
}: {
  obra: ReporteObra;
  index: number;
  puedeLiquidar: boolean;
  puedeVerRecibos: boolean;
  puedeGenerarRecibos: boolean;
}) {
  const sinParticipantes =
    obra.contratistas.length === 0 &&
    obra.proveedores.length === 0 &&
    obra.administracion.length === 0;
  const estadoProyecto = calcularEstadoProyecto(obra);

  return (
    <Card
      className="enter overflow-hidden"
      style={{ transitionDelay: `${Math.min(index, 6) * 30}ms` }}
    >
      <details className="group">
        <summary
          className={cn(
            GRID_PROYECTOS,
            "cursor-pointer list-none px-5 py-3.5 select-none [&::-webkit-details-marker]:hidden"
          )}
        >
          <div className="flex min-w-0 items-center gap-3">
            <svg
              viewBox="0 0 20 20"
              className="h-3.5 w-3.5 shrink-0 text-[var(--muted)] transition-transform duration-200 ease-out group-open:rotate-90"
              fill="currentColor"
            >
              <path d="M7 4l6 6-6 6V4z" />
            </svg>
            <div className="min-w-0">
              <h3 className="truncate text-sm font-semibold text-[var(--foreground)]">
                {obra.proyecto.nombre}
              </h3>
              <p className="truncate text-xs text-[var(--muted)]">
                {TIPO_LABEL[obra.proyecto.tipo] ?? obra.proyecto.tipo}
                {obra.proyecto.estatus === "PAUSADO" && " · Pausada"}
              </p>
            </div>
          </div>
          <span className="text-right text-sm tabular-nums text-[var(--foreground)]">
            {formatMoneyOrDash(obra.totalFinSemana)}
          </span>
          <span className="text-right text-base font-semibold tabular-nums text-[var(--foreground)]">
            {formatMoney(obra.totalSemana)}
          </span>
          <span
            className={cn(
              "text-right text-sm tabular-nums",
              obra.pendienteSemana > 0
                ? "font-medium text-red-700"
                : "text-[var(--muted)]"
            )}
          >
            {formatMoneyOrDash(obra.pendienteSemana)}
            {obra.pendienteAnteriores > 0 && (
              <span className="block text-[11px] font-medium text-red-700">
                + {formatMoney(obra.pendienteAnteriores)} de semanas anteriores
              </span>
            )}
          </span>
          <span className="flex justify-end">
            <EstadoPagoBadge estatus={estadoProyecto} />
          </span>
        </summary>

        <div className="border-t border-[var(--border)] px-5 py-4">
          {sinParticipantes ? (
            <p className="py-2 text-sm text-[var(--muted)]">
              Todavía no hay contratistas, proveedores ni personal asignado a
              esta obra.
            </p>
          ) : (
            <div className="space-y-5">
              {obra.contratistas.length > 0 && (
                <Seccion titulo="Contratistas">
                  <Table>
                    <Thead>
                      <Tr>
                        <Th>Contratista</Th>
                        <Th>Concepto</Th>
                        <Th className="text-right">Contrato vigente</Th>
                        <Th className="text-right" title="Importe de los cortes aprobados, pagados o no. En obras migradas incluye el histórico importado, ya pagado fuera de ARQENTO. Es lo que se resta al contrato para el saldo.">
                          Acumulado aprobado
                        </Th>
                        <Th className="text-right" title="Contrato vigente − Acumulado aprobado">Saldo</Th>
                        <Th className="text-right" title="Dinero efectivamente pagado por sus cortes, con abonos y pagos de más.">
                          Pagado acumulado
                        </Th>
                        <Th className="text-right">Fin de semana</Th>
                        <Th>Recibo</Th>
                        <Th>Estado</Th>
                      </Tr>
                    </Thead>
                    <tbody>
                      {obra.contratistas.map((fila) => (
                        <Tr key={fila.movimientoId ?? fila.id}>
                          <Td className="font-medium">
                            {fila.nombre}
                            <EtiquetaSemanaAnterior deSemana={fila.deSemana} />
                            <EtiquetaOrigen origen={fila.origen} />
                          </Td>
                          <Td>
                            {fila.reposicion ? (
                              <VerGastosReposicion gastos={fila.reposicion.gastos} />
                            ) : (
                              <VerConcepto conceptos={fila.conceptos} conceptoLegado={fila.concepto} />
                            )}
                          </Td>
                          <Td className="text-right tabular-nums">
                            <details className="group/vigente relative inline-block text-left">
                              <summary className="cursor-pointer list-none underline decoration-dotted underline-offset-4 [&::-webkit-details-marker]:hidden">
                                {formatMoney(fila.montoContractualVigente)}
                              </summary>
                              <div className="absolute right-0 z-20 mt-1.5 w-56 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 text-xs shadow-[0_1px_2px_rgba(0,0,0,0.04),0_8px_24px_-12px_rgba(0,0,0,0.16)]">
                                <div className="flex items-center justify-between gap-4 text-[var(--muted)]">
                                  <span>Contrato base</span>
                                  <span className="tabular-nums text-[var(--foreground)]">
                                    {formatMoney(fila.montoContrato)}
                                  </span>
                                </div>
                                <div className="mt-1.5 flex items-center justify-between gap-4 text-[var(--muted)]">
                                  <span>Aditivas autorizadas</span>
                                  <span className="tabular-nums text-[var(--foreground)]">
                                    {formatMoneyOrDash(fila.aditivasAutorizadas)}
                                  </span>
                                </div>
                                <div className="mt-1.5 flex items-center justify-between gap-4 border-t border-[var(--border)] pt-1.5 font-semibold text-[var(--foreground)]">
                                  <span>Total vigente</span>
                                  <span className="tabular-nums">
                                    {formatMoney(fila.montoContractualVigente)}
                                  </span>
                                </div>
                              </div>
                            </details>
                          </Td>
                          <Td className="text-right tabular-nums">
                            {formatMoneyOrDash(fila.acumuladoAprobado)}
                          </Td>
                          <Td className="text-right font-medium tabular-nums">
                            {formatMoney(fila.saldo)}
                          </Td>
                          <Td className="text-right tabular-nums">
                            {formatMoneyOrDash(fila.pagadoAcumulado)}
                          </Td>
                          <Td className="text-right tabular-nums">
                            {formatMoneyOrDash(fila.montoFinSemana)}
                          </Td>
                          <Td>
                            <CeldaRecibo
                              proyectoId={obra.proyecto.id}
                              corteId={fila.corteId}
                              reciboId={fila.reciboId}
                              reciboFirmado={fila.reciboFirmado}
                              puedeVerRecibos={puedeVerRecibos}
                              puedeGenerarRecibos={puedeGenerarRecibos}
                            />
                          </Td>
                          <Td>
                            <CeldaEstado fila={fila} puedeLiquidar={puedeLiquidar} proyectoId={obra.proyecto.id} />
                          </Td>
                        </Tr>
                      ))}
                    </tbody>
                  </Table>
                </Seccion>
              )}

              {obra.proveedores.length > 0 && (
                <Seccion titulo="Proveedores y servicios">
                  <Table>
                    <Thead>
                      <Tr>
                        <Th>Proveedor</Th>
                        <Th>Giro</Th>
                        <Th className="text-right">Fin de semana</Th>
                        <Th>Estado</Th>
                      </Tr>
                    </Thead>
                    <tbody>
                      {obra.proveedores.map((fila) => (
                        <Tr key={fila.movimientoId ?? fila.id}>
                          <Td className="font-medium">
                            {fila.nombre}
                            <EtiquetaSemanaAnterior deSemana={fila.deSemana} />
                            <EtiquetaOrigen origen={fila.origen} />
                          </Td>
                          <Td className="text-[var(--muted)]">
                            {fila.reposicion ? <VerGastosReposicion gastos={fila.reposicion.gastos} /> : (fila.giro ?? "—")}
                          </Td>
                          <Td className="text-right tabular-nums">
                            {formatMoneyOrDash(fila.montoFinSemana)}
                          </Td>
                          <Td>
                            <CeldaEstado fila={fila} puedeLiquidar={puedeLiquidar} proyectoId={obra.proyecto.id} />
                          </Td>
                        </Tr>
                      ))}
                    </tbody>
                  </Table>
                </Seccion>
              )}

              {obra.administracion.length > 0 && (
                <Seccion titulo="Administración">
                  <Table>
                    <Thead>
                      <Tr>
                        <Th>Persona</Th>
                        <Th>Puesto</Th>
                        <Th>Concepto</Th>
                        <Th className="text-right">Fin de semana</Th>
                        <Th>Estado</Th>
                      </Tr>
                    </Thead>
                    <tbody>
                      {obra.administracion.map((fila) => (
                        <Tr key={fila.movimientoId ?? fila.id}>
                          <Td className="font-medium">
                            {fila.nombre}
                            <EtiquetaSemanaAnterior deSemana={fila.deSemana} />
                            <EtiquetaOrigen origen={fila.origen} />
                          </Td>
                          <Td className="text-[var(--muted)]">
                            {fila.puesto ?? "—"}
                          </Td>
                          <Td className="text-[var(--muted)]">
                            {fila.administracionInterna ? (
                              <VerAdministracionInterna detalle={fila.administracionInterna} />
                            ) : fila.reposicion ? (
                              <VerGastosReposicion gastos={fila.reposicion.gastos} />
                            ) : fila.concepto ? (
                              <span className="line-clamp-2 max-w-[260px] whitespace-normal">{fila.concepto}</span>
                            ) : (
                              "—"
                            )}
                          </Td>
                          <Td className="text-right tabular-nums">
                            {formatMoneyOrDash(fila.montoFinSemana)}
                          </Td>
                          <Td>
                            <CeldaEstado fila={fila} puedeLiquidar={puedeLiquidar} proyectoId={obra.proyecto.id} />
                          </Td>
                        </Tr>
                      ))}
                    </tbody>
                  </Table>
                </Seccion>
              )}
            </div>
          )}
        </div>
      </details>
    </Card>
  );
}

function Seccion({
  titulo,
  children,
}: {
  titulo: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
        {titulo}
      </h4>
      {children}
    </div>
  );
}
