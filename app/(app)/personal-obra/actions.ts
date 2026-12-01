"use server";

import * as z from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireSession } from "@/lib/server/auth/dal";
import {
  asignarTrabajador,
  confirmarBajaImss,
  crearTrabajador,
  editarTrabajador,
  guardarDocumentos,
  retirarDeObra,
  type ArchivoRecibido,
} from "@/lib/server/personal-obra";
import { SinPermisoError, ValidacionError } from "@/lib/server/control-de-obra/proyectos";
import { RegistroNoEncontradoError } from "@/lib/server/control-de-obra/estructura-contractual";
import type { TipoDocumento } from "@/lib/personal-obra/reglas";

export type EstadoPersonal = { error?: string; ok?: string } | undefined;

function mensajeError(error: unknown): string {
  if (error instanceof z.ZodError) return error.issues[0]?.message ?? "Datos inválidos.";
  if (error instanceof SinPermisoError || error instanceof ValidacionError || error instanceof RegistroNoEncontradoError) return error.message;
  if (error instanceof Error && error.message.startsWith("Almacenamiento no configurado")) return "El almacenamiento de archivos no está configurado.";
  console.error("[personal-obra]", error);
  return "Ocurrió un error inesperado. Intenta de nuevo.";
}

function texto(fd: FormData, campo: string): string | null {
  const v = fd.get(campo);
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

function datos(fd: FormData) {
  return {
    nombre: texto(fd, "nombre") ?? "",
    puesto: texto(fd, "puesto"),
    telefono: texto(fd, "telefono"),
    nss: texto(fd, "nss"),
    curp: texto(fd, "curp"),
  };
}

function revalidar(trabajadorId?: string | null, proyectoId?: string | null) {
  revalidatePath("/personal-obra");
  if (trabajadorId) revalidatePath(`/personal-obra/${trabajadorId}`);
  if (proyectoId) revalidatePath(`/control-de-obra/${proyectoId}/ejecucion/personal`);
}

export async function crearTrabajadorAction(_: EstadoPersonal, fd: FormData): Promise<EstadoPersonal> {
  const usuario = await requireSession();
  const proyectoId = texto(fd, "proyectoId");
  if (!proyectoId) return { error: "Elige la obra en la que trabajará." };
  let id: string;
  try {
    id = (await crearTrabajador(usuario, { ...datos(fd), proyectoId })).id;
  } catch (error) {
    return { error: mensajeError(error) };
  }
  revalidar(id, proyectoId);
  redirect(`/personal-obra/${id}?nuevo=1`);
}

export async function editarTrabajadorAction(_: EstadoPersonal, fd: FormData): Promise<EstadoPersonal> {
  const usuario = await requireSession();
  const id = texto(fd, "trabajadorId") ?? "";
  try {
    await editarTrabajador(usuario, id, datos(fd));
  } catch (error) {
    return { error: mensajeError(error) };
  }
  revalidar(id);
  return { ok: "Datos guardados." };
}

export async function asignarTrabajadorAction(_: EstadoPersonal, fd: FormData): Promise<EstadoPersonal> {
  const usuario = await requireSession();
  const trabajadorId = texto(fd, "trabajadorId") ?? "";
  const proyectoId = texto(fd, "proyectoId");
  if (!proyectoId) return { error: "Elige la obra." };
  if (!trabajadorId) return { error: "Elige al trabajador." };
  try {
    await asignarTrabajador(usuario, trabajadorId, proyectoId);
  } catch (error) {
    return { error: mensajeError(error) };
  }
  revalidar(trabajadorId, proyectoId);
  return { ok: "Asignado a la obra." };
}

export async function retirarDeObraAction(_: EstadoPersonal, fd: FormData): Promise<EstadoPersonal> {
  const usuario = await requireSession();
  const asignacionId = texto(fd, "asignacionId") ?? "";
  let r: Awaited<ReturnType<typeof retirarDeObra>>;
  try {
    r = await retirarDeObra(usuario, asignacionId, texto(fd, "motivo"));
  } catch (error) {
    return { error: mensajeError(error) };
  }
  revalidar(texto(fd, "trabajadorId"), texto(fd, "proyectoId"));
  return { ok: r.bajaPendiente ? "Retirado. Era su última obra activa: queda en «Baja IMSS pendiente»." : "Retirado de la obra. Sigue activo en su otra obra." };
}

export async function confirmarBajaAction(_: EstadoPersonal, fd: FormData): Promise<EstadoPersonal> {
  const usuario = await requireSession();
  try {
    await confirmarBajaImss(usuario, texto(fd, "bajaId") ?? "", texto(fd, "fechaEfectiva") ?? "");
  } catch (error) {
    return { error: mensajeError(error) };
  }
  revalidar(texto(fd, "trabajadorId"));
  return { ok: "Baja IMSS confirmada." };
}

const CAMPOS_ARCHIVO: TipoDocumento[] = ["foto", "ine-frente", "ine-reverso", "contrato"];

export async function subirDocumentosAction(_: EstadoPersonal, fd: FormData): Promise<EstadoPersonal> {
  const usuario = await requireSession();
  const trabajadorId = texto(fd, "trabajadorId") ?? "";
  const archivos: Partial<Record<TipoDocumento, ArchivoRecibido>> = {};
  for (const campo of CAMPOS_ARCHIVO) {
    const v = fd.get(campo);
    if (v instanceof File && v.size > 0) archivos[campo] = { bytes: new Uint8Array(await v.arrayBuffer()), nombre: v.name };
  }
  try {
    await guardarDocumentos(usuario, trabajadorId, archivos);
  } catch (error) {
    return { error: mensajeError(error) };
  }
  revalidar(trabajadorId);
  return { ok: "Documento guardado." };
}
