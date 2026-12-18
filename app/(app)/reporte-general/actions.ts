"use server";

import * as z from "zod";
import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/server/auth/dal";
import { cancelarLiquidacion, liquidarMovimiento } from "@/lib/server/reporte-general/liquidar";
import { resolverCoincidenciaAdministracionInterna } from "@/lib/server/reporte-general/administracion-interna";
import { generarRecibo, generarReciboSaldo } from "@/lib/server/control-de-obra/recibos";
import { generarReciboPersonal } from "@/lib/server/reporte-general/recibos-personal";
import { SinPermisoError, ValidacionError } from "@/lib/server/control-de-obra/proyectos";
import { RegistroNoEncontradoError } from "@/lib/server/control-de-obra/estructura-contractual";

function mensajeError(error: unknown): string {
  if (error instanceof z.ZodError) {
    return error.issues[0]?.message ?? "Datos inválidos.";
  }
  if (
    error instanceof SinPermisoError ||
    error instanceof ValidacionError ||
    error instanceof RegistroNoEncontradoError
  ) {
    return error.message;
  }
  if (error instanceof Error) return error.message;
  return "Ocurrió un error inesperado.";
}

function opcional(valor: FormDataEntryValue | null): string | null {
  const texto = typeof valor === "string" ? valor.trim() : "";
  return texto.length > 0 ? texto : null;
}

export type LiquidarFormState = { error?: string; guardado?: boolean } | undefined;

export async function liquidarMovimientoAction(
  movimientoId: string,
  _state: LiquidarFormState,
  formData: FormData
): Promise<LiquidarFormState> {
  const usuario = await requireSession();
  try {
    await liquidarMovimiento(usuario, movimientoId, {
      fechaPago: formData.get("fechaPago"),
      metodoPago: formData.get("metodoPago"),
      referenciaPago: opcional(formData.get("referenciaPago")),
      notasPago: opcional(formData.get("notasPago")),
    }, {
      montoPagado: opcional(formData.get("montoPagado")),
      decision: opcional(formData.get("decision")),
      pendienteMostrado: opcional(formData.get("pendienteMostrado")),
    });
  } catch (error) {
    return { error: mensajeError(error) };
  }
  revalidatePath("/reporte-general");
  return { guardado: true };
}

export type CancelarLiquidacionState = { error?: string; cancelada?: boolean } | undefined;

// Cancelar liquidación (diciembre 2026): el pago regresa a pendiente para
// volver a liquidarlo; motivo obligatorio.
export async function cancelarLiquidacionAction(
  movimientoId: string,
  _state: CancelarLiquidacionState,
  formData: FormData
): Promise<CancelarLiquidacionState> {
  const usuario = await requireSession();
  try {
    await cancelarLiquidacion(usuario, movimientoId, formData.get("motivo"));
  } catch (error) {
    return { error: mensajeError(error) };
  }
  revalidatePath("/reporte-general");
  return { cancelada: true };
}

export type GenerarReciboReporteState = { error?: string } | undefined;

// Mismo recibo que Contratistas → Expediente (generarRecibo: folio, snapshot y
// bitácora); solo cambia la pantalla que se revalida.
export async function generarReciboReporteAction(
  corteSemanalId: string,
  proyectoId: string,
  _state: GenerarReciboReporteState,
  _formData: FormData
): Promise<GenerarReciboReporteState> {
  const usuario = await requireSession();
  try {
    await generarRecibo(usuario, corteSemanalId);
  } catch (error) {
    return { error: mensajeError(error) };
  }
  revalidatePath("/reporte-general");
  revalidatePath(`/control-de-obra/${proyectoId}/ejecucion/contratistas`);
  return undefined;
}

// Recibo del pago de un saldo trasladado de un corte (diciembre 2026).
export async function generarReciboSaldoReporteAction(
  movimientoSaldoId: string,
  proyectoId: string,
  _state: GenerarReciboReporteState,
  _formData: FormData
): Promise<GenerarReciboReporteState> {
  const usuario = await requireSession();
  try {
    await generarReciboSaldo(usuario, movimientoSaldoId);
  } catch (error) {
    return { error: mensajeError(error) };
  }
  revalidatePath("/reporte-general");
  revalidatePath(`/control-de-obra/${proyectoId}/ejecucion/contratistas`);
  return undefined;
}

// Recibo de pagos de Personal / Administración (diciembre 2026): con lo que
// ya esté liquidado, por los montos realmente pagados.
export type GenerarReciboPersonalState = { error?: string; folio?: string } | undefined;

export async function generarReciboPersonalAction(
  beneficiarioId: string,
  semanaId: string,
  _state: GenerarReciboPersonalState,
  _formData: FormData
): Promise<GenerarReciboPersonalState> {
  const usuario = await requireSession();
  let folio: string;
  try {
    ({ folio } = await generarReciboPersonal(usuario, beneficiarioId, semanaId));
  } catch (error) {
    return { error: mensajeError(error) };
  }
  revalidatePath("/reporte-general");
  return { folio };
}

export type ResolverCoincidenciaState = { error?: string } | undefined;

// Administración interna en revisión por coincidir con un pago manual: el
// usuario decide si es el mismo pago (se cancela el automático) o son pagos
// distintos (pasa a Pendiente de pago).
export async function resolverCoincidenciaAction(
  movimientoId: string,
  _state: ResolverCoincidenciaState,
  formData: FormData
): Promise<ResolverCoincidenciaState> {
  const usuario = await requireSession();
  const decision = formData.get("decision");
  try {
    await resolverCoincidenciaAdministracionInterna(
      usuario,
      movimientoId,
      decision === "MISMO_PAGO" ? "MISMO_PAGO" : decision === "PAGOS_DISTINTOS" ? "PAGOS_DISTINTOS" : (String(decision) as "MISMO_PAGO")
    );
  } catch (error) {
    return { error: mensajeError(error) };
  }
  revalidatePath("/reporte-general");
  return undefined;
}
