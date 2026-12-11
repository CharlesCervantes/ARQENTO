// Pago que ampara un recibo de contratista (diciembre 2026). Caso real:
// estimación de $149,361.49, se liquidan $75,000 y el resto pasa a la semana
// siguiente.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { pagoDelRecibo, type EslabonPago } from "@/lib/control-de-obra/pago-recibo";

const e = (semanaNumero: number, importe: number, liquidado: boolean, montoPagado: number | null, resultado: EslabonPago["resultado"]): EslabonPago => ({
  semanaNumero,
  semanaAnio: 2026,
  importe,
  liquidado,
  montoPagado,
  resultado,
});

describe("pagoDelRecibo", () => {
  test("pago exacto o sin pagar: el recibo del corte queda como siempre", () => {
    assert.equal(pagoDelRecibo([e(50, 1000, true, 1000, "EXACTO")], 0, 1000), null);
    assert.equal(pagoDelRecibo([e(50, 1000, true, null, null)], 0, 1000), null);
    assert.equal(pagoDelRecibo([e(50, 1000, false, null, null)], 0, 1000), null);
  });

  test("pago parcial con saldo a la semana siguiente", () => {
    const cadena = [e(50, 149361.49, true, 75000, "MENOR_TRASLADADO"), e(51, 74361.49, false, null, null)];
    const p = pagoDelRecibo(cadena, 0, 149361.49)!;
    assert.equal(p.esteRecibo, 75000);
    assert.equal(p.pagadoAntes, 0);
    assert.equal(p.diferencia, 74361.49);
    assert.equal(p.tipoDiferencia, "PENDIENTE_SIGUIENTE_SEMANA");
    assert.deepEqual(p.semanaSiguiente, { numero: 51, anio: 2026 });
    assert.equal(p.esSaldo, false);
  });

  test("recibo del saldo: antes de pagarse y ya pagado", () => {
    const pendiente = [e(50, 149361.49, true, 75000, "MENOR_TRASLADADO"), e(51, 74361.49, false, null, null)];
    const p1 = pagoDelRecibo(pendiente, 1, 149361.49)!;
    assert.equal(p1.esSaldo, true);
    assert.equal(p1.liquidado, false);
    assert.equal(p1.pagadoAntes, 75000);
    assert.equal(p1.esteRecibo, 74361.49);
    assert.equal(p1.tipoDiferencia, null);
    const pagado = [e(50, 149361.49, true, 75000, "MENOR_TRASLADADO"), e(51, 74361.49, true, 74361.49, "EXACTO")];
    const p2 = pagoDelRecibo(pagado, 1, 149361.49)!;
    assert.equal(p2.liquidado, true);
    assert.equal(p2.esteRecibo, 74361.49);
    assert.equal(p2.diferencia, 0);
    assert.deepEqual(p2.semanaPago, { numero: 51, anio: 2026 });
  });

  test("saldo cerrado sin pagar y pago de más", () => {
    const cerrado = pagoDelRecibo([e(50, 1000, true, 800, "MENOR_CERRADO")], 0, 1000)!;
    assert.equal(cerrado.tipoDiferencia, "CERRADO_SIN_PAGAR");
    assert.equal(cerrado.diferencia, 200);
    const mayor = pagoDelRecibo([e(50, 1000, true, 1100, "MAYOR")], 0, 1000)!;
    assert.equal(mayor.tipoDiferencia, "PAGADO_DE_MAS");
    assert.equal(mayor.diferencia, 100);
  });
});
