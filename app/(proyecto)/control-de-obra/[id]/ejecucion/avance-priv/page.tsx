import type { ReactNode } from "react";
import Link from "next/link";
import { requireSession } from "@/lib/server/auth/dal";
import { obtenerOCrearSemana, formatearRangoSemana, fechaAParametro, parametroAFecha } from "@/lib/server/semanas";
import { obtenerAvanceSemanal, filtrarPartidasConMovimiento } from "@/lib/server/control-de-obra/avance";
import { obtenerResumenCierreSemana } from "@/lib/server/control-de-obra/cierre-semana";
import { obtenerProyecto } from "@/lib/server/control-de-obra/proyectos";
import { obtenerCapaPrivadaAvance } from "@/lib/server/control-de-obra/avance-privado";
import { obtenerEstimacionCliente } from "@/lib/server/control-de-obra/estimacion-cliente";
import {
  puedeAdministrarProyectos,
  puedeAsignarConceptos,
  puedeCapturarEstimadoPrivado,
  puedeEliminarEstructuraContractual,
  puedeVerContratoGeneralPrivado,
  puedeResolverPropuestas,
  puedeCerrarSemana,
  puedeReabrirSemana,
  puedeVerRecibosFinancieros,
} from "@/lib/server/permisos";
import { contratosDeLaObra } from "@/lib/server/control-de-obra/conceptos-nuevos";
import { CierreSemanaAbierta } from "@/components/control-de-obra/cierre-semana-abierta";
import { CierreSemanaCerrada } from "@/components/control-de-obra/cierre-semana-cerrada";
import { NavegacionSemana } from "@/components/control-de-obra/navegacion-semana";
import { FormAvanceSemanal, type ContratoEnAvance } from "@/components/control-de-obra/form-avance-semanal";
import { FormNuevaPartida } from "@/components/control-de-obra/form-nueva-partida";
import { FormNuevoConcepto } from "@/components/control-de-obra/form-nuevo-concepto";
import { BotonEliminarPartida } from "@/components/control-de-obra/boton-eliminar-partida";
import { CuadroResumenContrato } from "@/components/control-de-obra/resumen-contrato-avance";
import { obtenerResumenContratoAvance } from "@/lib/server/control-de-obra/resumen-contrato-avance";
import { Card } from "@/components/ui/card";

// Avance de obra Priv. (diciembre 2026): hereda partidas, conceptos y avance
// de Avance de obra y agrega lo privado:
// - P.U. privado editable con un clic (gris = igual al del contratista,
//   verde = subido a mano, rojo = bajado a mano; nunca sube solo);
// - conceptos y partidas solo privados (lo que se agrega aquí es solo privado);
// - cantidades privadas de la semana: heredan el avance físico y se ajustan
//   aquí (gris = igual, verde = mayor, rojo = menor; naranja si pasa lo
//   contratado privado, que se amplía solo al guardar). Solo cambian lo que se
//   estima en Cliente Priv.; nunca el avance físico ni a los contratistas.
// Los conceptos solo privados capturan aquí su avance físico (con aprobación).
// El permiso se valida aquí, en el servidor, antes de leer cualquier dato.
export default async function AvanceObraPrivPage({
  params,
  searchParams,
}: PageProps<"/control-de-obra/[id]/ejecucion/avance-priv">) {
  const usuario = await requireSession();
  if (!puedeVerContratoGeneralPrivado(usuario)) {
    return <Card className="p-6 text-sm text-[var(--muted)]">No tienes permiso para ver Avance de obra Priv.</Card>;
  }
  if (!usuario.empresa) {
    return <Card className="p-6 text-sm text-[var(--muted)]">Tu cuenta no tiene una empresa asignada.</Card>;
  }
  const { id } = await params;
  const { fecha } = await searchParams;
  const fechaParam = typeof fecha === "string" ? fecha : undefined;

  const puedeAdministrar = puedeAdministrarProyectos(usuario);
  const puedeEliminar = puedeEliminarEstructuraContractual(usuario);
  const puedeAsignarContratista = puedeAsignarConceptos(usuario);

  const semana = await obtenerOCrearSemana(usuario.empresa.id, parametroAFecha(fechaParam));
  const [partidas, resumenCierre, proyecto, capaPrivada, resumenContrato, contratosObra] = await Promise.all([
    obtenerAvanceSemanal(usuario, id, semana, { incluirSoloPrivado: true }),
    obtenerResumenCierreSemana(usuario, id, semana.id),
    obtenerProyecto(usuario, id),
    obtenerCapaPrivadaAvance(usuario, id, semana),
    obtenerResumenContratoAvance(usuario, id, "privado"),
    // Aquí sí entran los contratos solo privados (para sus conceptos solo privados).
    puedeAsignarContratista ? contratosDeLaObra(usuario, id, { incluirSoloPrivado: true }) : Promise.resolve([]),
  ]);
  const semanaCerrada = resumenCierre.estatus === "CERRADA";
  const partidasVisibles = semanaCerrada ? filtrarPartidasConMovimiento(partidas) : partidas;

  // Cantidades privadas de la semana: no en semanas históricas, y editables con
  // la semana abierta o con la capa privada todavía en BORRADOR (misma regla
  // que el estimado privado de siempre; el servidor la vuelve a validar).
  const puedeCapturar = puedeCapturarEstimadoPrivado(usuario) && !resumenCierre.historicoImportado;
  const congeladoPrivado = puedeCapturar && semanaCerrada ? await obtenerEstimacionCliente(usuario, id, semana.id, "PRIVADO") : null;
  const privadoEditable = puedeCapturar && (semanaCerrada ? congeladoPrivado?.estimacion.estatus === "BORRADOR" : true);

  const extrasPorPartida: Record<string, ReactNode> = {};
  const insigniasPorPartida: Record<string, ReactNode> = {};
  for (const partida of partidasVisibles) {
    if (puedeAdministrar) {
      extrasPorPartida[partida.id] = (
        <details>
          <summary className="inline-flex w-fit cursor-pointer list-none items-center justify-center rounded-lg border border-amber-200 bg-[var(--surface)] px-4 py-2.5 text-sm font-medium text-[var(--foreground)] transition-colors duration-150 ease-out select-none hover:bg-amber-50 [&::-webkit-details-marker]:hidden">
            + Agregar concepto solo privado
          </summary>
          <div className="mt-3">
            <FormNuevoConcepto partidaId={partida.id} proyectoId={id} esquemaContractual={proyecto.esquemaContractual} soloPrivado />
          </div>
        </details>
      );
    }
    // Solo una partida solo privada se borra aquí; las generales, en Avance de obra.
    if (puedeEliminar && partida.soloPrivado) {
      insigniasPorPartida[partida.id] = (
        <BotonEliminarPartida proyectoId={id} partidaId={partida.id} nombre={partida.nombre} conceptosActivos={partida.conceptos.length} />
      );
    }
  }
  const contrato: ContratoEnAvance = {
    privado: capaPrivada.porConcepto,
    privadoEditable,
    usuarioId: usuario.id,
    puedeResolverNuevos: puedeResolverPropuestas(usuario),
    nuevosEstaSemana: [],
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
  const hrefNormal = `/control-de-obra/${id}/ejecucion/avance${fechaParam ? `?fecha=${fechaParam}` : ""}`;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-[var(--foreground)]">Avance de obra Priv.</h1>
        <p className="mt-1 text-sm text-[var(--muted)]">
          Precios privados y conceptos solo privados · {formatearRangoSemana(semana)}
        </p>
      </div>

      {/* Mismo cuadro que en Avance de obra, con las cifras privadas. */}
      <CuadroResumenContrato resumen={resumenContrato} />
      <p className="text-xs text-[var(--muted)]">
        Las cantidades y P.U. heredan los de{" "}
        <Link href={hrefNormal} className="font-medium text-[var(--brand)] hover:underline">
          Avance de obra
        </Link>
        . Gris = igual al general; verde = mayor; rojo = menor; naranja = pasa lo contratado privado (se amplía al guardar). Solo cambian lo que se estima al cliente en Cliente Priv.
        {!privadoEditable && " Esta semana ya no admite cambios de cantidades privadas."}
      </p>

      <NavegacionSemana
        proyectoId={id}
        rutaBase="ejecucion/avance-priv"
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
        mensajeVacio={semanaCerrada ? "Ningún concepto tuvo avance registrado en esta semana." : undefined}
        contrato={contrato}
      />

      {puedeAdministrar && (
        <details>
          <summary className="inline-flex w-fit cursor-pointer list-none items-center justify-center rounded-lg border border-amber-200 bg-[var(--surface)] px-4 py-2.5 text-sm font-medium text-[var(--foreground)] transition-colors duration-150 ease-out select-none hover:bg-amber-50 [&::-webkit-details-marker]:hidden">+ Agregar partida solo privada</summary>
          <Card className="mt-3 space-y-2 p-4">
            <p className="text-xs text-amber-800">La partida que agregues aquí será solo privada.</p>
            <FormNuevaPartida proyectoId={id} soloPrivado />
          </Card>
        </details>
      )}

      {/* El mismo resumen de la semana que en Avance de obra (diciembre 2026). */}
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
