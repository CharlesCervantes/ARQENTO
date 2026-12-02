import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { importesBase, resumenPdfEstimacion, tasasDeTrabajos, baseDeImporteCongelado, desgloseRenglonPrivado, desgloseGastos, tasaComun } from "@/lib/control-de-obra/presentacion-estimacion-privada";

const CASO = {
  esquemaContractual: "ADMINISTRACION" as const,
  subtotalTrabajos: 10800,
  administracionTrabajos: 1944,
  gastosCobrables: 6691,
  administracionGastos: 1204.38,
  porcentajeAdministracionGastos: 18,
  aplicaIVA: true,
  porcentajeIVA: 16,
  montoIVA: 3302.3,
  total: 23941.68,
};

describe("Presentación de la estimación privada", () => {
  test("el resumen del PDF: estimación y gastos con administración, IVA solo si aplica, y suma el total", () => {
    const lineas = resumenPdfEstimacion(CASO);
    assert.deepEqual(lineas, [
      { etiqueta: "Estimación con administración", monto: 12744 },
      { etiqueta: "Gastos con administración", monto: 7895.38 },
      { etiqueta: "IVA (16%)", monto: 3302.3 },
    ]);
    assert.equal(Math.round(lineas.reduce((t, l) => t + l.monto, 0) * 100) / 100, CASO.total);
  });

  test("Precio Alzado rotula utilidad; sin IVA quedan solo los 2 renglones", () => {
    const lineas = resumenPdfEstimacion({
      ...CASO, esquemaContractual: "PRECIO_ALZADO" as never, gastosCobrables: 0, administracionGastos: 0, aplicaIVA: false, montoIVA: 0, total: 12744,
    });
    assert.deepEqual(lineas.map((l) => l.etiqueta), ["Estimación con utilidad", "Gastos con utilidad"]);
  });

  test("gastos: Adm. por línea suma exactamente la administración emitida", () => {
    const filas = desgloseGastos([1000, 2345.67, 3345.33], 1204.38);
    assert.equal(Math.round(filas.reduce((t, f) => t + f.cargo, 0) * 100) / 100, 1204.38);
    for (const f of filas) assert.equal(Math.round((f.importe + f.cargo) * 100) / 100, f.total);
    assert.equal(filas[0].cargo, 180);
    assert.deepEqual(desgloseGastos([500], 0), [{ importe: 500, cargo: 0, total: 500 }]);
  });

  test("tasa común para el encabezado, o null si hay varias", () => {
    assert.equal(tasaComun([18, 18]), 18);
    assert.equal(tasaComun([18, 12]), null);
  });

  test("importes en base: P.U. sin administración × cantidad, con acumulado histórico", () => {
    assert.deepEqual(
      importesBase({ precioUnitarioBase: 950, cantidadContratada: 8, cantidadEstaSemana: 4, cantidadAcumulada: 8, cantidadPorEjercer: 0 }),
      { importeContratado: 7600, importeEstaSemana: 3800, importeAcumulado: 7600, importePorEjercer: 0 }
    );
  });

  test("tasa única o desglose por tasa", () => {
    const fila = (precioUnitarioBase: number, porcentajeAplicado: number | null) => ({ precioUnitarioBase, cantidadEstaSemana: 1, porcentajeAplicado });
    assert.deepEqual(tasasDeTrabajos([fila(5000, 18), fila(2000, 18)]), [{ porcentaje: 18, base: 7000, monto: 1260 }]);
    assert.deepEqual(tasasDeTrabajos([fila(950, 15), fila(5000, 18)]).map((t) => [t.porcentaje, t.base, t.monto]), [[18, 5000, 900], [15, 950, 142.5]]);
  });
});

describe("importes fijados por capa (cantidad estimada por capa)", () => {
  const emitida = { precioUnitarioBase: 381.15, precioUnitario: 426.89, porcentajeAplicado: 12 };
  test("una fila emitida normal conserva P.U. base × cantidad exacto", () => {
    const calculado = 381.15 * 1000;
    const importe = Math.round(calculado * 1.12 * 100) / 100;
    assert.equal(baseDeImporteCongelado({ ...emitida, calculado, importe }), calculado);
  });
  test("un importe fijado no se recalcula como P.U. × cantidad", () => {
    const base = baseDeImporteCongelado({ calculado: 5500 * 1.090909, importe: 6720, precioUnitarioBase: 5500, precioUnitario: 6160, porcentajeAplicado: 12 });
    assert.equal(Math.round(base * 100) / 100, 6000);
  });
  test("sin administración, el importe congelado ya es la base", () => {
    assert.equal(baseDeImporteCongelado({ calculado: 100, importe: 150, precioUnitarioBase: 100, precioUnitario: 100, porcentajeAplicado: null }), 150);
  });
  test("las tasas de trabajos usan el importe base de la capa si está fijado", () => {
    const [t] = tasasDeTrabajos([{ precioUnitarioBase: 5500, cantidadEstaSemana: 1, porcentajeAplicado: 12, importeEstaSemanaBase: 6000 }]);
    assert.equal(t.base, 6000);
    assert.equal(Math.round(t.monto), 720);
  });

  test("renglón del PDF privado: Importe, Adm. y Total por separado (JOR 4 × $950 al 18%)", () => {
    // Caso real reportado: 4 × 950 = 3,800; Adm. 18% = 684; Total 4,484.
    assert.deepEqual(desgloseRenglonPrivado({ importeEstaSemanaBase: 3800, importeEstaSemana: 4484 }), {
      importe: 3800,
      cargo: 684,
      total: 4484,
    });
    // Con decimales flotantes, Importe + Adm. cuadra en centavos con el Total.
    const d = desgloseRenglonPrivado({ importeEstaSemanaBase: 1000 / 3, importeEstaSemana: (1000 / 3) * 1.18 });
    assert.equal(Math.round((d.importe + d.cargo) * 100), Math.round(d.total * 100));
  });
});
