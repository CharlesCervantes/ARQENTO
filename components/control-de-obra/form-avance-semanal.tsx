"use client";

import { Fragment, useActionState, useEffect, useState, type ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { Table, Thead, Tr, Th, Td } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { BarraAvance } from "./barra-avance";
import { EstatusAprobacionAvanceBadge } from "./estatus-aprobacion-avance-badge";
import { IconoPartida } from "./icono-partida";
import { useDirtyAvance } from "./dirty-avance-context";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/dinero";
import { Prisma } from "@/lib/generated/prisma/browser";
import {
  cantidadDesdeMonto,
  cantidadInicial,
  montoAEnviar,
  montoDesdeCantidad,
  montoInicial,
  precioDeCaptura,
} from "@/lib/control-de-obra/captura-avance";
import {
  guardarAvanceAction,
  cambiarEstatusAprobacionAvanceAction,
  type AvanceFormState,
} from "@/app/(proyecto)/control-de-obra/[id]/actions";
import type { ConflictoAvance, obtenerAvanceSemanal } from "@/lib/server/control-de-obra/avance";
import type { PrivadoConceptoAvance } from "@/lib/server/control-de-obra/avance-privado";
import { ModalEditarConcepto } from "./modal-editar-concepto";
import { EtiquetaSoloPrivado } from "./etiqueta-solo-privado";
import { CeldaPUPrivado } from "./celda-pu-privado";

type Partidas = Awaited<ReturnType<typeof obtenerAvanceSemanal>>;
type ConceptoConAvance = Partidas[number]["conceptos"][number];

function formatCantidad(valor: InstanceType<typeof Prisma.Decimal> | number): string {
  const n = typeof valor === "number" ? valor : valor.toNumber();
  return n.toLocaleString("es-MX", { maximumFractionDigits: 3 });
}

// Avance de obra y Avance de obra Priv. (diciembre 2026): además de capturar
// la semana, aquí se edita el contrato. Todo lo de contrato llega armado desde
// el servidor (cada page.tsx), que decide por rol qué se manda: `privado` solo
// existe en Avance de obra Priv. y para quien tiene permiso privado.
// En Priv. el avance de los conceptos generales se ve heredado (se captura en
// el normal); solo los conceptos solo privados se capturan y aprueban ahí.
export type ContratoEnAvance = {
  // P.U. privado por concepto (solo Avance de obra Priv.) o null.
  privado: Record<string, PrivadoConceptoAvance> | null;
  // Abrir el concepto para editarlo (Administrador/Director).
  puedeEditarConcepto: boolean;
  puedeEliminar: boolean;
  // Acciones por partida armadas en el servidor: dentro (agregar concepto,
  // propuestas) y en el encabezado (por aprobar, eliminar).
  extrasPorPartida: Record<string, ReactNode>;
  insigniasPorPartida: Record<string, ReactNode>;
};

const SIN_CONTRATO: ContratoEnAvance = {
  privado: null,
  puedeEditarConcepto: false,
  puedeEliminar: false,
  extrasPorPartida: {},
  insigniasPorPartida: {},
};

export function FormAvanceSemanal({
  proyectoId,
  semanaId,
  partidas,
  puedeAprobar,
  soloLectura = false,
  mensajeVacio,
  contrato = SIN_CONTRATO,
}: {
  proyectoId: string;
  semanaId: string;
  partidas: Partidas;
  puedeAprobar: boolean;
  soloLectura?: boolean;
  mensajeVacio?: string;
  contrato?: ContratoEnAvance;
}) {
  return (
    <div className="space-y-3">
      {partidas.length === 0 && (
        <Card className="p-6 text-sm text-[var(--muted)]">
          {mensajeVacio ?? "Todavía no hay partidas en este proyecto."}
        </Card>
      )}

      {partidas.map((partida, i) => (
        <PartidaAvance
          key={partida.id}
          proyectoId={proyectoId}
          semanaId={semanaId}
          partida={partida}
          puedeAprobar={puedeAprobar}
          soloLectura={soloLectura}
          indiceEntrada={i}
          contrato={contrato}
        />
      ))}
    </div>
  );
}

function PartidaAvance({
  proyectoId,
  semanaId,
  partida,
  puedeAprobar,
  soloLectura,
  indiceEntrada,
  contrato,
}: {
  proyectoId: string;
  semanaId: string;
  partida: Partidas[number];
  puedeAprobar: boolean;
  soloLectura: boolean;
  indiceEntrada: number;
  contrato: ContratoEnAvance;
}) {
  const action = guardarAvanceAction.bind(null, proyectoId, semanaId);
  const [state, formAction, pending] = useActionState<AvanceFormState, FormData>(
    action,
    undefined
  );
  const { marcarPartida } = useDirtyAvance();

  const [baseline, setBaseline] = useState<Record<string, string>>(() =>
    Object.fromEntries(partida.conceptos.map((c) => [c.id, cantidadInicial(c)]))
  );
  const [valores, setValores] = useState<Record<string, string>>(baseline);

  // Mismo patrón que baseline/valores, para el Monto — necesario para que
  // "hay cambios sin guardar" también detecte cuando SOLO se corrigió el
  // Monto (la cantidad redondeada puede quedar idéntica a la de antes, ver
  // bug reportado: corregir 120000.96 → 120000 no cambiaba la cantidad
  // guardada, así que el botón de guardar nunca aparecía). Sin esto, editar
  // el Monto no se detectaba como cambio y la fila nunca se reenviaba al
  // servidor.
  const [baselineMonto, setBaselineMonto] = useState<Record<string, string>>(() =>
    Object.fromEntries(partida.conceptos.map((c) => [c.id, montoInicial(c)]))
  );
  const [valoresMonto, setValoresMonto] = useState<Record<string, string>>(baselineMonto);

  // Protección contra sobrescrituras (diciembre 2026): la versión de cada
  // concepto que el usuario vio al empezar a editarlo. Solo se envían los
  // conceptos modificados, cada uno con su versión; si otra persona lo guardó
  // mientras tanto, el servidor rechaza la partida completa y regresa lo
  // guardado (conflictos), sin tocar lo que el usuario estaba capturando.
  const [versiones, setVersiones] = useState<Record<string, string>>(() =>
    Object.fromEntries(partida.conceptos.map((c) => [c.id, c.versionAvance]))
  );
  const [conflictos, setConflictos] = useState<Record<string, ConflictoAvance>>({});

  const esModificado = (id: string) =>
    (valores[id] ?? "") !== (baseline[id] ?? "") || (valoresMonto[id] ?? "") !== (baselineMonto[id] ?? "");
  const conceptosModificados = partida.conceptos.filter((c) => esModificado(c.id));
  const dirty = conceptosModificados.length > 0;

  // Datos nuevos del servidor (otro guardado propio o de otra persona): los
  // conceptos que el usuario NO está editando toman lo guardado y su versión.
  // Los que sí está editando conservan su captura y la versión con la que
  // empezó: si alguien más los cambió, el guardado lo detecta.
  const [conceptosVistos, setConceptosVistos] = useState(partida.conceptos);
  if (partida.conceptos !== conceptosVistos) {
    setConceptosVistos(partida.conceptos);
    const libres = partida.conceptos.filter((c) => !esModificado(c.id) && !conflictos[c.id]);
    if (libres.length > 0) {
      const cantidades = Object.fromEntries(libres.map((c) => [c.id, cantidadInicial(c)]));
      const montos = Object.fromEntries(libres.map((c) => [c.id, montoInicial(c)]));
      setBaseline((prev) => ({ ...prev, ...cantidades }));
      setValores((prev) => ({ ...prev, ...cantidades }));
      setBaselineMonto((prev) => ({ ...prev, ...montos }));
      setValoresMonto((prev) => ({ ...prev, ...montos }));
      setVersiones((prev) => ({ ...prev, ...Object.fromEntries(libres.map((c) => [c.id, c.versionAvance])) }));
    }
  }

  // «Usar valor guardado»: descarta la captura de ese concepto y toma lo que
  // otra persona guardó (queda sin cambios pendientes).
  function usarValorGuardado(concepto: ConceptoConAvance, c: ConflictoAvance) {
    const cantidad = c.cantidadGuardada > 0 ? new Prisma.Decimal(c.cantidadGuardada).toDecimalPlaces(3).toString() : "";
    const monto = c.montoGuardado !== null ? String(c.montoGuardado) : montoDesdeCantidad(cantidad, precioDeCaptura(concepto));
    setBaseline((prev) => ({ ...prev, [concepto.id]: cantidad }));
    setValores((prev) => ({ ...prev, [concepto.id]: cantidad }));
    setBaselineMonto((prev) => ({ ...prev, [concepto.id]: monto }));
    setValoresMonto((prev) => ({ ...prev, [concepto.id]: monto }));
    setVersiones((prev) => ({ ...prev, [concepto.id]: c.version }));
    setConflictos((prev) => {
      const siguiente = { ...prev };
      delete siguiente[concepto.id];
      return siguiente;
    });
  }

  useEffect(() => {
    marcarPartida(partida.id, dirty);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dirty, partida.id]);

  // Al desmontar (navegación confirmada, etc.) no dejar la partida marcada.
  useEffect(() => {
    return () => marcarPartida(partida.id, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [partida.id]);

  // Al terminar un guardado exitoso, el baseline pasa a ser lo recién
  // guardado — se ajusta durante el render (no en un efecto) siguiendo el
  // patrón de React para "adaptar estado cuando cambia una prop/valor".
  const [stateAnterior, setStateAnterior] = useState(state);
  if (state !== stateAnterior) {
    setStateAnterior(state);
    if (state?.guardados !== undefined && !state.error) {
      // Solo los conceptos que se enviaron pasan a ser la nueva base: los
      // demás pudieron recibir en este mismo render lo que guardó otra
      // persona (sincronización de arriba) y no deben pisarse.
      const enviados = conceptosModificados.map((c) => c.id);
      setBaseline((prev) => ({ ...prev, ...Object.fromEntries(enviados.map((id) => [id, valores[id] ?? ""])) }));
      setBaselineMonto((prev) => ({ ...prev, ...Object.fromEntries(enviados.map((id) => [id, valoresMonto[id] ?? ""])) }));
      setVersiones((prev) => ({ ...prev, ...state.versiones }));
      setConflictos({});
    } else if (state?.conflictos?.length) {
      // No se guardó nada. La captura se conserva; se muestra lo guardado y
      // se toma su versión: volver a guardar, ya revisado, sí procede.
      const nuevos = state.conflictos;
      setConflictos((prev) => ({ ...prev, ...Object.fromEntries(nuevos.map((c) => [c.conceptoId, c])) }));
      setVersiones((prev) => ({ ...prev, ...Object.fromEntries(nuevos.map((c) => [c.conceptoId, c.version])) }));
    }
  }

  function actualizarValor(conceptoId: string, nuevaCantidad: string) {
    setValores((prev) => ({ ...prev, [conceptoId]: nuevaCantidad }));
  }

  function actualizarMonto(conceptoId: string, nuevoMonto: string) {
    setValoresMonto((prev) => ({ ...prev, [conceptoId]: nuevoMonto }));
  }

  const conMovimiento = partida.conceptos.filter((c) => c.estaSemana > 0).length;
  const excedidos = partida.conceptos.filter((c) => c.contratadoSiSeAprueba !== null).length;

  // Al abrir el módulo, la partida con movimiento esta semana aparece abierta
  // (diciembre 2026). Solo es el estado inicial: después manda el usuario, y
  // la actualización automática nunca la abre ni la cierra sola.
  const [abierta, setAbierta] = useState(conMovimiento > 0);

  return (
    <Card
      className="enter overflow-hidden"
      style={{ transitionDelay: `${Math.min(indiceEntrada, 6) * 30}ms` }}
    >
      <details open={abierta} onToggle={(e) => setAbierta(e.currentTarget.open)}>
        <summary className="group flex cursor-pointer list-none items-center justify-between px-5 py-4 select-none [&::-webkit-details-marker]:hidden">
          <span className="flex items-center gap-3">
            <IconoPartida icono={partida.icono} color={partida.color} />
            <span className="text-sm font-semibold text-[var(--foreground)]">
              {partida.nombre}
            </span>
            {partida.soloPrivado && <EtiquetaSoloPrivado />}
            {contrato.insigniasPorPartida[partida.id]}
          </span>
          <span className="text-xs text-[var(--muted)]">
            {partida.conceptos.length} concepto
            {partida.conceptos.length === 1 ? "" : "s"}
            {conMovimiento > 0 && ` · ${conMovimiento} con movimiento esta semana`}
            {excedidos > 0 && (
              <span className="font-medium text-red-700">
                {` · ${excedidos} excede${excedidos === 1 ? "" : "n"} lo contratado`}
              </span>
            )}
          </span>
        </summary>

        <div className="space-y-5 border-t border-[var(--border)] px-5 py-4">
          {partida.conceptos.length === 0 ? (
            <p className="py-2 text-sm text-[var(--muted)]">
              Esta partida todavía no tiene conceptos.
            </p>
          ) : (
            <form action={formAction}>
              <Table>
                <Thead>
                  <Tr>
                    <Th rowSpan={2} className="align-bottom">Concepto</Th>
                    <Th rowSpan={2} className="align-bottom">Unidad</Th>
                    <Th rowSpan={2} className="text-right align-bottom">Total contratado</Th>
                    <Th rowSpan={2} className="text-right align-bottom">
                      P.U. Contratista
                    </Th>
                    {contrato.privado && (
                      <Th rowSpan={2} className="text-right align-bottom bg-amber-50/60">P.U. Priv.</Th>
                    )}
                    <Th rowSpan={2} className="text-right align-bottom">Anterior</Th>
                    <Th colSpan={2} className="text-center bg-[var(--brand)]/[0.04]">
                      Esta semana
                    </Th>
                    <Th rowSpan={2} className="text-right align-bottom">Acumulado</Th>
                    <Th rowSpan={2} className="text-right align-bottom">Pendiente</Th>
                    <Th rowSpan={2} className="text-right align-bottom">Avance</Th>
                    <Th rowSpan={2} className="align-bottom">Estado</Th>
                  </Tr>
                  <Tr>
                    <Th className="text-right bg-[var(--brand)]/[0.04]">Cantidad</Th>
                    <Th className="text-right bg-[var(--brand)]/[0.04]">Monto</Th>
                  </Tr>
                </Thead>
                <tbody>
                  {partida.conceptos.map((concepto) => (
                    <FilaConcepto
                      key={concepto.id}
                      proyectoId={proyectoId}
                      semanaId={semanaId}
                      concepto={concepto}
                      valor={valores[concepto.id] ?? ""}
                      valorMonto={valoresMonto[concepto.id] ?? ""}
                      modificado={esModificado(concepto.id)}
                      version={versiones[concepto.id] ?? ""}
                      conflicto={conflictos[concepto.id] ?? null}
                      onUsarGuardado={(c) => usarValorGuardado(concepto, c)}
                      onCambiar={(v) => actualizarValor(concepto.id, v)}
                      onCambiarMonto={(v) => actualizarMonto(concepto.id, v)}
                      puedeAprobar={puedeAprobar}
                      soloLectura={soloLectura}
                      contrato={contrato}
                    />
                  ))}
                </tbody>
              </Table>

              {dirty ? (
                <div className="mt-3 flex flex-wrap items-center justify-end gap-3">
                  {state?.error && (
                    <p className="enter text-sm text-red-700">{state.error}</p>
                  )}
                  <span className="text-sm text-[var(--muted)]">
                    Cambios sin guardar: {conceptosModificados.length} concepto
                    {conceptosModificados.length === 1 ? "" : "s"}
                  </span>
                  <Button type="submit" disabled={pending}>
                    {pending ? "Guardando…" : "Guardar cambios"}
                  </Button>
                </div>
              ) : (
                state?.guardados !== undefined &&
                !state.error && (
                  <p className="enter mt-3 text-right text-sm text-emerald-700">
                    Guardado ✓
                  </p>
                )
              )}
            </form>
          )}
          {contrato.extrasPorPartida[partida.id]}
        </div>
      </details>
    </Card>
  );
}

function FilaConcepto({
  proyectoId,
  semanaId,
  concepto,
  valor,
  valorMonto,
  modificado,
  version,
  conflicto,
  onUsarGuardado,
  onCambiar,
  onCambiarMonto,
  puedeAprobar,
  soloLectura,
  contrato,
}: {
  proyectoId: string;
  semanaId: string;
  concepto: ConceptoConAvance;
  contrato: ContratoEnAvance;
  valor: string;
  valorMonto: string;
  // Solo un concepto modificado lleva nombre en el formulario (se envía), con
  // la versión que el usuario vio al empezar a editarlo.
  modificado: boolean;
  version: string;
  conflicto: ConflictoAvance | null;
  onUsarGuardado: (c: ConflictoAvance) => void;
  onCambiar: (nuevaCantidad: string) => void;
  onCambiarMonto: (nuevoMonto: string) => void;
  puedeAprobar: boolean;
  soloLectura: boolean;
}) {
  const cantidadActual = new Prisma.Decimal(valor || 0);
  const anterior = new Prisma.Decimal(concepto.anterior);
  const total = new Prisma.Decimal(concepto.cantidadTotal);
  const acumulado = anterior.plus(cantidadActual);
  const pendiente = total.minus(acumulado);
  const avancePorcentaje = total.gt(0)
    ? acumulado.div(total).times(100).toNumber()
    : 0;
  const excede = acumulado.gt(total);

  const precio = precioDeCaptura(concepto);
  const tienePrecio = precio !== null;
  const modoPrivado = contrato.privado !== null;
  const privado = contrato.privado?.[concepto.id] ?? null;
  const [modal, setModal] = useState<"operativo" | "privado" | null>(null);
  // En Avance de obra Priv. el avance de un concepto general se ve heredado:
  // se captura y aprueba en el normal. Los solo privados sí se capturan aquí.
  const filaSoloLectura = soloLectura || (modoPrivado && !concepto.soloPrivado);
  // En Priv., el clic abre lo privado; lo estructural de un concepto general
  // se edita en el normal, y el de uno solo privado con «Editar concepto».
  const modalPrincipal = modoPrivado ? "privado" : "operativo";

  // Cantidad y Monto ahora viven en el padre (PartidaAvance) — cada input
  // maneja el otro explícitamente al cambiar, sin estado local propio que
  // pudiera perder de vista si el Monto realmente cambió (ver comentario en
  // PartidaAvance sobre la detección de "cambios sin guardar").
  const [montoEnfocado, setMontoEnfocado] = useState(false);

  function alCambiarCantidad(texto: string) {
    onCambiar(texto);
    onCambiarMonto(montoDesdeCantidad(texto, precio));
  }

  function alCambiarMonto(textoCrudo: string) {
    if (!tienePrecio || precio === null) return;
    // Deja escribir libremente — incluso números a medio terminar (ej. "12.").
    const texto = textoCrudo.replace(/[^0-9.]/g, "");
    onCambiarMonto(texto);

    if (texto === "") {
      onCambiar("");
      return;
    }
    if (texto === "." || Number.isNaN(Number(texto))) {
      return; // número incompleto — espera a que termine de escribir
    }

    // Aritmética con Decimal exacta (no float de JS) — la cantidad
    // resultante se redondea al mismo límite de precisión que el resto del
    // sistema (Concepto.cantidadContratada / ContratoConcepto.cantidad = 3
    // decimales). El monto EXACTO tecleado se conserva tal cual en
    // valorMonto — nunca se vuelve a derivar de esta cantidad ya redondeada
    // (ver AvanceConcepto.montoEjecutado).
    onCambiar(cantidadDesdeMonto(texto, precio));
  }

  return (
    <Fragment>
    <Tr>
      <Td className="align-top font-medium whitespace-pre-line">
        {contrato.puedeEditarConcepto ? (
          <button
            type="button"
            onClick={() => setModal(modalPrincipal)}
            title={modoPrivado ? "Editar los datos privados del concepto" : "Editar el concepto"}
            className="text-left hover:text-[var(--brand)] hover:underline"
          >
            {privado?.descripcionPrivado ?? concepto.descripcion}
          </button>
        ) : (
          (privado?.descripcionPrivado ?? concepto.descripcion)
        )}
        {modoPrivado && concepto.soloPrivado && <EtiquetaSoloPrivado />}
        {modoPrivado && concepto.soloPrivado && contrato.puedeEditarConcepto && (
          <button
            type="button"
            onClick={() => setModal("operativo")}
            className="mt-1 block text-[11px] font-medium text-[var(--brand)] hover:underline"
          >
            Editar concepto (P.U. contratista, cantidad…)
          </button>
        )}
        {modificado && <input type="hidden" name={`version_${concepto.id}`} value={version} />}
        {modal && (
          <ModalEditarConcepto
            proyectoId={proyectoId}
            conceptoId={concepto.id}
            modo={modal}
            puedeEliminar={modal === "operativo" && contrato.puedeEliminar}
            onClose={() => setModal(null)}
          />
        )}
      </Td>
      <Td className="text-[var(--muted)]">{concepto.unidad}</Td>
      <Td className="text-right tabular-nums">{formatCantidad(concepto.cantidadTotal)}</Td>
      <Td className="text-right tabular-nums text-[var(--muted)]">
        {precio !== null ? formatMoney(precio) : "—"}
        {concepto.nombreContratista !== null ? (
          <span className="block text-[11px]">{concepto.nombreContratista}</span>
        ) : (
          precio !== null &&
          concepto.precioUnitarioContratistaContratado === null && <span className="block text-[11px]">Sin contratista</span>
        )}
      </Td>
      {modoPrivado && (
        <Td className="bg-amber-50/40 text-right tabular-nums">
          {/* Solo el P.U. privado: sin % ni acumulado. El % se aplica al
              estimar (Cliente Priv.), no sube el P.U.; y el acumulado privado
              puede venir del estimado privado, no del físico. */}
          <CeldaPUPrivado
            proyectoId={proyectoId}
            conceptoId={concepto.id}
            puPrivado={privado?.precioUnitarioPrivado ?? null}
            puContratista={concepto.precioUnitarioContratista}
            editable={contrato.puedeEditarConcepto}
          />
        </Td>
      )}
      <Td className="text-right tabular-nums text-[var(--muted)]">
        {formatCantidad(concepto.anterior)}
      </Td>
      <Td className="bg-[var(--brand)]/[0.02]">
        <input
          type="number"
          name={modificado ? `cantidad_${concepto.id}` : undefined}
          min={0}
          step="0.001"
          value={valor}
          onChange={(e) => alCambiarCantidad(e.target.value)}
          disabled={filaSoloLectura}
          placeholder="0"
          className={cn(
            filaSoloLectura && "opacity-60",
            "w-24 rounded-md border bg-[var(--surface)] px-2.5 py-1.5 text-right text-sm tabular-nums text-[var(--foreground)] transition-colors duration-150 ease-out focus:outline-none focus:ring-2 focus:ring-[var(--brand)]/15",
            excede
              ? "border-red-300 focus:border-red-400"
              : "border-[var(--border)] focus:border-[var(--brand)]"
          )}
        />
      </Td>
      <Td className="bg-[var(--brand)]/[0.02]">
        {tienePrecio ? (
          <>
            {/* Monto exacto tecleado, sin el formato de despliegue — el
                servidor lo guarda tal cual (AvanceConcepto.montoEjecutado) y
                lo usa como importe real del corte, en vez de recalcularlo
                desde la cantidad ya redondeada a 3 decimales (evita perder
                centavos frente a lo que el contratista realmente pidió). */}
            {modificado && (
              <input type="hidden" name={`monto_${concepto.id}`} value={montoAEnviar(concepto, valor, valorMonto)} />
            )}
            <input
              type="text"
              inputMode="decimal"
              value={
                montoEnfocado
                  ? valorMonto
                  : valorMonto === ""
                    ? ""
                    : formatMoney(valorMonto)
              }
              onFocus={(e) => {
                // Al enfocar cambia «$10,000.00» por «10000»; se selecciona
                // todo para que teclear reemplace y no agregue dígitos.
                const campo = e.currentTarget;
                setMontoEnfocado(true);
                requestAnimationFrame(() => campo.select());
              }}
              onBlur={() => setMontoEnfocado(false)}
              onChange={(e) => alCambiarMonto(e.target.value)}
              disabled={filaSoloLectura}
              placeholder="$0.00"
              className={cn(
                filaSoloLectura && "opacity-60",
                "w-28 rounded-md border bg-[var(--surface)] px-2.5 py-1.5 text-right text-sm tabular-nums text-[var(--foreground)] transition-colors duration-150 ease-out focus:outline-none focus:ring-2 focus:ring-[var(--brand)]/15",
                excede
                  ? "border-red-300 focus:border-red-400"
                  : "border-[var(--border)] focus:border-[var(--brand)]"
              )}
            />
          </>
        ) : (
          <span className="block text-right text-sm text-[var(--muted)]">—</span>
        )}
      </Td>
      <Td className="text-right font-medium tabular-nums">
        {formatCantidad(acumulado)}
        {/* Dinero acumulado del concepto: mismo P.U. que la captura (el del
            contratista asignado, o el de Contrato General), mismo estilo
            que «Sin contratista». */}
        {precio !== null && (
          <span className="block text-[11px] font-normal text-[var(--muted)]">{formatMoney(acumulado.times(precio))}</span>
        )}
      </Td>
      <Td
        className={cn(
          "text-right tabular-nums",
          excede ? "text-red-700" : "text-[var(--muted)]"
        )}
      >
        {excede ? (
          <>
            <span className="block font-medium">Excede {formatCantidad(pendiente.abs())}</span>
            {precio !== null && <span className="block text-[11px]">{formatMoney(pendiente.abs().times(precio))}</span>}
          </>
        ) : (
          formatCantidad(pendiente)
        )}
      </Td>
      <Td>
        <BarraAvance porcentaje={avancePorcentaje} />
      </Td>
      <Td>
        <div className="space-y-1">
          <EstatusAprobacionAvanceBadge estatus={concepto.estatusAprobacion} />
          {puedeAprobar && !filaSoloLectura && concepto.estatusAprobacion === "PENDIENTE" && (
            <ControlesAprobacion
              proyectoId={proyectoId}
              conceptoId={concepto.id}
              semanaId={semanaId}
              excedente={
                concepto.contratadoSiSeAprueba === null
                  ? null
                  : { actual: concepto.cantidadTotal, nuevo: concepto.contratadoSiSeAprueba, unidad: concepto.unidad, precio }
              }
            />
          )}
        </div>
      </Td>
    </Tr>
    {conflicto && (
      <Tr>
        <Td colSpan={contrato.privado ? 12 : 11} className="bg-amber-50 py-2.5">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-amber-900">
            <span>
              <span className="font-medium">{conflicto.guardadoPor ?? "Otra persona"}</span> guardó{" "}
              <span className="font-semibold tabular-nums">{formatCantidad(conflicto.cantidadGuardada)} {concepto.unidad}</span>
              {conflicto.montoGuardado !== null && <> ({formatMoney(conflicto.montoGuardado)})</>}
              {conflicto.estatusAprobacion !== "PENDIENTE" && <> · {conflicto.estatusAprobacion === "APROBADO" ? "aprobado" : "rechazado"}</>}{" "}
              el {new Date(conflicto.guardadoEn).toLocaleString("es-MX", { dateStyle: "short", timeStyle: "short" })} · Tu captura:{" "}
              <span className="font-semibold tabular-nums">{valor === "" ? "0" : formatCantidad(Number(valor))} {concepto.unidad}</span>.
            </span>
            <button
              type="button"
              onClick={() => onUsarGuardado(conflicto)}
              className="font-medium text-[var(--brand)] hover:underline"
            >
              Usar valor guardado
            </button>
            <span className="text-amber-800/80">o vuelve a guardar para conservar tu captura.</span>
          </div>
        </Td>
      </Tr>
    )}
    </Fragment>
  );
}

// Botones en línea, no un desplegable: dentro de una tabla ancha con scroll
// horizontal un <details>/absolute quedaba recortado por el contenedor con
// overflow (había que hacer scroll para verlo). Además, un <form> aquí no
// puede anidarse dentro del <form> grande de captura de la partida — un
// <form> dentro de otro <form> es HTML inválido y el navegador lo descarta en
// silencio, por eso los botones no hacían nada. Se invoca la Server Action
// directamente, sin <form>.
function ControlesAprobacion({
  proyectoId,
  conceptoId,
  semanaId,
  excedente,
}: {
  proyectoId: string;
  conceptoId: string;
  semanaId: string;
  excedente: { actual: number; nuevo: number; unidad: string; precio: number | null } | null;
}) {
  const [enviando, setEnviando] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  const [error, setError] = useState<string>();

  async function cambiarEstatus(nuevoEstatus: "APROBADO" | "RECHAZADO") {
    setEnviando(true);
    setError(undefined);
    try {
      const r = await cambiarEstatusAprobacionAvanceAction(
        proyectoId,
        conceptoId,
        semanaId,
        nuevoEstatus,
        nuevoEstatus === "APROBADO" ? excedente?.nuevo : undefined
      );
      setError(r.error);
      setConfirmando(false);
    } finally {
      setEnviando(false);
    }
  }

  if (confirmando && excedente) {
    const diferencia = new Prisma.Decimal(excedente.nuevo).minus(excedente.actual);
    return (
      <div className="min-w-[190px] space-y-1 text-[11px]">
        <p className="text-red-700">
          Excede lo contratado. Al aprobar pasa de {formatCantidad(excedente.actual)} a{" "}
          <strong>
            {formatCantidad(excedente.nuevo)} {excedente.unidad}
          </strong>
          {excedente.precio !== null && ` (+${formatMoney(diferencia.times(excedente.precio))} de mano de obra)`} y sube el contrato.
        </p>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={enviando}
            onClick={() => cambiarEstatus("APROBADO")}
            className="font-medium text-emerald-700 hover:underline disabled:opacity-50"
          >
            {enviando ? "Aprobando…" : "Aprobar y ampliar"}
          </button>
          <button type="button" disabled={enviando} onClick={() => setConfirmando(false)} className="text-[var(--muted)] hover:underline">
            Cancelar
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap gap-2">
      <button
        type="button"
        disabled={enviando}
        onClick={() => (excedente ? setConfirmando(true) : cambiarEstatus("APROBADO"))}
        className="text-[11px] font-medium text-emerald-700 transition-colors duration-150 ease-out hover:underline disabled:opacity-50"
      >
        Aprobar
      </button>
      <button
        type="button"
        disabled={enviando}
        onClick={() => cambiarEstatus("RECHAZADO")}
        className="text-[11px] font-medium text-red-700 transition-colors duration-150 ease-out hover:underline disabled:opacity-50"
      >
        Rechazar
      </button>
      {error && <p className="w-full min-w-[150px] text-[11px] text-red-700">{error}</p>}
    </div>
  );
}
