import { requireSession } from "@/lib/server/auth/dal";
import { empresaTieneModulo, puedeGestionarRecibos, puedeLiquidarPagos, puedeVerPrestamos, puedeVerRecibosFinancieros } from "@/lib/server/permisos";
import { resumenPrestamosSemana } from "@/lib/server/prestamos";
import {
  obtenerOCrearSemana,
  formatearRangoSemana,
  fechaAParametro,
  parametroAFecha,
} from "@/lib/server/semanas";
import { obtenerReporteSemana } from "@/lib/server/reporte-general/queries";
import { obtenerMiReporte } from "@/lib/server/reporte-general/mi-reporte";
import { limitadoASusObras } from "@/lib/server/control-de-obra/obras-visibles";
import { MiReporteView } from "@/components/reporte-general/mi-reporte-view";
import {
  obraTieneEstado,
  obraCoincideBusqueda,
} from "@/lib/reporte-general/estado";
import { asegurarGastosRecurrentesGenerados } from "@/lib/server/control-de-obra/gastos-recurrentes";
import { obtenerResumenGastosEmpresaPorCategoria } from "@/lib/server/control-de-obra/gastos";
import { obtenerProyectoOficinaId } from "@/lib/server/control-de-obra/proyecto-oficina";
import { ResumenSemana } from "@/components/reporte-general/resumen-semana";
import { NavegacionSemana } from "@/components/reporte-general/navegacion-semana";
import { FiltrosProyectos } from "@/components/reporte-general/filtros-proyectos";
import { TablaProyectosHeader } from "@/components/reporte-general/tabla-proyectos-header";
import { GRID_PROYECTOS, ANCHO_MINIMO_TABLA } from "@/components/reporte-general/grid-proyectos";
import { VistaPersonas } from "@/components/reporte-general/vista-personas";
import { estadoRecibosPersonal } from "@/lib/server/reporte-general/recibos-personal";
import { agruparObra, agruparPorPersona, coincideTexto, desgloseObra, filasPago, importeFila, sumarDesgloses } from "@/lib/reporte-general/grupos";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/dinero";
import { ObraCard } from "@/components/reporte-general/obra-card";
import { Card } from "@/components/ui/card";
import type { EstatusPago } from "@/lib/generated/prisma/enums";

const ESTADO_A_ESTATUS: Record<string, EstatusPago> = {
  pendientes: "PENDIENTE_PAGO",
  puente: "PAGADO_PUENTE",
  liquidados: "LIQUIDADO",
};

export default async function ReporteGeneralPage(
  props: PageProps<"/reporte-general">
) {
  const usuario = await requireSession();

  if (!usuario.empresa) {
    return (
      <Card className="p-6 text-sm text-[var(--muted)]">
        Tu cuenta no tiene una empresa asignada.
      </Card>
    );
  }

  if (!empresaTieneModulo(usuario, "reporte_general")) {
    return (
      <Card className="p-6 text-sm text-[var(--muted)]">
        Tu plan no incluye el módulo de Reporte General.
      </Card>
    );
  }

  const searchParams = await props.searchParams;
  const fechaParam =
    typeof searchParams.fecha === "string" ? searchParams.fecha : undefined;
  const estadoParam =
    typeof searchParams.estado === "string" ? searchParams.estado : "todos";
  const qParam = typeof searchParams.q === "string" ? searchParams.q : "";
  const vistaParam = typeof searchParams.vista === "string" ? searchParams.vista : "obra";

  const semana = await obtenerOCrearSemana(
    usuario.empresa.id,
    parametroAFecha(fechaParam)
  );
  // Perezoso e idempotente — asegura que los gastos recurrentes de esta
  // semana ya existan aunque nadie haya entrado antes a Gastos (Gastos
  // transversal — recurrentes, septiembre 2026).
  await asegurarGastosRecurrentesGenerados(usuario.empresa.id, semana.id);

  const fechaAnterior = new Date(semana.fechaInicio);
  fechaAnterior.setDate(fechaAnterior.getDate() - 7);
  const fechaSiguiente = new Date(semana.fechaInicio);
  fechaSiguiente.setDate(fechaSiguiente.getDate() + 7);

  // Supervisor: solo lo suyo. Se resuelve antes de consultar cualquier obra.
  if (limitadoASusObras(usuario)) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold text-[var(--foreground)]">Reporte General</h1>
          <p className="mt-1 text-sm text-[var(--muted)]">Mis pagos y mis gastos · {formatearRangoSemana(semana)}</p>
        </div>
        <NavegacionSemana
          etiquetaSemana={`Semana ${semana.numero}`}
          fechaAnteriorParametro={fechaAParametro(fechaAnterior)}
          fechaSiguienteParametro={fechaAParametro(fechaSiguiente)}
        />
        <MiReporteView reporte={await obtenerMiReporte(usuario, semana.id)} />
      </div>
    );
  }

  const proyectoOficinaId = await obtenerProyectoOficinaId(usuario.empresa.id);
  const [reporteCompleto, resumenGastosEmpresa] = await Promise.all([
    obtenerReporteSemana(usuario.empresa.id, semana.id),
    proyectoOficinaId
      ? obtenerResumenGastosEmpresaPorCategoria(usuario, proyectoOficinaId, semana.id)
      : Promise.resolve(null),
  ]);

  // El Proyecto(tipo=OFICINA) es el vehículo interno de Gastos de Empresa —
  // nunca se pinta como una obra más (su agregación por beneficiario está
  // incompleta a propósito: un gasto de Empresa pagado directo, sin
  // pagador, nunca genera MovimientoSemanal — obtenerResumenGastosEmpresaPorCategoria
  // es la fuente correcta y completa para este bloque, ver ese comentario en
  // gastos.ts). Se excluye por completo de la lista de obras (Gastos
  // transversal, septiembre 2026).
  const todasLasObras = reporteCompleto.filter((o) => o.proyecto.tipo !== "OFICINA");

  const totalProyectos = todasLasObras.reduce((t, o) => t + o.totalSemana, 0);
  const pendienteDePago = todasLasObras.reduce((t, o) => t + o.pendienteSemana, 0);
  const pendienteAnteriores = todasLasObras.reduce((t, o) => t + o.pendienteAnteriores, 0);
  const desgloseTotal = sumarDesgloses(todasLasObras.map(desgloseObra));
  const obrasConPagos = todasLasObras.filter((o) => o.totalSemana > 0);
  const pagosSemana = todasLasObras.reduce(
    (t, o) => t + filasPago(o).filter((f) => f.deSemana === null && f.estatusAprobacion === "APROBADO" && importeFila(f) > 0).length,
    0
  );
  const conAnteriores = todasLasObras.filter((o) => o.pendienteAnteriores > 0);
  const pagosAnteriores = conAnteriores.reduce((t, o) => t + agruparObra(o).anteriores.length, 0);
  const detalleAnteriores = `${pagosAnteriores} pago${pagosAnteriores === 1 ? "" : "s"} · ${conAnteriores.map((o) => o.proyecto.nombre).join(", ")}`;

  const vista = vistaParam === "persona" ? "persona" : "obra";
  const estatusFiltro = ESTADO_A_ESTATUS[estadoParam];
  const obrasFiltradas = todasLasObras.filter((obra) => {
    if (qParam && !obraCoincideBusqueda(obra, qParam)) return false;
    if (estatusFiltro && !obraTieneEstado(obra, estatusFiltro)) return false;
    return true;
  });

  // Una obra con pagos de semanas anteriores aún sin hacer cuenta como con
  // movimiento: se ve en la semana actual.
  const conMovimientos = obrasFiltradas.filter((o) => o.totalSemana > 0 || o.pendienteAnteriores > 0);
  // Los filtros de estatus solo tienen sentido sobre movimientos existentes.
  const sinMovimientos = estatusFiltro
    ? []
    : obrasFiltradas.filter((o) => o.totalSemana === 0 && o.pendienteAnteriores === 0);
  const desgloseVisible = sumarDesgloses(conMovimientos.map(desgloseObra));
  const totalVisible = conMovimientos.reduce((t, o) => t + o.totalSemana, 0);
  const pendienteVisible = conMovimientos.reduce((t, o) => t + o.pendienteSemana, 0);

  // Vista por persona: con un filtro de estado, solo los pagos en ese estado.
  const personas = agruparPorPersona(conMovimientos)
    .map((p) => (estatusFiltro ? { ...p, pagos: p.pagos.filter((f) => f.estatusPago === estatusFiltro) } : p))
    .filter((p) => p.pagos.length > 0)
    .filter((p) => !qParam || coincideTexto(p.nombre, qParam) || p.pagos.some((f) => coincideTexto(f.obra.nombre, qParam)));

  const puedeLiquidar = puedeLiquidarPagos(usuario);
  const puedeVerRecibos = puedeVerRecibosFinancieros(usuario);
  const puedeGenerarRecibos = puedeGestionarRecibos(usuario);
  // Préstamos entre obras (diciembre 2026): botón por obra para Director/Administrador.
  const resumenPrestamos = puedeVerPrestamos(usuario) && vista === "obra" ? await resumenPrestamosSemana(usuario, semana.id) : null;
  const prestamosDe = (proyectoId: string) => (resumenPrestamos ? { semanaId: semana.id, resumen: resumenPrestamos[proyectoId] } : undefined);
  // Recibos de Personal / Administración (diciembre 2026): solo en la vista Por persona.
  const recibosPersonal =
    vista === "persona" && puedeVerRecibos
      ? await estadoRecibosPersonal(
          usuario,
          semana.id,
          personas.flatMap((p) => (p.beneficiarioPersonalId ? [p.beneficiarioPersonalId] : []))
        )
      : {};

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] leading-tight font-bold tracking-tight text-[var(--foreground)]">Reporte General</h1>
          <p className="mt-1 text-sm text-[var(--muted)]">Pagos de la semana por obra: contratistas, administración y gastos</p>
        </div>
        <NavegacionSemana
          etiquetaSemana={`Semana ${semana.numero}`}
          rango={formatearRangoSemana(semana).replace(/^Semana \d+ · /, "")}
          fechaAnteriorParametro={fechaAParametro(fechaAnterior)}
          fechaSiguienteParametro={fechaAParametro(fechaSiguiente)}
          estado={estadoParam}
          q={qParam}
          vista={vista}
        />
      </div>

      <ResumenSemana
        total={totalProyectos}
        pendiente={pendienteDePago}
        desglose={desgloseTotal}
        obras={obrasConPagos.length}
        pagos={pagosSemana}
        pendienteAnteriores={pendienteAnteriores}
        detalleAnteriores={detalleAnteriores}
        gastosEmpresa={resumenGastosEmpresa}
      />

      <FiltrosProyectos estadoActivo={estadoParam} vistaActiva={vista} fecha={fechaParam} q={qParam} />

      {todasLasObras.length === 0 ? (
        <Card className="p-6 text-sm text-[var(--muted)]">
          Todavía no hay obras registradas para {usuario.empresa.nombre}.
        </Card>
      ) : obrasFiltradas.length === 0 ? (
        <Card className="p-6 text-sm text-[var(--muted)]">
          Ningún proyecto coincide con el filtro o la búsqueda actual.
        </Card>
      ) : vista === "persona" ? (
        <VistaPersonas
          personas={personas}
          puedeLiquidar={puedeLiquidar}
          semanaId={semana.id}
          recibos={recibosPersonal}
          puedeGenerarRecibos={puedeGenerarRecibos}
        />
      ) : (
        <div className="space-y-6">
          {conMovimientos.length > 0 && (
            <Card className="overflow-hidden p-0">
              <div className="overflow-x-auto">
                <div className={ANCHO_MINIMO_TABLA}>
                  <TablaProyectosHeader />
                  {conMovimientos.map((obra, i) => (
                    <ObraCard key={obra.proyecto.id} obra={obra} index={i} puedeLiquidar={puedeLiquidar} puedeVerRecibos={puedeVerRecibos} puedeGenerarRecibos={puedeGenerarRecibos} prestamos={prestamosDe(obra.proyecto.id)} />
                  ))}
                  <div className={cn(GRID_PROYECTOS, "border-t border-[var(--border)] bg-black/[0.02] px-6 py-4 font-bold")}>
                    <span className="text-sm text-[var(--foreground)]">Total semana {semana.numero}</span>
                    <span className="text-right text-sm tabular-nums">{formatMoney(desgloseVisible.contratistas)}</span>
                    <span className="text-right text-sm tabular-nums">{formatMoney(desgloseVisible.administracionInterna + desgloseVisible.administracionOtros)}</span>
                    <span className="text-right text-sm tabular-nums">{formatMoney(desgloseVisible.gastos)}</span>
                    <span className="text-right text-base tabular-nums">{formatMoney(totalVisible)}</span>
                    <span className={cn("text-right text-sm tabular-nums", pendienteVisible > 0 && "text-red-700")}>{formatMoney(pendienteVisible)}</span>
                    <span />
                  </div>
                </div>
              </div>
            </Card>
          )}

          {sinMovimientos.length > 0 && (
            <details>
              <summary className="group flex cursor-pointer list-none items-center gap-1.5 px-1 py-1 text-xs font-semibold uppercase tracking-wide text-[var(--muted)] select-none [&::-webkit-details-marker]:hidden">
                <svg
                  viewBox="0 0 20 20"
                  className="h-3 w-3 shrink-0 transition-transform duration-200 ease-out group-open:rotate-90"
                  fill="currentColor"
                  aria-hidden="true"
                >
                  <path d="M7 4l6 6-6 6V4z" />
                </svg>
                Sin movimientos · {sinMovimientos.length} proyecto
                {sinMovimientos.length === 1 ? "" : "s"}
              </summary>
              <Card className="mt-2 overflow-hidden p-0">
                <div className="overflow-x-auto">
                  <div className={ANCHO_MINIMO_TABLA}>
                    <TablaProyectosHeader />
                    {sinMovimientos.map((obra, i) => (
                      <ObraCard key={obra.proyecto.id} obra={obra} index={i} puedeLiquidar={puedeLiquidar} puedeVerRecibos={puedeVerRecibos} puedeGenerarRecibos={puedeGenerarRecibos} prestamos={prestamosDe(obra.proyecto.id)} />
                    ))}
                  </div>
                </div>
              </Card>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
