import "server-only";
import { randomBytes } from "crypto";
import * as z from "zod";
import { db } from "@/lib/server/db";
import { registrarAuditoriaTx } from "@/lib/server/auditoria";
import { eliminarArchivo, subirBytes } from "@/lib/server/archivos";
import { puedeConfirmarBajaImss, puedeVerDatosReservadosPersonal, puedeVerPersonalObra } from "@/lib/server/permisos";
import type { UsuarioSesion } from "@/lib/server/session";
import { SinPermisoError, ValidacionError } from "@/lib/server/control-de-obra/proyectos";
import { RegistroNoEncontradoError } from "@/lib/server/control-de-obra/estructura-contractual";
import { filtroObrasAsignadas as filtroObrasVisibles, limitadoASusObras } from "@/lib/server/control-de-obra/obras-visibles";
import { hoyNegocio, normalizarFecha } from "@/lib/comercializacion/fechas";
import { tipoArchivoDetectado } from "@/lib/contabilidad/tipo-archivo";
import {
  MAX_BYTES_DOCUMENTO,
  curpValida,
  cumpleFiltroEstatus,
  estatusTrabajador,
  fechaIngresoValida,
  normalizarCurp,
  normalizarNss,
  nssValido,
  type EstatusTrabajador,
  type FiltroEstatus,
  type TipoDocumento,
} from "@/lib/personal-obra/reglas";
import { Prisma } from "@/lib/generated/prisma/client";

// Personal de obra (diciembre 2026). Ver docs/negocio/08-personal-de-obra.md.
//
// Alcance, siempre en el servidor:
// - Empresa: todo se filtra por la Empresa de la sesión; nunca por un id que
//   mande el navegador.
// - Rol: Administrador, Director y Supervisor ven y gestionan la plantilla;
//   confirmar la baja IMSS y el NSS, la CURP y los documentos (salvo la foto)
//   son solo de Administrador y Director. Master no opera aquí.
// - Obra: el Supervisor solo ve a quien está activo en una de sus obras, o a
//   quien ya no tiene ninguna obra activa pero estuvo en una de las suyas
//   (para dar seguimiento a la baja o reasignarlo). Si lo reasignan a una obra
//   que no es suya, deja de verlo.

const ENTIDAD = "Trabajador";

function requerirPersonal(usuario: UsuarioSesion): string {
  if (!usuario.empresa || !puedeVerPersonalObra(usuario)) throw new SinPermisoPersonalError();
  return usuario.empresa.id;
}

export class SinPermisoPersonalError extends SinPermisoError {
  constructor(mensaje = "No tienes acceso a Personal de obra.") {
    super();
    this.message = mensaje;
    this.name = "SinPermisoPersonalError";
  }
}

function noEncontrado(): never {
  throw new RegistroNoEncontradoError("El trabajador");
}

/** Trabajadores que el usuario puede ver (además de la Empresa). */
export function filtroTrabajadoresVisibles(usuario: UsuarioSesion): Prisma.TrabajadorWhereInput {
  if (!limitadoASusObras(usuario)) return {};
  const susObras = filtroObrasVisibles(usuario);
  return {
    OR: [
      { asignaciones: { some: { activa: true, proyecto: susObras } } },
      { AND: [{ asignaciones: { none: { activa: true } } }, { asignaciones: { some: { proyecto: susObras } } }] },
    ],
  };
}

/** Obras a las que el usuario puede asignar: activas o en pausa, nunca Gastos de Empresa. */
function filtroObrasAsignables(usuario: UsuarioSesion, empresaId: string): Prisma.ProyectoWhereInput {
  return { empresaId, tipo: { not: "OFICINA" }, estatus: { in: ["ACTIVO", "PAUSADO"] }, ...filtroObrasVisibles(usuario) };
}

export async function listarObrasAsignables(usuario: UsuarioSesion) {
  const empresaId = requerirPersonal(usuario);
  return db.proyecto.findMany({ where: filtroObrasAsignables(usuario, empresaId), select: { id: true, nombre: true }, orderBy: { nombre: "asc" } });
}

/** Obras para el filtro del directorio: las visibles (incluye cerradas, por el historial). */
export async function listarObrasFiltro(usuario: UsuarioSesion) {
  const empresaId = requerirPersonal(usuario);
  return db.proyecto.findMany({
    where: { empresaId, tipo: { not: "OFICINA" }, ...filtroObrasVisibles(usuario), asignacionesTrabajadores: { some: {} } },
    select: { id: true, nombre: true },
    orderBy: { nombre: "asc" },
  });
}

// ---------------------------------------------------------------------------
// Directorio
// ---------------------------------------------------------------------------

export type TrabajadorListado = {
  id: string;
  nombre: string;
  puesto: string | null;
  tieneFoto: boolean;
  version: string;
  obras: { id: string; nombre: string }[];
  estatus: EstatusTrabajador;
  ultimaObra: string | null;
};

const SELECT_LISTADO = {
  id: true,
  nombre: true,
  puesto: true,
  fotoRef: true,
  updatedAt: true,
  asignaciones: {
    select: { activa: true, retiradaEn: true, proyecto: { select: { id: true, nombre: true } } },
    orderBy: { asignadaEn: "desc" },
  },
  bajasImss: { select: { estatus: true, creadaEn: true, asignacion: { select: { proyectoId: true } } } },
} satisfies Prisma.TrabajadorSelect;

type FilaListado = Prisma.TrabajadorGetPayload<{ select: typeof SELECT_LISTADO }>;

function aListado(t: FilaListado): TrabajadorListado {
  const activas = t.asignaciones.filter((a) => a.activa);
  const ultima = [...t.asignaciones].sort((a, b) => (b.retiradaEn?.getTime() ?? 0) - (a.retiradaEn?.getTime() ?? 0))[0];
  return {
    id: t.id,
    nombre: t.nombre,
    puesto: t.puesto,
    tieneFoto: Boolean(t.fotoRef),
    version: t.updatedAt.toISOString(),
    obras: activas.map((a) => a.proyecto),
    estatus: estatusTrabajador(activas.length, t.bajasImss),
    ultimaObra: activas.length === 0 ? (ultima?.proyecto.nombre ?? null) : null,
  };
}

export async function listarTrabajadores(
  usuario: UsuarioSesion,
  opciones: { obraId?: string | null; estatus: FiltroEstatus; q?: string | null }
): Promise<{ trabajadores: TrabajadorListado[]; conteo: Record<FiltroEstatus, number> }> {
  const empresaId = requerirPersonal(usuario);
  const q = opciones.q?.trim();
  const condiciones: Prisma.TrabajadorWhereInput[] = [{ empresaId }, filtroTrabajadoresVisibles(usuario)];
  if (q) {
    const qCurp = q.replace(/\s+/g, "").toUpperCase();
    const qNss = q.replace(/[\s-]+/g, "");
    // Buscar por NSS o CURP revelaría esos datos: solo con acceso a ellos.
    const reservados = puedeVerDatosReservadosPersonal(usuario);
    condiciones.push({
      OR: [
        { nombre: { contains: q, mode: "insensitive" } },
        ...(reservados && qCurp.length >= 4 ? [{ curp: { contains: qCurp } }] : []),
        ...(reservados && /^\d{4,}$/.test(qNss) ? [{ nss: { contains: qNss } }] : []),
      ],
    });
  }
  if (opciones.obraId) {
    // De esa obra: activos ahí, o con baja (pendiente o confirmada) que nació
    // al retirarlos de ahí.
    condiciones.push({
      OR: [
        { asignaciones: { some: { proyectoId: opciones.obraId, activa: true } } },
        { bajasImss: { some: { estatus: { in: ["PENDIENTE", "CONFIRMADA"] }, asignacion: { proyectoId: opciones.obraId } } } },
      ],
    });
  }
  const filas = await db.trabajador.findMany({ where: { AND: condiciones }, select: SELECT_LISTADO, orderBy: { nombre: "asc" } });
  const todos = filas.map(aListado);
  const conteo = {
    activos: todos.filter((t) => cumpleFiltroEstatus("activos", t.estatus)).length,
    "baja-pendiente": todos.filter((t) => cumpleFiltroEstatus("baja-pendiente", t.estatus)).length,
    "baja-confirmada": todos.filter((t) => cumpleFiltroEstatus("baja-confirmada", t.estatus)).length,
    todos: todos.length,
  };
  return { trabajadores: todos.filter((t) => cumpleFiltroEstatus(opciones.estatus, t.estatus)), conteo };
}

export type BajaPendiente = {
  id: string;
  trabajadorId: string;
  nombre: string;
  puesto: string | null;
  tieneFoto: boolean;
  version: string;
  obra: string | null;
  creadaEn: Date;
  creadaPor: string;
};

/** Vista rápida de Bajas IMSS pendientes, la más antigua primero. */
export async function listarBajasPendientes(usuario: UsuarioSesion): Promise<BajaPendiente[]> {
  const empresaId = requerirPersonal(usuario);
  const bajas = await db.bajaImss.findMany({
    where: { empresaId, estatus: "PENDIENTE", trabajador: filtroTrabajadoresVisibles(usuario) },
    select: {
      id: true,
      creadaEn: true,
      creadaPor: { select: { nombre: true } },
      asignacion: { select: { proyecto: { select: { nombre: true } } } },
      trabajador: { select: { id: true, nombre: true, puesto: true, fotoRef: true, updatedAt: true } },
    },
    orderBy: { creadaEn: "asc" },
  });
  return bajas.map((b) => ({
    id: b.id,
    trabajadorId: b.trabajador.id,
    nombre: b.trabajador.nombre,
    puesto: b.trabajador.puesto,
    tieneFoto: Boolean(b.trabajador.fotoRef),
    version: b.trabajador.updatedAt.toISOString(),
    obra: b.asignacion?.proyecto.nombre ?? null,
    creadaEn: b.creadaEn,
    creadaPor: b.creadaPor.nombre,
  }));
}

// ---------------------------------------------------------------------------
// Expediente
// ---------------------------------------------------------------------------

export async function obtenerExpediente(usuario: UsuarioSesion, id: string) {
  const empresaId = requerirPersonal(usuario);
  const t = await db.trabajador.findFirst({
    where: { AND: [{ id, empresaId }, filtroTrabajadoresVisibles(usuario)] },
    select: {
      id: true,
      nombre: true,
      puesto: true,
      telefono: true,
      fechaIngreso: true,
      nss: true,
      curp: true,
      fotoRef: true,
      ineFrenteRef: true,
      ineFrenteNombre: true,
      ineReversoRef: true,
      ineReversoNombre: true,
      csfRef: true,
      csfNombre: true,
      comprobanteDomicilioRef: true,
      comprobanteDomicilioNombre: true,
      contratoRef: true,
      contratoNombre: true,
      createdAt: true,
      updatedAt: true,
      creadoPor: { select: { nombre: true } },
      asignaciones: {
        select: {
          id: true,
          activa: true,
          asignadaEn: true,
          retiradaEn: true,
          motivoRetiro: true,
          asignadaPor: { select: { nombre: true } },
          retiradaPor: { select: { nombre: true } },
          proyecto: { select: { id: true, nombre: true } },
        },
        orderBy: { asignadaEn: "desc" },
      },
      bajasImss: {
        select: {
          id: true,
          estatus: true,
          creadaEn: true,
          fechaEfectiva: true,
          confirmadaEn: true,
          canceladaEn: true,
          motivoCancelacion: true,
          creadaPor: { select: { nombre: true } },
          confirmadaPor: { select: { nombre: true } },
          canceladaPor: { select: { nombre: true } },
          asignacion: { select: { proyecto: { select: { nombre: true } } } },
        },
        orderBy: { creadaEn: "desc" },
      },
    },
  });
  if (!t) noEncontrado();
  const susObras = limitadoASusObras(usuario)
    ? new Set((await db.proyecto.findMany({ where: { empresaId, ...filtroObrasVisibles(usuario) }, select: { id: true } })).map((p) => p.id))
    : null;
  // Las referencias al almacenamiento nunca salen del servidor: solo si hay
  // documento. El archivo se abre por la ruta autenticada.
  const { fotoRef, ineFrenteRef, ineReversoRef, csfRef, comprobanteDomicilioRef, contratoRef, fechaIngreso, ...resto } = t;
  // Sin acceso a datos reservados, el NSS, la CURP y los documentos ni
  // siquiera salen del servidor (tampoco si existen ni cómo se llaman).
  const reservados = puedeVerDatosReservadosPersonal(usuario);
  return {
    ...resto,
    nss: reservados ? t.nss : null,
    curp: reservados ? t.curp : null,
    ineFrenteNombre: reservados ? t.ineFrenteNombre : null,
    ineReversoNombre: reservados ? t.ineReversoNombre : null,
    csfNombre: reservados ? t.csfNombre : null,
    comprobanteDomicilioNombre: reservados ? t.comprobanteDomicilioNombre : null,
    contratoNombre: reservados ? t.contratoNombre : null,
    datosReservados: reservados,
    fechaIngreso: fechaIngreso ? fechaIngreso.toISOString().slice(0, 10) : null,
    estatus: estatusTrabajador(t.asignaciones.filter((a) => a.activa).length, t.bajasImss),
    documentos: {
      foto: Boolean(fotoRef),
      "ine-frente": reservados && Boolean(ineFrenteRef),
      "ine-reverso": reservados && Boolean(ineReversoRef),
      csf: reservados && Boolean(csfRef),
      "comprobante-domicilio": reservados && Boolean(comprobanteDomicilioRef),
      contrato: reservados && Boolean(contratoRef),
    } satisfies Record<TipoDocumento, boolean>,
    // El Supervisor solo retira de sus obras.
    asignaciones: t.asignaciones.map((a) => ({ ...a, puedeRetirar: a.activa && (!susObras || susObras.has(a.proyecto.id)) })),
  };
}

export type Expediente = Awaited<ReturnType<typeof obtenerExpediente>>;

// ---------------------------------------------------------------------------
// Alta y edición
// ---------------------------------------------------------------------------

const DatosTrabajadorSchema = z.object({
  nombre: z.string().trim().min(3, "Escribe el nombre completo.").max(150, "El nombre es demasiado largo."),
  puesto: z.string().trim().max(80, "El puesto es demasiado largo.").nullish(),
  telefono: z
    .string()
    .trim()
    .nullish()
    .transform((v) => (v ? v.replace(/[^\d+]/g, "") : null))
    .refine((v) => !v || /^\+?\d{10,13}$/.test(v), "El teléfono debe tener 10 dígitos (puede llevar lada internacional)."),
  // Fecha de ingreso a la empresa, «AAAA-MM-DD». Se guarda como DATE.
  fechaIngreso: z
    .string()
    .nullish()
    .transform((v, ctx) => {
      if (!v?.trim()) return null;
      const f = fechaIngresoValida(v);
      if (!f) {
        ctx.addIssue({ code: "custom", message: "La fecha de ingreso no es válida." });
        return z.NEVER;
      }
      return new Date(`${f}T00:00:00.000Z`);
    }),
  nss: z
    .string()
    .nullish()
    .transform((v) => normalizarNss(v))
    .refine((v) => !v || nssValido(v), "El NSS debe tener 11 dígitos."),
  curp: z
    .string()
    .nullish()
    .transform((v) => normalizarCurp(v))
    .refine((v) => !v || curpValida(v), "La CURP no tiene un formato válido (18 caracteres)."),
});

export type DatosTrabajador = z.input<typeof DatosTrabajadorSchema>;

function vacioANull(datos: z.output<typeof DatosTrabajadorSchema>) {
  return { ...datos, puesto: datos.puesto || null };
}

/**
 * Datos que el usuario puede guardar. Sin acceso a datos reservados, el NSS y
 * la CURP no se capturan ni se tocan (los completa Administración); si llegan,
 * se rechaza en vez de ignorarlos en silencio.
 */
function datosPermitidos(usuario: UsuarioSesion, entrada: DatosTrabajador) {
  const datos = vacioANull(DatosTrabajadorSchema.parse(entrada));
  if (puedeVerDatosReservadosPersonal(usuario)) return datos;
  if (datos.nss || datos.curp) throw new SinPermisoPersonalError("El NSS y la CURP solo los capturan Administración o Dirección.");
  return { nombre: datos.nombre, puesto: datos.puesto, telefono: datos.telefono, fechaIngreso: datos.fechaIngreso };
}

// Índices únicos parciales de la migración (CURP y NSS por Empresa) y la
// asignación activa única: los traduce a un mensaje para la persona.
function traducirDuplicado(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    const detalle = JSON.stringify(error.meta ?? {}) + error.message;
    if (detalle.includes("curp")) throw new ValidacionError("Ya existe un trabajador con esa CURP en la empresa. Búscalo en el directorio y asígnalo a la obra; si no lo ves, pide a administración que lo asigne.");
    if (detalle.includes("nss")) throw new ValidacionError("Ya existe un trabajador con ese NSS en la empresa. Búscalo en el directorio y asígnalo a la obra; si no lo ves, pide a administración que lo asigne.");
    if (detalle.includes("activa")) throw new ValidacionError("El trabajador ya está activo en esa obra.");
    if (detalle.includes("pendiente")) throw new ValidacionError("El trabajador ya tiene una baja IMSS pendiente.");
  }
  throw error;
}

async function obraAsignable(tx: Prisma.TransactionClient, usuario: UsuarioSesion, empresaId: string, proyectoId: string) {
  const obra = await tx.proyecto.findFirst({ where: { id: proyectoId, ...filtroObrasAsignables(usuario, empresaId) }, select: { id: true, nombre: true } });
  if (!obra) throw new ValidacionError("Elige una obra activa a la que tengas acceso.");
  return obra;
}

/** Alta con su primera obra (obligatoria): así nunca queda alguien fuera de todo conteo. */
export async function crearTrabajador(usuario: UsuarioSesion, entrada: DatosTrabajador & { proyectoId: string }) {
  const empresaId = requerirPersonal(usuario);
  const datos = datosPermitidos(usuario, entrada);
  try {
    return await db.$transaction(async (tx) => {
      const obra = await obraAsignable(tx, usuario, empresaId, entrada.proyectoId);
      const t = await tx.trabajador.create({ data: { ...datos, empresaId, creadoPorId: usuario.id }, select: { id: true } });
      const a = await tx.asignacionTrabajadorObra.create({
        data: { empresaId, trabajadorId: t.id, proyectoId: obra.id, asignadaPorId: usuario.id },
        select: { id: true },
      });
      await registrarAuditoriaTx(tx, { empresaId, usuarioId: usuario.id, entidad: ENTIDAD, entidadId: t.id, accion: "CREAR", valorNuevo: { ...datos, obra: obra.nombre, asignacionId: a.id } });
      return t;
    });
  } catch (error) {
    traducirDuplicado(error);
  }
}

export async function editarTrabajador(usuario: UsuarioSesion, id: string, entrada: DatosTrabajador) {
  const empresaId = requerirPersonal(usuario);
  const datos = datosPermitidos(usuario, entrada);
  const reservados = puedeVerDatosReservadosPersonal(usuario);
  try {
    await db.$transaction(async (tx) => {
      const antes = await tx.trabajador.findFirst({
        where: { AND: [{ id, empresaId }, filtroTrabajadoresVisibles(usuario)] },
        select: { nombre: true, puesto: true, telefono: true, fechaIngreso: true, nss: reservados, curp: reservados },
      });
      if (!antes) noEncontrado();
      await tx.trabajador.update({ where: { id }, data: datos });
      await registrarAuditoriaTx(tx, { empresaId, usuarioId: usuario.id, entidad: ENTIDAD, entidadId: id, accion: "EDITAR", valorAnterior: antes, valorNuevo: datos });
    });
  } catch (error) {
    traducirDuplicado(error);
  }
}

// ---------------------------------------------------------------------------
// Plantilla: asignar, retirar y confirmar la baja
// ---------------------------------------------------------------------------

// Bloquea la fila del trabajador: asignar, retirar y confirmar sobre la misma
// persona se ejecutan uno tras otro (dos retiros simultáneos de sus dos
// últimas obras no pueden dejarlo sin baja pendiente, ni con dos).
async function bloquearTrabajador(tx: Prisma.TransactionClient, empresaId: string, id: string) {
  const filas = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "trabajadores" WHERE "id" = ${id} AND "empresaId" = ${empresaId} FOR UPDATE`;
  if (filas.length === 0) noEncontrado();
}

/**
 * Asigna a una obra. Si tenía una baja IMSS pendiente, se cancela («cancelada
 * por reasignación», con fecha y usuario) y queda en el historial.
 */
export async function asignarTrabajador(usuario: UsuarioSesion, trabajadorId: string, proyectoId: string) {
  const empresaId = requerirPersonal(usuario);
  try {
    await db.$transaction(async (tx) => {
      await bloquearTrabajador(tx, empresaId, trabajadorId);
      const visible = await tx.trabajador.findFirst({ where: { AND: [{ id: trabajadorId }, filtroTrabajadoresVisibles(usuario)] }, select: { id: true } });
      if (!visible) noEncontrado();
      const obra = await obraAsignable(tx, usuario, empresaId, proyectoId);
      const ya = await tx.asignacionTrabajadorObra.findFirst({ where: { trabajadorId, proyectoId, activa: true }, select: { id: true } });
      if (ya) throw new ValidacionError("El trabajador ya está activo en esa obra.");
      const a = await tx.asignacionTrabajadorObra.create({ data: { empresaId, trabajadorId, proyectoId: obra.id, asignadaPorId: usuario.id }, select: { id: true } });
      const pendiente = await tx.bajaImss.findFirst({ where: { trabajadorId, estatus: "PENDIENTE" }, select: { id: true } });
      const ahora = new Date();
      if (pendiente) {
        await tx.bajaImss.update({
          where: { id: pendiente.id },
          data: { estatus: "CANCELADA", canceladaEn: ahora, canceladaPorId: usuario.id, motivoCancelacion: `Cancelada por reasignación a ${obra.nombre}` },
        });
        await registrarAuditoriaTx(tx, { empresaId, usuarioId: usuario.id, entidad: "BajaImss", entidadId: pendiente.id, accion: "CAMBIAR_ESTATUS", valorAnterior: { estatus: "PENDIENTE" }, valorNuevo: { estatus: "CANCELADA", motivo: "reasignación", obra: obra.nombre } });
      }
      await registrarAuditoriaTx(tx, { empresaId, usuarioId: usuario.id, entidad: "AsignacionTrabajadorObra", entidadId: a.id, accion: "CREAR", valorNuevo: { trabajadorId, obra: obra.nombre, bajaCancelada: pendiente?.id ?? null } });
    });
  } catch (error) {
    traducirDuplicado(error);
  }
}

/**
 * «Retirar de la obra»: sale del conteo activo de esa obra en ese momento. Si
 * conserva otra obra activa sigue activo ahí; si era la última, nace su baja
 * IMSS pendiente. Nada se borra.
 */
export async function retirarDeObra(usuario: UsuarioSesion, asignacionId: string, motivo?: string | null) {
  const empresaId = requerirPersonal(usuario);
  const motivoLimpio = motivo?.trim().slice(0, 300) || null;
  const asignacion = await db.asignacionTrabajadorObra.findFirst({
    where: { id: asignacionId, empresaId, proyecto: filtroObrasVisibles(usuario) },
    select: { trabajadorId: true },
  });
  if (!asignacion) throw new RegistroNoEncontradoError("La asignación");
  return db.$transaction(async (tx) => {
    await bloquearTrabajador(tx, empresaId, asignacion.trabajadorId);
    const actual = await tx.asignacionTrabajadorObra.findUniqueOrThrow({ where: { id: asignacionId }, select: { activa: true, proyecto: { select: { nombre: true } } } });
    if (!actual.activa) throw new ValidacionError("El trabajador ya había sido retirado de esa obra.");
    const ahora = new Date();
    await tx.asignacionTrabajadorObra.update({ where: { id: asignacionId }, data: { activa: false, retiradaEn: ahora, retiradaPorId: usuario.id, motivoRetiro: motivoLimpio } });
    const restantes = await tx.asignacionTrabajadorObra.count({ where: { trabajadorId: asignacion.trabajadorId, activa: true } });
    let bajaId: string | null = null;
    if (restantes === 0) {
      const baja = await tx.bajaImss.create({ data: { empresaId, trabajadorId: asignacion.trabajadorId, asignacionId, creadaPorId: usuario.id, creadaEn: ahora }, select: { id: true } });
      bajaId = baja.id;
    }
    await registrarAuditoriaTx(tx, {
      empresaId,
      usuarioId: usuario.id,
      entidad: "AsignacionTrabajadorObra",
      entidadId: asignacionId,
      accion: "DESACTIVAR",
      valorAnterior: { activa: true },
      valorNuevo: { activa: false, obra: actual.proyecto.nombre, motivo: motivoLimpio, obrasActivasRestantes: restantes, bajaImssPendiente: bajaId },
    });
    return { bajaPendiente: bajaId !== null, obrasActivasRestantes: restantes };
  });
}

/**
 * Administración confirma que la baja ante el IMSS se hizo: fecha efectiva y
 * quién confirma. Solo registra el hecho en ARQENTO (no se comunica con el
 * IMSS). La fecha efectiva no puede ser futura.
 */
export async function confirmarBajaImss(usuario: UsuarioSesion, bajaId: string, fechaEfectiva: string) {
  const empresaId = requerirPersonal(usuario);
  if (!puedeConfirmarBajaImss(usuario)) throw new SinPermisoPersonalError("Solo Administrador o Director pueden confirmar la baja IMSS.");
  const fecha = normalizarFecha(fechaEfectiva);
  if (!fecha) throw new ValidacionError("Indica la fecha efectiva de la baja.");
  if (fecha > hoyNegocio()) throw new ValidacionError("La fecha efectiva no puede ser posterior a hoy.");
  // Solo bajas de trabajadores que el usuario ve (sus obras, si está limitado).
  const baja = await db.bajaImss.findFirst({ where: { id: bajaId, empresaId, trabajador: filtroTrabajadoresVisibles(usuario) }, select: { trabajadorId: true } });
  if (!baja) throw new RegistroNoEncontradoError("La baja");
  await db.$transaction(async (tx) => {
    await bloquearTrabajador(tx, empresaId, baja.trabajadorId);
    const actual = await tx.bajaImss.findUniqueOrThrow({ where: { id: bajaId }, select: { estatus: true } });
    if (actual.estatus !== "PENDIENTE") {
      throw new ValidacionError(actual.estatus === "CONFIRMADA" ? "Esta baja ya fue confirmada." : "Esta baja se canceló porque el trabajador fue reasignado.");
    }
    await tx.bajaImss.update({ where: { id: bajaId }, data: { estatus: "CONFIRMADA", fechaEfectiva: new Date(`${fecha}T00:00:00.000Z`), confirmadaEn: new Date(), confirmadaPorId: usuario.id } });
    await registrarAuditoriaTx(tx, { empresaId, usuarioId: usuario.id, entidad: "BajaImss", entidadId: bajaId, accion: "CONFIRMAR", valorAnterior: { estatus: "PENDIENTE" }, valorNuevo: { estatus: "CONFIRMADA", fechaEfectiva: fecha } });
  });
}

// ---------------------------------------------------------------------------
// Personal de una obra (pestaña «Personal» del proyecto)
// ---------------------------------------------------------------------------

export async function listarPersonalDeObra(usuario: UsuarioSesion, proyectoId: string) {
  const empresaId = requerirPersonal(usuario);
  const obra = await db.proyecto.findFirst({ where: { id: proyectoId, empresaId, ...filtroObrasVisibles(usuario) }, select: { id: true, nombre: true, estatus: true, tipo: true } });
  if (!obra) throw new RegistroNoEncontradoError("La obra");
  const [activos, retiros] = await Promise.all([
    db.asignacionTrabajadorObra.findMany({
      where: { proyectoId, activa: true },
      select: {
        id: true,
        asignadaEn: true,
        trabajador: { select: { id: true, nombre: true, puesto: true, fotoRef: true, updatedAt: true, _count: { select: { asignaciones: { where: { activa: true } } } } } },
      },
      orderBy: { trabajador: { nombre: "asc" } },
    }),
    db.asignacionTrabajadorObra.findMany({
      where: { proyectoId, activa: false },
      select: {
        id: true,
        retiradaEn: true,
        motivoRetiro: true,
        retiradaPor: { select: { nombre: true } },
        trabajador: { select: { id: true, nombre: true, puesto: true, fotoRef: true, updatedAt: true } },
        bajasImss: { select: { estatus: true, fechaEfectiva: true } },
      },
      orderBy: { retiradaEn: "desc" },
      take: 30,
    }),
  ]);
  return {
    obra,
    activos: activos.map((a) => ({ asignacionId: a.id, asignadaEn: a.asignadaEn, id: a.trabajador.id, nombre: a.trabajador.nombre, puesto: a.trabajador.puesto, tieneFoto: Boolean(a.trabajador.fotoRef), version: a.trabajador.updatedAt.toISOString(), obrasActivas: a.trabajador._count.asignaciones })),
    retiros: retiros.map((r) => ({
      asignacionId: r.id,
      retiradaEn: r.retiradaEn,
      motivo: r.motivoRetiro,
      retiradaPor: r.retiradaPor?.nombre ?? null,
      id: r.trabajador.id,
      nombre: r.trabajador.nombre,
      puesto: r.trabajador.puesto,
      tieneFoto: Boolean(r.trabajador.fotoRef),
      version: r.trabajador.updatedAt.toISOString(),
      baja: r.bajasImss[0] ?? null,
    })),
  };
}

/** Trabajadores visibles que se pueden agregar a la obra (no activos ya en ella). */
export async function listarCandidatosParaObra(usuario: UsuarioSesion, proyectoId: string) {
  const empresaId = requerirPersonal(usuario);
  const filas = await db.trabajador.findMany({
    where: { AND: [{ empresaId }, filtroTrabajadoresVisibles(usuario), { asignaciones: { none: { proyectoId, activa: true } } }] },
    select: SELECT_LISTADO,
    orderBy: { nombre: "asc" },
  });
  return filas.map(aListado);
}

// ---------------------------------------------------------------------------
// Documentos (almacenamiento privado)
// ---------------------------------------------------------------------------

const COLUMNAS = {
  foto: { ref: "fotoRef", nombre: null },
  "ine-frente": { ref: "ineFrenteRef", nombre: "ineFrenteNombre" },
  "ine-reverso": { ref: "ineReversoRef", nombre: "ineReversoNombre" },
  csf: { ref: "csfRef", nombre: "csfNombre" },
  "comprobante-domicilio": { ref: "comprobanteDomicilioRef", nombre: "comprobanteDomicilioNombre" },
  contrato: { ref: "contratoRef", nombre: "contratoNombre" },
} as const satisfies Record<TipoDocumento, { ref: keyof Prisma.TrabajadorSelect; nombre: keyof Prisma.TrabajadorSelect | null }>;

// Todas las columnas de referencia, para leerlas de una vez.
const SELECT_REFS = Object.fromEntries(Object.values(COLUMNAS).map((c) => [c.ref, true])) as { [K in (typeof COLUMNAS)[TipoDocumento]["ref"]]: true };

const EXTENSION: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" };

export type ArchivoRecibido = { bytes: Uint8Array; nombre: string };

function revisarArchivo(tipo: TipoDocumento, archivo: ArchivoRecibido) {
  if (archivo.bytes.length === 0) throw new ValidacionError("El archivo está vacío.");
  if (archivo.bytes.length > MAX_BYTES_DOCUMENTO) throw new ValidacionError("El archivo pesa más de 4 MB. Usa una foto en menor resolución o un PDF comprimido.");
  const mime = tipoArchivoDetectado(archivo.bytes);
  const soloImagen = tipo === "foto" || tipo === "ine-frente";
  if (!mime || (soloImagen && mime === "application/pdf")) {
    throw new ValidacionError(soloImagen ? "Sube una imagen JPG o PNG." : "Sube una imagen JPG o PNG, o un PDF.");
  }
  return mime;
}

function nombreVisible(nombre: string, mime: string): string {
  const base = nombre.replace(/[\p{Cc}\\/]/gu, "").trim().slice(0, 120);
  return base || `documento.${EXTENSION[mime]}`;
}

/**
 * Guarda los documentos del expediente. Con la INE de frente puede llegar la
 * foto recortada: se guardan por separado (la foto es el avatar; la INE
 * completa solo se ve dentro del expediente). Reemplazar borra el archivo
 * anterior del almacenamiento después de confirmar el cambio.
 */
export async function guardarDocumentos(usuario: UsuarioSesion, trabajadorId: string, archivos: Partial<Record<TipoDocumento, ArchivoRecibido>>) {
  const empresaId = requerirPersonal(usuario);
  const tipos = (Object.keys(archivos) as TipoDocumento[]).filter((t) => archivos[t]);
  if (tipos.length === 0) throw new ValidacionError("Elige un archivo.");
  const total = tipos.reduce((s, t) => s + archivos[t]!.bytes.length, 0);
  if (total > MAX_BYTES_DOCUMENTO) throw new ValidacionError("Los archivos pesan más de 4 MB en total. Usa una foto en menor resolución.");
  // Los documentos (y la foto, que sale de la INE de frente) los carga solo
  // quien puede verlos.
  if (!puedeVerDatosReservadosPersonal(usuario)) throw new SinPermisoPersonalError("Los documentos del expediente solo los cargan Administración o Dirección.");
  const mimes = Object.fromEntries(tipos.map((t) => [t, revisarArchivo(t, archivos[t]!)])) as Record<TipoDocumento, string>;

  const visible = await db.trabajador.findFirst({ where: { AND: [{ id: trabajadorId, empresaId }, filtroTrabajadoresVisibles(usuario)] }, select: { id: true } });
  if (!visible) noEncontrado();

  const nuevos: Partial<Record<TipoDocumento, string>> = {};
  try {
    for (const t of tipos) {
      const ref = `personal-obra/${empresaId}/${trabajadorId}/${t}-${randomBytes(8).toString("hex")}.${EXTENSION[mimes[t]]}`;
      await subirBytes(ref, archivos[t]!.bytes, mimes[t]);
      nuevos[t] = ref;
    }
    const anteriores = await db.$transaction(async (tx) => {
      await bloquearTrabajador(tx, empresaId, trabajadorId);
      const antes = await tx.trabajador.findUniqueOrThrow({ where: { id: trabajadorId }, select: SELECT_REFS });
      const data: Prisma.TrabajadorUpdateInput = {};
      for (const t of tipos) {
        const c = COLUMNAS[t];
        data[c.ref] = nuevos[t]!;
        if (c.nombre) data[c.nombre] = nombreVisible(archivos[t]!.nombre, mimes[t]);
      }
      await tx.trabajador.update({ where: { id: trabajadorId }, data });
      await registrarAuditoriaTx(tx, { empresaId, usuarioId: usuario.id, entidad: ENTIDAD, entidadId: trabajadorId, accion: "EDITAR", valorNuevo: { documentos: tipos } });
      return tipos.map((t) => antes[COLUMNAS[t].ref]).filter((r): r is string => Boolean(r));
    });
    // Limpieza de los reemplazados: si falla, queda un objeto huérfano en el
    // almacenamiento privado, nunca un expediente sin documento.
    await Promise.allSettled(anteriores.map((r) => eliminarArchivo(r)));
  } catch (error) {
    await Promise.allSettled(Object.values(nuevos).map((r) => eliminarArchivo(r!)));
    throw error;
  }
}

/**
 * Referencia de un documento SOLO si el usuario puede abrir ese expediente
 * (Empresa, obra y rol). Lo usa la ruta que redirige a la URL firmada. La foto
 * la abre quien ve al trabajador; el resto, solo con acceso a datos
 * reservados (sin él responde como si no existiera).
 */
export async function referenciaDocumento(usuario: UsuarioSesion, trabajadorId: string, tipo: TipoDocumento): Promise<string | null> {
  const empresaId = requerirPersonal(usuario);
  if (tipo !== "foto" && !puedeVerDatosReservadosPersonal(usuario)) noEncontrado();
  const t = await db.trabajador.findFirst({
    where: { AND: [{ id: trabajadorId, empresaId }, filtroTrabajadoresVisibles(usuario)] },
    select: SELECT_REFS,
  });
  if (!t) noEncontrado();
  return t[COLUMNAS[tipo].ref];
}
