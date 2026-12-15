import "server-only";
import * as z from "zod";
import { db } from "@/lib/server/db";
import type { Prisma } from "@/lib/generated/prisma/client";
import type { UsuarioSesion } from "@/lib/server/session";
import { registrarAuditoriaTx } from "@/lib/server/auditoria";
import { ValidacionError } from "@/lib/server/control-de-obra/proyectos";
import { requerirAdministracionComercial, requerirUsoComercial } from "@/lib/server/comercializacion/acceso";
import { completarListas, MAX_NOMBRE_LISTA, POSICIONES_LISTA, type ListaPrecio } from "@/lib/comercializacion/listas-precio";

// Nombres de las tres listas de precio de la Empresa (dic-2026). Consultarlos
// es parte de vender (vendedor incluido); renombrarlos es de administración.

export const ENTIDAD_LISTAS_PRECIO = "ListaPrecioComercial";

export async function listasPrecioDeEmpresa(tx: Prisma.TransactionClient | typeof db, empresaId: string): Promise<ListaPrecio[]> {
  const filas = await tx.listaPrecioComercial.findMany({ where: { empresaId }, select: { posicion: true, nombre: true } });
  return completarListas(filas);
}

export async function obtenerListasPrecio(usuario: UsuarioSesion): Promise<ListaPrecio[]> {
  return listasPrecioDeEmpresa(db, requerirUsoComercial(usuario));
}

const nombre = z
  .string({ error: "El nombre de la lista es obligatorio." })
  .trim()
  .min(1, "El nombre de la lista es obligatorio.")
  .max(MAX_NOMBRE_LISTA, `El nombre de la lista admite máximo ${MAX_NOMBRE_LISTA} caracteres.`);

const esquema = z.strictObject({ 1: nombre, 2: nombre, 3: nombre });

/** Renombra las tres listas (solo administración). Nombres repetidos no se permiten. */
export async function guardarNombresListasPrecio(usuario: UsuarioSesion, datosCrudos: unknown): Promise<{ cambios: number }> {
  const empresaId = requerirAdministracionComercial(usuario);
  const d = esquema.parse(datosCrudos);
  const nuevos = POSICIONES_LISTA.map((p) => ({ posicion: p, nombre: d[p] }));
  const vistos = new Set<string>();
  for (const n of nuevos) {
    const clave = n.nombre.toLocaleLowerCase("es-MX");
    if (vistos.has(clave)) throw new ValidacionError(`Hay dos listas llamadas «${n.nombre}»; usa nombres distintos.`);
    vistos.add(clave);
  }

  return db.$transaction(async (tx) => {
    const antes = await listasPrecioDeEmpresa(tx, empresaId);
    const cambiadas = nuevos.filter((n) => antes.find((a) => a.posicion === n.posicion)?.nombre !== n.nombre);
    if (cambiadas.length === 0) return { cambios: 0 };
    for (const n of cambiadas) {
      await tx.listaPrecioComercial.upsert({
        where: { empresaId_posicion: { empresaId, posicion: n.posicion } },
        create: { empresaId, posicion: n.posicion, nombre: n.nombre },
        update: { nombre: n.nombre },
      });
    }
    await registrarAuditoriaTx(tx, {
      empresaId,
      usuarioId: usuario.id,
      entidad: ENTIDAD_LISTAS_PRECIO,
      entidadId: empresaId,
      accion: "EDITAR",
      valorAnterior: Object.fromEntries(cambiadas.map((n) => [`lista${n.posicion}`, antes.find((a) => a.posicion === n.posicion)?.nombre ?? null])),
      valorNuevo: Object.fromEntries(cambiadas.map((n) => [`lista${n.posicion}`, n.nombre])),
    });
    return { cambios: cambiadas.length };
  });
}
