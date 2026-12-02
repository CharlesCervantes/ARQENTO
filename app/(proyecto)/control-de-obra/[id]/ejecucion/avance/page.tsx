import type { ReactNode } from "react";
import { requireSession } from "@/lib/server/auth/dal";
import {
  obtenerOCrearSemana,
  formatearRangoSemana,
  fechaAParametro,
  parametroAFecha,
} from "@/lib/server/semanas";
import {
  obtenerAvanceSemanal,
  filtrarPartidasConMovimiento,
  obtenerVersionAvanceSemana,
} from "@/lib/server/control-de-obra/avance";
import { obtenerResumenCierreSemana } from "@/lib/server/control-de-obra/cierre-semana";
import { obtenerProyecto } from "@/lib/server/control-de-obra/proyectos";
import { obtenerPropuestas } from "@/lib/server/control-de-obra/propuestas-contrato";
import { obtenerCapaPrivadaAvance } from "@/lib/server/control-de-obra/avance-privado";
import { calcularMontoContrato } from "@/lib/server/control-de-obra/financiero-cliente";
import { obtenerEstimacionCliente } from "@/lib/server/control-de-obra/estimacion-cliente";
import { obtenerEstimadosPrivadosSemana, listarConceptosParaEstimadoPrivado } from "@/lib/server/control-de-obra/estimado-privado";
import {
  puedeAdministrarProyectos,
  puedeCapturarEstimadoPrivado,
  puedeCerrarSemana,
  puedeEliminarEstructuraContractual,
  puedeProponerContrato,
  puedeReabrirSemana,
  puedeResolverPropuestas,
  puedeVerContratoGeneralPrivado,
  puedeVerRecibosFinancieros,
} from "@/lib/server/permisos";
import { ResumenAvance } from "@/components/control-de-obra/resumen-avance";
import { NavegacionSemana } from "@/components/control-de-obra/navegacion-semana";
import { FormAvanceSemanal, type ContratoEnAvance } from "@/components/control-de-obra/form-avance-semanal";
import { CierreSemanaAbierta } from "@/components/control-de-obra/cierre-semana-abierta";
import { CierreSemanaCerrada } from "@/components/control-de-obra/cierre-semana-cerrada";
import { FormNuevaPartida } from "@/components/control-de-obra/form-nueva-partida";
import { FormNuevoConcepto } from "@/components/control-de-obra/form-nuevo-concepto";
import { BotonEliminarPartida } from "@/components/control-de-obra/boton-eliminar-partida";
import { AccionesPropuesta, ConceptosPropuestos, EtiquetaPorAprobar } from "@/components/control-de-obra/propuestas-contrato";
import { EstimadoPrivadoSemana } from "@/components/control-de-obra/estimado-privado-semana";
import { Card } from "@/components/ui/card";
import { AutoActualizarAvance } from "@/components/control-de-obra/auto-actualizar";
import { formatMoney } from "@/lib/dinero";

// Interruptor del piloto de actualización automática (diciembre 2026):
// AVANCE_ACTUALIZACION_AUTOMATICA=off la apaga sin cambiar código.
const actualizacionAutomatica = () => process.env.AVANCE_ACTUALIZACION_AUTOMATICA !== "off";

const num = (v: { toNumber(): number } | null) => (v === null ? null : v.toNumber());

// Avance de obra es el módulo único de la obra (diciembre 2026): captura de
// la semana, contrato (partidas y conceptos) y, con la Vista privada, lo
// privado. Todo lo privado se decide AQUÍ, en el servidor: sin permiso
// privado no se consulta ni se manda (el Supervisor nunca lo recibe).
export default async function AvanceObraPage({
  params,
  searchParams,
}: PageProps<"/control-de-obra/[id]/ejecucion/avance">) {
  const usuario = await requireSession();
  const { id } = await params;
  const { fecha } = await searchParams;
  const fechaParam = typeof fecha === "string" ? fecha : undefined;

  if (!usuario.empresa) {
    return (
      <Card className="p-6 text-sm text-[var(--muted)]">
        Tu cuenta no tiene una empresa asignada.
      </Card>
    );
  }

  const puedeAdministrar = puedeAdministrarProyectos(usuario);
  const puedeEliminar = puedeEliminarEstructuraContractual(usuario);
  const puedeProponer = puedeProponerContrato(usuario);
  const puedeResolver = puedeResolverPropuestas(usuario);
  const vistaPrivada = puedeVerContratoGeneralPrivado(usuario);

  // Semana compartida con toda la empresa (la misma entidad que Reporte
  // General) — no se crea un ciclo semanal independiente para este módulo.
  const semana = await obtenerOCrearSemana(usuario.empresa.id, parametroAFecha(fechaParam));
  const automatica = actualizacionAutomatica();
  const [partidas, resumenCierre, version, proyecto, propuestas, capaPrivada] = await Promise.all([
    obtenerAvanceSemanal(usuario, id, semana),
    obtenerResumenCierreSemana(usuario, id, semana.id),
    automatica ? obtenerVersionAvanceSemana(usuario, id, semana.id) : Promise.resolve(null),
    obtenerProyecto(usuario, id),
    obtenerPropuestas(usuario, id),
    vistaPrivada ? obtenerCapaPrivadaAvance(usuario, id) : Promise.resolve(null),
  ]);
  const semanaCerrada = resumenCierre.estatus === "CERRADA";
  const montoContratoGeneral = await calcularMontoContrato(
    id,
    proyecto.esquemaContractual,
    {
      utilidad: num(proyecto.porcentajeUtilidadDefault),
      administracion: num(proyecto.porcentajeAdministracionDefault),
      administracionPrivado: num(proyecto.porcentajeAdministracionPrivadoDefault),
    },
    "operativo"
  );

  // Estimado privado de la semana (antes en Cliente Priv.): misma regla que
  // tenía allá — no en semanas históricas, y editable con la semana abierta
  // o con la capa privada todavía en BORRADOR.
  const capturaPrivada =
    puedeCapturarEstimadoPrivado(usuario) && !resumenCierre.historicoImportado
      ? await Promise.all([obtenerEstimadosPrivadosSemana(usuario, id, semana.id), listarConceptosParaEstimadoPrivado(usuario, id)])
      : null;
  const congeladoPrivado = capturaPrivada && semanaCerrada ? await obtenerEstimacionCliente(usuario, id, semana.id, "PRIVADO") : null;
  const capturaPrivadaEditable = !!capturaPrivada && (semanaCerrada ? congeladoPrivado?.estimacion.estatus === "BORRADOR" : true);

  // Los indicadores de arriba siempre se calculan sobre TODOS los conceptos
  // del proyecto, sin importar si la tabla de abajo está filtrada — no
  // cambian de significado solo porque la semana esté cerrada (decisión de
  // sesión, agosto 2026): "Conceptos pendientes/terminados" sigue siendo
  // sobre el total contractual, "Con movimiento esta semana" ya se basaba en
  // AvanceConcepto real de esta semana (nunca en el acumulado).
  const todosLosConceptos = partidas.flatMap((p) => p.conceptos);
  const conMovimiento = todosLosConceptos.filter((c) => c.estaSemana > 0).length;
  const terminados = todosLosConceptos.filter((c) => c.estado === "TERMINADO").length;
  const pendientes = todosLosConceptos.filter((c) => c.estado !== "TERMINADO").length;

  // Semana cerrada = vista histórica de solo lo que de verdad se ejecutó esa
  // semana (AvanceConcepto real de esa semana vía `estaSemana`, nunca el
  // acumulado) — una partida sin ningún concepto con movimiento tampoco se
  // muestra. Al reabrir, semanaCerrada pasa a false y reaparece todo solo.
  const partidasVisibles = semanaCerrada ? filtrarPartidasConMovimiento(partidas) : partidas;

  // Propuestas del Supervisor (siguen igual hasta la Entrega 3).
  const pendientesPropuesta = propuestas.filter((p) => p.estatus === "PENDIENTE");
  const rechazadas = propuestas.filter((p) => p.estatus === "RECHAZADA");
  const partidasPropuestas = pendientesPropuesta.filter((p) => p.tipo === "PARTIDA");
  const idsPartida = new Set(partidas.map((p) => p.id));
  const idsPropuestas = new Set(partidasPropuestas.map((p) => p.id));
  const conceptosPropuestosDe = (partidaId: string) => pendientesPropuesta.filter((p) => p.tipo === "CONCEPTO" && p.partidaId === partidaId);
  const sinPartida = pendientesPropuesta.filter(
    (p) => p.tipo === "CONCEPTO" && !idsPartida.has(p.partidaId ?? "") && !idsPropuestas.has(p.padreId ?? "")
  );

  const puedeAgregar = puedeAdministrar || puedeProponer;
  const preguntarDestino = puedeAdministrar && vistaPrivada;
  const extrasPorPartida: Record<string, ReactNode> = {};
  const insigniasPorPartida: Record<string, ReactNode> = {};
  for (const partida of partidasVisibles) {
    const propuestosAqui = conceptosPropuestosDe(partida.id);
    extrasPorPartida[partida.id] = (
      <>
        <ConceptosPropuestos proyectoId={id} propuestas={propuestosAqui} puedeResolver={puedeResolver} />
        {puedeAgregar && (
          <details>
            <summary className="inline-flex w-fit cursor-pointer list-none items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-sm font-medium text-[var(--foreground)] transition-colors duration-150 ease-out select-none hover:bg-black/[0.03] [&::-webkit-details-marker]:hidden">
              + Agregar concepto
            </summary>
            <div className="mt-3">
              <FormNuevoConcepto
                partidaId={partida.id}
                proyectoId={id}
                esquemaContractual={proyecto.esquemaContractual}
                proponer={puedeProponer}
                preguntarDestino={preguntarDestino}
                partidaSoloPrivado={partida.soloPrivado}
              />
            </div>
          </details>
        )}
      </>
    );
    insigniasPorPartida[partida.id] = (
      <>
        {propuestosAqui.length > 0 && (
          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">{propuestosAqui.length} por aprobar</span>
        )}
        {puedeEliminar && (
          <BotonEliminarPartida proyectoId={id} partidaId={partida.id} nombre={partida.nombre} conceptosActivos={partida.conceptos.length} />
        )}
      </>
    );
  }
  const contrato: ContratoEnAvance = {
    privado: capaPrivada?.porConcepto ?? null,
    puedeEditarConcepto: puedeAdministrar,
    puedeEliminar,
    extrasPorPartida,
    insigniasPorPartida,
  };

  const fechaAnterior = new Date(semana.fechaInicio);
  fechaAnterior.setDate(fechaAnterior.getDate() - 7);
  const fechaSiguiente = new Date(semana.fechaInicio);
  fechaSiguiente.setDate(fechaSiguiente.getDate() + 7);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-[var(--foreground)]">
          Avance de obra
        </h1>
        <p className="mt-1 text-sm text-[var(--muted)]">
          Avance de la semana y contrato de la obra · {formatearRangoSemana(semana)}
          {version !== null && <> · Se actualiza sola mientras la ves</>}
        </p>
        {version !== null && <AutoActualizarAvance proyectoId={id} semanaId={semana.id} version={version} />}
      </div>

      <ResumenAvance
        conMovimiento={conMovimiento}
        terminados={terminados}
        pendientes={pendientes}
      />

      <Card className="flex flex-wrap gap-x-10 gap-y-3 p-5">
        <div>
          <p className="text-xs text-[var(--muted)]">Monto del contrato general</p>
          <p className="text-lg font-semibold tabular-nums text-[var(--foreground)]">{formatMoney(montoContratoGeneral)}</p>
        </div>
        {capaPrivada && (
          <div>
            <p className="text-xs text-amber-800">Monto del contrato privado</p>
            <p className="text-lg font-semibold tabular-nums text-[var(--foreground)]">{formatMoney(capaPrivada.montoContratoPrivado)}</p>
          </div>
        )}
        {semanaCerrada && puedeAgregar && (
          <p className="self-center text-xs text-[var(--muted)]">
            Semana cerrada: solo se ven las partidas con movimiento. Para agregar o editar el contrato completo, ve a la semana actual.
          </p>
        )}
      </Card>

      <NavegacionSemana
        proyectoId={id}
        etiquetaSemana={`Semana ${semana.numero}`}
        fechaAnteriorParametro={fechaAParametro(fechaAnterior)}
        fechaSiguienteParametro={fechaAParametro(fechaSiguiente)}
      />

      <FormAvanceSemanal
        key={semana.id}
        proyectoId={id}
        semanaId={semana.id}
        partidas={partidasVisibles}
        puedeAprobar={puedeAdministrar}
        soloLectura={semanaCerrada}
        mensajeVacio={
          semanaCerrada ? "Ningún concepto tuvo avance registrado en esta semana." : undefined
        }
        contrato={contrato}
      />

      {partidasPropuestas.map((propuesta) => (
        <Card key={propuesta.id} className="space-y-4 border-amber-200 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="flex items-center gap-2 text-sm font-semibold text-[var(--foreground)]">
                {propuesta.descripcion} {puedeResolver && <EtiquetaPorAprobar />}
              </p>
              <p className="mt-0.5 text-xs text-[var(--muted)]">Partida propuesta por {propuesta.solicitadoPorNombre}</p>
            </div>
            <AccionesPropuesta proyectoId={id} propuesta={propuesta} puedeResolver={puedeResolver} />
          </div>
          <ConceptosPropuestos proyectoId={id} propuestas={pendientesPropuesta.filter((p) => p.padreId === propuesta.id)} puedeResolver={puedeResolver} />
          {puedeProponer && (
            <details>
              <summary className="inline-flex w-fit cursor-pointer list-none items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-sm font-medium text-[var(--foreground)] select-none hover:bg-black/[0.03] [&::-webkit-details-marker]:hidden">
                + Agregar concepto
              </summary>
              <div className="mt-3">
                <FormNuevoConcepto partidaId={propuesta.id} proyectoId={id} esquemaContractual={proyecto.esquemaContractual} proponer enPropuesta />
              </div>
            </details>
          )}
        </Card>
      ))}

      {sinPartida.length > 0 && (
        <Card className="space-y-3 p-5">
          <p className="text-sm font-semibold text-[var(--foreground)]">Su partida ya no existe</p>
          <ConceptosPropuestos proyectoId={id} propuestas={sinPartida} puedeResolver={puedeResolver} />
        </Card>
      )}

      {rechazadas.length > 0 && (
        <Card className="p-5">
          <p className="text-sm font-semibold text-[var(--foreground)]">Propuestas tuyas rechazadas (últimos 30 días)</p>
          <ul className="mt-2 space-y-2">
            {rechazadas.map((p) => (
              <li key={p.id} className="text-sm">
                <span className="text-[var(--foreground)]">{p.descripcion}</span>
                <span className="block text-xs text-red-700">Motivo: {p.motivo}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {puedeAgregar && (
        <Card className="p-4">
          <FormNuevaPartida proyectoId={id} proponer={puedeProponer} preguntarDestino={preguntarDestino} />
        </Card>
      )}

      {capturaPrivada && (capturaPrivadaEditable || capturaPrivada[0].length > 0) && (
        <EstimadoPrivadoSemana
          proyectoId={id}
          semanaId={semana.id}
          conceptos={capturaPrivada[1]}
          estimados={capturaPrivada[0]}
          editable={capturaPrivadaEditable}
        />
      )}

      {semanaCerrada ? (
        <CierreSemanaCerrada
          proyectoId={id}
          semanaId={semana.id}
          numeroSemana={semana.numero}
          resumen={resumenCierre}
          puedeReabrir={puedeReabrirSemana(usuario) && !resumenCierre.historicoImportado}
          puedeVerRecibosFinancieros={puedeVerRecibosFinancieros(usuario)}
        />
      ) : (
        <CierreSemanaAbierta
          proyectoId={id}
          semanaId={semana.id}
          numeroSemana={semana.numero}
          resumen={resumenCierre}
          puedeCerrarSemana={puedeCerrarSemana(usuario)}
        />
      )}
    </div>
  );
}
