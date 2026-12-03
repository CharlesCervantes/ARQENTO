// Utilidades por obra (diciembre 2026): fórmulas puras, con cifras reales de
// obras (diciembre 2026) como casos.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  categoriaMovimiento,
  categoriasEnCero,
  cobroDeEstimacion,
  estadoPago,
  resumenUtilidad,
  sinIva,
  sumarResumenes,
  type MovimientoPagoUtilidad,
} from "@/lib/utilidades/calculo";

const mov = (p: Partial<MovimientoPagoUtilidad>): MovimientoPagoUtilidad => ({
  id: "m",
  origen: "CORTE_CONTRATISTA",
  movimientoOrigenSaldoId: null,
  estatusPago: "LIQUIDADO",
  importe: 100,
  montoPagado: null,
  ...p,
});

describe("cobro de una estimación", () => {
  test("quita el IVA en la proporción de la capa y separa lo por cobrar", () => {
    const c = cobroDeEstimacion({ total: 116, iva: 16, cobrado: 58 });
    assert.deepEqual(c, { cobrado: 58, cobradoSinIva: 50, ivaCobrado: 8, porCobrar: 58, porCobrarSinIva: 50 });
  });
  test("sin IVA no cambia nada; cobrado de más no da por cobrar negativo", () => {
    assert.equal(sinIva(100, 100, 0), 100);
    assert.equal(cobroDeEstimacion({ total: 100, iva: 0, cobrado: 120 }).porCobrar, 0);
  });
});

describe("pagos de la obra", () => {
  test("liquidado o con fondo puente cuenta lo realmente pagado; pendiente va a por pagar", () => {
    assert.deepEqual(estadoPago(mov({ montoPagado: 1700 })), { estado: "PAGADO", monto: 1700 });
    assert.deepEqual(estadoPago(mov({ estatusPago: "PAGADO_PUENTE" })), { estado: "PAGADO", monto: 100 });
    assert.deepEqual(estadoPago(mov({ estatusPago: "PENDIENTE_PAGO" })), { estado: "PENDIENTE", monto: 100 });
    assert.equal(estadoPago(mov({ estatusPago: "SIN_MOVIMIENTO" })).estado, "NO_CUENTA");
  });
  test("un saldo trasladado toma la categoría del pago original", () => {
    const original = mov({ id: "a", origen: "REPOSICION_GASTOS" });
    const saldo1 = mov({ id: "b", origen: "SALDO_TRASLADADO", movimientoOrigenSaldoId: "a" });
    const saldo2 = mov({ id: "c", origen: "SALDO_TRASLADADO", movimientoOrigenSaldoId: "b" });
    const porId = new Map([original, saldo1, saldo2].map((m) => [m.id, m]));
    assert.equal(categoriaMovimiento(saldo2, porId), "GASTOS");
    assert.equal(categoriaMovimiento(mov({ origen: "NOMINA" }), porId), "NOMINA");
    assert.equal(categoriaMovimiento(mov({ origen: "MANUAL" }), porId), "OTROS");
  });
});

describe("resumen de una obra", () => {
  // CIENEGA al 3-dic-2026: Est. 1 y 2 cobradas, 3 y 4 por cobrar; S46–S48 liquidadas, S49 pendiente.
  const cienega = resumenUtilidad({
    cobros: [
      cobroDeEstimacion({ total: 40572.94, iva: 5596.27, cobrado: 40572.94 }),
      cobroDeEstimacion({ total: 26283.15, iva: 3625.26, cobrado: 0 }),
      cobroDeEstimacion({ total: 6025.72, iva: 831.13, cobrado: 0 }),
    ],
    pagado: { ...categoriasEnCero(), MANO_OBRA: 19300, GASTOS: 29515.11 },
    porPagar: 4202.19,
    retirado: 0,
    saldoInicial: null,
  });
  test("utilidad real negativa mientras el cliente no paga; disponible en cero", () => {
    assert.equal(cienega.ingresoNeto, 34976.67);
    assert.equal(cienega.egresos, 48815.11);
    assert.equal(cienega.utilidadReal, -13838.44);
    assert.equal(cienega.disponible, 0);
    assert.equal(cienega.porCobrar, 27852.48);
    assert.equal(cienega.proyectada, 9811.85);
  });

  test("retiros restan del disponible; un retiro de más lo deja negativo", () => {
    const base = { cobros: [cobroDeEstimacion({ total: 112712.12, iva: 0, cobrado: 112712.12 })], pagado: { ...categoriasEnCero(), MANO_OBRA: 80500 }, porPagar: 0, saldoInicial: null };
    assert.equal(resumenUtilidad({ ...base, retirado: 0 }).disponible, 32212.12);
    assert.equal(resumenUtilidad({ ...base, retirado: 30000 }).disponible, 2212.12);
    assert.equal(resumenUtilidad({ ...base, retirado: 40000 }).disponible, -7787.88);
    assert.equal(resumenUtilidad({ ...base, retirado: 0 }).margen?.toFixed(3), "0.286");
  });

  test("el saldo inicial de una obra migrada suma a ingresos y egresos", () => {
    const r = resumenUtilidad({ cobros: [], pagado: categoriasEnCero(), porPagar: 0, retirado: 0, saldoInicial: { cobradoSinIva: 1000, pagado: 700 } });
    assert.deepEqual([r.ingresoNeto, r.egresos, r.utilidadReal, r.cobradoSinIva], [1000, 700, 300, 0]);
  });

  test("totales: una obra en negativo resta a la utilidad pero no al disponible", () => {
    const asador = resumenUtilidad({ cobros: [cobroDeEstimacion({ total: 112712.12, iva: 0, cobrado: 112712.12 })], pagado: { ...categoriasEnCero(), MANO_OBRA: 80500 }, porPagar: 0, retirado: 0, saldoInicial: null });
    const ladera = resumenUtilidad({ cobros: [cobroDeEstimacion({ total: 26910, iva: 0, cobrado: 26910 })], pagado: { ...categoriasEnCero(), MANO_OBRA: 18000 }, porPagar: 0, retirado: 0, saldoInicial: null });
    const t = sumarResumenes([asador, ladera, cienega]);
    assert.equal(t.utilidadReal, 27283.68);
    assert.equal(t.disponible, 41122.12);
    assert.equal(t.ingresoNeto, 174598.79);
  });
});
