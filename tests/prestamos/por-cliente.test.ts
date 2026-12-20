import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { paresInternos, saldosPorGrupo } from "@/lib/prestamos/por-cliente";
import { saldosPorPar } from "@/lib/prestamos/saldos";

// Sr Arturo: Villas y Estanzuela. Miguel Pérez: Mezquital. Sergio sin cliente.
const GRUPO: Record<string, string> = { villas: "c:arturo", estanzuela: "c:arturo", arturo: "c:arturo", mezquital: "c:miguel", sergio: "p:sergio" };
const g = (id: string) => GRUPO[id];
const P = (acreedorId: string, deudorId: string, monto: number) => ({ tipo: "PRESTAMO" as const, acreedorId, deudorId, monto });
const L = (acreedorId: string, deudorId: string, monto: number) => ({ tipo: "LIQUIDACION" as const, acreedorId, deudorId, monto });

describe("Préstamos por cliente", () => {
  test("entre clientes se suma lo de todas sus obras y se compensa", () => {
    const movs = [P("mezquital", "villas", 1000), P("mezquital", "estanzuela", 500), P("villas", "mezquital", 200), L("mezquital", "villas", 100)];
    const r = saldosPorGrupo(movs, g);
    assert.deepEqual(r.pares.map((x) => [x.deudorId, x.acreedorId, x.saldo]), [["c:arturo", "c:miguel", 1200]]);
    assert.deepEqual([...r.posiciones], [["c:miguel", 1200], ["c:arturo", -1200]]);
  });

  test("lo interno de un cliente no cuenta contra otros, pero se ve aparte", () => {
    const movs = [P("villas", "estanzuela", 700), P("sergio", "villas", 50), P("arturo", "villas", 30)];
    const r = saldosPorGrupo(movs, g);
    assert.deepEqual(r.pares.map((x) => [x.deudorId, x.acreedorId, x.saldo]), [["c:arturo", "p:sergio", 50]]);
    const internos = paresInternos(saldosPorPar(movs), g);
    assert.deepEqual(internos.map((x) => [x.deudorId, x.acreedorId, x.saldo]), [["estanzuela", "villas", 700], ["villas", "arturo", 30]]);
  });
});
