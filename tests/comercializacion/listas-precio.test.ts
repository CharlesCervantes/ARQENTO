import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { completarListas, precioConPorcentaje, precioEnLista } from "@/lib/comercializacion/listas-precio";

describe("precioConPorcentaje", () => {
  test("arriba y abajo con redondeo half-up al centavo", () => {
    assert.equal(precioConPorcentaje("100", "10"), "110.00");
    assert.equal(precioConPorcentaje("100", "-5"), "95.00");
    assert.equal(precioConPorcentaje("245.50", "7.5"), "263.91"); // 263.9125
    assert.equal(precioConPorcentaje("0.15", "-50"), "0.08"); // 0.075 → 0.08
    assert.equal(precioConPorcentaje("99.99", "+0"), "99.99");
    assert.equal(precioConPorcentaje("100", "12%"), "112.00");
  });

  test("entradas inválidas o resultado no positivo → null", () => {
    assert.equal(precioConPorcentaje("", "10"), null);
    assert.equal(precioConPorcentaje("100", "diez"), null);
    assert.equal(precioConPorcentaje("100", "-100"), null);
    assert.equal(precioConPorcentaje("100", "-150"), null);
    assert.equal(precioConPorcentaje("0.01", "-60"), null); // 0.004 → 0.00
    assert.equal(precioConPorcentaje("100", "10.123"), null);
  });
});

describe("listas", () => {
  test("nombres predeterminados y precio por lista", () => {
    assert.deepEqual(completarListas([{ posicion: 2, nombre: "Edificio" }]).map((l) => l.nombre), ["Precio A", "Edificio", "Precio C"]);
    const p = { precioVenta: "10.00", precioLista2: null, precioLista3: "9.00" };
    assert.deepEqual([precioEnLista(p, 1), precioEnLista(p, 2), precioEnLista(p, 3)], ["10.00", null, "9.00"]);
  });
});
