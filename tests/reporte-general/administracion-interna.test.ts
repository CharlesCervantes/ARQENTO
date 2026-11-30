// Administración interna por obra (diciembre 2026): cálculo puro del reparto.
// Cifras ficticias; el ejemplo de Villas usa los porcentajes de prueba del
// requerimiento (28.5 % y 6.5 %).
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  calcularReparto,
  centavos,
  mismosParticipantes,
  porcentajeDisponible,
  totalAsignado,
  validarParticipantes,
  versionVigente,
} from "@/lib/reporte-general/administracion-interna";

const andres = { beneficiarioId: "andres", porcentaje: 28.5 };
const charles = { beneficiarioId: "charles", porcentaje: 6.5 };

describe("reparto", () => {
  test("Villas: $10,000 de administración → Andrés $2,850 y Charles $650; el 65 % no genera pago", () => {
    const { base, reparto } = calcularReparto([{ id: "c43", tipo: "ARQENTO" as const, numero: 43, administracion: 10000 }], [andres, charles]);
    assert.equal(base, 10000);
    assert.deepEqual(reparto, [
      { beneficiarioId: "andres", porcentaje: 28.5, importe: 2850 },
      { beneficiarioId: "charles", porcentaje: 6.5, importe: 650 },
    ]);
    assert.equal(porcentajeDisponible([andres, charles]), 65);
    assert.equal(totalAsignado([andres, charles]), 35);
  });

  test("más de una estimación General en la semana: se suman las administraciones antes de repartir", () => {
    const { base, reparto } = calcularReparto(
      [
        { id: "a", tipo: "ARQENTO" as const, numero: 43, administracion: 6000.1 },
        { id: "b", tipo: "ARQENTO" as const, numero: 44, administracion: 3999.9 },
      ],
      [andres]
    );
    assert.equal(base, 10000);
    assert.equal(reparto[0].importe, 2850);
  });

  test("redondeo a centavos por persona", () => {
    const { reparto } = calcularReparto([{ id: "a", tipo: "ARQENTO" as const, numero: 1, administracion: 1234.57 }], [
      { beneficiarioId: "x", porcentaje: 33.3333 },
    ]);
    assert.equal(reparto[0].importe, 411.52); // 411.5229…
    assert.equal(centavos(2.675), 2.68);
  });

  test("sin estimación o con administración en cero no hay pagos", () => {
    assert.deepEqual(calcularReparto([], [andres]).reparto, []);
    assert.deepEqual(calcularReparto([{ id: "a", tipo: "ARQENTO" as const, numero: 1, administracion: 0 }], [andres]).reparto, []);
  });
});

describe("validación", () => {
  test("acepta lista vacía, porcentajes con decimales y suma menor o igual a 100", () => {
    assert.equal(validarParticipantes([]), null);
    assert.equal(validarParticipantes([andres, charles]), null);
    assert.equal(validarParticipantes([andres, { beneficiarioId: "otro", porcentaje: 71.5 }]), null);
  });
  test("rechaza porcentaje 0 o negativo, duplicados y suma mayor a 100", () => {
    assert.match(validarParticipantes([{ beneficiarioId: "a", porcentaje: 0 }])!, /mayor a 0/);
    assert.match(validarParticipantes([{ beneficiarioId: "a", porcentaje: -1 }])!, /mayor a 0/);
    assert.match(validarParticipantes([andres, { ...andres, porcentaje: 1 }])!, /más de una vez/);
    assert.match(validarParticipantes([andres, { beneficiarioId: "otro", porcentaje: 71.5001 }])!, /superar el 100/);
    assert.match(validarParticipantes([{ beneficiarioId: "a", porcentaje: 1.00001 }])!, /4 decimales/);
    assert.match(validarParticipantes([{ beneficiarioId: "", porcentaje: 1 }])!, /Selecciona/);
  });
  test("mismos participantes sin importar el orden", () => {
    assert.ok(mismosParticipantes([andres, charles], [charles, { beneficiarioId: "andres", porcentaje: 28.5 }]));
    assert.ok(!mismosParticipantes([andres], [{ beneficiarioId: "andres", porcentaje: 28.4 }]));
  });
});

describe("versión vigente por semana", () => {
  const v1 = { id: "v1", fechaDesde: new Date(Date.UTC(2026, 10, 2)) };
  const v2 = { id: "v2", fechaDesde: new Date(Date.UTC(2026, 10, 16)) };
  test("cada semana usa la última versión que ya había entrado en vigor", () => {
    assert.equal(versionVigente([v2, v1], new Date(Date.UTC(2026, 9, 26))), null);
    assert.equal(versionVigente([v2, v1], new Date(Date.UTC(2026, 10, 2)))?.id, "v1");
    assert.equal(versionVigente([v2, v1], new Date(Date.UTC(2026, 10, 9)))?.id, "v1");
    assert.equal(versionVigente([v2, v1], new Date(Date.UTC(2026, 10, 16)))?.id, "v2");
  });
});
