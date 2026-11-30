"use server";

import { revalidatePath } from "next/cache";
import * as z from "zod";
import { requireSession } from "@/lib/server/auth/dal";
import { guardarCorteGastos } from "@/lib/server/configuracion/corte-gastos";
import { SinPermisoError, ValidacionError } from "@/lib/server/control-de-obra/proyectos";

export type CorteGastosFormState = { error?: string; guardado?: boolean } | undefined;

// La empresa y el permiso se resuelven en el servidor (guardarCorteGastos):
// aunque alguien envíe el formulario a mano, un rol sin permiso recibe error.
export async function guardarCorteGastosAction(
  _state: CorteGastosFormState,
  formData: FormData
): Promise<CorteGastosFormState> {
  const usuario = await requireSession();
  try {
    const quitar = formData.get("accion") === "quitar";
    await guardarCorteGastos(
      usuario,
      quitar ? { configurado: false } : { configurado: true, dia: formData.get("dia"), hora: formData.get("hora") }
    );
  } catch (error) {
    if (error instanceof SinPermisoError) return { error: "Solo Administración o Dirección pueden cambiar el corte de gastos." };
    if (error instanceof z.ZodError) return { error: error.issues[0]?.message ?? "Datos inválidos." };
    if (error instanceof ValidacionError) return { error: error.message };
    throw error;
  }
  revalidatePath("/configuracion");
  revalidatePath("/gastos");
  revalidatePath("/control-de-obra", "layout");
  return { guardado: true };
}
