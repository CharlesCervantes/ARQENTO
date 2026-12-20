"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import * as z from "zod";
import { requireSession } from "@/lib/server/auth/dal";
import {
  crearProyecto,
  editarProyecto,
  cambiarEstatusProyecto,
  eliminarProyecto,
  SinPermisoError,
  ProyectoNoEncontradoError,
} from "@/lib/server/control-de-obra/proyectos";
import { ValidacionError } from "@/lib/server/control-de-obra/proyectos";
import { db } from "@/lib/server/db";

// Sección «Administración interna» del formulario (JSON). Ausente = el
// formulario no la mostró (sin permiso o tipo Oficina): no se toca nada.
function administracionInternaDesdeFormData(formData: FormData): string | undefined {
  const valor = formData.get("administracionInterna");
  return typeof valor === "string" && valor.length > 0 ? valor : undefined;
}

export type FormState = { error?: string } | undefined;

// Proyectos recuerda la última vista elegida (tarjetas/lista) por usuario
// (diciembre 2026). Solo guarda una preferencia propia; no cambia nada más.
export async function guardarVistaProyectosAction(vista: string): Promise<void> {
  const usuario = await requireSession();
  if (vista !== "tarjetas" && vista !== "lista") return;
  await db.usuario.update({ where: { id: usuario.id }, data: { vistaProyectos: vista } });
}

function mensajeError(error: unknown): string {
  if (error instanceof z.ZodError) {
    return error.issues[0]?.message ?? "Datos inválidos.";
  }
  if (error instanceof SinPermisoError || error instanceof ProyectoNoEncontradoError || error instanceof ValidacionError) {
    return error.message;
  }
  if (error instanceof Error) return error.message;
  return "Ocurrió un error inesperado.";
}

function opcional(valor: FormDataEntryValue | null): string | null {
  const texto = typeof valor === "string" ? valor.trim() : "";
  return texto.length > 0 ? texto : null;
}

function datosDesdeFormData(formData: FormData) {
  return {
    nombre: formData.get("nombre"),
    tipo: formData.get("tipo") || "FORMAL",
    // Siempre viene el selector: vacío = sin cliente.
    clienteObraId: (formData.get("clienteObraId") as string | null) ?? undefined,
    clienteNuevoNombre: opcional(formData.get("clienteNuevoNombre")),
    clienteNuevoRazonSocial: opcional(formData.get("clienteNuevoRazonSocial")),
    ubicacion: opcional(formData.get("ubicacion")),
    numeroContrato: opcional(formData.get("numeroContrato")),
    descripcion: opcional(formData.get("descripcion")),
    notas: opcional(formData.get("notas")),
    fechaInicio: opcional(formData.get("fechaInicio")),
    fechaEstimadaTermino: opcional(formData.get("fechaEstimadaTermino")),
    esquemaContractual: opcional(formData.get("esquemaContractual")),
    porcentajeUtilidadDefault: opcional(formData.get("porcentajeUtilidadDefault")),
    porcentajeAdministracionDefault: opcional(
      formData.get("porcentajeAdministracionDefault")
    ),
    porcentajeAdministracionPrivadoDefault: opcional(
      formData.get("porcentajeAdministracionPrivadoDefault")
    ),
    supervisorUsuarioId: opcional(formData.get("supervisorUsuarioId")),
  };
}

export async function crearProyectoAction(
  _state: FormState,
  formData: FormData
): Promise<FormState> {
  const usuario = await requireSession();

  try {
    await crearProyecto(usuario, datosDesdeFormData(formData), administracionInternaDesdeFormData(formData));
  } catch (error) {
    return { error: mensajeError(error) };
  }

  revalidatePath("/control-de-obra");
  revalidatePath("/reporte-general");
  redirect("/control-de-obra");
}

export async function editarProyectoAction(
  id: string,
  _state: FormState,
  formData: FormData
): Promise<FormState> {
  const usuario = await requireSession();
  const confirmarEsquemaConDatos = formData.get("confirmarEsquemaConDatos") === "on";

  try {
    await editarProyecto(
      usuario,
      id,
      datosDesdeFormData(formData),
      confirmarEsquemaConDatos,
      administracionInternaDesdeFormData(formData)
    );
  } catch (error) {
    return { error: mensajeError(error) };
  }

  revalidatePath("/control-de-obra");
  revalidatePath("/reporte-general");
  revalidatePath(`/control-de-obra/${id}`);
  redirect(`/control-de-obra/${id}`);
}

export async function cambiarEstatusAction(id: string, estatus: string) {
  const usuario = await requireSession();
  await cambiarEstatusProyecto(usuario, id, estatus);
  revalidatePath("/control-de-obra");
}

// Mismo patrón de "distingue éxito de no-enviado" que editarConceptoPrivadoAction
// (ver app/(app)/control-de-obra/[id]/actions.ts) — el modal de confirmación
// necesita saber cuándo cerrarse solo.
export type EliminarProyectoFormState = { error?: string; eliminado?: boolean } | undefined;

export async function eliminarProyectoAction(
  id: string,
  _state: EliminarProyectoFormState,
  _formData: FormData
): Promise<EliminarProyectoFormState> {
  const usuario = await requireSession();
  try {
    await eliminarProyecto(usuario, id);
  } catch (error) {
    return { error: mensajeError(error) };
  }
  revalidatePath("/control-de-obra");
  return { eliminado: true };
}
