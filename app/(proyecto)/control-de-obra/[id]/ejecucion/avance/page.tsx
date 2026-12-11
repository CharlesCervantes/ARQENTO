import type { ReactNode } from "react";
import Link from "next/link";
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
import { obtenerResumenContratoAvance } from "@/lib/server/control-de-obra/resumen-contrato-avance";
import { contratosDeLaObra } from "@/lib/server/control-de-obra/conceptos-nuevos";
import {
  puedeAdministrarProyectos,
  puedeAsignarConceptos,
  puedeCerrarSemana,
  puedeEliminarEstructuraContractual,
  puedeProponerContrato,
  puedeReabrirSemana,
  puedeResolverPropuestas,
  puedeVerRecibosFinancieros,
} from "@/lib/server/permisos";
import { CuadroResumenContrato } from "@/components/control-de-obra/resumen-contrato-avance";
import { NavegacionSemana } from "@/components/control-de-obra/navegacion-semana";
import { FormAvanceSemanal, type ContratoEnAvance } from "@/components/control-de-obra/form-avance-semanal";
import { CierreSemanaAbierta } from "@/components/control-de-obra/cierre-semana-abierta";
import { CierreSemanaCerrada } from "@/components/control-de-obra/cierre-semana-cerrada";
import { FormNuevaPartida } from "@/components/control-de-obra/form-nueva-partida";
import { FormNuevoConcepto } from "@/components/control-de-obra/form-nuevo-concepto";
import { BotonEliminarPartida } from "@/components/control-de-obra/boton-eliminar-partida";
import { AccionesPropuesta, ConceptosPropuestos, EtiquetaPorAprobar } from "@/components/control-de-obra/propuestas-contrato";
import { Card } from "@/components/ui/card";
import { AutoActualizarAvance } from "@/components/control-de-obra/auto-actualizar";

// Interruptor del piloto de actualización automática (diciembre 2026):
// AVANCE_ACTUALIZACION_AUTOMATICA=off la apaga sin cambiar código.
const actualizacionAutomatica = () => process.env.AVANCE_ACTUALIZACION_AUTOMATICA !== "off";

// Avance de obra (diciembre 2026): captura de la semana y contrato general
// (partidas y conceptos). NUNCA muestra nada privado, ni con la Vista privada:
// eso vive en Avance de obra Priv. (ejecucion/avance-priv).
export default async function AvanceObraPage({
  params,
  searchParams,
}: PageProps<"/control-de-obra/[id]/ejecucion/avance">) {
  const usuario = await requireSession();
  const { id } = await params;
  const { fecha, nuevos } = await searchParams;
  const fechaParam = typeof fecha === "string" ? fecha : undefined;
  const soloNuevos = nuevos === "1";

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
  const puedeAsignarContratista = puedeAsignarConceptos(usuario);

  // Semana compartida con toda la empresa (la misma entidad que Reporte
  // General) — no se crea un ciclo semanal independiente para este módulo.
  const semana = await obtenerOCrearSemana(usuario.empresa.id, parametroAFecha(fechaParam));
  const automatica = actualizacionAutomatica();
  const [partidas, resumenCierre, version, proyecto, propuestas, resumenContrato, contratosObra] = await Promise.all([
    obtenerAvanceSemanal(usuario, id, semana),
    obtenerResumenCierreSemana(usuario, id, semana.id, { vistaGeneral: true }),
    automatica ? obtenerVersionAvanceSemana(usuario, id, semana.id) : Promise.resolve(null),
    obtenerProyecto(usuario, id),
    obtenerPropuestas(usuario, id),
    obtenerResumenContratoAvance(usuario, id, "operativo"),
    // Contratistas de la obra: al agregar un concepto y debajo de «Sin contratista».
    puedeAsignarContratista ? contratosDeLaObra(usuario, id) : Promise.resolve([]),
  ]);
  const semanaCerrada = resumenCierre.estatus === "CERRADA";

  // Semana cerrada = vista histórica de solo lo que de verdad se ejecutó esa
  // semana (AvanceConcepto real de esa semana vía `estaSemana`, nunca el
  // acumulado) — una partida sin ningún concepto con movimiento tampoco se
  // muestra. Al reabrir, semanaCerrada pasa a false y reaparece todo solo.
  const partidasSemana = semanaCerrada ? filtrarPartidasConMovimiento(partidas) : partidas;

  // Conceptos creados esta semana (etiqueta «Nuevo» para Admin/Director; a la
  // semana siguiente ya no sale) y filtro «Nuevos esta semana»: los nuevos y
  // lo que sigue por aprobar, aunque no tengan avance (diciembre 2026).
  const finSemana = new Date(semana.fechaInicio.getTime() + 7 * 86_400_000);
  const nuevosEstaSemana = partidas
    .flatMap((p) => p.conceptos)
    .filter((c) => c.createdAt >= semana.fechaInicio && c.createdAt < finSemana)
    .map((c) => c.id);
  const esNuevo = (c: (typeof partidas)[number]["conceptos"][number]) => c.aprobacion === "PENDIENTE" || nuevosEstaSemana.includes(c.id);
  const totalNuevos = partidas.flatMap((p) => p.conceptos).filter(esNuevo).length + partidas.filter((p) => p.aprobacion === "PENDIENTE").length;
  const partidasVisibles = soloNuevos
    ? partidas
        .map((p) => ({ ...p, conceptos: p.conceptos.filter(esNuevo) }))
        .filter((p) => p.conceptos.length > 0 || p.aprobacion === "PENDIENTE")
    : partidasSemana;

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
                contratos={puedeProponer ? contratosObra : []}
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
    privado: null,
    privadoEditable: false,
    usuarioId: usuario.id,
    puedeResolverNuevos: puedeResolver,
    nuevosEstaSemana,
    contratosObra,
    puedeAsignarContratista,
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

      {/* Cuadro grande del contrato general (diciembre 2026): el mismo acomodo
          que en Avance de obra Priv., para comparar al cambiar de pantalla. */}
      <CuadroResumenContrato resumen={resumenContrato} />
      {semanaCerrada && puedeAgregar && (
        <p className="text-xs text-[var(--muted)]">
          Semana cerrada: solo se ven las partidas con movimiento. Para agregar o editar el contrato completo, ve a la semana actual.
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <NavegacionSemana
          proyectoId={id}
          etiquetaSemana={`Semana ${semana.numero}`}
          fechaAnteriorParametro={fechaAParametro(fechaAnterior)}
          fechaSiguienteParametro={fechaAParametro(fechaSiguiente)}
        />
        {(totalNuevos > 0 || soloNuevos) && (
          <Link
            href={`/control-de-obra/${id}/ejecucion/avance?${new URLSearchParams({ ...(fechaParam ? { fecha: fechaParam } : {}), ...(soloNuevos ? {} : { nuevos: "1" }) }).toString()}`}
            className={
              soloNuevos
                ? "rounded-full bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white"
                : "rounded-full bg-sky-100 px-3 py-1.5 text-xs font-semibold text-sky-800 ring-1 ring-sky-300 hover:bg-sky-200"
            }
          >
            {soloNuevos ? "✕ Ver todo" : `Nuevos esta semana (${totalNuevos})`}
          </Link>
        )}
      </div>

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

      {/* «Agregar partida» en un botón que abre el formulario (diciembre 2026). */}
      {puedeAgregar && (
        <details>
          <summary className="inline-flex w-fit cursor-pointer list-none items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-sm font-medium text-[var(--foreground)] transition-colors duration-150 ease-out select-none hover:bg-black/[0.03] [&::-webkit-details-marker]:hidden">+ Agregar partida</summary>
          <Card className="mt-3 p-4">
            <FormNuevaPartida proyectoId={id} proponer={puedeProponer} />
          </Card>
        </details>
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
