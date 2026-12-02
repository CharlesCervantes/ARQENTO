import type { ReactNode } from "react";
import Link from "next/link";
import { requireSession } from "@/lib/server/auth/dal";
import { obtenerOCrearSemana, formatearRangoSemana, fechaAParametro, parametroAFecha } from "@/lib/server/semanas";
import { obtenerAvanceSemanal, filtrarPartidasConMovimiento } from "@/lib/server/control-de-obra/avance";
import { obtenerResumenCierreSemana } from "@/lib/server/control-de-obra/cierre-semana";
import { obtenerProyecto } from "@/lib/server/control-de-obra/proyectos";
import { obtenerCapaPrivadaAvance } from "@/lib/server/control-de-obra/avance-privado";
import { obtenerEstimacionCliente } from "@/lib/server/control-de-obra/estimacion-cliente";
import { obtenerEstimadosPrivadosSemana, listarConceptosParaEstimadoPrivado } from "@/lib/server/control-de-obra/estimado-privado";
import {
  puedeAdministrarProyectos,
  puedeCapturarEstimadoPrivado,
  puedeEliminarEstructuraContractual,
  puedeVerContratoGeneralPrivado,
} from "@/lib/server/permisos";
import { NavegacionSemana } from "@/components/control-de-obra/navegacion-semana";
import { FormAvanceSemanal, type ContratoEnAvance } from "@/components/control-de-obra/form-avance-semanal";
import { FormNuevaPartida } from "@/components/control-de-obra/form-nueva-partida";
import { FormNuevoConcepto } from "@/components/control-de-obra/form-nuevo-concepto";
import { BotonEliminarPartida } from "@/components/control-de-obra/boton-eliminar-partida";
import { EstimadoPrivadoSemana } from "@/components/control-de-obra/estimado-privado-semana";
import { Card } from "@/components/ui/card";
import { formatMoney } from "@/lib/dinero";

// Avance de obra Priv. (diciembre 2026): hereda partidas, conceptos y avance
// de Avance de obra y agrega lo privado:
// - P.U. privado editable con un clic (gris = igual al del contratista,
//   verde = subido a mano, rojo = bajado a mano; nunca sube solo);
// - conceptos y partidas solo privados (lo que se agrega aquí es solo privado);
// - el estimado privado de la semana.
// El avance de los conceptos generales se ve heredado: se captura y aprueba en
// Avance de obra. Los solo privados sí se capturan aquí.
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

  const semana = await obtenerOCrearSemana(usuario.empresa.id, parametroAFecha(fechaParam));
  const [partidas, resumenCierre, proyecto, capaPrivada] = await Promise.all([
    obtenerAvanceSemanal(usuario, id, semana, { incluirSoloPrivado: true }),
    obtenerResumenCierreSemana(usuario, id, semana.id),
    obtenerProyecto(usuario, id),
    obtenerCapaPrivadaAvance(usuario, id),
  ]);
  const semanaCerrada = resumenCierre.estatus === "CERRADA";
  const partidasVisibles = semanaCerrada ? filtrarPartidasConMovimiento(partidas) : partidas;

  // Estimado privado de la semana: no en semanas históricas, y editable con la
  // semana abierta o con la capa privada todavía en BORRADOR.
  const capturaPrivada =
    puedeCapturarEstimadoPrivado(usuario) && !resumenCierre.historicoImportado
      ? await Promise.all([obtenerEstimadosPrivadosSemana(usuario, id, semana.id), listarConceptosParaEstimadoPrivado(usuario, id)])
      : null;
  const congeladoPrivado = capturaPrivada && semanaCerrada ? await obtenerEstimacionCliente(usuario, id, semana.id, "PRIVADO") : null;
  const capturaPrivadaEditable = !!capturaPrivada && (semanaCerrada ? congeladoPrivado?.estimacion.estatus === "BORRADOR" : true);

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

      <Card className="flex flex-wrap items-center gap-x-10 gap-y-3 p-5">
        <div>
          <p className="text-xs text-amber-800">Monto del contrato privado</p>
          <p className="text-lg font-semibold tabular-nums text-[var(--foreground)]">{formatMoney(capaPrivada.montoContratoPrivado)}</p>
        </div>
        <p className="max-w-xl text-xs text-[var(--muted)]">
          El avance de los conceptos generales se captura y aprueba en{" "}
          <Link href={hrefNormal} className="font-medium text-[var(--brand)] hover:underline">
            Avance de obra
          </Link>
          ; aquí se ve heredado. El P.U. privado en gris es igual al del contratista; en verde, subido a mano; en rojo, bajado a mano.
        </p>
      </Card>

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
        <Card className="space-y-2 p-4">
          <p className="text-xs text-amber-800">La partida que agregues aquí será solo privada.</p>
          <FormNuevaPartida proyectoId={id} soloPrivado />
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
    </div>
  );
}
