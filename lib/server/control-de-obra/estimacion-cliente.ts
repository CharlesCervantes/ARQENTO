import "server-only";
import * as z from "zod";
import { db } from "@/lib/server/db";
import { Prisma } from "@/lib/generated/prisma/client";
import { registrarAuditoria, registrarAuditoriaTx } from "@/lib/server/auditoria";
import { puedeEmitirEstimacionCliente, puedeMaterializarEstimacionHistorica } from "@/lib/server/permisos";
import type { UsuarioSesion } from "@/lib/server/session";
import type { EsquemaContractual } from "@/lib/generated/prisma/enums";
import type { CapaEstimacion } from "@/lib/generated/prisma/enums";
import {
  calcularPrecioConcepto,
  calcularPrecioOperativoConcepto,
  calcularTotalesEstimacion,
  type PorcentajesDefaultProyecto,
} from "@/lib/control-de-obra/contrato-general";
import { TRATAMIENTOS_COBRABLES, cobrableEnCapa, type TratamientoCliente } from "@/lib/control-de-obra/tratamiento-cliente";
import { sumaEjecutadaPorConcepto } from "./avance-calculo";
import { baseDeImporteCongelado, importesBase } from "@/lib/control-de-obra/presentacion-estimacion-privada";
import { exigirEstimacionesPermitidas, motivoBloqueoEstimaciones } from "./bloqueo-estimaciones";
import { ajustesEstimadoCapa, estimaAlgoEstaSemana, valorarConceptoEnCapa } from "./estimado-capa";
import { SinPermisoError, ValidacionError, obtenerProyecto } from "./proyectos";
import { RegistroNoEncontradoError } from "./estructura-contractual";

type Cliente = Prisma.TransactionClient;

function requerirEmpresa(usuario: UsuarioSesion): string {
  if (!usuario.empresa) throw new SinPermisoError();
  return usuario.empresa.id;
}

function numOrNull(valor: { toNumber(): number } | null): number | null {
  return valor === null ? null : valor.toNumber();
}

// ---------------------------------------------------------------------------
// Valorización por concepto — semana ABIERTA (sin EstimacionCliente todavía).
// La misma cantidad física (AvanceConcepto), dos precios (operativo/Cliente y
// privado/Cliente Priv.) — usada únicamente como vista previa antes de
// cerrar; en cuanto la semana cierra, la fuente de cantidades pasa a ser
// EstimacionClienteConcepto (físico congelado) y cada capa se valoriza por
// separado (ver valorizarCapaEnVivo más abajo). Arquitectura por capas —
// Cliente/Cliente Priv. como documentos financieros independientes, agosto
// 2026.
// ---------------------------------------------------------------------------

export type FilaEstimacion = {
  conceptoId: string;
  partidaNombre: string;
  descripcionConcepto: string;
  unidad: string;

  cantidadContratada: number;
  cantidadAnterior: number;
  cantidadEstaSemana: number;
  cantidadAcumulada: number;
  cantidadPorEjercer: number;
  avancePorcentaje: number;

  precioUnitarioOperativo: number;
  importeContratadoOperativo: number;
  importeEstaSemanaOperativo: number;
  importeAcumuladoOperativo: number;
  importePorEjercerOperativo: number;

  precioUnitarioPrivado: number;
  importeContratadoPrivado: number;
  importeEstaSemanaPrivado: number;
  importeAcumuladoPrivado: number;
  importePorEjercerPrivado: number;
  porcentajeAplicadoPrivado: number | null;

  precioUnitarioBasePrivado: number;
  importeContratadoBasePrivado: number;
  importeEstaSemanaBasePrivado: number;
  importeAcumuladoBasePrivado: number;
  importePorEjercerBasePrivado: number;
};

export type FilaEstimacionOperativa = Omit<
  FilaEstimacion,
  | "precioUnitarioPrivado"
  | "importeContratadoPrivado"
  | "importeEstaSemanaPrivado"
  | "importeAcumuladoPrivado"
  | "importePorEjercerPrivado"
  | "porcentajeAplicadoPrivado"
  | "precioUnitarioBasePrivado"
  | "importeContratadoBasePrivado"
  | "importeEstaSemanaBasePrivado"
  | "importeAcumuladoBasePrivado"
  | "importePorEjercerBasePrivado"
>;

export function soloOperativo(filas: FilaEstimacion[]): FilaEstimacionOperativa[] {
  return filas.map((f) => ({
    conceptoId: f.conceptoId,
    partidaNombre: f.partidaNombre,
    descripcionConcepto: f.descripcionConcepto,
    unidad: f.unidad,
    cantidadContratada: f.cantidadContratada,
    cantidadAnterior: f.cantidadAnterior,
    cantidadEstaSemana: f.cantidadEstaSemana,
    cantidadAcumulada: f.cantidadAcumulada,
    cantidadPorEjercer: f.cantidadPorEjercer,
    avancePorcentaje: f.avancePorcentaje,
    precioUnitarioOperativo: f.precioUnitarioOperativo,
    importeContratadoOperativo: f.importeContratadoOperativo,
    importeEstaSemanaOperativo: f.importeEstaSemanaOperativo,
    importeAcumuladoOperativo: f.importeAcumuladoOperativo,
    importePorEjercerOperativo: f.importePorEjercerOperativo,
  }));
}

// Orden de conceptos del Contrato General: partida y luego concepto, cada uno
// por `orden` y fecha de alta. La partida ADITIVAS tiene el orden reservado
// más alto (lib/control-de-obra/partida-aditivas.ts) y queda al final.
const ORDEN_CONCEPTOS_COMO_CONTRATO = [
  { partida: { orden: "asc" as const } },
  { partida: { createdAt: "asc" as const } },
  { orden: "asc" as const },
  { createdAt: "asc" as const },
];

export function agruparPorPartida<F extends { partidaNombre: string }>(
  filas: F[]
): { partidaNombre: string; conceptos: F[] }[] {
  const orden: string[] = [];
  const grupos = new Map<string, F[]>();
  for (const fila of filas) {
    if (!grupos.has(fila.partidaNombre)) {
      grupos.set(fila.partidaNombre, []);
      orden.push(fila.partidaNombre);
    }
    grupos.get(fila.partidaNombre)!.push(fila);
  }
  return orden.map((nombre) => ({ partidaNombre: nombre, conceptos: grupos.get(nombre)! }));
}

export function totalOperativo(filas: FilaEstimacionOperativa[] | FilaEstimacion[]): number {
  return filas.reduce((t, f) => t + f.importeEstaSemanaOperativo, 0);
}

export type TotalesPrivados = {
  subtotal: number;
  montoAdministracionOUtilidad: number;
  total: number;
};

export type TotalesOperativos = {
  subtotal: number;
  montoAdministracion: number;
  total: number;
};

type ResultadoValorizacion = {
  filas: FilaEstimacion[];
  totalesOperativos: TotalesOperativos;
  totalesPrivados: TotalesPrivados;
};

async function construirDetalleValorizado(
  cliente: Cliente,
  proyectoId: string,
  semana: { id: string; fechaInicio: Date },
  esquemaContractual: EsquemaContractual | null,
  porcentajesDefault: PorcentajesDefaultProyecto
): Promise<ResultadoValorizacion> {
  const conceptos = await cliente.concepto.findMany({
    where: { partida: { proyectoId }, estatus: "ACTIVO" },
    include: { partida: { select: { nombre: true } } },
    // Mismo orden que el Contrato General (ADITIVAS siempre al final).
    orderBy: ORDEN_CONCEPTOS_COMO_CONTRATO,
  });
  const conceptoIds = conceptos.map((c) => c.id);

  const [anteriorPorConcepto, filasEstaSemana] = await Promise.all([
    sumaEjecutadaPorConcepto(conceptoIds, semana.fechaInicio, cliente),
    cliente.avanceConcepto.findMany({
      where: { conceptoId: { in: conceptoIds }, semanaId: semana.id, estatusAprobacion: "APROBADO" },
    }),
  ]);
  const estaSemanaPorConcepto = new Map(
    filasEstaSemana.map((f) => [f.conceptoId, Number(f.cantidadEjecutada)])
  );

  const filas: FilaEstimacion[] = [];
  let subtotalPrivado = 0;
  let montoPrivado = 0;
  let subtotalOperativo = 0;
  let montoOperativo = 0;

  for (const concepto of conceptos) {
    const estaSemana = estaSemanaPorConcepto.get(concepto.id) ?? 0;
    if (estaSemana <= 0) continue;

    const anterior = anteriorPorConcepto.get(concepto.id) ?? 0;
    const cantidadContratada = Number(concepto.cantidadContratada);
    const acumulada = anterior + estaSemana;
    const porEjercer = cantidadContratada - acumulada;
    const avancePorcentaje = cantidadContratada > 0 ? (acumulada / cantidadContratada) * 100 : 0;

    const costos = {
      precioUnitarioContratista: numOrNull(concepto.precioUnitarioContratista),
      precioUnitarioContratistaPrivado: numOrNull(concepto.precioUnitarioContratistaPrivado),
      precioUnitarioMateriales: numOrNull(concepto.precioUnitarioMateriales),
      precioUnitarioIndirectos: numOrNull(concepto.precioUnitarioIndirectos),
      precioUnitarioHerramienta: numOrNull(concepto.precioUnitarioHerramienta),
      porcentajeUtilidad: numOrNull(concepto.porcentajeUtilidad),
      porcentajeAdministracion: numOrNull(concepto.porcentajeAdministracion),
    };

    const operativo = calcularPrecioOperativoConcepto(costos, esquemaContractual, porcentajesDefault.administracion);
    const privado = calcularPrecioConcepto(costos, esquemaContractual, porcentajesDefault);

    subtotalPrivado += privado.costoBase * estaSemana;
    montoPrivado += privado.montoPorcentaje * estaSemana;
    subtotalOperativo += operativo.subtotalPorUnidad * estaSemana;
    montoOperativo += operativo.montoAdministracionPorUnidad * estaSemana;

    filas.push({
      conceptoId: concepto.id,
      partidaNombre: concepto.partida.nombre,
      descripcionConcepto: concepto.descripcion,
      unidad: concepto.unidad,

      cantidadContratada,
      cantidadAnterior: anterior,
      cantidadEstaSemana: estaSemana,
      cantidadAcumulada: acumulada,
      cantidadPorEjercer: porEjercer,
      avancePorcentaje,

      precioUnitarioOperativo: operativo.precioUnitarioConAdministracion,
      importeContratadoOperativo: operativo.precioUnitarioConAdministracion * cantidadContratada,
      importeEstaSemanaOperativo: operativo.precioUnitarioConAdministracion * estaSemana,
      importeAcumuladoOperativo: operativo.precioUnitarioConAdministracion * acumulada,
      importePorEjercerOperativo: operativo.precioUnitarioConAdministracion * porEjercer,

      precioUnitarioPrivado: privado.precioUnitarioRecomendado,
      importeContratadoPrivado: privado.precioUnitarioRecomendado * cantidadContratada,
      importeEstaSemanaPrivado: privado.precioUnitarioRecomendado * estaSemana,
      importeAcumuladoPrivado: privado.precioUnitarioRecomendado * acumulada,
      importePorEjercerPrivado: privado.precioUnitarioRecomendado * porEjercer,
      porcentajeAplicadoPrivado: privado.porcentajeAplicado,

      precioUnitarioBasePrivado: privado.costoBase,
      importeContratadoBasePrivado: privado.costoBase * cantidadContratada,
      importeEstaSemanaBasePrivado: privado.costoBase * estaSemana,
      importeAcumuladoBasePrivado: privado.costoBase * acumulada,
      importePorEjercerBasePrivado: privado.costoBase * porEjercer,
    });
  }

  filas.sort((a, b) => a.descripcionConcepto.localeCompare(b.descripcionConcepto));

  return {
    filas,
    totalesOperativos: {
      subtotal: subtotalOperativo,
      montoAdministracion: montoOperativo,
      total: subtotalOperativo + montoOperativo,
    },
    totalesPrivados: {
      subtotal: subtotalPrivado,
      montoAdministracionOUtilidad: montoPrivado,
      total: subtotalPrivado + montoPrivado,
    },
  };
}

async function obtenerContextoProyecto(cliente: Cliente, proyectoId: string) {
  const proyecto = await cliente.proyecto.findFirst({
    where: { id: proyectoId },
    select: {
      esquemaContractual: true,
      porcentajeUtilidadDefault: true,
      porcentajeAdministracionDefault: true,
      porcentajeAdministracionPrivadoDefault: true,
    },
  });
  if (!proyecto) throw new RegistroNoEncontradoError("El proyecto");
  const porcentajesDefault: PorcentajesDefaultProyecto = {
    utilidad: numOrNull(proyecto.porcentajeUtilidadDefault),
    administracion: numOrNull(proyecto.porcentajeAdministracionDefault),
    administracionPrivado: numOrNull(proyecto.porcentajeAdministracionPrivadoDefault),
  };
  return { esquemaContractual: proyecto.esquemaContractual, porcentajesDefault };
}

// Vista preliminar de semana ABIERTA: avance valorizado + los gastos
// cobrables que entrarían a cada capa al cerrar (`preliminar`). Solo lectura.
// `capas` es lo que mostrará cada capa al cerrar con su cantidad estimada
// propia (noviembre 2026); `filas` sigue siendo el físico valorizado.
export async function obtenerEstimacionSemanalEnVivo(
  usuario: UsuarioSesion,
  proyectoId: string,
  semana: { id: string; fechaInicio: Date }
): Promise<
  ResultadoValorizacion & {
    preliminar: PreliminarSemanaAbierta;
    capas: Record<CapaEstimacion, FilaEstimacionCapa[]>;
  }
> {
  await obtenerProyecto(usuario, proyectoId);
  const { esquemaContractual, porcentajesDefault } = await obtenerContextoProyecto(db, proyectoId);
  const valorizacion = await construirDetalleValorizado(db, proyectoId, semana, esquemaContractual, porcentajesDefault);
  const capas = await valorizarCapasSemanaAbierta(db, proyectoId, semana, valorizacion, esquemaContractual, porcentajesDefault);
  const preliminar = await construirPreliminar(db, proyectoId, semana, capas, esquemaContractual, porcentajesDefault);
  return {
    ...valorizacion,
    preliminar,
    capas: { OPERATIVO: capas.OPERATIVO.filas, PRIVADO: capas.PRIVADO.filas },
  };
}

type CapaSemanaAbierta = { filas: FilaEstimacionCapa[]; subtotal: number; montoAdministracionTrabajos: number };

async function valorizarCapasSemanaAbierta(
  cliente: Cliente,
  proyectoId: string,
  semana: { id: string; fechaInicio: Date },
  valorizacion: ResultadoValorizacion,
  esquemaContractual: EsquemaContractual | null,
  porcentajesDefault: PorcentajesDefaultProyecto
): Promise<Record<CapaEstimacion, CapaSemanaAbierta>> {
  const detalleFisico: DetalleFisico[] = valorizacion.filas.map((f) => ({
    conceptoId: f.conceptoId,
    partidaNombre: f.partidaNombre,
    descripcionConcepto: f.descripcionConcepto,
    unidad: f.unidad,
    cantidadContratada: f.cantidadContratada,
    cantidadAnterior: f.cantidadAnterior,
    cantidadEstaSemana: f.cantidadEstaSemana,
    cantidadAcumulada: f.cantidadAcumulada,
    cantidadPorEjercer: f.cantidadPorEjercer,
    avancePorcentaje: f.avancePorcentaje,
  }));
  const resultado = {} as Record<CapaEstimacion, CapaSemanaAbierta>;
  for (const capa of ["OPERATIVO", "PRIVADO"] as const) {
    const { filas, totales } = await valorizarCapaEnVivo(cliente, {
      capa,
      capaId: null,
      proyectoId,
      semana,
      detalleFisico,
      esquemaContractual,
      porcentajesDefault,
      aplicaIVA: false,
      porcentajeIVA: null,
    });
    resultado[capa] = { filas, subtotal: totales.subtotal, montoAdministracionTrabajos: totales.montoAdministracionTrabajos };
  }
  return resultado;
}

// Alguna capa estima algo esta semana sin avance físico (captura privada).
async function hayEstimadoCapaEnSemana(cliente: Cliente, proyectoId: string, semanaId: string) {
  const fila = await cliente.estimadoCapaConcepto.findFirst({
    where: { proyectoId, semanaId, OR: [{ cantidad: { not: 0 } }, { importeBase: { not: 0 } }] },
    select: { id: true },
  });
  return fila !== null;
}

// ---------------------------------------------------------------------------
// Capas — Cliente y Cliente Priv. como documentos financieros independientes
// (agosto 2026). Físico compartido (EstimacionCliente + EstimacionClienteConcepto,
// solo cantidades) → snapshot monetario por capa (EstimacionClienteCapa +
// EstimacionClienteCapaConcepto). Mientras una capa sigue BORRADOR, su dinero
// se calcula EN LECTURA (valorizarCapaEnVivo, abajo) — nunca se escribe nada
// hasta que esa capa se emite. Ver el plan "Estimación Cliente: General y
// Privado como documentos financieros independientes" para el detalle
// completo de esta arquitectura.
// ---------------------------------------------------------------------------

export type FilaEstimacionCapa = {
  conceptoId: string;
  partidaNombre: string;
  descripcionConcepto: string;
  unidad: string;

  cantidadContratada: number;
  cantidadAnterior: number;
  cantidadEstaSemana: number;
  cantidadAcumulada: number;
  cantidadPorEjercer: number;
  avancePorcentaje: number;

  precioUnitarioBase: number;
  porcentajeAplicado: number | null;
  precioUnitario: number;
  importeContratado: number;
  importeEstaSemana: number;
  importeAcumulado: number;
  importePorEjercer: number;

  // Mismos importes antes de administración/utilidad (vista Cliente Priv. de
  // semana abierta). Solo se calculan en vivo; una capa EMITIDA antigua no
  // los tiene congelados y los deriva con la proporción P.U. base / P.U.
  importeContratadoBase: number;
  importeEstaSemanaBase: number;
  importeAcumuladoBase: number;
  importePorEjercerBase: number;
};

export type TotalesCapaCalculados = {
  subtotal: number;
  montoAdministracionTrabajos: number;
  subtotalGastosCobrables: number;
  porcentajeAdministracionGastos: number | null;
  montoAdministracionGastos: number;
  // Trabajos + gastos combinados — único valor que debe mostrarse en la fila
  // "Administración"/"Utilidad" de la Estimación semanal (Cliente,
  // Cliente Priv. y PDF) y en ningún otro lado se vuelve a sumar por su
  // cuenta (single source of truth, septiembre 2026).
  montoAdministracionTotal: number;
  montoIVA: number;
  total: number;
};

export type EstimacionClienteCapaResumen = TotalesCapaCalculados & {
  id: string;
  estimacionClienteId: string;
  capa: CapaEstimacion;
  estatus: "BORRADOR" | "EMITIDA";
  numero: number | null;
  aplicaIVA: boolean;
  porcentajeIVA: number | null;
  // Esquema con el que se generó (snapshot), para rotular Administración/Utilidad.
  esquemaContractualUsado: EsquemaContractual | null;
  generadoPorNombre: string;
  generadoEn: string;
  emitidoPorNombre: string | null;
  emitidoEn: string | null;
};

export type FilaGastoEstimacion = {
  id: string;
  gastoObraId: string;
  fecha: string;
  descripcion: string;
  categoria: string;
  monto: number;
  detalle: { descripcion: string; unidad: string; cantidad: number; precioUnitario: number }[];
};

type DetalleFisico = {
  conceptoId: string;
  partidaNombre: string;
  descripcionConcepto: string;
  unidad: string;
  cantidadContratada: number;
  cantidadAnterior: number;
  cantidadEstaSemana: number;
  cantidadAcumulada: number;
  cantidadPorEjercer: number;
  avancePorcentaje: number;
};

// % de Administración/Utilidad a aplicar sobre gastos cobrables, por capa —
// un gasto no tiene concepto, así que nunca puede traer un override propio;
// usa siempre el default vigente del proyecto.
function porcentajesGastosPorCapa(
  esquemaContractual: EsquemaContractual | null,
  porcentajesDefault: PorcentajesDefaultProyecto
): { OPERATIVO: number | null; PRIVADO: number | null } {
  if (esquemaContractual === "ADMINISTRACION") {
    return {
      OPERATIVO: porcentajesDefault.administracion,
      PRIVADO: porcentajesDefault.administracionPrivado ?? porcentajesDefault.administracion,
    };
  }
  if (esquemaContractual === "PRECIO_ALZADO") {
    return { OPERATIVO: null, PRIVADO: porcentajesDefault.utilidad };
  }
  return { OPERATIVO: null, PRIVADO: null };
}

// Valorización EN VIVO de una capa — nunca escribe nada. Toma las cantidades
// ya congeladas físicamente (EstimacionClienteConcepto) y las combina con el
// precio VIGENTE AHORA MISMO de cada Concepto — así una capa BORRADOR
// siempre refleja la configuración actual, incluso si se editó después de
// que la otra capa ya emitió. Los gastos cobrables de una capa BORRADOR se
// leen en vivo desde GastoObra (ya reclamados vía incluidoEnCapa{X}Id, pero
// todavía sin snapshot propio) — seguro de leer así porque un GastoObra
// APROBADO ya es inmutable. La misma función se usa, sin cambios, en el
// instante de emitir (para calcular lo que se va a congelar).
async function valorizarCapaEnVivo(
  cliente: Cliente,
  params: {
    capa: CapaEstimacion;
    // null = semana abierta (vista preliminar): no hay capa real ni gastos
    // reclamados todavía; los gastos los pone construirPreliminar.
    capaId: string | null;
    proyectoId: string;
    semana: { id: string; fechaInicio: Date };
    detalleFisico: DetalleFisico[];
    esquemaContractual: EsquemaContractual | null;
    porcentajesDefault: PorcentajesDefaultProyecto;
    aplicaIVA: boolean;
    porcentajeIVA: number | null;
  }
): Promise<{ filas: FilaEstimacionCapa[]; totales: TotalesCapaCalculados; gastos: FilaGastoEstimacion[] }> {
  // Cantidad estimada por capa (noviembre 2026): sin semanas históricas ni
  // filas propias de la capa, `ajustes` queda vacío y todo sale igual que
  // antes (precio × físico).
  const ajustes = await ajustesEstimadoCapa(cliente, {
    proyectoId: params.proyectoId,
    capa: params.capa,
    semana: params.semana,
  });
  const fisicoPorConcepto = new Map(params.detalleFisico.map((f) => [f.conceptoId, f]));
  // Conceptos que esta capa estima esta semana sin avance físico.
  const soloCapa = [...ajustes.entries()]
    .filter(([id, a]) => !fisicoPorConcepto.has(id) && estimaAlgoEstaSemana(a))
    .map(([id]) => id);

  const conceptoIds = [...fisicoPorConcepto.keys(), ...soloCapa];
  const [conceptos, anteriorSoloCapa] = await Promise.all([
    cliente.concepto.findMany({
      where: { id: { in: conceptoIds } },
      include: { partida: { select: { nombre: true } } },
      orderBy: ORDEN_CONCEPTOS_COMO_CONTRATO,
    }),
    soloCapa.length > 0
      ? sumaEjecutadaPorConcepto(soloCapa, params.semana.fechaInicio, cliente)
      : Promise.resolve(new Map<string, number>()),
  ]);
  const conceptoPorId = new Map(conceptos.map((c) => [c.id, c]));
  // Las filas siguen el orden del Contrato General, no el de llegada (los
  // conceptos solo de la capa irían si no al final, debajo de ADITIVAS).
  const posicion = new Map(conceptos.map((c, i) => [c.id, i]));
  conceptoIds.sort((a, b) => (posicion.get(a) ?? Infinity) - (posicion.get(b) ?? Infinity));

  const filas: FilaEstimacionCapa[] = [];
  let subtotal = 0;
  let montoAdministracionTrabajos = 0;

  for (const conceptoId of conceptoIds) {
    const concepto = conceptoPorId.get(conceptoId);
    if (!concepto) continue; // concepto eliminado después de congelar el físico — defensivo, no debería pasar
    // Un concepto solo privado nunca entra a Cliente General, aunque tenga
    // avance físico (diciembre 2026).
    if (params.capa === "OPERATIVO" && concepto.soloPrivado) continue;
    // Lo que sigue por aprobar (Supervisor) no se estima en ninguna capa.
    if (concepto.aprobacion !== "APROBADO") continue;
    const f: DetalleFisico = fisicoPorConcepto.get(conceptoId) ?? {
      conceptoId,
      partidaNombre: concepto.partida.nombre,
      descripcionConcepto: concepto.descripcion,
      unidad: concepto.unidad,
      cantidadContratada: Number(concepto.cantidadContratada),
      cantidadAnterior: anteriorSoloCapa.get(conceptoId) ?? 0,
      cantidadEstaSemana: 0,
      cantidadAcumulada: anteriorSoloCapa.get(conceptoId) ?? 0,
      cantidadPorEjercer: 0,
      avancePorcentaje: 0,
    };
    const ajuste = ajustes.get(conceptoId);
    if (ajuste?.estaSemana && !estimaAlgoEstaSemana(ajuste)) continue; // la capa no estima nada esta semana

    const costos = {
      precioUnitarioContratista: numOrNull(concepto.precioUnitarioContratista),
      precioUnitarioContratistaPrivado: numOrNull(concepto.precioUnitarioContratistaPrivado),
      precioUnitarioMateriales: numOrNull(concepto.precioUnitarioMateriales),
      precioUnitarioIndirectos: numOrNull(concepto.precioUnitarioIndirectos),
      precioUnitarioHerramienta: numOrNull(concepto.precioUnitarioHerramienta),
      porcentajeUtilidad: numOrNull(concepto.porcentajeUtilidad),
      porcentajeAdministracion: numOrNull(concepto.porcentajeAdministracion),
    };

    let precioUnitarioBase: number;
    let porcentajeAplicado: number | null;
    let precioUnitario: number;
    let montoPorcentajePorUnidad: number;
    // Cantidad contratada de ESTA capa: el Privado tiene su propio presupuesto
    // cuando se capturó (Concepto.cantidadContratadaPrivado).
    let cantidadContratada = f.cantidadContratada;

    if (params.capa === "OPERATIVO") {
      const r = calcularPrecioOperativoConcepto(costos, params.esquemaContractual, params.porcentajesDefault.administracion);
      precioUnitarioBase = r.subtotalPorUnidad;
      porcentajeAplicado = r.porcentajeAdministracionAplicado;
      precioUnitario = r.precioUnitarioConAdministracion;
      montoPorcentajePorUnidad = r.montoAdministracionPorUnidad;
    } else {
      const r = calcularPrecioConcepto(costos, params.esquemaContractual, params.porcentajesDefault);
      precioUnitarioBase = r.costoBase;
      porcentajeAplicado = r.porcentajeAplicado;
      precioUnitario = r.precioUnitarioRecomendado;
      montoPorcentajePorUnidad = r.montoPorcentaje;
      if (concepto.cantidadContratadaPrivado !== null) {
        cantidadContratada = Number(concepto.cantidadContratadaPrivado);
      }
    }

    const v = valorarConceptoEnCapa({
      cantidadContratada,
      fisicoAnterior: f.cantidadAnterior,
      fisicoEstaSemana: f.cantidadEstaSemana,
      ajuste,
      precioUnitarioBase,
      montoPorcentajePorUnidad,
    });
    subtotal += v.importeEstaSemanaBase;
    montoAdministracionTrabajos += v.montoPorcentajeEstaSemana;

    filas.push({
      conceptoId: f.conceptoId,
      partidaNombre: f.partidaNombre,
      descripcionConcepto: f.descripcionConcepto,
      unidad: f.unidad,
      cantidadContratada: v.cantidadContratada,
      cantidadAnterior: v.cantidadAnterior,
      cantidadEstaSemana: v.cantidadEstaSemana,
      cantidadAcumulada: v.cantidadAcumulada,
      cantidadPorEjercer: v.cantidadPorEjercer,
      avancePorcentaje: v.avancePorcentaje,
      precioUnitarioBase,
      porcentajeAplicado,
      precioUnitario,
      importeContratado: v.importeContratado,
      importeEstaSemana: v.importeEstaSemana,
      importeAcumulado: v.importeAcumulado,
      importePorEjercer: v.importePorEjercer,
      importeContratadoBase: v.importeContratadoBase,
      importeEstaSemanaBase: v.importeEstaSemanaBase,
      importeAcumuladoBase: v.importeAcumuladoBase,
      importePorEjercerBase: v.importePorEjercerBase,
    });
  }
  filas.sort((a, b) => a.descripcionConcepto.localeCompare(b.descripcionConcepto));

  const gastosClaimed = params.capaId
    ? await cliente.gastoObra.findMany({
        where: { [campoCapaGasto(params.capa)]: params.capaId },
        include: INCLUDE_DETALLE_GASTO,
        orderBy: { fecha: "asc" },
      })
    : [];
  const gastos = gastosClaimed.map(aFilaGastoEstimacion);

  return {
    filas,
    totales: totalesCapa({
      capa: params.capa,
      subtotal,
      montoAdministracionTrabajos,
      gastos,
      esquemaContractual: params.esquemaContractual,
      porcentajesDefault: params.porcentajesDefault,
      aplicaIVA: params.aplicaIVA,
      porcentajeIVA: params.porcentajeIVA,
    }),
    gastos,
  };
}

function campoCapaGasto(capa: CapaEstimacion) {
  return capa === "OPERATIVO" ? ("incluidoEnCapaOperativoId" as const) : ("incluidoEnCapaPrivadoId" as const);
}

const INCLUDE_DETALLE_GASTO = { detalle: { orderBy: { orden: "asc" as const } } };

function aFilaGastoEstimacion(
  g: Prisma.GastoObraGetPayload<{ include: typeof INCLUDE_DETALLE_GASTO }>
): FilaGastoEstimacion {
  return {
    id: g.id,
    gastoObraId: g.id,
    fecha: g.fecha.toISOString(),
    descripcion: g.descripcion,
    categoria: g.categoria,
    monto: Number(g.monto),
    detalle: g.detalle.map((d) => ({
      descripcion: d.descripcion,
      unidad: d.unidad,
      cantidad: Number(d.cantidad),
      precioUnitario: Number(d.precioUnitario),
    })),
  };
}

// Totales de UNA capa a partir de sus trabajos ya valorizados y sus gastos
// cobrables — único cálculo compartido por la capa BORRADOR en vivo, el
// instante de emitir y el preliminar de semana abierta, para que los tres
// den exactamente el mismo número con los mismos insumos.
function totalesCapa(p: {
  capa: CapaEstimacion;
  subtotal: number;
  montoAdministracionTrabajos: number;
  gastos: FilaGastoEstimacion[];
  esquemaContractual: EsquemaContractual | null;
  porcentajesDefault: PorcentajesDefaultProyecto;
  aplicaIVA: boolean;
  porcentajeIVA: number | null;
}): TotalesCapaCalculados {
  const subtotalGastosCobrables = p.gastos.reduce((t, g) => t + g.monto, 0);
  const porcentajeAdministracionGastos = porcentajesGastosPorCapa(p.esquemaContractual, p.porcentajesDefault)[p.capa];
  const calc = calcularTotalesEstimacion({
    subtotalTrabajos: p.subtotal,
    montoAdministracionTrabajos: p.montoAdministracionTrabajos,
    subtotalGastosCobrables,
    porcentajeAdministracionGastos,
    aplicaIVA: p.aplicaIVA,
    porcentajeIVA: p.porcentajeIVA,
  });
  return {
    subtotal: p.subtotal,
    montoAdministracionTrabajos: p.montoAdministracionTrabajos,
    subtotalGastosCobrables,
    porcentajeAdministracionGastos,
    montoAdministracionGastos: calc.montoAdministracionGastos,
    montoAdministracionTotal: calc.montoAdministracionTotal,
    montoIVA: calc.montoIVA,
    total: calc.total,
  };
}

function detalleFisicoDesdeConcepto(d: {
  conceptoId: string;
  partidaNombre: string;
  descripcionConcepto: string;
  unidad: string;
  cantidadContratada: Prisma.Decimal;
  cantidadAnterior: Prisma.Decimal;
  cantidadEstaSemana: Prisma.Decimal;
  cantidadAcumulada: Prisma.Decimal;
  cantidadPorEjercer: Prisma.Decimal;
  avancePorcentaje: Prisma.Decimal;
}): DetalleFisico {
  return {
    conceptoId: d.conceptoId,
    partidaNombre: d.partidaNombre,
    descripcionConcepto: d.descripcionConcepto,
    unidad: d.unidad,
    cantidadContratada: Number(d.cantidadContratada),
    cantidadAnterior: Number(d.cantidadAnterior),
    cantidadEstaSemana: Number(d.cantidadEstaSemana),
    cantidadAcumulada: Number(d.cantidadAcumulada),
    cantidadPorEjercer: Number(d.cantidadPorEjercer),
    avancePorcentaje: Number(d.avancePorcentaje),
  };
}

// Lectura — para una capa concreta de una semana ya cerrada. EMITIDA lee el
// snapshot congelado tal cual (nunca se recalcula). BORRADOR se calcula en
// vivo (valorizarCapaEnVivo) — abrir esta pantalla NUNCA escribe en la base
// de datos.
export async function obtenerEstimacionCliente(
  usuario: UsuarioSesion,
  proyectoId: string,
  semanaId: string,
  capa: CapaEstimacion
): Promise<{ estimacion: EstimacionClienteCapaResumen; filas: FilaEstimacionCapa[]; gastos: FilaGastoEstimacion[] } | null> {
  const empresaId = requerirEmpresa(usuario);
  await obtenerProyecto(usuario, proyectoId);

  const estimacion = await db.estimacionCliente.findUnique({
    where: { proyectoId_semanaId: { proyectoId, semanaId } },
    include: {
      detalle: true,
      semana: { select: { id: true, fechaInicio: true } },
      capas: {
        where: { capa },
        include: {
          detalle: true,
          gastos: {
            include: { detalle: { orderBy: { orden: "asc" } } },
            orderBy: { fecha: "asc" },
          },
          generadoPor: { select: { nombre: true } },
          emitidoPor: { select: { nombre: true } },
        },
      },
    },
  });
  if (!estimacion || estimacion.empresaId !== empresaId) return null;
  const capaRow = estimacion.capas[0];
  if (!capaRow) return null;

  if (capaRow.estatus === "EMITIDA") {
    const fisicoPorId = new Map(estimacion.detalle.map((d) => [d.conceptoId, d]));
    const filas: FilaEstimacionCapa[] = capaRow.detalle
      .map((cc) => {
        const fis = fisicoPorId.get(cc.conceptoId);
        // Capa emitida con cantidades propias congeladas (noviembre 2026) o,
        // si es anterior a ese cambio, con las cantidades físicas compartidas.
        const propias = cc.cantidadEstaSemana !== null;
        if (!propias && !fis) return null;
        const cant = (propia: Prisma.Decimal | null, fisica: Prisma.Decimal | undefined) =>
          Number(propias ? propia : fisica);
        const precioUnitario = Number(cc.precioUnitario);
        const precioUnitarioBase = Number(cc.precioUnitarioBase);
        const porcentajeAplicado = numOrNull(cc.porcentajeAplicado);
        const calculados = importesBase({
          precioUnitarioBase,
          cantidadContratada: cant(cc.cantidadContratada, fis?.cantidadContratada),
          cantidadEstaSemana: cant(cc.cantidadEstaSemana, fis?.cantidadEstaSemana),
          cantidadAcumulada: cant(cc.cantidadAcumulada, fis?.cantidadAcumulada),
          cantidadPorEjercer: cant(cc.cantidadPorEjercer, fis?.cantidadPorEjercer),
        });
        const aBase = (importe: Prisma.Decimal, calculado: number) =>
          baseDeImporteCongelado({ calculado, importe: Number(importe), precioUnitarioBase, precioUnitario, porcentajeAplicado });
        return {
          conceptoId: cc.conceptoId,
          partidaNombre: cc.partidaNombre ?? fis?.partidaNombre ?? "",
          descripcionConcepto: cc.descripcionConcepto ?? fis?.descripcionConcepto ?? "",
          unidad: cc.unidad ?? fis?.unidad ?? "",
          cantidadContratada: cant(cc.cantidadContratada, fis?.cantidadContratada),
          cantidadAnterior: cant(cc.cantidadAnterior, fis?.cantidadAnterior),
          cantidadEstaSemana: cant(cc.cantidadEstaSemana, fis?.cantidadEstaSemana),
          cantidadAcumulada: cant(cc.cantidadAcumulada, fis?.cantidadAcumulada),
          cantidadPorEjercer: cant(cc.cantidadPorEjercer, fis?.cantidadPorEjercer),
          avancePorcentaje: cant(cc.avancePorcentaje, fis?.avancePorcentaje),
          precioUnitarioBase,
          porcentajeAplicado,
          precioUnitario,
          importeContratado: Number(cc.importeContratado),
          importeEstaSemana: Number(cc.importeEstaSemana),
          importeAcumulado: Number(cc.importeAcumulado),
          importePorEjercer: Number(cc.importePorEjercer),
          importeContratadoBase: aBase(cc.importeContratado, calculados.importeContratado),
          importeEstaSemanaBase: aBase(cc.importeEstaSemana, calculados.importeEstaSemana),
          importeAcumuladoBase: aBase(cc.importeAcumulado, calculados.importeAcumulado),
          importePorEjercerBase: aBase(cc.importePorEjercer, calculados.importePorEjercer),
        };
      })
      .filter((f): f is FilaEstimacionCapa => f !== null)
      .sort((a, b) => a.descripcionConcepto.localeCompare(b.descripcionConcepto));

    const gastos: FilaGastoEstimacion[] = capaRow.gastos.map((g) => ({
      id: g.id,
      gastoObraId: g.gastoObraId,
      fecha: g.fecha.toISOString(),
      descripcion: g.descripcion,
      categoria: g.categoria,
      monto: Number(g.monto),
      detalle: g.detalle.map((d) => ({
        descripcion: d.descripcion,
        unidad: d.unidad,
        cantidad: Number(d.cantidad),
        precioUnitario: Number(d.precioUnitario),
      })),
    }));

    return {
      estimacion: {
        id: capaRow.id,
        estimacionClienteId: estimacion.id,
        capa: capaRow.capa,
        estatus: capaRow.estatus,
        numero: capaRow.numero,
        aplicaIVA: capaRow.aplicaIVA,
        porcentajeIVA: numOrNull(capaRow.porcentajeIVA),
        esquemaContractualUsado: estimacion.esquemaContractualUsado,
        subtotal: Number(capaRow.subtotal),
        montoAdministracionTrabajos: Number(capaRow.montoAdministracionTrabajos),
        subtotalGastosCobrables: Number(capaRow.subtotalGastosCobrables),
        porcentajeAdministracionGastos: numOrNull(capaRow.porcentajeAdministracionGastos),
        montoAdministracionGastos: Number(capaRow.montoAdministracionGastos),
        // Suma de los dos componentes ya persistidos — nunca se guarda como
        // columna propia, se deriva igual que en el caso en vivo
        // (TotalesCapaCalculados.montoAdministracionTotal).
        montoAdministracionTotal:
          Number(capaRow.montoAdministracionTrabajos) + Number(capaRow.montoAdministracionGastos),
        montoIVA: Number(capaRow.montoIVA),
        total: Number(capaRow.total),
        generadoPorNombre: capaRow.generadoPor.nombre,
        generadoEn: capaRow.generadoEn.toISOString(),
        emitidoPorNombre: capaRow.emitidoPor?.nombre ?? null,
        emitidoEn: capaRow.emitidoEn?.toISOString() ?? null,
      },
      filas,
      gastos,
    };
  }

  // BORRADOR — calculado en vivo, no se escribe nada.
  const { esquemaContractual, porcentajesDefault } = await obtenerContextoProyecto(db, proyectoId);
  const detalleFisico = estimacion.detalle.map(detalleFisicoDesdeConcepto);
  const { filas, totales, gastos } = await valorizarCapaEnVivo(db, {
    capa,
    capaId: capaRow.id,
    proyectoId,
    semana: estimacion.semana,
    detalleFisico,
    esquemaContractual,
    porcentajesDefault,
    aplicaIVA: capaRow.aplicaIVA,
    porcentajeIVA: numOrNull(capaRow.porcentajeIVA),
  });

  return {
    estimacion: {
      id: capaRow.id,
      estimacionClienteId: estimacion.id,
      capa: capaRow.capa,
      estatus: capaRow.estatus,
      numero: null,
      aplicaIVA: capaRow.aplicaIVA,
      porcentajeIVA: numOrNull(capaRow.porcentajeIVA),
      // Borrador: se valoriza con el esquema vigente, se rotula con el mismo.
      esquemaContractualUsado: esquemaContractual,
      ...totales,
      generadoPorNombre: capaRow.generadoPor.nombre,
      generadoEn: capaRow.generadoEn.toISOString(),
      emitidoPorNombre: null,
      emitidoEn: null,
    },
    filas,
    gastos,
  };
}

// ---------------------------------------------------------------------------
// Gastos cobrables — a qué capa le toca cada uno. Regla cronológica exacta,
// evaluada POR CAPA (una obra puede tener General ya emitida para la semana
// 35 mientras Privado sigue en BORRADOR — cada capa resuelve su propio
// destino sin ver a la otra): primero su propia semana; si la capa de esa
// semana ya fue EMITIDA, la primera capa BORRADOR del mismo tipo
// cronológicamente posterior (por Semana.fechaInicio, nunca por `numero`);
// si su propia semana todavía no tiene esa capa, espera. NUNCA crea una capa
// por adelantado solo para tener dónde reclamar un gasto — eso es
// responsabilidad exclusiva de asegurarFisicoYCapas (al cerrar semana).
// ---------------------------------------------------------------------------

// Capa que el cierre de una semana ABIERTA crearía (BORRADOR, todavía sin
// fila). Solo la usa el preliminar de semana abierta para simular el cierre
// con exactamente la misma regla — nunca se escribe.
type CapaHipotetica = { semanaId: string; fechaInicio: Date };
const CAPA_PRELIMINAR = "__capa_preliminar__";

async function resolverCapaElegibleParaGasto(
  tx: Cliente,
  proyectoId: string,
  capa: CapaEstimacion,
  semanaOrigenId: string,
  hipotetica?: CapaHipotetica
): Promise<{ id: string } | null> {
  const propia = await tx.estimacionClienteCapa.findFirst({
    where: { capa, estimacionCliente: { proyectoId, semanaId: semanaOrigenId } },
    select: { id: true, estatus: true, estimacionCliente: { select: { semana: { select: { fechaInicio: true } } } } },
  });
  if (!propia) {
    // su propia semana todavía no tiene esta capa (o la tendrá al cerrar)
    return hipotetica?.semanaId === semanaOrigenId ? { id: CAPA_PRELIMINAR } : null;
  }
  if (propia.estatus === "BORRADOR") return { id: propia.id };

  const semanaOrigenFecha = propia.estimacionCliente.semana.fechaInicio;
  const posteriores = (
    await tx.estimacionClienteCapa.findMany({
      where: {
        capa,
        estatus: "BORRADOR",
        estimacionCliente: { proyectoId, semana: { fechaInicio: { gt: semanaOrigenFecha } } },
      },
      select: { id: true, estimacionCliente: { select: { semana: { select: { fechaInicio: true } } } } },
    })
  ).map((c) => ({ id: c.id, fechaInicio: c.estimacionCliente.semana.fechaInicio }));
  if (hipotetica && hipotetica.fechaInicio > semanaOrigenFecha) {
    posteriores.push({ id: CAPA_PRELIMINAR, fechaInicio: hipotetica.fechaInicio });
  }
  posteriores.sort((a, b) => a.fechaInicio.getTime() - b.fechaInicio.getTime());
  return posteriores[0] ? { id: posteriores[0].id } : null;
}

// Criterio ÚNICO de qué gastos barre un cierre de semana — lo comparten el
// cierre real (reclamarGastosCobrablesPendientes) y el preliminar de semana
// abierta (simularGastosDelCierre), para que nunca diverjan.
function filtroGastosPorReclamar(proyectoId: string, hastaFechaInicio: Date): Prisma.GastoObraWhereInput {
  return {
    proyectoId,
    estatus: "APROBADO",
    semana: { fechaInicio: { lte: hastaFechaInicio } },
    OR: [
      { tratamientoCliente: "COBRABLE_EN_ESTIMACION", OR: [{ incluidoEnCapaOperativoId: null }, { incluidoEnCapaPrivadoId: null }] },
      { tratamientoCliente: "COBRABLE_SOLO_PRIVADO", incluidoEnCapaPrivadoId: null },
    ],
  };
}

async function hayGastoCobrableAprobadoEnSemana(cliente: Cliente, proyectoId: string, semanaId: string) {
  const gasto = await cliente.gastoObra.findFirst({
    where: { proyectoId, semanaId, estatus: "APROBADO", tratamientoCliente: { in: TRATAMIENTOS_COBRABLES } },
    select: { id: true },
  });
  return gasto !== null;
}

// Intenta reclamar UN gasto en cada capa que todavía no lo tenga — llamada
// tanto al aprobar un gasto (un solo gasto) como en el barrido de
// asegurarFisicoYCapas (varios). Reclamar (escribir el FK) sí es una
// escritura real, pero solo ocurre cuando ya existe una capa BORRADOR
// elegible — nunca crea una.
export async function intentarReclamarGastoParaCapas(
  tx: Cliente,
  proyectoId: string,
  gasto: {
    id: string;
    semanaId: string;
    incluidoEnCapaOperativoId: string | null;
    incluidoEnCapaPrivadoId: string | null;
    tratamientoCliente: TratamientoCliente;
  }
): Promise<void> {
  const updates: { incluidoEnCapaOperativoId?: string; incluidoEnCapaPrivadoId?: string } = {};
  if (!gasto.incluidoEnCapaOperativoId && cobrableEnCapa(gasto.tratamientoCliente, "OPERATIVO")) {
    const destino = await resolverCapaElegibleParaGasto(tx, proyectoId, "OPERATIVO", gasto.semanaId);
    if (destino) updates.incluidoEnCapaOperativoId = destino.id;
  }
  if (!gasto.incluidoEnCapaPrivadoId && cobrableEnCapa(gasto.tratamientoCliente, "PRIVADO")) {
    const destino = await resolverCapaElegibleParaGasto(tx, proyectoId, "PRIVADO", gasto.semanaId);
    if (destino) updates.incluidoEnCapaPrivadoId = destino.id;
  }
  if (Object.keys(updates).length > 0) {
    await tx.gastoObra.update({ where: { id: gasto.id }, data: updates });
  }
}

async function reclamarGastosCobrablesPendientes(
  tx: Cliente,
  proyectoId: string,
  semanaActual: { id: string; fechaInicio: Date }
): Promise<void> {
  const candidatos = await tx.gastoObra.findMany({
    where: filtroGastosPorReclamar(proyectoId, semanaActual.fechaInicio),
    select: { id: true, semanaId: true, incluidoEnCapaOperativoId: true, incluidoEnCapaPrivadoId: true, tratamientoCliente: true },
  });
  for (const g of candidatos) {
    await intentarReclamarGastoParaCapas(tx, proyectoId, g);
  }
}

// ---------------------------------------------------------------------------
// Preliminar de semana ABIERTA (noviembre 2026) — qué gastos cobrables
// entrarían a cada capa de esta semana si se cerrara AHORA. Simula
// asegurarFisicoYCapas + reclamarGastosCobrablesPendientes con los mismos
// criterios (filtroGastosPorReclamar, hayGastoCobrableAprobadoEnSemana,
// resolverCapaElegibleParaGasto con la capa hipotética) — SOLO LECTURA: no
// crea estimaciones ni capas, no liga gastos, no escribe nada.
// ---------------------------------------------------------------------------

export type PreliminarCapa = {
  gastos: FilaGastoEstimacion[];
  totales: TotalesCapaCalculados;
  aplicaIVA: boolean;
  porcentajeIVA: number | null;
};
export type PreliminarSemanaAbierta = Record<CapaEstimacion, PreliminarCapa>;

async function simularGastosDelCierre(
  cliente: Cliente,
  proyectoId: string,
  semana: { id: string; fechaInicio: Date },
  hayAvance: boolean
): Promise<{ capa: CapaEstimacion; gastos: FilaGastoEstimacion[]; aplicaIVA: boolean; porcentajeIVA: number | null }[]> {
  const existente = await cliente.estimacionCliente.findUnique({
    where: { proyectoId_semanaId: { proyectoId, semanaId: semana.id } },
    select: { capas: { select: { id: true, capa: true, estatus: true, aplicaIVA: true, porcentajeIVA: true } } },
  });
  const congelado = existente?.capas.some((c) => c.estatus === "EMITIDA") ?? false;
  const cierreCrearia = hayAvance || !!existente || (await hayGastoCobrableAprobadoEnSemana(cliente, proyectoId, semana.id));

  const candidatos =
    cierreCrearia && !congelado
      ? await cliente.gastoObra.findMany({
          where: filtroGastosPorReclamar(proyectoId, semana.fechaInicio),
          include: INCLUDE_DETALLE_GASTO,
          orderBy: { fecha: "asc" },
        })
      : [];

  const resultado = [];
  for (const capa of ["OPERATIVO", "PRIVADO"] as const) {
    const campo = campoCapaGasto(capa);
    const real = existente?.capas.find((c) => c.capa === capa);
    // Semana reabierta: su capa BORRADOR real ya existe y conserva lo que
    // ya tenía reclamado.
    const yaReclamados = real
      ? await cliente.gastoObra.findMany({ where: { [campo]: real.id }, include: INCLUDE_DETALLE_GASTO })
      : [];
    const destino = real?.id ?? CAPA_PRELIMINAR;
    const hipotetica = real ? undefined : { semanaId: semana.id, fechaInicio: semana.fechaInicio };

    const nuevos = [];
    for (const g of candidatos) {
      if (g[campo] !== null || !cobrableEnCapa(g.tratamientoCliente, capa)) continue;
      const d = await resolverCapaElegibleParaGasto(cliente, proyectoId, capa, g.semanaId, hipotetica);
      if (d?.id === destino) nuevos.push(g);
    }

    const gastos = [...yaReclamados, ...nuevos]
      .sort((a, b) => a.fecha.getTime() - b.fecha.getTime())
      .map(aFilaGastoEstimacion);
    resultado.push({
      capa,
      gastos,
      aplicaIVA: real?.aplicaIVA ?? false,
      porcentajeIVA: real ? numOrNull(real.porcentajeIVA) : null,
    });
  }
  return resultado;
}

async function construirPreliminar(
  cliente: Cliente,
  proyectoId: string,
  semana: { id: string; fechaInicio: Date },
  capas: Record<CapaEstimacion, CapaSemanaAbierta>,
  esquemaContractual: EsquemaContractual | null,
  porcentajesDefault: PorcentajesDefaultProyecto
): Promise<PreliminarSemanaAbierta> {
  const hayTrabajos = capas.OPERATIVO.filas.length > 0 || capas.PRIVADO.filas.length > 0;
  const simulado = await simularGastosDelCierre(cliente, proyectoId, semana, hayTrabajos);
  const trabajos = {
    OPERATIVO: { subtotal: capas.OPERATIVO.subtotal, montoAdministracionTrabajos: capas.OPERATIVO.montoAdministracionTrabajos },
    PRIVADO: { subtotal: capas.PRIVADO.subtotal, montoAdministracionTrabajos: capas.PRIVADO.montoAdministracionTrabajos },
  };
  const porCapa = {} as PreliminarSemanaAbierta;
  for (const s of simulado) {
    porCapa[s.capa] = {
      gastos: s.gastos,
      aplicaIVA: s.aplicaIVA,
      porcentajeIVA: s.porcentajeIVA,
      totales: totalesCapa({
        capa: s.capa,
        ...trabajos[s.capa],
        gastos: s.gastos,
        esquemaContractual,
        porcentajesDefault,
        aplicaIVA: s.aplicaIVA,
        porcentajeIVA: s.porcentajeIVA,
      }),
    };
  }
  return porCapa;
}

// ---------------------------------------------------------------------------
// Aprobación de un gasto cobrable cuya semana YA está cerrada y nunca generó
// estimación (se cerró sin avance ni gastos cobrables, o antes de que
// existiera este módulo) — noviembre 2026. Sin esto, el gasto quedaba sin
// capa para siempre: su propia semana no tenía capa y el cierre ya no se
// vuelve a ejecutar. Reutiliza asegurarFisicoYCapas tal cual (la misma que
// usa el cierre y la materialización histórica).
//
// - Solo actúa si la semana está CERRADA y NO existe EstimacionCliente. Si
//   ya existe (BORRADOR o EMITIDA) no crea nada: el reclamo normal decide
//   (una capa EMITIDA nunca se toca; el gasto pasa a la siguiente BORRADOR).
// - Bloquea la fila del cierre (FOR UPDATE): dos aprobaciones simultáneas de
//   la misma semana se serializan y la segunda ya ve la estimación creada —
//   nunca duplica. reabrirSemana también espera ese candado.
// - Llamada dentro de la transacción de aprobarGasto, con el gasto ya
//   APROBADO en esa transacción.
// ---------------------------------------------------------------------------

export async function asegurarEstimacionDeSemanaCerradaTx(
  tx: Cliente,
  ctx: { empresaId: string; proyectoId: string; semanaId: string; usuarioId: string }
): Promise<boolean> {
  const [cierre] = await tx.$queryRaw<{ estatus: string; historicoImportado: boolean }[]>`
    SELECT estatus::text AS estatus, "historicoImportado" FROM cierres_semana_proyecto
    WHERE "proyectoId" = ${ctx.proyectoId} AND "semanaId" = ${ctx.semanaId}
    FOR UPDATE`;
  if (!cierre || cierre.estatus !== "CERRADA") return false;
  // Semana histórica migrada: su estimación se emitió fuera de ARQENTO.
  if (cierre.historicoImportado) return false;
  // Obra bloqueada: el gasto se aprueba, pero no genera estimación.
  if (await motivoBloqueoEstimaciones(tx, ctx.proyectoId)) return false;

  const existente = await tx.estimacionCliente.findUnique({
    where: { proyectoId_semanaId: { proyectoId: ctx.proyectoId, semanaId: ctx.semanaId } },
    select: { id: true },
  });
  if (existente) return false;

  const semana = await tx.semana.findFirst({
    where: { id: ctx.semanaId, empresaId: ctx.empresaId },
    select: { id: true, fechaInicio: true },
  });
  if (!semana) throw new RegistroNoEncontradoError("La semana");

  const resultado = await asegurarFisicoYCapas(tx, { ...ctx, origen: "aprobacion_gasto_semana_cerrada" }, semana);
  return resultado.tipo === "CREADA";
}

// ---------------------------------------------------------------------------
// Cierre de semana — asegura el físico (EstimacionCliente + EstimacionClienteConcepto)
// y ambas filas EstimacionClienteCapa (BORRADOR, vacías). Llamada UNA VEZ por
// proyecto+semana dentro de la misma transacción atómica de cerrarSemana().
// En cuanto CUALQUIERA de las dos capas llegue a EMITIDA, el físico queda
// congelado para siempre — ni un recierre posterior lo vuelve a tocar.
// ---------------------------------------------------------------------------

export type ResultadoAsegurarCapas =
  | { tipo: "CONGELADO" } // alguna capa ya emitida — físico intocable, no se escribió nada
  | { tipo: "SIN_AVANCE" } // nada que registrar, no existía nada antes tampoco
  | { tipo: "CREADA" | "RECONCILIADA" | "SIN_CAMBIOS" };

export async function asegurarFisicoYCapas(
  tx: Cliente,
  ctx: {
    empresaId: string;
    proyectoId: string;
    semanaId: string;
    usuarioId: string;
    origen?: "cierre_semana" | "backfill_historico" | "aprobacion_gasto_semana_cerrada";
  },
  semana: { id: string; fechaInicio: Date }
): Promise<ResultadoAsegurarCapas> {
  // Única función que crea estimaciones (cierre, materialización y gasto).
  await exigirEstimacionesPermitidas(tx, ctx.proyectoId);

  const existente = await tx.estimacionCliente.findUnique({
    where: { proyectoId_semanaId: { proyectoId: ctx.proyectoId, semanaId: ctx.semanaId } },
    include: { detalle: true, capas: true },
  });

  const algunaCapaEmitida = existente?.capas.some((c) => c.estatus === "EMITIDA") ?? false;
  if (algunaCapaEmitida) {
    return { tipo: "CONGELADO" };
  }

  const { esquemaContractual, porcentajesDefault } = await obtenerContextoProyecto(tx, ctx.proyectoId);
  const { filas } = await construirDetalleValorizado(tx, ctx.proyectoId, semana, esquemaContractual, porcentajesDefault);

  // Sin avance físico Y sin estimación previa normalmente significa "no hay
  // nada que estimar esta semana" — pero una obra puede tener una semana sin
  // avance de trabajos y aun así un gasto cobrable real (material comprado,
  // obra pausada, etc.) que sí hay que poder cobrarle al cliente. Si existe
  // al menos un gasto cobrable ya aprobado de ESTA semana, sí vale la pena
  // crear la estimación (con detalle físico vacío) para que ese gasto tenga
  // dónde reclamarse y la capa se pueda emitir solo con el material
  // (decisión de sesión, septiembre 2026 — semanas sin avance con gasto).
  // Lo mismo si una capa estima algo esta semana sin avance físico (captura
  // privada independiente, noviembre 2026): el detalle físico queda vacío y
  // la capa valoriza su propia cantidad.
  if (filas.length === 0 && !existente) {
    if (
      !(await hayGastoCobrableAprobadoEnSemana(tx, ctx.proyectoId, ctx.semanaId)) &&
      !(await hayEstimadoCapaEnSemana(tx, ctx.proyectoId, ctx.semanaId))
    ) {
      return { tipo: "SIN_AVANCE" };
    }
  }

  const datosDetalleFisico = filas.map((f) => ({
    conceptoId: f.conceptoId,
    partidaNombre: f.partidaNombre,
    descripcionConcepto: f.descripcionConcepto,
    unidad: f.unidad,
    cantidadContratada: f.cantidadContratada,
    cantidadAnterior: f.cantidadAnterior,
    cantidadEstaSemana: f.cantidadEstaSemana,
    cantidadAcumulada: f.cantidadAcumulada,
    cantidadPorEjercer: f.cantidadPorEjercer,
    avancePorcentaje: f.avancePorcentaje,
  }));

  let estimacionClienteId: string;
  let tipo: "CREADA" | "RECONCILIADA" | "SIN_CAMBIOS";

  if (existente) {
    estimacionClienteId = existente.id;
    const sinCambios =
      existente.detalle.length === datosDetalleFisico.length &&
      existente.detalle
        .slice()
        .sort((a, b) => a.conceptoId.localeCompare(b.conceptoId))
        .every((d, i) => {
          const nuevo = [...datosDetalleFisico].sort((a, b) => a.conceptoId.localeCompare(b.conceptoId))[i];
          return d.conceptoId === nuevo.conceptoId && Number(d.cantidadEstaSemana) === nuevo.cantidadEstaSemana;
        });

    if (!sinCambios) {
      const valorAnterior = { conceptos: existente.detalle.length };
      await tx.estimacionClienteConcepto.deleteMany({ where: { estimacionClienteId: existente.id } });
      if (datosDetalleFisico.length > 0) {
        await tx.estimacionClienteConcepto.createMany({
          data: datosDetalleFisico.map((d) => ({ ...d, estimacionClienteId: existente.id })),
        });
      }
      await registrarAuditoriaTx(tx, {
        empresaId: ctx.empresaId,
        usuarioId: ctx.usuarioId,
        entidad: "EstimacionCliente",
        entidadId: existente.id,
        accion: "EDITAR",
        valorAnterior,
        valorNuevo: { conceptos: datosDetalleFisico.length },
      });
      tipo = "RECONCILIADA";
    } else {
      tipo = "SIN_CAMBIOS";
    }
  } else {
    const creada = await tx.estimacionCliente.create({
      data: {
        empresaId: ctx.empresaId,
        proyectoId: ctx.proyectoId,
        semanaId: ctx.semanaId,
        generadoPorId: ctx.usuarioId,
        esquemaContractualUsado: esquemaContractual,
        detalle: { create: datosDetalleFisico },
      },
    });
    estimacionClienteId = creada.id;
    tipo = "CREADA";
    await registrarAuditoriaTx(tx, {
      empresaId: ctx.empresaId,
      usuarioId: ctx.usuarioId,
      entidad: "EstimacionCliente",
      entidadId: creada.id,
      accion: "CREAR",
      valorNuevo: { conceptos: datosDetalleFisico.length, origen: ctx.origen ?? "cierre_semana" },
    });
  }

  const capasExistentes = existente?.capas ?? [];
  for (const capa of ["OPERATIVO", "PRIVADO"] as const) {
    if (!capasExistentes.some((c) => c.capa === capa)) {
      const creada = await tx.estimacionClienteCapa.create({
        data: { estimacionClienteId, capa, generadoPorId: ctx.usuarioId },
      });
      await registrarAuditoriaTx(tx, {
        empresaId: ctx.empresaId,
        usuarioId: ctx.usuarioId,
        entidad: "EstimacionClienteCapa",
        entidadId: creada.id,
        accion: "CREAR",
        valorNuevo: { capa, estatus: "BORRADOR" },
      });
    }
  }

  await reclamarGastosCobrablesPendientes(tx, ctx.proyectoId, semana);

  return { tipo };
}

// ---------------------------------------------------------------------------
// Materialización histórica — para una semana que ya estaba CERRADA antes de
// que este módulo existiera y por lo tanto no tiene EstimacionCliente.
// Reutiliza asegurarFisicoYCapas — la única diferencia es CUÁNDO se llama y
// que la bitácora queda marcada como backfill.
// ---------------------------------------------------------------------------

export async function materializarEstimacionHistorica(
  usuario: UsuarioSesion,
  proyectoId: string,
  semanaId: string
): Promise<{ id: string; yaExistia: boolean }> {
  if (!puedeMaterializarEstimacionHistorica(usuario)) throw new SinPermisoError();
  const empresaId = requerirEmpresa(usuario);
  await obtenerProyecto(usuario, proyectoId);

  const cierre = await db.cierreSemanaProyecto.findUnique({
    where: { proyectoId_semanaId: { proyectoId, semanaId } },
  });
  if (!cierre || cierre.estatus !== "CERRADA") {
    throw new ValidacionError(
      "Esta semana no está cerrada — solo se puede materializar una estimación histórica sobre una semana ya cerrada."
    );
  }
  // Semana migrada desde Excel: su estimación ya se emitió fuera de ARQENTO;
  // materializarla crearía un borrador por todo el histórico y consumiría folio.
  if (cierre.historicoImportado) {
    throw new ValidacionError(
      "Esta semana es histórica (migrada desde Excel); su estimación se emitió fuera de ARQENTO."
    );
  }

  const existente = await db.estimacionCliente.findUnique({
    where: { proyectoId_semanaId: { proyectoId, semanaId } },
  });
  if (existente) {
    return { id: existente.id, yaExistia: true };
  }

  const semana = await db.semana.findFirst({ where: { id: semanaId, empresaId } });
  if (!semana) throw new RegistroNoEncontradoError("La semana");

  return db.$transaction(async (tx) => {
    const resultado = await asegurarFisicoYCapas(
      tx,
      { empresaId, proyectoId, semanaId, usuarioId: usuario.id, origen: "backfill_historico" },
      semana
    );

    if (resultado.tipo !== "CREADA") {
      throw new ValidacionError("Esta semana no tiene avance aprobado — no hay nada que materializar.");
    }

    const creada = await tx.estimacionCliente.findUniqueOrThrow({
      where: { proyectoId_semanaId: { proyectoId, semanaId } },
    });
    return { id: creada.id, yaExistia: false };
  });
}

// ---------------------------------------------------------------------------
// IVA — configuración editable de una capa mientras sigue BORRADOR. Se
// persiste de inmediato al configurarse (decisión real del usuario, no un
// cálculo derivado) pero NUNCA recalcula ni escribe ningún monto — el total
// con ese IVA se ve reflejado la próxima vez que se lea la capa en vivo.
// ---------------------------------------------------------------------------

const DatosIvaSchema = z.object({
  aplicaIVA: z.boolean(),
  porcentajeIVA: z.number().nonnegative().nullable(),
});

export async function configurarIvaEstimacion(
  usuario: UsuarioSesion,
  estimacionClienteCapaId: string,
  datosCrudos: unknown
) {
  if (!puedeEmitirEstimacionCliente(usuario)) throw new SinPermisoError();
  const empresaId = requerirEmpresa(usuario);
  const datos = DatosIvaSchema.parse(datosCrudos);

  const capaRow = await db.estimacionClienteCapa.findFirst({
    where: { id: estimacionClienteCapaId, estimacionCliente: { empresaId } },
  });
  if (!capaRow) throw new RegistroNoEncontradoError("La estimación");
  if (capaRow.estatus === "EMITIDA") {
    throw new ValidacionError("Esta estimación ya fue emitida — el IVA no se puede modificar.");
  }

  const aplicaIVA = datos.aplicaIVA;
  const porcentajeIVA = aplicaIVA ? (datos.porcentajeIVA ?? 16) : null;

  const actualizada = await db.estimacionClienteCapa.update({
    where: { id: estimacionClienteCapaId },
    data: { aplicaIVA, porcentajeIVA },
  });

  await registrarAuditoria({
    empresaId,
    usuarioId: usuario.id,
    entidad: "EstimacionClienteCapa",
    entidadId: estimacionClienteCapaId,
    accion: "EDITAR",
    valorAnterior: { aplicaIVA: capaRow.aplicaIVA, porcentajeIVA: numOrNull(capaRow.porcentajeIVA) },
    valorNuevo: { aplicaIVA, porcentajeIVA },
  });

  return actualizada;
}

// ---------------------------------------------------------------------------
// Emitir — congela UNA capa para siempre. Es el único momento en el que se
// materializa el snapshot monetario (EstimacionClienteCapaConcepto +
// EstimacionClienteGasto) — nunca antes. No toca la otra capa en absoluto:
// ni su fila EstimacionClienteCapa, ni su detalle, ni sus gastos.
// ---------------------------------------------------------------------------

// Administración de la estimación General de una semana que todavía no se
// emite (diciembre 2026): el mismo cálculo que al emitir (valorizarCapaEnVivo),
// sin guardar nada. Base preliminar de la administración interna que se paga
// desde el cierre de la semana; al emitir se confirma con lo emitido. null si
// no hay borrador General.
export async function administracionPreliminarGeneralTx(
  tx: Prisma.TransactionClient,
  proyectoId: string,
  semanaId: string
): Promise<{ capaId: string; administracion: number } | null> {
  const capaRow = await tx.estimacionClienteCapa.findFirst({
    where: { capa: "OPERATIVO", estatus: "BORRADOR", estimacionCliente: { proyectoId, semanaId } },
    include: {
      estimacionCliente: { include: { detalle: true, semana: { select: { id: true, fechaInicio: true } } } },
    },
  });
  if (!capaRow) return null;
  const { esquemaContractual, porcentajesDefault } = await obtenerContextoProyecto(tx, proyectoId);
  const { totales } = await valorizarCapaEnVivo(tx, {
    capa: capaRow.capa,
    capaId: capaRow.id,
    proyectoId,
    semana: capaRow.estimacionCliente.semana,
    detalleFisico: capaRow.estimacionCliente.detalle.map(detalleFisicoDesdeConcepto),
    esquemaContractual,
    porcentajesDefault,
    aplicaIVA: capaRow.aplicaIVA,
    porcentajeIVA: numOrNull(capaRow.porcentajeIVA),
  });
  const administracion = Math.round((totales.montoAdministracionTrabajos + totales.montoAdministracionGastos) * 100) / 100;
  return { capaId: capaRow.id, administracion };
}

// Congela una capa en BORRADOR: valoriza en vivo, guarda el snapshot y la
// marca EMITIDA con su folio. null si la capa no tiene importe (no escribe
// nada). El llamador ya tomó los locks y validó el bloqueo de estimaciones.
type CapaParaEmitir = Prisma.EstimacionClienteCapaGetPayload<{
  include: { estimacionCliente: { include: { detalle: true; semana: { select: { id: true; fechaInicio: true } } } } };
}>;

async function emitirCapaTx(
  tx: Prisma.TransactionClient,
  ctx: { empresaId: string; usuarioId: string },
  capaRow: CapaParaEmitir
) {
  const { empresaId } = ctx;
  const proyectoId = capaRow.estimacionCliente.proyectoId;
  const { esquemaContractual, porcentajesDefault } = await obtenerContextoProyecto(tx, proyectoId);
  const detalleFisico = capaRow.estimacionCliente.detalle.map(detalleFisicoDesdeConcepto);
  const { filas, totales, gastos } = await valorizarCapaEnVivo(tx, {
    capa: capaRow.capa,
    capaId: capaRow.id,
    proyectoId,
    semana: capaRow.estimacionCliente.semana,
    detalleFisico,
    esquemaContractual,
    porcentajesDefault,
    aplicaIVA: capaRow.aplicaIVA,
    porcentajeIVA: numOrNull(capaRow.porcentajeIVA),
  });

  if (totales.total <= 0) return null;

  const campoContador = capaRow.capa === "OPERATIVO" ? "ultimoNumeroEstimacionOperativo" : "ultimoNumeroEstimacionPrivado";
  const proyecto = await tx.proyecto.update({
    where: { id: proyectoId },
    data: { [campoContador]: { increment: 1 } },
  });
  const numero = proyecto[campoContador];

  if (filas.length > 0) {
    await tx.estimacionClienteCapaConcepto.createMany({
      data: filas.map((f) => ({
        estimacionClienteCapaId: capaRow.id,
        conceptoId: f.conceptoId,
        precioUnitarioBase: f.precioUnitarioBase,
        porcentajeAplicado: f.porcentajeAplicado,
        precioUnitario: f.precioUnitario,
        importeContratado: f.importeContratado,
        importeEstaSemana: f.importeEstaSemana,
        importeAcumulado: f.importeAcumulado,
        importePorEjercer: f.importePorEjercer,
        partidaNombre: f.partidaNombre,
        descripcionConcepto: f.descripcionConcepto,
        unidad: f.unidad,
        cantidadContratada: f.cantidadContratada,
        cantidadAnterior: f.cantidadAnterior,
        cantidadEstaSemana: f.cantidadEstaSemana,
        cantidadAcumulada: f.cantidadAcumulada,
        cantidadPorEjercer: f.cantidadPorEjercer,
        avancePorcentaje: f.avancePorcentaje,
      })),
    });
  }

  for (const g of gastos) {
    const creado = await tx.estimacionClienteGasto.create({
      data: {
        estimacionClienteId: capaRow.estimacionCliente.id,
        estimacionClienteCapaId: capaRow.id,
        gastoObraId: g.gastoObraId,
        fecha: new Date(g.fecha),
        descripcion: g.descripcion,
        categoria: g.categoria,
        monto: g.monto,
      },
    });
    if (g.detalle.length > 0) {
      await tx.estimacionClienteGastoDetalle.createMany({
        data: g.detalle.map((d, i) => ({
          estimacionClienteGastoId: creado.id,
          descripcion: d.descripcion,
          unidad: d.unidad,
          cantidad: d.cantidad,
          precioUnitario: d.precioUnitario,
          orden: i,
        })),
      });
    }
  }

  const actualizada = await tx.estimacionClienteCapa.update({
    where: { id: capaRow.id },
    data: {
      estatus: "EMITIDA",
      numero,
      emitidoPorId: ctx.usuarioId,
      emitidoEn: new Date(),
      subtotal: totales.subtotal,
      montoAdministracionTrabajos: totales.montoAdministracionTrabajos,
      subtotalGastosCobrables: totales.subtotalGastosCobrables,
      porcentajeAdministracionGastos: totales.porcentajeAdministracionGastos,
      montoAdministracionGastos: totales.montoAdministracionGastos,
      montoIVA: totales.montoIVA,
      total: totales.total,
    },
  });

  await registrarAuditoriaTx(tx, {
    empresaId,
    usuarioId: ctx.usuarioId,
    entidad: "EstimacionClienteCapa",
    entidadId: actualizada.id,
    accion: "CAMBIAR_ESTATUS",
    valorAnterior: { estatus: "BORRADOR" },
    valorNuevo: { estatus: "EMITIDA", numero, total: totales.total },
  });

  return actualizada;
}

// Estatus de la estimación General de una semana (para avisar en Cliente
// Priv. que emitir la Privada también la emite). null si no existe.
// Las estimaciones van en orden de semana (diciembre 2026): el folio se
// asigna al emitir, así que una semana no se emite mientras una semana
// ANTERIOR de la misma capa siga en borrador con importe (si no, la posterior
// tomaría el folio menor, como pasó en ASADOR GUADALUPE). Un borrador sin
// importe no bloquea: nunca se puede emitir. Devuelve el número de la
// primera semana pendiente, o null.
async function semanaAnteriorSinEmitir(
  tx: Cliente,
  capa: CapaEstimacion,
  proyectoId: string,
  fechaInicio: Date
): Promise<number | null> {
  const anteriores = await tx.estimacionClienteCapa.findMany({
    where: { capa, estatus: "BORRADOR", estimacionCliente: { proyectoId, semana: { fechaInicio: { lt: fechaInicio } } } },
    include: { estimacionCliente: { include: { detalle: true, semana: { select: { id: true, fechaInicio: true, numero: true } } } } },
    orderBy: { estimacionCliente: { semana: { fechaInicio: "asc" } } },
  });
  if (anteriores.length === 0) return null;
  const { esquemaContractual, porcentajesDefault } = await obtenerContextoProyecto(tx, proyectoId);
  for (const c of anteriores) {
    const { totales } = await valorizarCapaEnVivo(tx, {
      capa: c.capa,
      capaId: c.id,
      proyectoId,
      semana: c.estimacionCliente.semana,
      detalleFisico: c.estimacionCliente.detalle.map(detalleFisicoDesdeConcepto),
      esquemaContractual,
      porcentajesDefault,
      aplicaIVA: c.aplicaIVA,
      porcentajeIVA: numOrNull(c.porcentajeIVA),
    });
    if (totales.total > 0) return c.estimacionCliente.semana.numero;
  }
  return null;
}

export async function estatusEstimacionGeneral(
  usuario: UsuarioSesion,
  proyectoId: string,
  semanaId: string
): Promise<"BORRADOR" | "EMITIDA" | "EN_ESPERA" | null> {
  const empresaId = requerirEmpresa(usuario);
  const capa = await db.estimacionClienteCapa.findFirst({
    where: { capa: "OPERATIVO", estimacionCliente: { empresaId, proyectoId, semanaId } },
    select: { estatus: true, estimacionCliente: { select: { semana: { select: { fechaInicio: true } } } } },
  });
  if (!capa) return null;
  // En borrador pero detrás de una General anterior sin emitir: no se emitiría
  // junto con la Privada (orden de semana).
  if (capa.estatus === "BORRADOR") {
    const pendiente = await db.$transaction((tx) =>
      semanaAnteriorSinEmitir(tx, "OPERATIVO", proyectoId, capa.estimacionCliente.semana.fechaInicio)
    );
    if (pendiente !== null) return "EN_ESPERA";
  }
  return capa.estatus;
}

export async function emitirEstimacion(
  usuario: UsuarioSesion,
  estimacionClienteCapaId: string,
  aplicarFondo: boolean
) {
  if (!puedeEmitirEstimacionCliente(usuario)) throw new SinPermisoError();
  const empresaId = requerirEmpresa(usuario);

  const referencia = await db.estimacionClienteCapa.findFirst({
    where: { id: estimacionClienteCapaId, estimacionCliente: { empresaId } },
    select: { estimacionCliente: { select: { proyectoId: true } } },
  });
  if (!referencia) throw new RegistroNoEncontradoError("La estimación");

  return db.$transaction(async (tx) => {
    // Mismo orden de bloqueo que aplicarFondoAEstimacion/registrarPagoEstimacion
    // (proyecto primero, luego la propia capa) — un doble clic (o dos
    // requests concurrentes) nunca puede pasar dos veces la validación
    // "todavía BORRADOR" ni aplicar fondo dos veces contra el mismo proyecto
    // simultáneamente.
    await tx.$queryRaw`SELECT id FROM proyectos WHERE id = ${referencia.estimacionCliente.proyectoId} FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM estimacion_cliente_capas WHERE id = ${estimacionClienteCapaId} FOR UPDATE`;

    const incluir = {
      estimacionCliente: { include: { detalle: true, semana: { select: { id: true, fechaInicio: true } } } },
    } as const;
    const capaRow = await tx.estimacionClienteCapa.findFirst({ where: { id: estimacionClienteCapaId }, include: incluir });
    if (!capaRow) throw new RegistroNoEncontradoError("La estimación");
    if (capaRow.estatus === "EMITIDA") throw new ValidacionError("Esta estimación ya fue emitida.");

    const proyectoId = capaRow.estimacionCliente.proyectoId;
    await exigirEstimacionesPermitidas(tx, proyectoId);
    const pendiente = await semanaAnteriorSinEmitir(tx, capaRow.capa, proyectoId, capaRow.estimacionCliente.semana.fechaInicio);
    if (pendiente !== null) {
      const nombre = capaRow.capa === "PRIVADO" ? "Privada" : "General";
      throw new ValidacionError(
        `Primero emite la estimación ${nombre} de la semana ${pendiente}: las estimaciones van en orden de semana para que su número siga ese orden.`
      );
    }
    const ctx = { empresaId, usuarioId: usuario.id };
    const actualizada = await emitirCapaTx(tx, ctx, capaRow);
    if (!actualizada) throw new ValidacionError("No se puede emitir una estimación sin importe.");

    // Fondo por cliente (diciembre 2026): si el cliente tiene fondo
    // compartido, la estimación se paga sola con su fondo, se marque o no la
    // casilla (hasta donde alcance; el resto queda por cobrar).
    const { alcanceFondoTx } = await import("./fondo-historico");
    const fondoDelCliente = (await alcanceFondoTx(tx, proyectoId)).cliente !== null;
    if (aplicarFondo || fondoDelCliente) {
      const { aplicarFondoAEstimacionTx } = await import("./financiero-cliente");
      await aplicarFondoAEstimacionTx(tx, { empresaId, proyectoId, usuarioId: usuario.id }, actualizada.id);
    }

    // Emitir la Privada emite también la General de la misma semana si sigue
    // en borrador (diciembre 2026), con su propio IVA y sin aplicar fondo (el
    // cobro real ya es de la Privada). Al revés no: emitir la General nunca
    // emite la Privada. Si la General no tiene importe, la Privada se emite
    // sola y se avisa.
    let general: { emitida: true; numero: number | null } | { emitida: false; motivo: string } | null = null;
    if (capaRow.capa === "PRIVADO") {
      const hermana = await tx.estimacionClienteCapa.findFirst({
        where: { estimacionClienteId: capaRow.estimacionClienteId, capa: "OPERATIVO" },
        select: { id: true, estatus: true },
      });
      // Mismo orden de semana para la General: si una General anterior sigue
      // sin emitir, esta no se emite sola; la Privada sí.
      const generalPendiente =
        hermana?.estatus === "BORRADOR"
          ? await semanaAnteriorSinEmitir(tx, "OPERATIVO", proyectoId, capaRow.estimacionCliente.semana.fechaInicio)
          : null;
      if (generalPendiente !== null) {
        general = {
          emitida: false,
          motivo: `La estimación General de esta semana no se emitió: primero hay que emitir la General de la semana ${generalPendiente}.`,
        };
      } else if (hermana?.estatus === "BORRADOR") {
        await tx.$queryRaw`SELECT id FROM estimacion_cliente_capas WHERE id = ${hermana.id} FOR UPDATE`;
        const capaGeneral = await tx.estimacionClienteCapa.findFirstOrThrow({ where: { id: hermana.id }, include: incluir });
        const emitidaGeneral = capaGeneral.estatus === "BORRADOR" ? await emitirCapaTx(tx, ctx, capaGeneral) : null;
        general = emitidaGeneral
          ? { emitida: true, numero: emitidaGeneral.numero }
          : { emitida: false, motivo: "La estimación General de esta semana no tiene importe; no se emitió." };
      } else if (!hermana) {
        general = { emitida: false, motivo: "Esta semana no tiene estimación General." };
      }
    }

    // Administración interna (diciembre 2026): emitir la estimación General
    // confirma su importe de administración; en la misma transacción se
    // generan los pagos de la semana en Reporte General.
    if (capaRow.capa === "OPERATIVO" || general?.emitida) {
      const { sincronizarAdministracionInternaSemanaTx } = await import("@/lib/server/reporte-general/administracion-interna");
      await sincronizarAdministracionInternaSemanaTx(tx, ctx, proyectoId, capaRow.estimacionCliente.semanaId);
    }

    return { ...actualizada, general };
  });
}

// ---------------------------------------------------------------------------
// «Por emitir» en Proyectos (diciembre 2026): semanas CERRADAS cuya
// estimación sigue en borrador con importe. Mismo criterio que
// semanaAnteriorSinEmitir: un borrador sin importe nunca se puede emitir, así
// que no se avisa. Una semana cerrada sin nada que estimar no tiene
// EstimacionCliente (asegurarFisicoYCapas devuelve SIN_AVANCE) y una semana
// histórica importada tampoco: ninguna de las dos aparece, ni una obra con
// estimaciones bloqueadas. Sin incluirPrivado
// solo se revisa la General.
// ---------------------------------------------------------------------------

export type SemanaPorEmitir = { numero: number; anio: number; capas: CapaEstimacion[] };

export async function semanasPorEmitirPorProyecto(
  empresaId: string,
  proyectoIds: string[],
  incluirPrivado: boolean
): Promise<Map<string, SemanaPorEmitir[]>> {
  const resultado = new Map<string, SemanaPorEmitir[]>();
  if (proyectoIds.length === 0) return resultado;
  const capas = await db.estimacionClienteCapa.findMany({
    where: {
      estatus: "BORRADOR",
      capa: incluirPrivado ? undefined : "OPERATIVO",
      estimacionCliente: { empresaId, proyectoId: { in: proyectoIds } },
    },
    include: { estimacionCliente: { include: { detalle: true, semana: { select: { id: true, fechaInicio: true, numero: true, anio: true } } } } },
    orderBy: [{ estimacionCliente: { semana: { fechaInicio: "asc" } } }, { capa: "asc" }],
  });
  if (capas.length === 0) return resultado;

  const cierres = await db.cierreSemanaProyecto.findMany({
    where: { empresaId, proyectoId: { in: proyectoIds }, estatus: "CERRADA", historicoImportado: false },
    select: { proyectoId: true, semanaId: true },
  });
  const cerradas = new Set(cierres.map((c) => `${c.proyectoId}|${c.semanaId}`));
  // null: obra con estimaciones bloqueadas (no se puede emitir, no se avisa).
  const contextos = new Map<string, Awaited<ReturnType<typeof obtenerContextoProyecto>> | null>();

  for (const c of capas) {
    const { proyectoId, semana } = c.estimacionCliente;
    if (!cerradas.has(`${proyectoId}|${semana.id}`)) continue;
    if (!contextos.has(proyectoId)) {
      const bloqueada = await motivoBloqueoEstimaciones(db, proyectoId);
      contextos.set(proyectoId, bloqueada ? null : await obtenerContextoProyecto(db, proyectoId));
    }
    const contexto = contextos.get(proyectoId);
    if (!contexto) continue;
    const { totales } = await valorizarCapaEnVivo(db, {
      capa: c.capa,
      capaId: c.id,
      proyectoId,
      semana,
      detalleFisico: c.estimacionCliente.detalle.map(detalleFisicoDesdeConcepto),
      esquemaContractual: contexto.esquemaContractual,
      porcentajesDefault: contexto.porcentajesDefault,
      aplicaIVA: c.aplicaIVA,
      porcentajeIVA: numOrNull(c.porcentajeIVA),
    });
    if (!(totales.total > 0)) continue;
    const lista = resultado.get(proyectoId) ?? [];
    const existente = lista.find((s) => s.numero === semana.numero && s.anio === semana.anio);
    if (existente) existente.capas.push(c.capa);
    else lista.push({ numero: semana.numero, anio: semana.anio, capas: [c.capa] });
    resultado.set(proyectoId, lista);
  }
  return resultado;
}

// ---------------------------------------------------------------------------
// Cancelar emisión (diciembre 2026): regresa a BORRADOR una estimación emitida
// por error, para completarla y volver a emitirla con el mismo folio.
// - Solo la última emitida de su tipo (General o Privada): su folio regresa
//   al contador, así que la siguiente emisión vuelve a tomarlo.
// - No se puede si tiene cobros o fondo aplicado vigentes, o si ya está en
//   Contabilidad: eso se corrige primero.
// - Se borra lo congelado al emitir (precios y gastos de la capa) y se
//   conserva completo en la bitácora, junto con el motivo. La semana sigue
//   cerrada; ya sin nada emitido se puede reabrir.
// - Al cancelar la Privada se puede cancelar también la General de la misma
//   semana (emitir la Privada la emite sola). Todo o nada.
// - Si se cancela una General, la administración interna de la semana vuelve
//   a su base preliminar (sincronizarAdministracionInternaSemanaTx).
// ---------------------------------------------------------------------------

const MotivoCancelarEmisionSchema = z
  .string({ error: "Escribe el motivo." })
  .trim()
  .min(3, "Escribe el motivo (al menos 3 letras).")
  .max(500, "El motivo es demasiado largo.");

async function cancelarEmisionCapaTx(
  tx: Cliente,
  ctx: { empresaId: string; usuarioId: string },
  capaId: string,
  motivo: string
) {
  await tx.$queryRaw`SELECT id FROM estimacion_cliente_capas WHERE id = ${capaId} FOR UPDATE`;
  const c = await tx.estimacionClienteCapa.findFirst({
    where: { id: capaId, estimacionCliente: { empresaId: ctx.empresaId } },
    include: {
      detalle: true,
      gastos: { include: { detalle: true } },
      movimientosFinancieros: { where: { estatus: "VIGENTE" }, select: { id: true } },
      estimacionCliente: { select: { proyectoId: true, semanaId: true } },
    },
  });
  if (!c) throw new RegistroNoEncontradoError("La estimación");
  const nombre = c.capa === "PRIVADO" ? "Privada" : "General";
  if (c.estatus !== "EMITIDA") throw new ValidacionError(`La estimación ${nombre} de esta semana no está emitida.`);
  if (c.movimientosFinancieros.length > 0) {
    throw new ValidacionError(`La estimación ${nombre} ${c.numero} tiene cobros o fondo aplicado. Cancélalos primero en Control contractual. No se cambió nada.`);
  }
  if (c.incluidoEnContabilidad) {
    throw new ValidacionError(`La estimación ${nombre} ${c.numero} ya está incluida en Contabilidad. Quítala de ahí primero. No se cambió nada.`);
  }
  const proyectoId = c.estimacionCliente.proyectoId;
  const campoContador = c.capa === "OPERATIVO" ? "ultimoNumeroEstimacionOperativo" : "ultimoNumeroEstimacionPrivado";
  const proyecto = await tx.proyecto.findUniqueOrThrow({
    where: { id: proyectoId },
    select: { ultimoNumeroEstimacionOperativo: true, ultimoNumeroEstimacionPrivado: true },
  });
  const ultimo = c.capa === "OPERATIVO" ? proyecto.ultimoNumeroEstimacionOperativo : proyecto.ultimoNumeroEstimacionPrivado;
  const posterior = await tx.estimacionClienteCapa.count({
    where: { capa: c.capa, estatus: "EMITIDA", numero: { gt: c.numero ?? 0 }, estimacionCliente: { proyectoId } },
  });
  if (c.numero === null || c.numero !== ultimo || posterior > 0) {
    throw new ValidacionError(`Solo se puede cancelar la última estimación ${nombre} emitida (la ${ultimo}). No se cambió nada.`);
  }

  const anterior = {
    estatus: c.estatus,
    numero: c.numero,
    emitidoEn: c.emitidoEn,
    emitidoPorId: c.emitidoPorId,
    subtotal: Number(c.subtotal),
    montoAdministracionTrabajos: Number(c.montoAdministracionTrabajos),
    subtotalGastosCobrables: Number(c.subtotalGastosCobrables),
    porcentajeAdministracionGastos: numOrNull(c.porcentajeAdministracionGastos),
    montoAdministracionGastos: Number(c.montoAdministracionGastos),
    montoIVA: Number(c.montoIVA),
    total: Number(c.total),
    // Datos del documento, congelados la primera vez que se descargó.
    fechaCorteDocumento: c.fechaCorteDocumento,
    montoContratoCongelado: numOrNull(c.montoContratoCongelado),
    brandingSnapshot: c.brandingSnapshot,
    detalleCongelado: c.detalle,
    gastosCongelados: c.gastos,
  };
  const gastoIds = c.gastos.map((g) => g.id);
  await tx.estimacionClienteGastoDetalle.deleteMany({ where: { estimacionClienteGastoId: { in: gastoIds } } });
  await tx.estimacionClienteGasto.deleteMany({ where: { id: { in: gastoIds } } });
  await tx.estimacionClienteCapaConcepto.deleteMany({ where: { estimacionClienteCapaId: capaId } });
  await tx.estimacionClienteCapa.update({
    where: { id: capaId },
    data: {
      estatus: "BORRADOR",
      numero: null,
      emitidoEn: null,
      emitidoPorId: null,
      subtotal: 0,
      montoAdministracionTrabajos: 0,
      subtotalGastosCobrables: 0,
      porcentajeAdministracionGastos: null,
      montoAdministracionGastos: 0,
      montoIVA: 0,
      total: 0,
      fechaCorteDocumento: null,
      montoContratoCongelado: null,
      brandingSnapshot: Prisma.DbNull,
    },
  });
  await tx.proyecto.update({ where: { id: proyectoId }, data: { [campoContador]: c.numero - 1 } });
  await registrarAuditoriaTx(tx, {
    empresaId: ctx.empresaId,
    usuarioId: ctx.usuarioId,
    entidad: "EstimacionClienteCapa",
    entidadId: capaId,
    accion: "CAMBIAR_ESTATUS",
    valorAnterior: anterior,
    valorNuevo: { estatus: "BORRADOR", numero: null, motivo: `Emisión cancelada: ${motivo}`, [campoContador]: c.numero - 1 },
  });
  return { capa: c.capa, numero: c.numero, proyectoId, semanaId: c.estimacionCliente.semanaId };
}

export async function cancelarEmisionEstimacion(
  usuario: UsuarioSesion,
  estimacionClienteCapaId: string,
  datos: { motivo: unknown; incluirGeneral?: boolean }
) {
  if (!puedeEmitirEstimacionCliente(usuario)) throw new SinPermisoError();
  const empresaId = requerirEmpresa(usuario);
  const leido = MotivoCancelarEmisionSchema.safeParse(datos.motivo);
  if (!leido.success) throw new ValidacionError(leido.error.issues[0]?.message ?? "Escribe el motivo.");
  const motivo = leido.data;

  const referencia = await db.estimacionClienteCapa.findFirst({
    where: { id: estimacionClienteCapaId, estimacionCliente: { empresaId } },
    select: { capa: true, estimacionClienteId: true, estimacionCliente: { select: { proyectoId: true } } },
  });
  if (!referencia) throw new RegistroNoEncontradoError("La estimación");

  return db.$transaction(async (tx) => {
    // Mismo orden de bloqueo que emitir: proyecto primero, luego la capa.
    await tx.$queryRaw`SELECT id FROM proyectos WHERE id = ${referencia.estimacionCliente.proyectoId} FOR UPDATE`;
    const ctx = { empresaId, usuarioId: usuario.id };
    const canceladas = [await cancelarEmisionCapaTx(tx, ctx, estimacionClienteCapaId, motivo)];
    if (referencia.capa === "PRIVADO" && datos.incluirGeneral) {
      const general = await tx.estimacionClienteCapa.findFirst({
        where: { estimacionClienteId: referencia.estimacionClienteId, capa: "OPERATIVO", estatus: "EMITIDA" },
        select: { id: true },
      });
      if (general) canceladas.push(await cancelarEmisionCapaTx(tx, ctx, general.id, motivo));
    }
    if (canceladas.some((c) => c.capa === "OPERATIVO")) {
      const { sincronizarAdministracionInternaSemanaTx } = await import("@/lib/server/reporte-general/administracion-interna");
      await sincronizarAdministracionInternaSemanaTx(tx, ctx, canceladas[0].proyectoId, canceladas[0].semanaId);
    }
    return canceladas.map(({ capa, numero }) => ({ capa, numero }));
  });
}

// Para la ventana de Cancelar emisión: si la estimación se puede cancelar y,
// en la Privada, si la General de la semana está emitida (y es cancelable).
export async function puedeCancelarseEmision(
  usuario: UsuarioSesion,
  estimacionClienteCapaId: string
): Promise<{ cancelable: boolean; motivo: string | null; general: { numero: number; cancelable: boolean } | null }> {
  if (!puedeEmitirEstimacionCliente(usuario)) return { cancelable: false, motivo: null, general: null };
  const empresaId = requerirEmpresa(usuario);
  const revisar = async (capaId: string): Promise<string | null> => {
    const c = await db.estimacionClienteCapa.findFirst({
      where: { id: capaId, estimacionCliente: { empresaId } },
      include: {
        movimientosFinancieros: { where: { estatus: "VIGENTE" }, select: { id: true } },
        estimacionCliente: { select: { proyecto: { select: { ultimoNumeroEstimacionOperativo: true, ultimoNumeroEstimacionPrivado: true } } } },
      },
    });
    if (!c || c.estatus !== "EMITIDA") return "No está emitida.";
    if (c.movimientosFinancieros.length > 0) return "Tiene cobros o fondo aplicado: cancélalos primero.";
    if (c.incluidoEnContabilidad) return "Está incluida en Contabilidad: quítala de ahí primero.";
    const p = c.estimacionCliente.proyecto;
    const ultimo = c.capa === "OPERATIVO" ? p.ultimoNumeroEstimacionOperativo : p.ultimoNumeroEstimacionPrivado;
    if (c.numero !== ultimo) return `Solo se puede cancelar la última emitida (la ${ultimo}).`;
    return null;
  };
  const motivo = await revisar(estimacionClienteCapaId);
  const capa = await db.estimacionClienteCapa.findFirst({
    where: { id: estimacionClienteCapaId, estimacionCliente: { empresaId } },
    select: { capa: true, estimacionClienteId: true },
  });
  let general: { numero: number; cancelable: boolean } | null = null;
  if (capa?.capa === "PRIVADO") {
    const g = await db.estimacionClienteCapa.findFirst({
      where: { estimacionClienteId: capa.estimacionClienteId, capa: "OPERATIVO", estatus: "EMITIDA" },
      select: { id: true, numero: true },
    });
    if (g?.numero != null) general = { numero: g.numero, cancelable: (await revisar(g.id)) === null };
  }
  return { cancelable: motivo === null, motivo, general };
}
