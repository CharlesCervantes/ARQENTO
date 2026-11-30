// Liquidar con monto real (diciembre 2026): cálculo puro. Cifras ficticias.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  compararPago,
  diferenciaPago,
  importeEnTotales,
  leerMontoPagado,
  resolverLiquidacion,
} from "@/lib/reporte-general/liquidacion";

describe("monto pagado", () => {
  test("positivo y con hasta dos decimales", () => {
    assert.deepEqual(leerMontoPagado("2900"), { monto: 2900 });
    assert.deepEqual(leerMontoPagado("2,850.50"), { monto: 2850.5 });
    assert.ok("error" in leerMontoPagado(""));
    assert.ok("error" in leerMontoPagado("0"));
    assert.ok("error" in leerMontoPagado("-5"));
    assert.ok("error" in leerMontoPagado("10.001"));
    assert.ok("error" in leerMontoPagado("abc"));
    assert.ok("error" in leerMontoPagado(null));
  });
});

describe("resultado de la liquidación", () => {
  test("igual: liquida", () => {
    assert.equal(compararPago(2850, 2850.0), "EXACTO");
    assert.deepEqual(resolverLiquidacion(2850, 2850, null), { resultado: "EXACTO", saldoTrasladado: null });
  });
  test("mayor: liquida y deja visible la diferencia", () => {
    assert.deepEqual(resolverLiquidacion(2850, 2900, null), { resultado: "MAYOR", saldoTrasladado: null });
    assert.equal(diferenciaPago(2850, 2900), 50);
  });
  test("menor: exige decisión; cerrar o trasladar solo la diferencia", () => {
    assert.deepEqual(resolverLiquidacion(2850, 2000, null), { requiereDecision: true });
    assert.deepEqual(resolverLiquidacion(2850, 2000, "LIQUIDAR_CON_MONTO"), { resultado: "MENOR_CERRADO", saldoTrasladado: null });
    assert.deepEqual(resolverLiquidacion(2850, 2000, "PASAR_SALDO"), { resultado: "MENOR_TRASLADADO", saldoTrasladado: 850 });
    assert.deepEqual(resolverLiquidacion(0.3, 0.1, "PASAR_SALDO"), { resultado: "MENOR_TRASLADADO", saldoTrasladado: 0.2 });
  });
  test("totales: lo pagado una vez liquidado con monto; el importe en cualquier otro caso", () => {
    assert.equal(importeEnTotales({ importe: 2850, montoPagado: 2900, estatusPago: "LIQUIDADO" }), 2900);
    assert.equal(importeEnTotales({ importe: 2850, montoPagado: null, estatusPago: "LIQUIDADO" }), 2850);
    assert.equal(importeEnTotales({ importe: 2850, montoPagado: null, estatusPago: "PENDIENTE_PAGO" }), 2850);
  });
});
