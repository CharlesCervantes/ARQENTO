"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireSession } from "@/lib/server/auth/dal";
import { puedeVerUtilidades } from "@/lib/server/permisos";
import { registrarPagoEstimacion } from "@/lib/server/control-de-obra/financiero-cliente";
import { cancelarRetiroUtilidad, guardarSaldoInicialUtilidad, registrarRetiroUtilidad } from "@/lib/server/utilidades";

export type EstadoFormUtilidad = { error?: string; ok?: string } | undefined;

function mensajeError(error: unknown): string {
  if (error instanceof z.ZodError) return error.issues[0]?.message ?? "Datos inválidos.";
  if (error instanceof Error) return error.message;
  return "Ocurrió un error inesperado.";
}

const texto = (v: FormDataEntryValue | null) => (typeof v === "string" && v.trim() ? v.trim() : null);

function revalidar(proyectoId: string) {
  revalidatePath("/utilidades");
  revalidatePath(`/utilidades/${proyectoId}`);
}

/**
 * Pago del cliente a una estimación, desde el detalle de Utilidades. Es el
 * mismo registro que en Cliente / Cliente Priv. (registrarPagoEstimacion:
 * saldo, capa real, bitácora); los datos para Contabilidad se completan
 * después desde allá.
 */
export async function registrarPagoClienteAction(
  proyectoId: string,
  capaId: string,
  _estado: EstadoFormUtilidad,
  formData: FormData
): Promise<EstadoFormUtilidad> {
  const usuario = await requireSession();
  if (!puedeVerUtilidades(usuario)) return { error: "No tienes acceso a Utilidades." };
  try {
    await registrarPagoEstimacion(usuario, capaId, {
      monto: formData.get("monto"),
      fecha: formData.get("fecha"),
      referencia: texto(formData.get("referencia")),
      notas: texto(formData.get("notas")),
    });
  } catch (error) {
    return { error: mensajeError(error) };
  }
  revalidar(proyectoId);
  revalidatePath(`/control-de-obra/${proyectoId}`, "layout");
  revalidatePath("/dashboard");
  return { ok: "Pago registrado." };
}

export async function registrarRetiroAction(
  proyectoId: string,
  _estado: EstadoFormUtilidad,
  formData: FormData
): Promise<EstadoFormUtilidad> {
  const usuario = await requireSession();
  try {
    await registrarRetiroUtilidad(usuario, proyectoId, {
      monto: formData.get("monto"),
      fecha: formData.get("fecha"),
      metodoPago: formData.get("metodoPago"),
      notas: texto(formData.get("notas")),
    });
  } catch (error) {
    return { error: mensajeError(error) };
  }
  revalidar(proyectoId);
  return { ok: "Retiro registrado." };
}

export async function cancelarRetiroAction(
  proyectoId: string,
  retiroId: string,
  _estado: EstadoFormUtilidad,
  formData: FormData
): Promise<EstadoFormUtilidad> {
  const usuario = await requireSession();
  try {
    await cancelarRetiroUtilidad(usuario, retiroId, formData.get("motivo") ?? "");
  } catch (error) {
    return { error: mensajeError(error) };
  }
  revalidar(proyectoId);
  return { ok: "Retiro cancelado." };
}

export async function guardarSaldoInicialAction(
  proyectoId: string,
  _estado: EstadoFormUtilidad,
  formData: FormData
): Promise<EstadoFormUtilidad> {
  const usuario = await requireSession();
  try {
    await guardarSaldoInicialUtilidad(usuario, proyectoId, {
      cobradoSinIva: formData.get("cobradoSinIva"),
      pagado: formData.get("pagado"),
      fechaCorte: formData.get("fechaCorte"),
      notas: texto(formData.get("notas")),
    });
  } catch (error) {
    return { error: mensajeError(error) };
  }
  revalidar(proyectoId);
  return { ok: "Saldo inicial guardado." };
}
