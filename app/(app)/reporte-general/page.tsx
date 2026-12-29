import Link from "next/link";
import { requireSession } from "@/lib/server/auth/dal";
import {
  capturaSoloGastosPropios,
  empresaTieneModulo,
  puedeCapturarGastos,
  puedeConfigurarVistaPrivada,
  puedeRegistrarGastoFueraDeCorte,
  puedeVerInformacionPrivada,
  puedeGestionarRecibos,
  puedeLiquidarPagos,
  puedeVerRecibosFinancieros,
} from "@/lib/server/permisos";
import { obtenerPanelPrestamos } from "@/lib/server/prestamos";
import { listarBeneficiariosParaGasto, listarObrasPrestamistas } from "@/lib/server/control-de-obra/gastos";
import { obtenerBeneficiarioVinculado } from "@/lib/server/catalogos";
import { vistaPreviaCorteGastos } from "@/lib/server/configuracion/corte-gastos";
import type { DatosGastoHoja } from "@/components/reporte-general/boton-gasto-obra";
import { obtenerOCrearSemana, formatearRangoSemana, fechaAParametro, parametroAFecha } from "@/lib/server/semanas";
import { obtenerReporteSemana } from "@/lib/server/reporte-general/queries";
import { obtenerHojaReporte } from "@/lib/server/reporte-general/hoja";
import { obtenerMiReporte } from "@/lib/server/reporte-general/mi-reporte";
import { limitadoASusObras } from "@/lib/server/control-de-obra/obras-visibles";
import { estadoRecibosPersonal } from "@/lib/server/reporte-general/recibos-personal";
import { hoyNegocio } from "@/lib/comercializacion/fechas";
import { agruparPorPersona } from "@/lib/reporte-general/grupos";
import type { Par } from "@/lib/reporte-general/hoja";
import { CATEGORIA_GASTO_LABEL, type CategoriaGasto } from "@/lib/control-de-obra/categorias-gasto";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/dinero";
import { MiReporteView } from "@/components/reporte-general/mi-reporte-view";
import { NavegacionSemana } from "@/components/reporte-general/navegacion-semana";
import { VistaPersonas } from "@/components/reporte-general/vista-personas";
import { HojaObraView, etiquetaSemana } from "@/components/reporte-general/hoja-obra";
import {
  BOTON_HOJA,
  BOTON_HOJA_OSCURO,
  BotonAbrirTodas,
  BotonRegistrarPrestamo,
  BotonVistaPrivada,
} from "@/components/reporte-general/acciones-hoja";
import { PanelPrestamosView } from "@/components/prestamos/panel-prestamos";
import { Card } from "@/components/ui/card";

// Reporte General (rediseño tipo Excel, diciembre 2026): dos semanas lado a
// lado —de inicio la pasada y la actual—, obra por obra hacia abajo con sus
// personas, gastos, préstamos, total, cobro al cliente y utilidad. Abajo, los
// Gastos de empresa y los Préstamos entre obras (reemplaza esa pantalla).
// «Por persona» (para liquidar y recibos de Personal) sigue disponible por
// semana. Reglas en docs/negocio/03-reporte-general.md.

const DIA = 86_400_000;
const rangoDe = (s: { numero: number; anio: number; fechaInicio: Date; fechaFin: Date }) =>
  formatearRangoSemana(s).replace(/^Semana \d+ · /, "").replace(/ \d{4}$/, "");
const desplazar = (fecha: Date, dias: number) => fechaAParametro(new Date(fecha.getTime() + dias * DIA));

export default async function ReporteGeneralPage(props: PageProps<"/reporte-general">) {
  const usuario = await requireSession();

  if (!usuario.empresa) {
    return <Card className="p-6 text-sm text-[var(--muted)]">Tu cuenta no tiene una empresa asignada.</Card>;
  }
  if (!empresaTieneModulo(usuario, "reporte_general")) {
    return <Card className="p-6 text-sm text-[var(--muted)]">Tu plan no incluye el módulo de Reporte General.</Card>;
  }

  const searchParams = await props.searchParams;
  const fechaParam = typeof searchParams.fecha === "string" ? searchParams.fecha : undefined;
  const vista = searchParams.vista === "persona" ? "persona" : "obra";

  // Supervisor: solo lo suyo, por semana. Se resuelve antes de consultar cualquier obra.
  if (limitadoASusObras(usuario)) {
    const semana = await obtenerOCrearSemana(usuario.empresa.id, parametroAFecha(fechaParam));
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold text-[var(--foreground)]">Reporte General</h1>
          <p className="mt-1 text-sm text-[var(--muted)]">Mis pagos y mis gastos · {formatearRangoSemana(semana)}</p>
        </div>
        <NavegacionSemana
          etiquetaSemana={`Semana ${semana.numero}`}
          fechaAnteriorParametro={desplazar(semana.fechaInicio, -7)}
          fechaSiguienteParametro={desplazar(semana.fechaInicio, 7)}
        />
        <MiReporteView reporte={await obtenerMiReporte(usuario, semana.id)} />
      </div>
    );
  }

  const puedeLiquidar = puedeLiquidarPagos(usuario);
  const permisos = {
    puedeLiquidar,
    puedeVerRecibos: puedeVerRecibosFinancieros(usuario),
    puedeGenerarRecibos: puedeGestionarRecibos(usuario),
  };

  if (vista === "persona") return <VistaPorPersona empresaId={usuario.empresa.id} fechaParam={fechaParam} usuario={usuario} permisos={permisos} />;

  const hoja = await obtenerHojaReporte(usuario, fechaParam);
  const [panel, datosGasto] = await Promise.all([
    hoja.verPrestamos ? obtenerPanelPrestamos(usuario) : Promise.resolve(null),
    puedeCapturarGastos(usuario) ? cargarDatosGasto(usuario, hoja.semanaActual) : Promise.resolve(null),
  ]);
  const [izq, der] = hoja.semanas;
  const rangos: Par<string> = [rangoDe(izq), rangoDe(der)];
  const enActual = izq.esActual || der.esActual;
  const conMovimiento = hoja.obras.filter((o) => o.conMovimiento);
  const sinMovimiento = hoja.obras.filter((o) => !o.conMovimiento);
  const saldosAbiertos = panel ? panel.pares.filter((p) => p.saldo > 0.005).length : 0;
  const togglePrivado = puedeConfigurarVistaPrivada(usuario) && (usuario.empresa.privadoHabilitado ?? false);
  const totalSemana = (i: 0 | 1) => conMovimiento.reduce((t, o) => t + o.total[i], 0);

  return (
    <div className="space-y-4 text-[#152420]">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="flex items-center gap-2 text-[12px] font-semibold tracking-[0.06em] text-[#a97a45] uppercase">
            <span aria-hidden="true" className="h-[7px] w-[7px] rounded-[2px] bg-[#c99a63]" />
            {usuario.empresa.nombre}
          </p>
          <h1 className="text-[28px] leading-tight font-bold tracking-tight">Reporte General</h1>
          <p className="mt-1 text-[13px] text-[#5b5f5c]">Todo lo de cada obra en una sola hoja: pagos a personas, gastos, préstamos, cobro al cliente y utilidad.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/gastos" className={BOTON_HOJA_OSCURO}>
            + Registrar gasto
          </Link>
          {panel && <BotonRegistrarPrestamo opciones={panel.opciones} hoy={hoyNegocio()} />}
          {puedeLiquidar && (
            <Link href={`/reporte-general?vista=persona${fechaParam ? `&fecha=${fechaParam}` : ""}`} className={BOTON_HOJA}>
              Liquidar pagos
            </Link>
          )}
          <a href={`/api/reporte-general/excel${fechaParam ? `?fecha=${fechaParam}` : ""}`} className={BOTON_HOJA}>
            Descargar Excel
          </a>
        </div>
      </header>

      <nav aria-label="Semanas" className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[#ebe7df] bg-white px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/reporte-general?fecha=${desplazar(der.fechaInicio, -14)}`} className={BOTON_HOJA} aria-label="Retroceder 2 semanas">
            « 2 sem.
          </Link>
          <Link href={`/reporte-general?fecha=${desplazar(der.fechaInicio, -7)}`} className={BOTON_HOJA} aria-label="Retroceder 1 semana">
            ‹
          </Link>
          <div className="px-2 text-center">
            <p className="text-[15px] font-bold">
              Semana {izq.numero} y Semana {der.numero} · {der.anio}
            </p>
            <p className="text-[12px] text-[#5b5f5c]">
              {rangos[0]} – {rangos[1]}
            </p>
          </div>
          <Link href={`/reporte-general?fecha=${desplazar(der.fechaInicio, 7)}`} className={BOTON_HOJA} aria-label="Avanzar 1 semana">
            ›
          </Link>
          <Link href={`/reporte-general?fecha=${desplazar(der.fechaInicio, 14)}`} className={BOTON_HOJA} aria-label="Avanzar 2 semanas">
            2 sem. »
          </Link>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-2 rounded-full bg-[#1d322c] px-3 py-1.5 text-[12px] font-bold text-white">
            <span aria-hidden="true" className="h-[7px] w-[7px] rounded-[2px] bg-[#c99a63]" />
            Semana actual: S{hoja.semanaActual.numero}
          </span>
          {!der.esActual && (
            <Link href="/reporte-general" className={BOTON_HOJA}>
              Ir a la semana actual
            </Link>
          )}
          <BotonAbrirTodas />
          {togglePrivado && <BotonVistaPrivada activa={hoja.privado} />}
        </div>
      </nav>

      {!hoja.privado && (
        <p className="rounded-[12px] border border-dashed border-[#c99a63] bg-white px-3.5 py-2.5 text-[13px] text-[#5b5f5c]">
          Vista general: sin Estimación Privada ni gastos «solo privado»; la utilidad se calcula solo con lo General.
        </p>
      )}

      {!enActual && (
        <p className="text-[12px] text-[#5b5f5c]">Estás viendo semanas que no incluyen la actual.</p>
      )}

      {conMovimiento.length === 0 ? (
        <Card className="p-6 text-sm text-[var(--muted)]">Ninguna obra tuvo movimientos en estas dos semanas.</Card>
      ) : (
        conMovimiento.map((o) => (
          <HojaObraView key={o.proyecto.id} hoja={o} semanas={hoja.semanas} rangos={rangos} permisos={permisos} privado={hoja.privado} verPrestamos={hoja.verPrestamos} datosGasto={datosGasto} />
        ))
      )}

      {conMovimiento.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[#d9d2c4] bg-[#efebe3] px-4 py-3 text-[14px] font-bold">
          <span>Total de las obras</span>
          <span className="flex flex-wrap gap-x-6 gap-y-1 tabular-nums">
            <span>
              S{izq.numero} {formatMoney(totalSemana(0))}
            </span>
            <span className={cn(der.esActual && "text-[#1d322c]")}>
              S{der.numero} {formatMoney(totalSemana(1))}
            </span>
          </span>
        </div>
      )}

      {sinMovimiento.length > 0 && (
        <details className="group">
          <summary className="flex cursor-pointer list-none items-center gap-1.5 px-1 py-1 text-xs font-semibold tracking-wide text-[#6b706c] uppercase select-none [&::-webkit-details-marker]:hidden">
            <svg viewBox="0 0 20 20" className="h-3 w-3 shrink-0 transition-transform duration-200 ease-out group-open:rotate-90" fill="currentColor" aria-hidden="true">
              <path d="M7 4l6 6-6 6V4z" />
            </svg>
            Sin movimientos · {sinMovimiento.length} obra{sinMovimiento.length === 1 ? "" : "s"}
          </summary>
          <ul className="mt-2 flex flex-wrap gap-2 px-1">
            {sinMovimiento.map((o) => (
              <li key={o.proyecto.id}>
                <Link href={`/control-de-obra/${o.proyecto.id}`} className="inline-flex rounded-full border border-[#ebe7df] bg-white px-3 py-1 text-[12px] hover:bg-[#f6f3ed]">
                  {o.proyecto.nombre}
                </Link>
              </li>
            ))}
          </ul>
        </details>
      )}

      {hoja.gastosEmpresa && (
        <details className="group overflow-hidden rounded-[14px] border border-[#ebe7df] bg-white">
          <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3 px-4 py-3.5 [&::-webkit-details-marker]:hidden">
            <div>
              <h2 className="text-[16px] font-bold">
                Gastos de empresa <span className="text-[12px] font-medium text-[#6b706c]">· oficina, nómina administrativa</span>
              </h2>
              <p className="mt-0.5 text-[12px] text-[#5b5f5c]">
                S{izq.numero} <strong className="tabular-nums">{formatMoney(hoja.gastosEmpresa[0].total)}</strong> · S{der.numero}{" "}
                <strong className="tabular-nums">{formatMoney(hoja.gastosEmpresa[1].total)}</strong>
              </p>
            </div>
          </summary>
          <TablaGastosEmpresa gastos={hoja.gastosEmpresa} etiquetas={[etiquetaSemana(izq, rangos[0]), etiquetaSemana(der, rangos[1])]} actual={der.esActual ? 1 : izq.esActual ? 0 : null} />
        </details>
      )}

      {panel && (
        <details id="prestamos" className="group overflow-hidden rounded-[14px] border border-[#ebe7df] bg-white">
          <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3 px-4 py-3.5 [&::-webkit-details-marker]:hidden">
            <div>
              <h2 className="text-[16px] font-bold">
                Préstamos entre obras <span className="text-[12px] font-medium text-[#6b706c]">· quién le debe a quién hoy</span>
              </h2>
              <p className="mt-0.5 text-[12px] text-[#5b5f5c]">Saldos, movimientos, vista por cliente y liquidaciones.</p>
            </div>
            <span className="rounded-full bg-[#f6e7d3] px-2 py-0.5 text-[11px] font-semibold text-[#7c4a14]">
              {saldosAbiertos} saldo{saldosAbiertos === 1 ? "" : "s"} abierto{saldosAbiertos === 1 ? "" : "s"}
            </span>
          </summary>
          <div className="border-t border-[#ebe7df] p-4">
            <PanelPrestamosView panel={panel} hoy={hoyNegocio()} />
          </div>
        </details>
      )}

      <p className="flex items-center justify-center gap-2 pt-2 text-[11px] font-semibold tracking-[0.2em] text-[#a97a45]">
        <span aria-hidden="true" className="h-[7px] w-[7px] rounded-[2px] bg-[#c99a63]" />
        ARQENTO
      </p>
    </div>
  );
}

function TablaGastosEmpresa({
  gastos,
  etiquetas,
  actual,
}: {
  gastos: NonNullable<Awaited<ReturnType<typeof obtenerHojaReporte>>["gastosEmpresa"]>;
  etiquetas: Par<string>;
  actual: 0 | 1 | null;
}) {
  const categorias = [...new Set([...gastos[0].categorias, ...gastos[1].categorias].map((c) => c.categoria))];
  const monto = (i: 0 | 1, cat: string) => gastos[i].categorias.find((c) => c.categoria === cat)?.monto ?? 0;
  const celda = "border-b border-l border-[#f0ece4] px-3 py-2 text-right tabular-nums";
  const actualCls = "bg-[#edf3ef] border-l-2 border-l-[#1d322c]";
  return (
    <div className="overflow-x-auto border-t border-[#ebe7df]">
      <table className="w-full min-w-[700px] border-separate border-spacing-0 text-[13px]">
        <thead>
          <tr className="text-[11px] font-semibold tracking-[0.04em] uppercase">
            <th scope="col" className="bg-[#f6f3ed] px-3 py-2 text-left text-[#5b5f5c]">Categoría</th>
            {[0, 1].map((i) => (
              <th key={i} scope="col" className={cn("border-l border-[#f0ece4] px-3 py-2 text-right", actual === i ? "bg-[#1d322c] text-white" : "bg-[#f6f3ed] text-[#5b5f5c]")}>
                {etiquetas[i]}
              </th>
            ))}
            <th scope="col" className="border-l border-[#f0ece4] bg-[#f6f3ed] px-3 py-2 text-right text-[#5b5f5c]">Total</th>
          </tr>
        </thead>
        <tbody>
          {categorias.length === 0 && (
            <tr>
              <td colSpan={4} className="px-3 py-3 text-[12px] text-[#9a9d99]">Sin gastos de empresa en estas semanas.</td>
            </tr>
          )}
          {categorias.map((cat) => (
            <tr key={cat}>
              <th scope="row" className="border-b border-[#ebe7df] px-3 py-2 text-left font-medium">
                {CATEGORIA_GASTO_LABEL[cat as CategoriaGasto] ?? cat}
              </th>
              {([0, 1] as const).map((i) => (
                <td key={i} className={cn(celda, actual === i && actualCls)}>
                  {monto(i, cat) ? formatMoney(monto(i, cat)) : "—"}
                </td>
              ))}
              <td className={celda}>{formatMoney(monto(0, cat) + monto(1, cat))}</td>
            </tr>
          ))}
          <tr className="font-bold">
            <th scope="row" className="border-t-2 border-t-[#d9d2c4] bg-[#efebe3] px-3 py-2 text-left">Total</th>
            {([0, 1] as const).map((i) => (
              <td key={i} className={cn(celda, "border-t-2 border-t-[#d9d2c4] bg-[#efebe3]", actual === i && actualCls)}>
                {formatMoney(gastos[i].total)}
              </td>
            ))}
            <td className={cn(celda, "border-t-2 border-t-[#d9d2c4] bg-[#efebe3]")}>{formatMoney(gastos[0].total + gastos[1].total)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

// «Por persona» (una semana): todos los pagos de cada persona sumando sus
// obras, para liquidar de corrido y generar los recibos de Personal.
async function VistaPorPersona({
  empresaId,
  fechaParam,
  usuario,
  permisos,
}: {
  empresaId: string;
  fechaParam: string | undefined;
  usuario: Awaited<ReturnType<typeof requireSession>>;
  permisos: { puedeLiquidar: boolean; puedeVerRecibos: boolean; puedeGenerarRecibos: boolean };
}) {
  const semana = await obtenerOCrearSemana(empresaId, parametroAFecha(fechaParam));
  const reporte = (await obtenerReporteSemana(empresaId, semana.id)).filter((o) => o.proyecto.tipo !== "OFICINA");
  const conMovimientos = reporte.filter((o) => o.totalSemana > 0 || o.pendienteAnteriores > 0);
  const personas = agruparPorPersona(conMovimientos).filter((p) => p.pagos.length > 0);
  const recibos = permisos.puedeVerRecibos
    ? await estadoRecibosPersonal(usuario, semana.id, personas.flatMap((p) => (p.beneficiarioPersonalId ? [p.beneficiarioPersonalId] : [])))
    : {};
  const volver = `/reporte-general${fechaParam ? `?fecha=${fechaParam}` : ""}`;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link href={volver} className="text-[13px] font-semibold text-[#1d322c] hover:text-[#a97a45]">
            ← Volver al Reporte General
          </Link>
          <h1 className="mt-1 text-[28px] leading-tight font-bold tracking-tight text-[var(--foreground)]">Liquidar pagos por persona</h1>
          <p className="mt-1 text-sm text-[var(--muted)]">Todos los pagos de cada persona en la semana, sumando sus obras.</p>
        </div>
        <NavegacionSemana
          etiquetaSemana={`Semana ${semana.numero}`}
          rango={rangoDe(semana)}
          fechaAnteriorParametro={desplazar(semana.fechaInicio, -7)}
          fechaSiguienteParametro={desplazar(semana.fechaInicio, 7)}
          vista="persona"
        />
      </div>
      {personas.length === 0 ? (
        <Card className="p-6 text-sm text-[var(--muted)]">Nadie tiene pagos en esta semana.</Card>
      ) : (
        <VistaPersonas
          personas={personas}
          puedeLiquidar={permisos.puedeLiquidar}
          semanaId={semana.id}
          recibos={recibos}
          puedeGenerarRecibos={permisos.puedeGenerarRecibos}
        />
      )}
    </div>
  );
}

// «+ Gasto aquí» abre el formulario de gasto ahí mismo: lo que necesita se
// carga una vez para todas las obras (mismos datos que Proyecto → Gastos).
async function cargarDatosGasto(
  usuario: Awaited<ReturnType<typeof requireSession>>,
  semana: { id: string; numero: number; anio: number }
): Promise<DatosGastoHoja> {
  const [beneficiarios, beneficiarioVinculado, corte, obrasPrestamistas] = await Promise.all([
    listarBeneficiariosParaGasto(usuario),
    obtenerBeneficiarioVinculado(usuario),
    vistaPreviaCorteGastos(usuario.empresa!.id),
    listarObrasPrestamistas(usuario),
  ]);
  return {
    semanaId: semana.id,
    semana: { numero: semana.numero, anio: semana.anio },
    beneficiarios,
    beneficiarioVinculado,
    obrasPrestamistas,
    verPrivado: puedeVerInformacionPrivada(usuario),
    pagadorFijo: capturaSoloGastosPropios(usuario),
    corte: corte.corte,
    puedeFueraDeCorte: puedeRegistrarGastoFueraDeCorte(usuario),
  };
}
