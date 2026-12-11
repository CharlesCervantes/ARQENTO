// Pago que ampara un recibo de contratista (diciembre 2026). El recibo sigue
// mostrando la estimación completa («Total de esta estimación»), y además lo
// realmente pagado cuando no coincide: pago parcial con saldo a la semana
// siguiente, saldo cerrado sin pagar, pago de más o el recibo del saldo.
//
// La estimación se paga en una cadena de movimientos: el del corte (eslabón 0)
// y, si se trasladó saldo, cada movimiento SALDO_TRASLADADO que lo continúa.
// Un recibo corresponde a un eslabón: el del corte al 0, el de un saldo al suyo.

export type EslabonPago = {
  semanaNumero: number;
  semanaAnio: number;
  // Importe a pagar en ese movimiento (lo estimado, o el saldo trasladado).
  importe: number;
  liquidado: boolean;
  // Lo que realmente salió; null en un liquidado = se pagó el importe completo.
  montoPagado: number | null;
  resultado: "EXACTO" | "MAYOR" | "MENOR_CERRADO" | "MENOR_TRASLADADO" | null;
};

export type PagoRecibo = {
  totalEstimacion: number;
  pagadoAntes: number; // en recibos anteriores de la misma estimación
  // Lo de este recibo: pagado si ya se liquidó; si no, lo que falta pagar.
  esteRecibo: number;
  liquidado: boolean;
  // Lo que queda tras este pago y qué pasó con ello.
  diferencia: number;
  tipoDiferencia: "PENDIENTE_SIGUIENTE_SEMANA" | "CERRADO_SIN_PAGAR" | "PAGADO_DE_MAS" | null;
  semanaSiguiente: { numero: number; anio: number } | null;
  esSaldo: boolean;
  semanaPago: { numero: number; anio: number };
};

const r2 = (n: number) => Math.round(n * 100) / 100;

const pagadoDe = (e: EslabonPago) => (e.liquidado ? (e.montoPagado ?? e.importe) : 0);

// null = el recibo no necesita bloque de pago: es el del corte y se pagó
// exacto (o todavía no se paga), igual que siempre.
export function pagoDelRecibo(cadena: EslabonPago[], indice: number, totalEstimacion: number): PagoRecibo | null {
  const eslabon = cadena[indice];
  if (!eslabon) return null;
  const esSaldo = indice > 0;
  if (!esSaldo && (!eslabon.liquidado || eslabon.resultado === "EXACTO" || eslabon.resultado === null)) return null;

  const pagadoAntes = r2(cadena.slice(0, indice).reduce((s, e) => s + pagadoDe(e), 0));
  const esteRecibo = eslabon.liquidado ? r2(pagadoDe(eslabon)) : r2(eslabon.importe);
  const diferenciaBruta = r2(eslabon.importe - esteRecibo);
  const siguiente = cadena[indice + 1] ?? null;

  let tipoDiferencia: PagoRecibo["tipoDiferencia"] = null;
  if (eslabon.liquidado && diferenciaBruta !== 0) {
    if (diferenciaBruta < 0) tipoDiferencia = "PAGADO_DE_MAS";
    else tipoDiferencia = eslabon.resultado === "MENOR_TRASLADADO" ? "PENDIENTE_SIGUIENTE_SEMANA" : "CERRADO_SIN_PAGAR";
  }

  return {
    totalEstimacion: r2(totalEstimacion),
    pagadoAntes,
    esteRecibo,
    liquidado: eslabon.liquidado,
    diferencia: Math.abs(diferenciaBruta),
    tipoDiferencia,
    semanaSiguiente: tipoDiferencia === "PENDIENTE_SIGUIENTE_SEMANA" && siguiente ? { numero: siguiente.semanaNumero, anio: siguiente.semanaAnio } : null,
    esSaldo,
    semanaPago: { numero: eslabon.semanaNumero, anio: eslabon.semanaAnio },
  };
}
