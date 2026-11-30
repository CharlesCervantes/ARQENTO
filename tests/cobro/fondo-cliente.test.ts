// Cálculo puro del fondo del cliente (lib/control-de-obra/fondo-cliente.ts),
// diciembre 2026: fondo normal compartido y fondo anterior a ARQENTO solo
// de Privado. Cifras ficticias.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  aplicacionesHistoricasPendientes,
  disponibleParaHistorico,
  fondoCubierto,
  situacionFondo,
  type MovimientoFondo,
} from "@/lib/control-de-obra/fondo-cliente";

const aporte = (monto: number, modalidadHistorica: MovimientoFondo["modalidadHistorica"] = null): MovimientoFondo => ({ tipo: "APORTACION_FONDO", monto, modalidadHistorica });
const aplic = (monto: number, capaAplicacion: "OPERATIVO" | "PRIVADO" | null, estimacionExternaId: string | null = null): MovimientoFondo => ({
  tipo: "APLICACION_ESTIMACION", monto, capaAplicacion, estimacionExternaId,
});

describe("situacionFondo", () => {
  test("sin fondo histórico: igual que antes, una sola cifra para ambas capas", () => {
    const s = situacionFondo([aporte(10000), aplic(3000, "OPERATIVO"), aplic(2000, "PRIVADO"), aplic(500, null)]);
    assert.deepEqual(s.privado, { aportado: 10000, aplicado: 5500, disponible: 4500 });
    assert.deepEqual(s.operativo, { aportado: 10000, aplicado: 5500, disponible: 4500 });
    assert.equal(s.historico.modalidad, null);
  });

  test("fondo histórico: solo Privado lo ve y lo usa; General no", () => {
    const s = situacionFondo([aporte(100000, "SALDO_AL_CORTE")]);
    assert.deepEqual(s.privado, { aportado: 100000, aplicado: 0, disponible: 100000 });
    assert.deepEqual(s.operativo, { aportado: 0, aplicado: 0, disponible: 0 });
  });

  test("con ambos: Privado consume primero el histórico; General solo el normal", () => {
    // 50,000 históricos + 10,000 normales; Privado aplica 55,000 → 5,000 salen del normal.
    const s = situacionFondo([aporte(50000, "SALDO_AL_CORTE"), aporte(10000), aplic(55000, "PRIVADO")]);
    assert.equal(s.privado.disponible, 5000);
    assert.equal(s.operativo.disponible, 5000);
    // General aplica 5,000 más: ya no queda nada en ninguna capa.
    const t = situacionFondo([aporte(50000, "SALDO_AL_CORTE"), aporte(10000), aplic(55000, "PRIVADO"), aplic(5000, "OPERATIVO")]);
    assert.deepEqual([t.privado.disponible, t.operativo.disponible], [0, 0]);
  });

  test("aplicaciones al histórico importado cuentan como Privado y como histórico aplicado", () => {
    const s = situacionFondo([aporte(16000, "FONDO_TOTAL_HISTORICO"), aplic(9000, null, "ext-1")]);
    assert.equal(s.historico.aplicadoHistorico, 9000);
    assert.equal(s.privado.disponible, 7000);
    assert.equal(s.operativo.disponible, 0);
    assert.equal(disponibleParaHistorico(s), 7000);
    assert.equal(disponibleParaHistorico(situacionFondo([aporte(5000, "SALDO_AL_CORTE")])), 0, "el saldo al corte nunca se aplica al histórico");
  });

  test("fondoCubierto: General no puede haber consumido fondo histórico", () => {
    assert.equal(fondoCubierto([aporte(1000), aplic(1000, "OPERATIVO")]), true);
    assert.equal(fondoCubierto([aporte(5000, "SALDO_AL_CORTE"), aplic(1000, "OPERATIVO")]), false);
    assert.equal(fondoCubierto([aporte(5000, "SALDO_AL_CORTE"), aplic(5000.004, "PRIVADO")]), true, "tolerancia de medio centavo");
  });
});

describe("aplicacionesHistoricasPendientes", () => {
  const externas = [
    { id: "e2", numero: 2, importeNeto: 2500.555, aplicado: 0 },
    { id: "e1", numero: 1, importeNeto: 1000.004, aplicado: 0 },
  ];

  test("cubre por folio, al centavo, y lo que sobra no se aplica", () => {
    assert.deepEqual(aplicacionesHistoricasPendientes(externas, 10000), [
      { estimacionExternaId: "e1", numero: 1, monto: 1000 },
      { estimacionExternaId: "e2", numero: 2, monto: 2500.56 },
    ]);
  });

  test("repetir no descuenta dos veces; solo completa lo que falta", () => {
    const yaAplicadas = [{ ...externas[0], aplicado: 2500.56 }, { ...externas[1], aplicado: 1000 }];
    assert.deepEqual(aplicacionesHistoricasPendientes(yaAplicadas, 10000), []);
    const parcial = [{ ...externas[1], aplicado: 1000 }, { ...externas[0], aplicado: 500 }];
    assert.deepEqual(aplicacionesHistoricasPendientes(parcial, 10000), [{ estimacionExternaId: "e2", numero: 2, monto: 2000.56 }]);
  });

  test("fondo insuficiente: aplica hasta donde alcanza", () => {
    assert.deepEqual(aplicacionesHistoricasPendientes(externas, 1500), [
      { estimacionExternaId: "e1", numero: 1, monto: 1000 },
      { estimacionExternaId: "e2", numero: 2, monto: 500 },
    ]);
  });
});
