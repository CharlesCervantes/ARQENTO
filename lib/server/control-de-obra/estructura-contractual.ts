import "server-only";
import * as z from "zod";
import { db } from "@/lib/server/db";
import { Prisma } from "@/lib/generated/prisma/client";
import { registrarAuditoria, registrarAuditoriaTx } from "@/lib/server/auditoria";
import {
  puedeAdministrarProyectos,
  puedeAsignarConceptos,
  puedeGestionarContratistas,
  puedeEliminarEstructuraContractual,
  puedeVerContratoGeneralPrivado,
  puedeProponerContrato,
} from "@/lib/server/permisos";
import type { UsuarioSesion } from "@/lib/server/session";
import type { ConceptoEstatus, EsquemaContractual } from "@/lib/generated/prisma/enums";
import { SinPermisoError, ValidacionError, obtenerProyecto } from "./proyectos";
import { CLAVES_ICONOS_PARTIDA, CLAVES_COLORES_PARTIDA } from "@/lib/control-de-obra/iconos-partida";
import { ordenDePartida } from "@/lib/control-de-obra/partida-aditivas";
import { esPartidaMateriales } from "@/lib/control-de-obra/partida-materiales";
import { filtroObrasVisibles } from "./obras-visibles";

export class RegistroNoEncontradoError extends Error {
  constructor(entidad: string) {
    super(`${entidad} no existe o no pertenece a tu empresa.`);
    this.name = "RegistroNoEncontradoError";
  }
}

function requerirAdmin(usuario: UsuarioSesion) {
  if (!puedeAdministrarProyectos(usuario)) throw new SinPermisoError();
  if (!usuario.empresa) throw new SinPermisoError();
  return usuario.empresa.id;
}

// Editar un concepto: Admin/Director cualquiera; el Supervisor solo uno suyo
// que siga por aprobar, en una obra suya (diciembre 2026).
async function requerirEditorConcepto(usuario: UsuarioSesion, conceptoId: string): Promise<string> {
  if (puedeAdministrarProyectos(usuario)) return requerirAdmin(usuario);
  if (!puedeProponerContrato(usuario) || !usuario.empresa) throw new SinPermisoError();
  const propio = await db.concepto.findFirst({
    where: {
      id: conceptoId,
      aprobacion: "PENDIENTE",
      creadoPorId: usuario.id,
      partida: { proyecto: { AND: [{ empresaId: usuario.empresa.id }, filtroObrasVisibles(usuario)] } },
    },
    select: { id: true },
  });
  if (!propio) throw new SinPermisoError();
  return usuario.empresa.id;
}

// Campos privados que nunca deben salir en una bitácora a quien no tiene
// permiso privado (los registros guardan la fila completa).
const CAMPOS_PRIVADOS_CONCEPTO = [
  "descripcionPrivado", "unidadPrivado", "cantidadContratadaPrivado", "precioUnitarioContratistaPrivado",
  "precioUnitarioIndirectos", "precioUnitarioHerramienta", "porcentajeUtilidad", "porcentajeAdministracion", "soloPrivado",
];
function sinCamposPrivados(valor: unknown): unknown {
  if (!valor || typeof valor !== "object" || Array.isArray(valor)) return valor;
  const copia: Record<string, unknown> = { ...(valor as Record<string, unknown>) };
  for (const k of CAMPOS_PRIVADOS_CONCEPTO) delete copia[k];
  return copia;
}

// Compara un valor "anterior" (viene de una fila de Prisma — puede ser un
// Decimal) contra un valor "nuevo" (ya validado por Zod — string/number/null)
// para decidir si un campo realmente cambió. Sirve para no escribir en la
// bitácora cuando alguien le da "Guardar" sin haber tocado nada (la
// especificidad de la bitácora también significa no mostrar eventos que no
// pasaron — precisión de sesión, agosto 2026).
function valorIgual(anterior: unknown, nuevo: unknown): boolean {
  const a = anterior === undefined ? null : anterior;
  const n = nuevo === undefined ? null : nuevo;
  if (a === null || n === null) return a === n;
  if (typeof a === "object" && "toNumber" in (a as object)) {
    return (a as { toNumber: () => number }).toNumber() === Number(n);
  }
  return String(a) === String(n);
}

function huboCambios(anterior: Record<string, unknown>, datos: Record<string, unknown>): boolean {
  return Object.keys(datos).some((campo) => !valorIgual(anterior[campo], datos[campo]));
}

// ---------------------------------------------------------------------------
// Lectura
// ---------------------------------------------------------------------------

export async function obtenerEstructuraContractual(
  usuario: UsuarioSesion,
  proyectoId: string
) {
  // obtenerProyecto ya valida que el proyecto pertenezca a la empresa del
  // usuario (y, para un Supervisor, que tenga acceso a la obra) — a partir de
  // aquí proyectoId es de confianza.
  await obtenerProyecto(usuario, proyectoId);

  // La estructura completa trae los campos privados del concepto (P.U.,
  // cantidad y descripción privados, %, Indirectos/Herramienta). Se decide
  // ANTES de consultar: sin permiso privado se devuelve la misma proyección
  // operativa de Contrato General (partidasConConceptosOperativo), nunca la
  // fila completa (GET /api/control-de-obra/proyectos/[id]/estructura,
  // noviembre 2026).
  const privado = puedeVerContratoGeneralPrivado(usuario);
  const [partidas, contratos] = await Promise.all([
    privado ? partidasConConceptos(proyectoId) : partidasConConceptosOperativo(proyectoId),
    contratosConConceptos(proyectoId, { incluirSoloPrivado: privado }),
  ]);

  return { partidas, contratos };
}

// Solo lo que necesita la pestaña "Contrato General" (operativa, visible a
// los 4 roles): descripción, unidad, cantidad, P.U., materiales — nunca
// Indirectos/Herramienta/%/precio comercial. La protección de lo privado se
// aplica aquí, en el select de la consulta — no solo ocultando columnas en el
// componente (sección 49.6/49.9 de la documentación de negocio).
// Icono y color de cada partida, por nombre (Cliente y Cliente Priv.,
// diciembre 2026). Nada privado: solo la presentación de la partida.
export async function iconosDePartidas(usuario: UsuarioSesion, proyectoId: string) {
  await obtenerProyecto(usuario, proyectoId);
  const partidas = await db.partida.findMany({
    where: { proyectoId, estatus: "ACTIVA" },
    select: { nombre: true, icono: true, color: true },
  });
  return Object.fromEntries(partidas.map((p) => [p.nombre, { icono: p.icono, color: p.color }]));
}

export async function obtenerPartidasProyecto(
  usuario: UsuarioSesion,
  proyectoId: string
) {
  await obtenerProyecto(usuario, proyectoId);
  // Contrato General nunca muestra conceptos solo privados, ni a quien tiene
  // permiso privado: esos viven solo en Contrato General Priv.
  return partidasConConceptosOperativo(proyectoId);
}

// Lo que necesita la pestaña "Contrato General Priv.": la estructura completa
// (incluye los campos privados). Quién puede llamar a esto se valida en la
// página (puedeVerContratoGeneralPrivado), no aquí — igual que
// obtenerPartidasProyecto no valida por sí sola quién puede ver lo operativo,
// porque eso ya es público para las 4 roles.
export async function obtenerPartidasProyectoPrivado(
  usuario: UsuarioSesion,
  proyectoId: string
) {
  await obtenerProyecto(usuario, proyectoId);
  return partidasConConceptos(proyectoId);
}

// Exportado: lo reutiliza también lib/server/control-de-obra/avance.ts —
// Avance de obra es una pantalla operativa (visible a Supervisor incluido),
// nunca debe traer columnas privadas de Concepto (auditoría de rendimiento,
// agosto 2026: antes reusaba partidasConConceptos, que trae todo).
// Los conceptos solo privados quedan fuera salvo que el caller lo pida
// (Avance y Contratistas, para quien tiene permiso privado). Contrato General
// y la estructura sin permiso privado nunca los piden.
export function partidasConConceptosOperativo(
  proyectoId: string,
  { incluirSoloPrivado = false }: { incluirSoloPrivado?: boolean } = {}
) {
  return db.partida.findMany({
    // CANCELADA/CANCELADO nunca aparece en pantallas activas (Contrato
    // General, Avance, selector "asignar concepto" en Contratistas, todos
    // reutilizan esta consulta) — eliminar una Partida/Concepto debe verse
    // como eliminado aquí, aunque la fila se conserve en la base cuando tiene
    // historial (Eliminar Partidas/Conceptos, septiembre 2026).
    // Las partidas solo privadas siguen la misma regla que sus conceptos.
    where: { proyectoId, estatus: "ACTIVA", ...(incluirSoloPrivado ? {} : { soloPrivado: false }) },
    // `orden` casi siempre es 0 (nada en la UI lo captura hoy) — sin un
    // desempate estable, Postgres puede devolver los empates en distinto
    // orden entre una consulta y otra (más notorio justo después de un
    // UPDATE), lo que se veía como "el concepto se mueve de lugar solo".
    orderBy: [{ orden: "asc" }, { createdAt: "asc" }],
    select: {
      id: true,
      nombre: true,
      orden: true,
      soloPrivado: true,
      icono: true,
      color: true,
      // Aprobación de lo que agrega el Supervisor (diciembre 2026).
      aprobacion: true,
      creadoPorId: true,
      creadoPor: { select: { nombre: true } },
      conceptos: {
        where: { estatus: "ACTIVO", ...(incluirSoloPrivado ? {} : { soloPrivado: false }) },
        orderBy: [{ orden: "asc" }, { createdAt: "asc" }],
        select: {
          id: true,
          soloPrivado: true,
          aprobacion: true,
          creadoPorId: true,
          creadoPor: { select: { nombre: true } },
          // Contratista propuesto por el Supervisor mientras está por aprobar.
          contratoPropuesto: { select: { id: true, beneficiarioProyecto: { select: { beneficiario: { select: { nombre: true } } } } } },
          createdAt: true,
          descripcion: true,
          unidad: true,
          cantidadContratada: true,
          orden: true,
          estatus: true,
          precioUnitarioContratista: true,
          precioUnitarioMateriales: true,
          // % Administración NO es privado (a diferencia de % Utilidad en
          // Precio Alzado) — el cliente/Supervisor sí puede verlo en este
          // esquema (sección 49.9 de la documentación de negocio, confirmado
          // de nuevo en sesión al revisar Contrato General de MEZQUITAL).
          porcentajeAdministracion: true,
        },
      },
    },
  });
}

// Lo que necesita la pestaña "Contratistas": los contratos con sus conceptos
// asignados, más las partidas/conceptos (sin datos de asignación) para poder
// ofrecer el selector "asignar concepto existente".
export async function obtenerContratistasProyecto(
  usuario: UsuarioSesion,
  proyectoId: string
) {
  await obtenerProyecto(usuario, proyectoId);

  // Contratistas solo usa partidas/conceptos para el selector "asignar
  // concepto existente" (nombre/unidad/id) — nunca precio ni nada privado
  // (auditoría de rendimiento, agosto 2026: antes reusaba partidasConConceptos,
  // que trae toda la capa privada de Concepto).
  // El selector y las tablas incluyen conceptos solo privados únicamente
  // para quien tiene permiso privado (para poder asignarles contratista).
  const incluirSoloPrivado = puedeVerContratoGeneralPrivado(usuario);
  const [todas, contratos] = await Promise.all([
    partidasConConceptosOperativo(proyectoId, { incluirSoloPrivado }),
    contratosConConceptos(proyectoId, { incluirSoloPrivado }),
  ]);
  // Lo que sigue por aprobar (Supervisor) no se asigna a contratistas.
  const partidas = todas
    .filter((p) => p.aprobacion === "APROBADO")
    .map((p) => ({ ...p, conceptos: p.conceptos.filter((c) => c.aprobacion === "APROBADO") }));

  return { partidas, contratos };
}

// Exportado: lo reutiliza también lib/server/control-de-obra/avance.ts (misma
// consulta, evita duplicarla).
export function partidasConConceptos(proyectoId: string) {
  return db.partida.findMany({
    // Mismo filtro que partidasConConceptosOperativo — ver ese comentario.
    where: { proyectoId, estatus: "ACTIVA" },
    orderBy: [{ orden: "asc" }, { createdAt: "asc" }],
    include: {
      conceptos: {
        where: { estatus: "ACTIVO" },
        orderBy: [{ orden: "asc" }, { createdAt: "asc" }],
      },
    },
  });
}

// select explícito en vez de include profundo: Contratistas (única pantalla
// que consume esto) solo pinta estos campos — traer el resto (timestamps,
// notas, sueldo, etc.) es peso de red que nadie usa.
function contratosConConceptos(proyectoId: string, { incluirSoloPrivado }: { incluirSoloPrivado: boolean }) {
  return db.contratoContratista.findMany({
    // Un contrato solo privado no existe para quien no tiene permiso privado.
    where: { beneficiarioProyecto: { proyectoId }, ...(incluirSoloPrivado ? {} : { soloPrivado: false }) },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      numeroContrato: true,
      descripcion: true,
      soloPrivado: true,
      beneficiarioProyecto: {
        select: { id: true, beneficiario: { select: { nombre: true } } },
      },
      conceptos: {
        // Un concepto eliminado/cancelado (Eliminar Partidas/Conceptos,
        // septiembre 2026) no puede borrar la asignación ya congelada
        // (ContratoConcepto tiene su propio historial de avance/cortes), pero
        // sí debe dejar de contar en "Contrato vigente" del contratista y de
        // mostrarse en su tabla — mismo criterio que Contrato General, que ya
        // lo excluye.
        where: { concepto: { estatus: "ACTIVO", ...(incluirSoloPrivado ? {} : { soloPrivado: false }) } },
        select: {
          id: true,
          conceptoId: true,
          cantidad: true,
          precioUnitarioContratista: true,
          concepto: { select: { descripcion: true, unidad: true } },
        },
      },
    },
  });
}

export type ResolucionContratista = {
  contratistasAsignados: number;
  // Solo tiene valor cuando contratistasAsignados === 1 — con más de un
  // contratista no hay forma inequívoca de saber qué precio aplica, y no se
  // inventa un promedio (ver sección 49.8 de la documentación de negocio).
  precioUnitarioContratista: number | null;
  // Mismo criterio: el nombre solo cuando hay un único contratista.
  nombreContratista: string | null;
};

// Cuántos ContratoConcepto (contratistas) tiene cada Concepto del proyecto, y
// su precio unitario y nombre cuando es uno solo. Lo usan tanto Contratistas
// (avance atribuible) como Avance de obra (P.U./monto por concepto).
export async function resolverContratistaPorConcepto(
  proyectoId: string
): Promise<Map<string, ResolucionContratista>> {
  const asignaciones = await db.contratoConcepto.findMany({
    where: { concepto: { partida: { proyectoId } } },
    select: {
      conceptoId: true,
      precioUnitarioContratista: true,
      contratoContratista: { select: { beneficiarioProyecto: { select: { beneficiario: { select: { nombre: true } } } } } },
    },
  });

  const conteo = new Map<string, { count: number; precio: number | null; nombre: string | null }>();
  for (const a of asignaciones) {
    const actual = conteo.get(a.conceptoId) ?? { count: 0, precio: null, nombre: null };
    actual.count += 1;
    actual.precio = actual.count === 1 ? Number(a.precioUnitarioContratista) : null;
    actual.nombre = actual.count === 1 ? a.contratoContratista.beneficiarioProyecto.beneficiario.nombre : null;
    conteo.set(a.conceptoId, actual);
  }

  const resultado = new Map<string, ResolucionContratista>();
  for (const [conceptoId, v] of conteo) {
    resultado.set(conceptoId, {
      contratistasAsignados: v.count,
      precioUnitarioContratista: v.count === 1 ? v.precio : null,
      nombreContratista: v.count === 1 ? v.nombre : null,
    });
  }
  return resultado;
}

// "Contrato vigente" de un contratista con la estructura nueva = suma de
// ContratoConcepto (cantidad × precioUnitarioContratista) agrupada por
// beneficiarioProyectoId — misma fórmula que ya usaba contratistas-view.tsx
// y obtenerResumenFinancieroContratistas (recibos.ts). Se extrae aquí para
// que Reporte General la reutilice en vez de recalcularla con otra fuente
// (BeneficiarioProyecto.montoContrato, el campo legacy — ver reporte-general/
// queries.ts). Recibe ya el resultado de la consulta (cada llamador decide
// si escopa por proyecto o por empresa) para no imponer una sola forma de
// consultar la base de datos.
export function sumarContratoVigentePorBeneficiario(
  contratos: {
    beneficiarioProyectoId: string;
    conceptos: { cantidad: unknown; precioUnitarioContratista: unknown }[];
  }[]
): Map<string, number> {
  const mapa = new Map<string, number>();
  for (const c of contratos) {
    const suma = c.conceptos.reduce(
      (t, cc) => t + Number(cc.cantidad) * Number(cc.precioUnitarioContratista),
      0
    );
    mapa.set(c.beneficiarioProyectoId, (mapa.get(c.beneficiarioProyectoId) ?? 0) + suma);
  }
  return mapa;
}

// `contratista.descripcion` es la especialidad general del catálogo — el
// formulario "Nuevo contrato" la usa para precargar la Descripción de ESE
// contrato al elegir un contratista existente (editable ahí sin tocar el
// catálogo, ver FormNuevoContrato).
export async function listarContratistasDisponibles(usuario: UsuarioSesion) {
  if (!usuario.empresa) throw new SinPermisoError();
  return db.beneficiario.findMany({
    where: { empresaId: usuario.empresa.id, tipo: "CONTRATISTA", activo: true },
    orderBy: { nombre: "asc" },
    include: { contratista: { select: { descripcion: true } } },
  });
}

// ---------------------------------------------------------------------------
// Partidas
// ---------------------------------------------------------------------------

// icono/color se validan contra el catálogo curado — nunca un string libre
// (evita que alguien mande cualquier valor directo a la API).
export const DatosPartidaSchema = z.object({
  nombre: z.string().trim().min(1, "El nombre de la partida es obligatorio."),
  orden: z.coerce.number().int().default(0),
  icono: z.enum(CLAVES_ICONOS_PARTIDA as [string, ...string[]]).optional().nullable(),
  color: z.enum(CLAVES_COLORES_PARTIDA as [string, ...string[]]).optional().nullable(),
});

// Una partida solo privada exige permiso privado (diciembre 2026). La marca
// va aparte de DatosPartidaSchema a propósito: ese esquema también lo usa la
// propuesta del Supervisor, que nunca puede marcar nada como privado.
export async function crearPartida(
  usuario: UsuarioSesion,
  proyectoId: string,
  datosCrudos: unknown,
  { soloPrivado = false }: { soloPrivado?: boolean } = {}
) {
  const empresaId = requerirAdmin(usuario);
  if (soloPrivado && !puedeVerContratoGeneralPrivado(usuario)) throw new SinPermisoError();
  await obtenerProyecto(usuario, proyectoId);
  const datos = DatosPartidaSchema.parse(datosCrudos);
  // ADITIVAS siempre al final (lib/control-de-obra/partida-aditivas.ts).
  const orden = ordenDePartida(datos.nombre, datos.orden);

  const partida = await db.partida.create({ data: { ...datos, orden, proyectoId, soloPrivado } });

  await registrarAuditoria({
    empresaId,
    usuarioId: usuario.id,
    entidad: "Partida",
    entidadId: partida.id,
    accion: "CREAR",
    valorNuevo: partida,
  });

  return partida;
}

export async function editarPartida(
  usuario: UsuarioSesion,
  id: string,
  datosCrudos: unknown
) {
  const empresaId = requerirAdmin(usuario);
  const datos = DatosPartidaSchema.parse(datosCrudos);

  const anterior = await db.partida.findFirst({
    where: { id, proyecto: { empresaId } },
  });
  if (!anterior) throw new RegistroNoEncontradoError("La partida");

  const partida = await db.partida.update({
    where: { id },
    data: { ...datos, orden: ordenDePartida(datos.nombre, datos.orden) },
  });

  await registrarAuditoria({
    empresaId,
    usuarioId: usuario.id,
    entidad: "Partida",
    entidadId: partida.id,
    accion: "EDITAR",
    valorAnterior: anterior,
    valorNuevo: partida,
  });

  return partida;
}

// ---------------------------------------------------------------------------
// Conceptos
// ---------------------------------------------------------------------------

// Solo campos operativos/estructurales (Contrato General) — Indirectos,
// Herramienta, %Utilidad, %Administración, override y las copias *Privado
// son exclusivos de Contrato General Privado (DatosConceptoPrivadoSchema),
// nunca se capturan aquí ni al crear ni al editar (decisión de sesión,
// agosto 2026 — separación real por pestaña).
export const DatosConceptoSchema = z.object({
  descripcion: z.string().trim().min(1, "La descripción es obligatoria."),
  unidad: z.string().trim().min(1, "La unidad es obligatoria."),
  cantidadContratada: z.coerce
    .number()
    .positive("La cantidad debe ser mayor a cero."),
  orden: z.coerce.number().int().default(0),
  notas: z.string().trim().optional().nullable(),
  precioUnitarioContratista: z.coerce.number().nonnegative().optional().nullable(),
  precioUnitarioMateriales: z.coerce.number().nonnegative().optional().nullable(),
});

const DatosConceptoEstructuralSchema = z.object({
  descripcion: z.string().trim().min(1, "La descripción es obligatoria."),
  unidad: z.string().trim().min(1, "La unidad es obligatoria."),
  cantidadContratada: z.coerce
    .number()
    .positive("La cantidad debe ser mayor a cero."),
  notas: z.string().trim().optional().nullable(),
  precioUnitarioContratista: z.coerce.number().nonnegative().optional().nullable(),
  precioUnitarioMateriales: z.coerce.number().nonnegative().optional().nullable(),
});

// Materiales presupuestado solo aplica a Precio Alzado — se fuerza a null aun
// si alguien lo manda al crear (decisión de sesión, sección 49.9). Solo se
// usa al CREAR: al crear no hay nada que destruir, así que forzar null aquí
// es seguro; editarConceptoEstructural NO llama a esta función porque si ya
// existiera un valor legado, forzarlo a null lo destruiría (precisión de
// sesión, agosto 2026).
export function normalizarCostosParaCreacion<T extends { precioUnitarioMateriales?: number | null }>(
  datos: T,
  esquema: EsquemaContractual | null
): T {
  if (esquema === "ADMINISTRACION") {
    return { ...datos, precioUnitarioMateriales: null };
  }
  return datos;
}

const PrivadoNuevoConceptoSchema = z.object({
  soloPrivado: z.boolean().default(false),
  precioUnitarioContratistaPrivado: z.coerce.number().nonnegative().optional().nullable(),
});

// Concepto solo privado (diciembre 2026): exige permiso privado, y en una
// partida solo privada todo concepto nace solo privado. Su P.U. de contratista
// (precioUnitarioContratista) se captura igual que cualquier concepto, para
// poder asignarle contratista; nunca lo ve quien no tiene permiso privado.
export async function crearConcepto(
  usuario: UsuarioSesion,
  partidaId: string,
  datosCrudos: unknown,
  privadoCrudo: unknown = {}
) {
  const empresaId = requerirAdmin(usuario);
  const conPrivado = puedeVerContratoGeneralPrivado(usuario);
  const partida = await db.partida.findFirst({
    // Sin permiso privado, una partida solo privada no existe para el usuario.
    where: { id: partidaId, proyecto: { empresaId }, ...(conPrivado ? {} : { soloPrivado: false }) },
    include: { proyecto: { select: { esquemaContractual: true } } },
  });
  if (!partida) throw new RegistroNoEncontradoError("La partida");

  const privado = PrivadoNuevoConceptoSchema.parse(privadoCrudo);
  const soloPrivado = privado.soloPrivado || partida.soloPrivado;
  if ((soloPrivado || privado.precioUnitarioContratistaPrivado != null) && !conPrivado) throw new SinPermisoError();
  if (soloPrivado && privado.precioUnitarioContratistaPrivado == null) {
    throw new ValidacionError("Un concepto solo privado necesita su P.U. privado.");
  }

  const datos = normalizarCostosParaCreacion(
    DatosConceptoSchema.parse(datosCrudos),
    partida.proyecto.esquemaContractual
  );
  const concepto = await db.concepto.create({
    data: {
      ...datos,
      partidaId,
      soloPrivado,
      precioUnitarioContratistaPrivado: privado.precioUnitarioContratistaPrivado ?? null,
    },
  });

  await registrarAuditoria({
    empresaId,
    usuarioId: usuario.id,
    entidad: "Concepto",
    entidadId: concepto.id,
    accion: "CREAR",
    valorNuevo: concepto,
  });

  return concepto;
}

// Edita SOLO lo operativo/estructural de un concepto — el modal abierto
// desde Contrato General usa esta función. Nunca toca ningún campo *Privado
// ni Indirectos/Herramienta/%/override: esos son exclusivos del modal
// abierto desde Contrato General Privado (editarConceptoPrivado). Antes
// existía una única "editarConcepto" que tocaba todo desde cualquiera de los
// dos modales — se separó porque abrir el modal desde Contrato General
// mostraba (y podía modificar) información de Contrato General Privado, lo
// cual está mal (decisión de sesión, agosto 2026: separación real por
// pestaña, también para editar, no solo para ver).
export async function editarConceptoEstructural(
  usuario: UsuarioSesion,
  id: string,
  datosCrudos: unknown
) {
  const empresaId = await requerirEditorConcepto(usuario, id);
  const anterior = await db.concepto.findFirst({
    where: { id, partida: { proyecto: { empresaId } } },
  });
  if (!anterior) throw new RegistroNoEncontradoError("El concepto");

  const datos = DatosConceptoEstructuralSchema.parse(datosCrudos);
  if (!huboCambios(anterior, datos)) return Object.assign(anterior, { avisoPrecio: null as string | null });

  return db.$transaction(async (tx) => {
    const concepto = await tx.concepto.update({ where: { id }, data: datos });

    await registrarAuditoriaTx(tx, {
      empresaId,
      usuarioId: usuario.id,
      entidad: "Concepto",
      entidadId: concepto.id,
      accion: "EDITAR",
      valorAnterior: anterior,
      valorNuevo: concepto,
    });

    // Aumentar lo contratado amplía también el contrato del contratista
    // asignado, por la misma diferencia (noviembre 2026; misma idea que el
    // excedente de avance aprobado). Solo aumenta; no toca P.U., cortes,
    // recibos ni estimaciones emitidas. La cantidad propia de Privado no se
    // toca: sin ella, Privado ya sigue a General.
    const aumento = new Prisma.Decimal(datos.cantidadContratada).minus(anterior.cantidadContratada).toDecimalPlaces(3);
    if (aumento.gt(0)) {
      const asignacion = await tx.contratoConcepto.findUnique({
        where: { conceptoId: id },
        select: { id: true, cantidad: true },
      });
      if (asignacion) {
        const cantidad = new Prisma.Decimal(asignacion.cantidad).plus(aumento).toDecimalPlaces(3);
        await tx.contratoConcepto.update({ where: { id: asignacion.id }, data: { cantidad } });
        await registrarAuditoriaTx(tx, {
          empresaId,
          usuarioId: usuario.id,
          entidad: "ContratoConcepto",
          entidadId: asignacion.id,
          accion: "EDITAR",
          valorAnterior: { cantidad: Number(asignacion.cantidad) },
          valorNuevo: { cantidad: cantidad.toNumber(), motivo: "Aumento de cantidad en Contrato General", conceptoId: id },
        });
      }
    }

    // Corregir el P.U. de contratista (diciembre 2026, caso MEZQUITAL PA):
    // el contrato del contratista y el avance de semanas abiertas toman el
    // P.U. nuevo. Antes la asignación conservaba el P.U. copiado al asignar y
    // Avance de obra seguía capturando con el anterior.
    const puNuevo = datos.precioUnitarioContratista == null ? null : new Prisma.Decimal(datos.precioUnitarioContratista).toDecimalPlaces(2);
    const puCambio =
      puNuevo !== null &&
      (anterior.precioUnitarioContratista === null || !new Prisma.Decimal(anterior.precioUnitarioContratista).equals(puNuevo));
    const avisoPrecio = puCambio
      ? await propagarPrecioContratista(tx, { empresaId, usuarioId: usuario.id, conceptoId: id, partidaId: anterior.partidaId, precio: puNuevo })
      : null;

    return Object.assign(concepto, { avisoPrecio });
  });
}

// Lleva un P.U. de contratista corregido a lo que todavía no está cerrado:
// - la asignación al contratista (ContratoConcepto), si el concepto no está
//   en ningún corte;
// - los avances de semanas abiertas capturados con monto: monto = cantidad ×
//   P.U. nuevo, conservando su aprobación.
// Semanas cerradas, históricas importadas y cortes generados o pagados no se
// tocan (son historia). Si el concepto ya está en un corte, no cambia nada
// más que el concepto y regresa un aviso para quien edita.
async function propagarPrecioContratista(
  tx: Prisma.TransactionClient,
  p: { empresaId: string; usuarioId: string; conceptoId: string; partidaId: string; precio: Prisma.Decimal }
): Promise<string | null> {
  const asignacion = await tx.contratoConcepto.findUnique({
    where: { conceptoId: p.conceptoId },
    select: { id: true, precioUnitarioContratista: true, _count: { select: { corteDetalles: true } } },
  });
  if (asignacion && asignacion._count.corteDetalles > 0) {
    return "Este concepto ya está en un corte del contratista: su contrato conserva el P.U. anterior y el avance ya capturado no se recalculó. Revísalo en Contratistas.";
  }

  if (asignacion && !new Prisma.Decimal(asignacion.precioUnitarioContratista).equals(p.precio)) {
    await tx.contratoConcepto.update({ where: { id: asignacion.id }, data: { precioUnitarioContratista: p.precio } });
    await registrarAuditoriaTx(tx, {
      empresaId: p.empresaId,
      usuarioId: p.usuarioId,
      entidad: "ContratoConcepto",
      entidadId: asignacion.id,
      accion: "EDITAR",
      valorAnterior: { precioUnitarioContratista: Number(asignacion.precioUnitarioContratista) },
      valorNuevo: { precioUnitarioContratista: p.precio.toNumber(), motivo: "P.U. de contratista corregido en el concepto", conceptoId: p.conceptoId },
    });
  }

  const { proyectoId } = await tx.partida.findUniqueOrThrow({ where: { id: p.partidaId }, select: { proyectoId: true } });
  const avances = await tx.avanceConcepto.findMany({
    where: {
      conceptoId: p.conceptoId,
      montoEjecutado: { not: null },
      cantidadEjecutada: { gt: 0 },
      semana: { cierresSemana: { none: { proyectoId, OR: [{ estatus: "CERRADA" }, { historicoImportado: true }] } } },
    },
    select: { id: true, cantidadEjecutada: true, montoEjecutado: true },
  });
  for (const a of avances) {
    const monto = new Prisma.Decimal(a.cantidadEjecutada).times(p.precio).toDecimalPlaces(2);
    if (a.montoEjecutado !== null && new Prisma.Decimal(a.montoEjecutado).equals(monto)) continue;
    await tx.avanceConcepto.update({ where: { id: a.id }, data: { montoEjecutado: monto } });
    await registrarAuditoriaTx(tx, {
      empresaId: p.empresaId,
      usuarioId: p.usuarioId,
      entidad: "AvanceConcepto",
      entidadId: a.id,
      accion: "EDITAR",
      valorAnterior: { cantidadEjecutada: Number(a.cantidadEjecutada), montoEjecutado: Number(a.montoEjecutado) },
      valorNuevo: { cantidadEjecutada: Number(a.cantidadEjecutada), montoEjecutado: monto.toNumber(), motivo: "P.U. de contratista corregido" },
    });
  }
  return null;
}

// Concepto completo (todos los campos, operativos y privados) + su
// bitácora — lo que necesita el modal de edición, en sus dos modos
// ("operativo", abierto desde Contrato General público, y "privado", abierto
// desde Contrato General Priv.). El gate de aquí (requerirAdmin) es el techo
// operativo — el mismo para los dos modos, y no cambia con Vista privada:
// el modal operativo debe seguir funcionando aunque Vista privada esté
// apagada. Lo que sí depende de Vista privada es el CONTENIDO: los campos
// *Privado/Indirectos/Herramienta/%utilidad/%administración (todo lo que
// protege puedeVerContratoGeneralPrivado) y la bitácora de ediciones
// privadas se podan aquí mismo si el usuario no tiene acceso privado en este
// momento — mismo patrón que soloOperativo() en estimacion-cliente.ts, para
// que ese payload nunca llegue al cliente en la pantalla pública (decisión
// de sesión, agosto 2026 — Vista Privada).
export async function obtenerConceptoDetalle(usuario: UsuarioSesion, conceptoId: string) {
  const empresaId = await requerirEditorConcepto(usuario, conceptoId);
  const concepto = await db.concepto.findFirst({
    where: { id: conceptoId, partida: { proyecto: { empresaId } } },
    include: { partida: { include: { proyecto: { select: { esquemaContractual: true } } } } },
  });
  if (!concepto) throw new RegistroNoEncontradoError("El concepto");

  // Bitácoras independientes: "Concepto" son los eventos de Contrato General
  // (creación, edición estructural, cambios de estatus) y "ConceptoPrivado"
  // son solo las ediciones hechas desde Contrato General Priv. — separadas a
  // propósito para que abrir el modal desde una pestaña nunca muestre eventos
  // de la otra (decisión de sesión, agosto 2026, misma regla que ya aplicaba
  // a qué se puede editar desde cada modo).
  const [bitacoraRegistrada, bitacoraPrivadaCompleta, propuesta] = await Promise.all([
    db.registroAuditoria.findMany({
      where: { entidad: "Concepto", entidadId: conceptoId },
      orderBy: { createdAt: "desc" },
      include: { usuario: { select: { nombre: true } } },
    }),
    db.registroAuditoria.findMany({
      where: { entidad: "ConceptoPrivado", entidadId: conceptoId },
      orderBy: { createdAt: "desc" },
      include: { usuario: { select: { nombre: true } } },
    }),
    // Concepto que nació de una propuesta del Supervisor (formato anterior).
    db.propuestaContrato.findFirst({
      where: { resultadoId: conceptoId, estatus: "APROBADA" },
      select: { id: true, createdAt: true, solicitadoPor: { select: { nombre: true } } },
    }),
  ]);

  // Diciembre 2026: al aprobar una propuesta, la bitácora registraba solo
  // «Creó el concepto» a nombre de quien aprobaba, y parecía que él lo había
  // creado. Se muestra quién lo propuso (con la fecha de la propuesta) y que
  // quien creó el registro aprobó esa propuesta. No se toca lo guardado.
  type Entrada = (typeof bitacoraRegistrada)[number];
  const bitacoraOperativo: Entrada[] = propuesta
    ? [
        ...bitacoraRegistrada.map((b) => (b.accion === "CREAR" ? ({ ...b, accion: "APROBAR_PROPUESTA" } as unknown as Entrada) : b)),
        {
          ...bitacoraRegistrada[bitacoraRegistrada.length - 1],
          id: `propuesta-${propuesta.id}`,
          accion: "PROPONER",
          usuarioId: null,
          usuario: { nombre: propuesta.solicitadoPor.nombre },
          createdAt: propuesta.createdAt,
          valorAnterior: null,
          valorNuevo: null,
        } as unknown as Entrada,
      ].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    : bitacoraRegistrada;

  const conAccesoPrivado = puedeVerContratoGeneralPrivado(usuario);

  return {
    concepto: conAccesoPrivado
      ? concepto
      : {
          ...concepto,
          descripcionPrivado: null,
          unidadPrivado: null,
          cantidadContratadaPrivado: null,
          precioUnitarioContratistaPrivado: null,
          precioUnitarioIndirectos: null,
          precioUnitarioHerramienta: null,
          porcentajeUtilidad: null,
          porcentajeAdministracion: null,
        },
    bitacoraOperativo: conAccesoPrivado
      ? bitacoraOperativo
      : bitacoraOperativo.map((b) => ({ ...b, valorAnterior: sinCamposPrivados(b.valorAnterior), valorNuevo: sinCamposPrivados(b.valorNuevo) }) as typeof b),
    bitacoraPrivado: conAccesoPrivado ? bitacoraPrivadaCompleta : [],
  };
}

// ---------------------------------------------------------------------------
// Conceptos — capa privada (Contrato General Priv.)
// ---------------------------------------------------------------------------

const DatosConceptoPrivadoSchema = z.object({
  // Copias estructurales propias de Contrato General Privado — nacen iguales
  // a las de Contrato General (null = usa la de Contrato General) y quedan
  // independientes en cuanto se editan aquí (decisión de sesión, agosto
  // 2026 — mismo patrón que precioUnitarioContratistaPrivado, extendido a lo
  // estructural a propósito).
  descripcionPrivado: z.string().trim().min(1).optional().nullable(),
  unidadPrivado: z.string().trim().min(1).optional().nullable(),
  cantidadContratadaPrivado: z.coerce.number().positive().optional().nullable(),
  precioUnitarioContratistaPrivado: z.coerce.number().nonnegative().optional().nullable(),
  precioUnitarioIndirectos: z.coerce.number().nonnegative().optional().nullable(),
  precioUnitarioHerramienta: z.coerce.number().nonnegative().optional().nullable(),
  porcentajeUtilidad: z.coerce.number().nonnegative().optional().nullable(),
  porcentajeAdministracion: z.coerce.number().nonnegative().optional().nullable(),
});

// Edita los campos privados de un concepto — descripción, unidad, cantidad y
// el P.U. de Contrato General (precioUnitarioContratista) NO se tocan aquí.
// El P.U. que se edita desde esta pantalla es precioUnitarioContratistaPrivado
// — una copia propia de Contrato General Privado, independiente desde que se
// edita por primera vez: nunca se sincroniza de vuelta hacia
// precioUnitarioContratista (decisión de sesión, agosto 2026 — editar aquí no
// debe afectar el Contrato General original). Tampoco toca
// ContratoConcepto.precioUnitarioContratista, que ya quedó congelado al
// asignar el contratista (ver asignarConcepto). Escribir precios privados es
// en sí misma una acción de la capa privada — requiere Vista privada activa
// además del rol (puedeVerContratoGeneralPrivado), no solo requerirAdmin
// (decisión de sesión, agosto 2026 — Vista Privada).
//
// Los campos de costo/porcentaje que NO aplican al esquema actual ni siquiera
// se incluyen en el `data` del update, así que un valor legado que ya
// existiera (de un cambio de esquema anterior a esta regla, por ejemplo) no
// se toca ni se destruye (precisión de sesión, agosto 2026).
export async function editarConceptoPrivado(
  usuario: UsuarioSesion,
  id: string,
  datosCrudos: unknown
) {
  if (!puedeVerContratoGeneralPrivado(usuario)) throw new SinPermisoError();
  const empresaId = requerirAdmin(usuario);
  const anterior = await db.concepto.findFirst({
    where: { id, partida: { proyecto: { empresaId } } },
    include: { partida: { include: { proyecto: { select: { esquemaContractual: true } } } } },
  });
  if (!anterior) throw new RegistroNoEncontradoError("El concepto");

  const datos = DatosConceptoPrivadoSchema.parse(datosCrudos);
  const esquema = anterior.partida.proyecto.esquemaContractual;

  // El P.U. y lo estructural privado aplican a los dos esquemas (sección D de
  // la propuesta) — se escriben siempre, no solo cuando se manda un valor,
  // para poder también borrarlos (volver a "igual que Contrato General")
  // desde este formulario.
  const data: {
    descripcionPrivado: string | null;
    unidadPrivado: string | null;
    cantidadContratadaPrivado: number | null;
    precioUnitarioContratistaPrivado: number | null;
    precioUnitarioIndirectos?: number | null;
    precioUnitarioHerramienta?: number | null;
    porcentajeUtilidad?: number | null;
    porcentajeAdministracion?: number | null;
  } = {
    descripcionPrivado: datos.descripcionPrivado ?? null,
    unidadPrivado: datos.unidadPrivado ?? null,
    cantidadContratadaPrivado: datos.cantidadContratadaPrivado ?? null,
    precioUnitarioContratistaPrivado: datos.precioUnitarioContratistaPrivado ?? null,
  };
  if (esquema === "PRECIO_ALZADO") {
    data.precioUnitarioIndirectos = datos.precioUnitarioIndirectos ?? null;
    data.precioUnitarioHerramienta = datos.precioUnitarioHerramienta ?? null;
    data.porcentajeUtilidad = datos.porcentajeUtilidad ?? null;
  } else if (esquema === "ADMINISTRACION") {
    data.porcentajeAdministracion = datos.porcentajeAdministracion ?? null;
  }

  if (!huboCambios(anterior, data)) return anterior;

  const concepto = await db.concepto.update({ where: { id }, data });

  // entidad "ConceptoPrivado" (no "Concepto") — así su bitácora nunca se
  // mezcla con la de Contrato General (ver obtenerConceptoDetalle).
  await registrarAuditoria({
    empresaId,
    usuarioId: usuario.id,
    entidad: "ConceptoPrivado",
    entidadId: concepto.id,
    accion: "EDITAR",
    valorAnterior: anterior,
    valorNuevo: concepto,
  });

  return concepto;
}

const PUPrivadoSchema = z.coerce.number().nonnegative("El P.U. no puede ser negativo.").nullable();

// Avance de obra Priv. (diciembre 2026): un clic sobre el P.U. privado cambia
// SOLO precioUnitarioContratistaPrivado — a diferencia de editarConceptoPrivado,
// que escribe todos los campos privados que recibe. null = vuelve a heredar el
// P.U. del contratista (Contrato General). Misma bitácora "ConceptoPrivado".
export async function editarPUPrivado(usuario: UsuarioSesion, id: string, valorCrudo: unknown) {
  if (!puedeVerContratoGeneralPrivado(usuario)) throw new SinPermisoError();
  const empresaId = requerirAdmin(usuario);
  const anterior = await db.concepto.findFirst({ where: { id, partida: { proyecto: { empresaId } } } });
  if (!anterior) throw new RegistroNoEncontradoError("El concepto");
  const valor = PUPrivadoSchema.parse(valorCrudo === "" || valorCrudo === undefined ? null : valorCrudo);
  // Un concepto solo privado sin P.U. de contratista no tiene de dónde
  // heredar: su P.U. privado es su único precio.
  if (valor === null && anterior.soloPrivado && !(Number(anterior.precioUnitarioContratista ?? 0) > 0)) {
    throw new ValidacionError("Este concepto no tiene P.U. de contratista: su P.U. privado no puede quedar vacío.");
  }
  const data = { precioUnitarioContratistaPrivado: valor };
  if (!huboCambios(anterior, data)) return anterior;
  const concepto = await db.concepto.update({ where: { id }, data });
  await registrarAuditoria({
    empresaId,
    usuarioId: usuario.id,
    entidad: "ConceptoPrivado",
    entidadId: concepto.id,
    accion: "EDITAR",
    valorAnterior: anterior,
    valorNuevo: concepto,
  });
  return concepto;
}

const ESTATUS_CONCEPTO_VALIDOS: ConceptoEstatus[] = ["ACTIVO", "CANCELADO"];

export async function cambiarEstatusConcepto(
  usuario: UsuarioSesion,
  id: string,
  nuevoEstatus: string
) {
  const empresaId = requerirAdmin(usuario);
  if (!ESTATUS_CONCEPTO_VALIDOS.includes(nuevoEstatus as ConceptoEstatus)) {
    throw new ValidacionError(`Estatus inválido: ${nuevoEstatus}`);
  }

  const anterior = await db.concepto.findFirst({
    where: { id, partida: { proyecto: { empresaId } } },
  });
  if (!anterior) throw new RegistroNoEncontradoError("El concepto");

  const concepto = await db.concepto.update({
    where: { id },
    data: { estatus: nuevoEstatus as ConceptoEstatus },
  });

  await registrarAuditoria({
    empresaId,
    usuarioId: usuario.id,
    entidad: "Concepto",
    entidadId: concepto.id,
    accion: "CAMBIAR_ESTATUS",
    valorAnterior: { estatus: anterior.estatus },
    valorNuevo: { estatus: concepto.estatus },
  });

  return concepto;
}

// ---------------------------------------------------------------------------
// Eliminar Partidas y Conceptos — Administrador/Director (septiembre 2026).
//
// Mismo patrón que evaluarEliminacionBeneficiario/eliminarBeneficiario en
// lib/server/catalogos.ts: se precalcula si el Concepto tiene historial real
// (nunca se depende solo de que la base de datos truene) y, según eso, se
// decide borrado físico o estado CANCELADO — nunca a medias.
//
// Relaciones que cuentan como "historial real" de un Concepto (todas FK sin
// onDelete explícito, protegidas por RESTRICT):
// - asignaciones (ContratoConcepto) — ya asignado a un contratista.
// - avances (AvanceConcepto) — avance físico ya reportado (aprobado o no).
// - corteDetalles (CorteSemanalConcepto) — ya en un corte de contratista.
// - estimacionCapaDetalles (EstimacionClienteCapaConcepto) — ya en una
//   Estimación Cliente EMITIDA (congelada para siempre).
// - requisiciones (Requisicion.conceptoContractualId) — ya referenciado en
//   una requisición de compra.
// Deliberadamente NO cuenta estimacionDetalles (EstimacionClienteConcepto):
// es un snapshot semanal que se borra y recrea en cada recálculo de
// borrador — existir ahí no es un evento de negocio irreversible.
// ---------------------------------------------------------------------------

async function evaluarEliminacionConcepto(conceptoId: string): Promise<boolean> {
  const [asignaciones, avances, cortes, estimacionesCapa, requisiciones, estimados] = await Promise.all([
    db.contratoConcepto.count({ where: { conceptoId } }),
    db.avanceConcepto.count({ where: { conceptoId } }),
    db.corteSemanalConcepto.count({ where: { conceptoId } }),
    db.estimacionClienteCapaConcepto.count({ where: { conceptoId } }),
    db.requisicion.count({ where: { conceptoContractualId: conceptoId } }),
    // Estimado por capa (aunque sea 0): también es historial de la semana.
    db.estimadoCapaConcepto.count({ where: { conceptoId } }),
  ]);
  return asignaciones + avances + cortes + estimacionesCapa + requisiciones + estimados === 0;
}

// Acumulado de un concepto (diciembre 2026, borrar desde Avance de obra
// Priv.): avance capturado (aprobado o por aprobar), estimado por capa,
// cortes de contratista o estimaciones emitidas. Con acumulado no se borra.
async function tieneAcumulado(conceptoId: string): Promise<boolean> {
  const [avances, estimados, cortes, emitidas] = await Promise.all([
    db.avanceConcepto.count({ where: { conceptoId, cantidadEjecutada: { gt: 0 } } }),
    db.estimadoCapaConcepto.count({ where: { conceptoId, cantidad: { gt: 0 } } }),
    db.corteSemanalConcepto.count({ where: { conceptoId } }),
    db.estimacionClienteCapaConcepto.count({ where: { conceptoId, cantidadEstaSemana: { gt: 0 } } }),
  ]);
  return avances + estimados + cortes + emitidas > 0;
}

// Decide y ejecuta, para UN Concepto ya cargado: borrado físico si no tiene
// historial, o CANCELADO (con motivo) si sí lo tiene. Reutilizado tanto por
// eliminarConcepto como por eliminarPartida (cascada).
async function resolverEliminacionConcepto(
  tx: Prisma.TransactionClient,
  empresaId: string,
  usuarioId: string,
  concepto: { id: string; [campo: string]: unknown },
  motivo: string
): Promise<"ELIMINADO" | "CANCELADO"> {
  // Avance capturado (por aprobar o aprobado) en una semana que no se ha
  // cerrado: si el concepto se cancelara, ese avance quedaría invisible y
  // bloquearía el cierre (caso MISSISSIPPI, diciembre 2026). Primero hay que
  // rechazarlo o quitarlo.
  const { partida } = await tx.concepto.findUniqueOrThrow({ where: { id: concepto.id }, select: { partida: { select: { proyectoId: true } } } });
  const enSemanaAbierta = await tx.avanceConcepto.findMany({
    where: {
      conceptoId: concepto.id,
      cantidadEjecutada: { gt: 0 },
      estatusAprobacion: { in: ["PENDIENTE", "APROBADO"] },
      corteDetalle: null,
      semana: { cierresSemana: { none: { proyectoId: partida.proyectoId, OR: [{ estatus: "CERRADA" }, { historicoImportado: true }] } } },
    },
    select: { semana: { select: { numero: true } } },
  });
  if (enSemanaAbierta.length > 0) {
    const semanas = [...new Set(enSemanaAbierta.map((a) => a.semana.numero))].join(", ");
    throw new ValidacionError(
      `No se puede borrar "${String(concepto.descripcion ?? "")}": tiene avance capturado en la semana ${semanas}, que sigue abierta. Recházalo o quita la cantidad y guarda, y luego bórralo.`
    );
  }

  const puedeEliminar = await evaluarEliminacionConcepto(concepto.id);

  if (puedeEliminar) {
    // Sin historial, sus filas en borradores de estimación (snapshot que se
    // recalcula) solo pueden ser ceros: se quitan para poder borrarlo.
    await tx.estimacionClienteConcepto.deleteMany({ where: { conceptoId: concepto.id } });
    await tx.concepto.delete({ where: { id: concepto.id } });
    await registrarAuditoriaTx(tx, {
      empresaId,
      usuarioId,
      entidad: "Concepto",
      entidadId: concepto.id,
      accion: "ELIMINAR",
      valorAnterior: { ...concepto, motivo },
    });
    return "ELIMINADO";
  }

  await tx.concepto.update({ where: { id: concepto.id }, data: { estatus: "CANCELADO" } });
  await registrarAuditoriaTx(tx, {
    empresaId,
    usuarioId,
    entidad: "Concepto",
    entidadId: concepto.id,
    accion: "CAMBIAR_ESTATUS",
    valorAnterior: { estatus: "ACTIVO" },
    valorNuevo: { estatus: "CANCELADO", motivo },
  });
  return "CANCELADO";
}

const MotivoSchema = z
  .string()
  .trim()
  .min(1, "El motivo es obligatorio.");

// `sinAcumulado` (Avance de obra Priv., diciembre 2026): con acumulado no se
// borra ni se cancela; se rechaza. Desde Contrato General sigue el criterio
// de siempre (con historial queda cancelado).
export async function eliminarConcepto(
  usuario: UsuarioSesion,
  id: string,
  motivoCrudo: unknown,
  { sinAcumulado = false }: { sinAcumulado?: boolean } = {}
): Promise<{ resultado: "ELIMINADO" | "CANCELADO" }> {
  if (!puedeEliminarEstructuraContractual(usuario)) throw new SinPermisoError();
  if (!usuario.empresa) throw new SinPermisoError();
  const empresaId = usuario.empresa.id;
  const motivo = MotivoSchema.parse(motivoCrudo);

  const concepto = await db.concepto.findFirst({
    where: { id, partida: { proyecto: { empresaId } } },
  });
  if (!concepto) throw new RegistroNoEncontradoError("El concepto");
  if (concepto.estatus === "CANCELADO") {
    throw new ValidacionError("Este concepto ya está cancelado.");
  }
  // Un concepto solo privado no existe para quien no tiene permiso privado.
  if (concepto.soloPrivado && !puedeVerContratoGeneralPrivado(usuario)) throw new SinPermisoError();
  if (sinAcumulado && (await tieneAcumulado(concepto.id))) {
    throw new ValidacionError(
      `No se puede borrar "${concepto.descripcion}": ya tiene avance acumulado (capturado, estimado, en un corte o en una estimación emitida).`
    );
  }

  try {
    return await db.$transaction((tx) =>
      resolverEliminacionConcepto(tx, empresaId, usuario.id, concepto, motivo).then((resultado) => ({
        resultado,
      }))
    );
  } catch (error) {
    // Red de seguridad ante una carrera real (alguien creó una fila RESTRICT
    // justo entre el check y el delete) — mismo criterio que eliminarBeneficiario.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
      throw new ValidacionError(`No se puede eliminar "${concepto.descripcion}" porque tiene historial.`);
    }
    throw error;
  }
}

export async function eliminarPartida(
  usuario: UsuarioSesion,
  id: string,
  motivoCrudo: unknown
): Promise<{ resultado: "ELIMINADO" | "CANCELADO"; conceptosAfectados: number }> {
  if (!puedeEliminarEstructuraContractual(usuario)) throw new SinPermisoError();
  if (!usuario.empresa) throw new SinPermisoError();
  const empresaId = usuario.empresa.id;
  const motivo = MotivoSchema.parse(motivoCrudo);

  const partida = await db.partida.findFirst({
    where: { id, proyecto: { empresaId } },
    include: { conceptos: { where: { estatus: "ACTIVO" } } },
  });
  if (!partida) throw new RegistroNoEncontradoError("La partida");
  if (partida.estatus === "CANCELADA") {
    throw new ValidacionError("Esta partida ya está cancelada.");
  }

  try {
    return await db.$transaction(async (tx) => {
      // Cascada: cada Concepto activo se resuelve con el mismo criterio
      // individual (borrado físico o CANCELADO) antes de decidir la Partida.
      for (const concepto of partida.conceptos) {
        await resolverEliminacionConcepto(tx, empresaId, usuario.id, concepto, motivo);
      }

      // Si ya no queda ningún Concepto bajo esta Partida (todos se borraron
      // físicamente), la Partida también se borra físicamente. Si queda al
      // menos uno (cancelado, con historial), el FK lo impide — la Partida
      // queda como CANCELADA.
      const restantes = await tx.concepto.count({ where: { partidaId: id } });

      if (restantes === 0) {
        await tx.partida.delete({ where: { id } });
        await registrarAuditoriaTx(tx, {
          empresaId,
          usuarioId: usuario.id,
          entidad: "Partida",
          entidadId: id,
          accion: "ELIMINAR",
          valorAnterior: { nombre: partida.nombre, motivo },
        });
        return { resultado: "ELIMINADO" as const, conceptosAfectados: partida.conceptos.length };
      }

      await tx.partida.update({ where: { id }, data: { estatus: "CANCELADA" } });
      await registrarAuditoriaTx(tx, {
        empresaId,
        usuarioId: usuario.id,
        entidad: "Partida",
        entidadId: id,
        accion: "CAMBIAR_ESTATUS",
        valorAnterior: { estatus: "ACTIVA" },
        valorNuevo: { estatus: "CANCELADA", motivo },
      });
      return { resultado: "CANCELADO" as const, conceptosAfectados: partida.conceptos.length };
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
      throw new ValidacionError(`No se puede eliminar "${partida.nombre}" porque tiene historial.`);
    }
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Contratos de contratista
// ---------------------------------------------------------------------------

const DatosContratoSchema = z
  .object({
    beneficiarioId: z.string().trim().optional().nullable(),
    nombreNuevoContratista: z.string().trim().optional().nullable(),
    numeroContrato: z.string().trim().optional().nullable(),
    descripcion: z.string().trim().optional().nullable(),
    fecha: z.coerce.date().optional().nullable(),
    soloPrivado: z.boolean().default(false),
  })
  .refine((datos) => Boolean(datos.beneficiarioId) !== Boolean(datos.nombreNuevoContratista), {
    message:
      "Elige un contratista existente o escribe el nombre de uno nuevo (no ambos, no ninguno).",
  });

// Resuelve la participación (BeneficiarioProyecto) del contratista en este
// proyecto — crea el Beneficiario y/o la participación si hace falta.
async function obtenerOCrearParticipacionContratista(
  empresaId: string,
  proyectoId: string,
  datos: {
    beneficiarioId?: string | null;
    nombreNuevoContratista?: string | null;
    // Solo se usa para SEMBRAR el catálogo (Contratista.descripcion) cuando
    // el contratista es nuevo — este primer contrato todavía no tiene una
    // especialidad capturada en Catálogos, así que su propia Descripción es
    // el mejor punto de partida. Un contratista ya existente nunca se
    // sobreescribe desde aquí (ver crearContratoContratista) — solo se edita
    // desde Catálogos.
    descripcionParaCatalogoSiEsNuevo?: string | null;
  }
) {
  let beneficiarioId = datos.beneficiarioId ?? undefined;

  if (!beneficiarioId && datos.nombreNuevoContratista) {
    const beneficiario = await db.beneficiario.create({
      data: {
        empresaId,
        tipo: "CONTRATISTA",
        nombre: datos.nombreNuevoContratista,
        contratista: {
          create: { descripcion: datos.descripcionParaCatalogoSiEsNuevo || null },
        },
      },
    });
    beneficiarioId = beneficiario.id;
  }

  if (!beneficiarioId) {
    throw new ValidacionError("Falta el contratista.");
  }

  const beneficiario = await db.beneficiario.findFirst({
    where: { id: beneficiarioId, empresaId, tipo: "CONTRATISTA" },
  });
  if (!beneficiario) throw new RegistroNoEncontradoError("El contratista");

  return db.beneficiarioProyecto.upsert({
    where: { beneficiarioId_proyectoId: { beneficiarioId, proyectoId } },
    update: {},
    create: { beneficiarioId, proyectoId },
  });
}

// Administración y, desde diciembre 2026, el Supervisor en sus obras
// (obtenerProyecto ya rechaza una obra que no tiene asignada).
function requerirGestorContratistas(usuario: UsuarioSesion): string {
  if (!puedeGestionarContratistas(usuario) || !usuario.empresa) throw new SinPermisoError();
  return usuario.empresa.id;
}

export async function crearContratoContratista(
  usuario: UsuarioSesion,
  proyectoId: string,
  datosCrudos: unknown
) {
  const empresaId = requerirGestorContratistas(usuario);
  await obtenerProyecto(usuario, proyectoId);
  const datos = DatosContratoSchema.parse(datosCrudos);
  // Solo Administrador y Director marcan un contrato como solo privado.
  if (datos.soloPrivado && !puedeVerContratoGeneralPrivado(usuario)) throw new SinPermisoError();

  const beneficiarioProyecto = await obtenerOCrearParticipacionContratista(empresaId, proyectoId, {
    ...datos,
    descripcionParaCatalogoSiEsNuevo: datos.descripcion,
  });

  const contrato = await db.contratoContratista.create({
    data: {
      beneficiarioProyectoId: beneficiarioProyecto.id,
      numeroContrato: datos.numeroContrato,
      descripcion: datos.descripcion,
      fecha: datos.fecha,
      soloPrivado: datos.soloPrivado,
    },
  });

  await registrarAuditoria({
    empresaId,
    usuarioId: usuario.id,
    entidad: "ContratoContratista",
    entidadId: contrato.id,
    accion: "CREAR",
    valorNuevo: contrato,
  });

  return contrato;
}

const DatosEditarContratoSchema = z.object({
  numeroContrato: z.string().trim().optional().nullable(),
  descripcion: z.string().trim().optional().nullable(),
  fecha: z.coerce.date().optional().nullable(),
});

export async function editarContratoContratista(
  usuario: UsuarioSesion,
  id: string,
  datosCrudos: unknown
) {
  const empresaId = requerirGestorContratistas(usuario);
  const anterior = await db.contratoContratista.findFirst({
    where: { id, beneficiarioProyecto: { proyecto: { AND: [{ empresaId }, filtroObrasVisibles(usuario)] } } },
  });
  if (!anterior) throw new RegistroNoEncontradoError("El contrato");

  const datos = DatosEditarContratoSchema.parse(datosCrudos);
  const contrato = await db.contratoContratista.update({
    where: { id },
    data: datos,
  });

  await registrarAuditoria({
    empresaId,
    usuarioId: usuario.id,
    entidad: "ContratoContratista",
    entidadId: contrato.id,
    accion: "EDITAR",
    valorAnterior: anterior,
    valorNuevo: contrato,
  });

  return contrato;
}

// Marca o quita «Solo privado» de un contrato (Administrador y Director).
// Para marcarlo, todos sus conceptos asignados deben ser solo privados.
export async function marcarContratoSoloPrivado(usuario: UsuarioSesion, id: string, soloPrivado: boolean) {
  const empresaId = requerirGestorContratistas(usuario);
  if (!puedeVerContratoGeneralPrivado(usuario)) throw new SinPermisoError();
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM contratos_contratista WHERE id = ${id} FOR UPDATE`;
    const anterior = await tx.contratoContratista.findFirst({
      where: { id, beneficiarioProyecto: { proyecto: { AND: [{ empresaId }, filtroObrasVisibles(usuario)] } } },
      select: { id: true, soloPrivado: true, conceptos: { where: { concepto: { soloPrivado: false } }, select: { concepto: { select: { descripcion: true } } } } },
    });
    if (!anterior) throw new RegistroNoEncontradoError("El contrato");
    if (anterior.soloPrivado === soloPrivado) return anterior;
    if (soloPrivado && anterior.conceptos.length > 0) {
      const n = anterior.conceptos.length;
      throw new ValidacionError(
        `No se puede marcar como solo privado: tiene ${n} concepto${n === 1 ? "" : "s"} del contrato general (${anterior.conceptos
          .slice(0, 2)
          .map((c) => `«${c.concepto.descripcion.replace(/\s+/g, " ").slice(0, 60)}»`)
          .join(", ")}${n > 2 ? "…" : ""}).`
      );
    }
    const contrato = await tx.contratoContratista.update({ where: { id }, data: { soloPrivado } });
    await registrarAuditoriaTx(tx, {
      empresaId,
      usuarioId: usuario.id,
      entidad: "ContratoContratista",
      entidadId: id,
      accion: "EDITAR",
      valorAnterior: { soloPrivado: anterior.soloPrivado },
      valorNuevo: { soloPrivado },
    });
    return contrato;
  });
}

// ---------------------------------------------------------------------------
// Asignación de conceptos a un contrato
// ---------------------------------------------------------------------------

const DatosAsignacionSchema = z.object({
  conceptoId: z.string().trim().min(1),
});

function requerirAsignador(usuario: UsuarioSesion): string {
  if (!puedeAsignarConceptos(usuario) || !usuario.empresa) throw new SinPermisoError();
  return usuario.empresa.id;
}

// Asigna un concepto ya existente del Contrato General a un contratista.
// Cantidad y P.U. se HEREDAN del concepto (nunca se vuelven a capturar a
// mano) y quedan congelados en el momento de asignar — si después cambia el
// presupuesto del Contrato General, no afecta lo ya formalizado. Un concepto
// solo puede pertenecer a un contratista a la vez, nunca se reparte
// (decisión de sesión, agosto 2026, sección 49.9) — por eso esta operación es
// crear, no editar: no hay nada que un usuario pueda modificar aquí después.
export async function asignarConcepto(
  usuario: UsuarioSesion,
  contratoContratistaId: string,
  datosCrudos: unknown
) {
  const empresaId = requerirAsignador(usuario);

  const contrato = await db.contratoContratista.findFirst({
    where: { id: contratoContratistaId, beneficiarioProyecto: { proyecto: { AND: [{ empresaId }, filtroObrasVisibles(usuario)] } } },
    include: { beneficiarioProyecto: true },
  });
  if (!contrato) throw new RegistroNoEncontradoError("El contrato");

  const datos = DatosAsignacionSchema.parse(datosCrudos);

  // El concepto debe pertenecer al MISMO proyecto que el contrato (no solo a
  // la misma empresa) — si no, se estaría asignando trabajo de una obra al
  // contrato de otra.
  const concepto = await db.concepto.findFirst({
    where: {
      id: datos.conceptoId,
      estatus: "ACTIVO",
      // Lo que sigue por aprobar no se asigna.
      aprobacion: "APROBADO",
      partida: { proyectoId: contrato.beneficiarioProyecto.proyectoId },
      // Sin permiso privado, un concepto solo privado no existe para el usuario.
      ...(puedeVerContratoGeneralPrivado(usuario) ? {} : { soloPrivado: false }),
    },
    include: { partida: { select: { nombre: true } } },
  });
  if (!concepto) throw new RegistroNoEncontradoError("El concepto");

  if (esPartidaMateriales(concepto.partida.nombre)) {
    throw new ValidacionError(
      `"${concepto.descripcion}" es de la partida ${concepto.partida.nombre} (materiales y gastos); no se asigna a contratistas.`
    );
  }

  // Un contrato solo privado solo lleva conceptos solo privados.
  if (contrato.soloPrivado && !concepto.soloPrivado) {
    throw new ValidacionError(`Este contrato es solo privado: "${concepto.descripcion}" es del contrato general y no se le puede asignar.`);
  }

  if (concepto.precioUnitarioContratista === null) {
    throw new ValidacionError(
      concepto.soloPrivado
        ? `"${concepto.descripcion}" es solo privado y todavía no tiene P.U. de contratista definido.`
        : `"${concepto.descripcion}" todavía no tiene P.U. de contratista definido en Contrato General.`
    );
  }

  const yaAsignado = await db.contratoConcepto.findUnique({
    where: { conceptoId: datos.conceptoId },
  });
  if (yaAsignado) {
    throw new ValidacionError(
      yaAsignado.contratoContratistaId === contratoContratistaId
        ? `"${concepto.descripcion}" ya está asignado a este contrato.`
        : `"${concepto.descripcion}" ya está asignado a otro contratista.`
    );
  }

  // Obra migrada (diciembre 2026): se asigna la cantidad completa, aunque el
  // concepto ya esté ejecutado en parte o por completo en semanas históricas
  // importadas. Ese histórico cuenta como ejecutado y ya pagado fuera de
  // ARQENTO por este contratista (ver importeHistoricoPorBeneficiario), así
  // que no se vuelve saldo por pagar.
  const asignacion = await db.contratoConcepto.create({
    data: {
      contratoContratistaId,
      conceptoId: datos.conceptoId,
      cantidad: concepto.cantidadContratada,
      precioUnitarioContratista: concepto.precioUnitarioContratista,
    },
  });

  await registrarAuditoria({
    empresaId,
    usuarioId: usuario.id,
    entidad: "ContratoConcepto",
    entidadId: asignacion.id,
    accion: "CREAR",
    valorNuevo: asignacion,
  });

  return asignacion;
}

// Quita un concepto del contrato de un contratista; el concepto queda libre
// para asignarse a otro y su avance se conserva. No se quita si ya está en un
// corte (historial de lo generado o pagado). Con avance ya aprobado, quitarlo
// cambia a quién se le pagaría: solo Administrador o Director.
export async function quitarConceptoAsignado(usuario: UsuarioSesion, proyectoId: string, asignacionId: string) {
  const empresaId = requerirAsignador(usuario);
  await obtenerProyecto(usuario, proyectoId);

  try {
    await db.$transaction(async (tx) => {
      const [fila] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM contrato_conceptos WHERE id = ${asignacionId} FOR UPDATE`;
      const asignacion =
        fila &&
        (await tx.contratoConcepto.findFirst({
          where: { id: asignacionId, contratoContratista: { beneficiarioProyecto: { proyectoId, proyecto: { empresaId } } } },
          include: {
            concepto: { select: { descripcion: true } },
            contratoContratista: { select: { beneficiarioProyecto: { select: { beneficiario: { select: { nombre: true } } } } } },
            _count: { select: { corteDetalles: true } },
          },
        }));
      if (!asignacion) throw new RegistroNoEncontradoError("La asignación");

      if (asignacion._count.corteDetalles > 0) {
        throw new ValidacionError("No se puede quitar: este concepto ya está en un corte del contratista.");
      }
      if (!puedeEliminarEstructuraContractual(usuario)) {
        // El histórico importado no se atribuye al contratista: no cuenta.
        const aprobados = await tx.avanceConcepto.count({
          where: {
            conceptoId: asignacion.conceptoId,
            estatusAprobacion: "APROBADO",
            cantidadEjecutada: { gt: 0 },
            semana: { cierresSemana: { none: { proyectoId, historicoImportado: true } } },
          },
        });
        if (aprobados > 0) {
          throw new ValidacionError("Este concepto ya tiene avance aprobado; solo Administración o Dirección puede quitarlo.");
        }
      }

      await tx.contratoConcepto.delete({ where: { id: asignacionId } });
      await registrarAuditoriaTx(tx, {
        empresaId,
        usuarioId: usuario.id,
        entidad: "ContratoConcepto",
        entidadId: asignacionId,
        accion: "ELIMINAR",
        valorAnterior: {
          contratoContratistaId: asignacion.contratoContratistaId,
          contratista: asignacion.contratoContratista.beneficiarioProyecto.beneficiario.nombre,
          conceptoId: asignacion.conceptoId,
          concepto: asignacion.concepto.descripcion,
          cantidad: Number(asignacion.cantidad),
          precioUnitarioContratista: Number(asignacion.precioUnitarioContratista),
        },
      });
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
      throw new ValidacionError("No se puede quitar: este concepto ya está en un corte del contratista.");
    }
    throw error;
  }
}
