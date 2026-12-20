import "server-only";
import * as z from "zod";
import { db } from "@/lib/server/db";
import { registrarAuditoriaTx } from "@/lib/server/auditoria";
import { puedeAdministrarCatalogos, puedeAdministrarProyectos } from "@/lib/server/permisos";
import type { UsuarioSesion } from "@/lib/server/session";
import { SinPermisoError, ValidacionError } from "@/lib/server/control-de-obra/proyectos";

// Clientes de obra (diciembre 2026): el dueño de una o varias obras. Antes el
// cliente era texto libre en la obra; ahora es un catálogo y la obra lo elige.
// Proyecto.cliente conserva una copia del nombre para lo que ya lo leía.
// Nada se borra: un cliente se desactiva.

const DatosClienteSchema = z.object({
  nombre: z.string().trim().min(2, "Escribe el nombre del cliente.").max(120, "Máximo 120 caracteres."),
  razonSocial: z
    .string()
    .trim()
    .max(160, "Máximo 160 caracteres.")
    .nullish()
    .transform((v) => v || null),
});

function requerirCatalogo(usuario: UsuarioSesion): string {
  if (!usuario.empresa || !puedeAdministrarCatalogos(usuario)) throw new SinPermisoError();
  return usuario.empresa.id;
}

export type FilaClienteObra = {
  id: string;
  nombre: string;
  razonSocial: string | null;
  activo: boolean;
  obras: { id: string; nombre: string; estatus: string }[];
};

/** Catálogo completo: clientes con sus obras. */
export async function listarClientesObra(usuario: UsuarioSesion): Promise<FilaClienteObra[]> {
  const empresaId = requerirCatalogo(usuario);
  const clientes = await db.clienteObra.findMany({
    where: { empresaId },
    select: {
      id: true,
      nombre: true,
      razonSocial: true,
      activo: true,
      obras: { select: { id: true, nombre: true, estatus: true }, orderBy: { nombre: "asc" } },
    },
    orderBy: { nombre: "asc" },
  });
  return clientes;
}

/** Opciones para el selector de la obra: activos, más el actual aunque esté inactivo. */
export async function opcionesClientesObra(usuario: UsuarioSesion, incluirId?: string | null) {
  if (!usuario.empresa || !puedeAdministrarProyectos(usuario)) return [];
  return db.clienteObra.findMany({
    where: { empresaId: usuario.empresa.id, OR: [{ activo: true }, ...(incluirId ? [{ id: incluirId }] : [])] },
    select: { id: true, nombre: true, razonSocial: true },
    orderBy: { nombre: "asc" },
  });
}

async function validarNombreLibre(empresaId: string, nombre: string, exceptoId?: string) {
  const repetido = await db.clienteObra.findFirst({
    where: { empresaId, nombre: { equals: nombre, mode: "insensitive" }, ...(exceptoId ? { id: { not: exceptoId } } : {}) },
    select: { id: true },
  });
  if (repetido) throw new ValidacionError(`Ya existe un cliente llamado «${nombre}».`);
}

export async function crearClienteObra(usuario: UsuarioSesion, datosCrudos: unknown) {
  const empresaId = requerirCatalogo(usuario);
  const datos = DatosClienteSchema.parse(datosCrudos);
  await validarNombreLibre(empresaId, datos.nombre);
  return db.$transaction(async (tx) => {
    const cliente = await tx.clienteObra.create({ data: { empresaId, ...datos } });
    await registrarAuditoriaTx(tx, {
      empresaId,
      usuarioId: usuario.id,
      entidad: "ClienteObra",
      entidadId: cliente.id,
      accion: "CREAR",
      valorNuevo: cliente,
    });
    return cliente;
  });
}

export async function editarClienteObra(usuario: UsuarioSesion, id: string, datosCrudos: unknown) {
  const empresaId = requerirCatalogo(usuario);
  const datos = DatosClienteSchema.parse(datosCrudos);
  const anterior = await db.clienteObra.findFirst({ where: { id, empresaId } });
  if (!anterior) throw new ValidacionError("El cliente no existe.");
  await validarNombreLibre(empresaId, datos.nombre, id);
  return db.$transaction(async (tx) => {
    const cliente = await tx.clienteObra.update({ where: { id }, data: datos });
    // La copia del nombre en sus obras sigue al cliente.
    if (anterior.nombre !== cliente.nombre) {
      await tx.proyecto.updateMany({ where: { empresaId, clienteObraId: id }, data: { cliente: cliente.nombre } });
    }
    await registrarAuditoriaTx(tx, {
      empresaId,
      usuarioId: usuario.id,
      entidad: "ClienteObra",
      entidadId: id,
      accion: "EDITAR",
      valorAnterior: anterior,
      valorNuevo: cliente,
    });
    return cliente;
  });
}

export async function cambiarActivoClienteObra(usuario: UsuarioSesion, id: string, activo: boolean) {
  const empresaId = requerirCatalogo(usuario);
  const anterior = await db.clienteObra.findFirst({ where: { id, empresaId } });
  if (!anterior) throw new ValidacionError("El cliente no existe.");
  if (anterior.activo === activo) return anterior;
  return db.$transaction(async (tx) => {
    const cliente = await tx.clienteObra.update({ where: { id }, data: { activo } });
    await registrarAuditoriaTx(tx, {
      empresaId,
      usuarioId: usuario.id,
      entidad: "ClienteObra",
      entidadId: id,
      accion: activo ? "ACTIVAR" : "DESACTIVAR",
      valorAnterior: { activo: anterior.activo },
      valorNuevo: { activo },
    });
    return cliente;
  });
}
