// Liquidar con monto real (diciembre 2026) — cálculo puro, compartido por el
// modal de Reporte General, el servidor y las pruebas. Todo se compara en
// centavos enteros.

export type ComparacionPago = "EXACTO" | "MAYOR" | "MENOR";
export type DecisionPagoMenor = "LIQUIDAR_CON_MONTO" | "PASAR_SALDO";
export type ResultadoLiquidacion = "EXACTO" | "MAYOR" | "MENOR_CERRADO" | "MENOR_TRASLADADO";

export const aCentavos = (x: number) => Math.round((x + Math.sign(x) * 1e-9) * 100);
export const deCentavos = (c: number) => c / 100;

// «Monto pagado» como texto del formulario: positivo, hasta dos decimales.
// Devuelve el monto o un mensaje de error.
export function leerMontoPagado(texto: unknown): { monto: number } | { error: string } {
  const limpio = typeof texto === "string" ? texto.trim().replace(/,/g, "") : typeof texto === "number" ? String(texto) : "";
  if (!limpio) return { error: "Captura el monto pagado." };
  if (!/^\d+(\.\d{1,2})?$/.test(limpio)) return { error: "El monto pagado debe ser un número positivo con hasta dos decimales." };
  const monto = Number(limpio);
  if (!(monto > 0)) return { error: "El monto pagado debe ser mayor a 0." };
  if (monto >= 1e12) return { error: "El monto pagado es demasiado grande." };
  return { monto };
}

export function compararPago(pendiente: number, montoPagado: number): ComparacionPago {
  const p = aCentavos(pendiente);
  const m = aCentavos(montoPagado);
  if (m === p) return "EXACTO";
  return m > p ? "MAYOR" : "MENOR";
}

export function diferenciaPago(pendiente: number, montoPagado: number): number {
  return deCentavos(aCentavos(montoPagado) - aCentavos(pendiente));
}

// Qué se registra según el monto y la decisión. Al pagar menos sin decisión no
// se registra nada: el usuario tiene que elegir.
export function resolverLiquidacion(
  pendiente: number,
  montoPagado: number,
  decision: DecisionPagoMenor | null
): { resultado: ResultadoLiquidacion; saldoTrasladado: number | null } | { requiereDecision: true } {
  const comparacion = compararPago(pendiente, montoPagado);
  if (comparacion === "EXACTO") return { resultado: "EXACTO", saldoTrasladado: null };
  if (comparacion === "MAYOR") return { resultado: "MAYOR", saldoTrasladado: null };
  if (!decision) return { requiereDecision: true };
  if (decision === "LIQUIDAR_CON_MONTO") return { resultado: "MENOR_CERRADO", saldoTrasladado: null };
  return { resultado: "MENOR_TRASLADADO", saldoTrasladado: deCentavos(aCentavos(pendiente) - aCentavos(montoPagado)) };
}

// Dinero que realmente salió por un movimiento liquidado. Un movimiento
// liquidado antes de este cambio (sin montoPagado) se pagó por su importe.
export function montoRealPagado(m: { importe: number; montoPagado: number | null }): number {
  return m.montoPagado ?? m.importe;
}

// Importe con el que un movimiento cuenta en los totales de su semana: lo
// realmente pagado si ya se liquidó con monto, su importe en cualquier otro
// caso. Así un saldo trasladado aparece una sola vez (en la semana a la que
// pasó) y un pago mayor cuenta completo.
export function importeEnTotales(m: { importe: number; montoPagado: number | null; estatusPago: string | null }): number {
  return m.estatusPago === "LIQUIDADO" && m.montoPagado !== null ? m.montoPagado : m.importe;
}
