"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireSession } from "@/lib/server/auth/dal";
import {
  cancelarMovimientoPrestamo,
  crearPartePrestamo,
  guardarPrestamosObraSemana,
  obtenerPagosParaPrestamo,
  registrarLiquidacion,
  registrarPrestamo,
  type DatosPrestamoObraSemana,
} from "@/lib/server/prestamos";

export type EstadoFormPrestamo = { error?: string; ok?: string } | undefined;

function mensajeError(error: unknown): string {
  if (error instanceof z.ZodError) return error.issues[0]?.message ?? "Datos inválidos.";
  if (error instanceof Error) return error.message;
  return "Ocurrió un error inesperado.";
}

const revalidar = () => {
  revalidatePath("/prestamos");
  revalidatePath("/reporte-general");
};

export async function registrarPrestamoAction(_e: EstadoFormPrestamo, formData: FormData): Promise<EstadoFormPrestamo> {
  const usuario = await requireSession();
  try {
    await registrarPrestamo(usuario, Object.fromEntries(formData));
  } catch (error) {
    return { error: mensajeError(error) };
  }
  revalidar();
  return { ok: "Préstamo registrado." };
}

export async function registrarLiquidacionAction(_e: EstadoFormPrestamo, formData: FormData): Promise<EstadoFormPrestamo> {
  const usuario = await requireSession();
  try {
    await registrarLiquidacion(usuario, Object.fromEntries(formData));
  } catch (error) {
    return { error: mensajeError(error) };
  }
  revalidar();
  return { ok: "Liquidación registrada." };
}

export async function cancelarMovimientoPrestamoAction(movimientoId: string, _e: EstadoFormPrestamo, formData: FormData): Promise<EstadoFormPrestamo> {
  const usuario = await requireSession();
  try {
    await cancelarMovimientoPrestamo(usuario, movimientoId, formData.get("motivo") ?? "");
  } catch (error) {
    return { error: mensajeError(error) };
  }
  revalidar();
  return { ok: "Movimiento cancelado." };
}

export async function crearParteAction(_e: EstadoFormPrestamo, formData: FormData): Promise<EstadoFormPrestamo> {
  const usuario = await requireSession();
  try {
    await crearPartePrestamo(usuario, Object.fromEntries(formData));
  } catch (error) {
    return { error: mensajeError(error) };
  }
  revalidar();
  return { ok: "Parte agregada." };
}

// Reporte General ----------------------------------------------------------

export async function cargarPagosPrestamoAction(
  proyectoId: string,
  semanaId: string
): Promise<{ datos?: DatosPrestamoObraSemana; error?: string }> {
  const usuario = await requireSession();
  try {
    return { datos: await obtenerPagosParaPrestamo(usuario, proyectoId, semanaId) };
  } catch (error) {
    return { error: mensajeError(error) };
  }
}

export async function guardarPrestamosObraAction(
  proyectoId: string,
  semanaId: string,
  asignaciones: { movimientoSemanalId: string; valorParte: string; monto: number }[]
): Promise<EstadoFormPrestamo> {
  const usuario = await requireSession();
  try {
    const r = await guardarPrestamosObraSemana(usuario, proyectoId, semanaId, asignaciones);
    revalidar();
    return { ok: r.cambios ? `Guardado: ${r.prestamos} préstamo${r.prestamos === 1 ? "" : "s"}.` : "Sin cambios." };
  } catch (error) {
    return { error: mensajeError(error) };
  }
}
