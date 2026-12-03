// Préstamos entre obras (diciembre 2026): saldos y sugerencia, con los
// movimientos de la hoja «P.I. S-44 - 46» como caso.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { agruparAsignaciones, posiciones, saldosPorPar, sugerirPagos, type MovimientoSaldo } from "@/lib/prestamos/saldos";

const p = (acreedorId: string, deudorId: string, monto: number): MovimientoSaldo => ({ tipo: "PRESTAMO", acreedorId, deudorId, monto });
const l = (acreedorId: string, deudorId: string, monto: number): MovimientoSaldo => ({ tipo: "LIQUIDACION", acreedorId, deudorId, monto });

const hoja = [
  p("mezquital", "villas", 58520.16),
  p("mezquital", "villas", 63184.96),
  p("mezquital", "villas", 1433),
  p("mezquital", "vistancia", 504.7),
  p("mezquital", "arturo", 2687.84),
  p("villas", "mezquital", 10100),
  p("villas", "mezquital", 14000),
  p("villas", "rosas", 123360),
  p("mezquital", "villas", 36689.99),
  p("mezquital", "vistancia", 2215),
  p("villas", "mezquital", 58440),
  p("villas", "cienega", 10078.29),
];

describe("saldos entre partes", () => {
  test("compensa cada par y deja el neto en un solo sentido", () => {
    const pares = saldosPorPar(hoja);
    const vm = pares.find((x) => [x.deudorId, x.acreedorId].join() === "villas,mezquital")!;
    assert.equal(vm.saldo, 77288.11);
    assert.equal(vm.movimientos, 7);
    assert.deepEqual(
      pares.map((x) => [x.deudorId, x.acreedorId, x.saldo]),
      [
        ["rosas", "villas", 123360],
        ["villas", "mezquital", 77288.11],
        ["cienega", "villas", 10078.29],
        ["vistancia", "mezquital", 2719.7],
        ["arturo", "mezquital", 2687.84],
      ]
    );
  });

  test("una liquidación baja la deuda; si cubre todo, el par desaparece", () => {
    assert.equal(saldosPorPar([p("a", "b", 100), l("a", "b", 40)])[0].saldo, 60);
    assert.equal(saldosPorPar([p("a", "b", 100), l("a", "b", 100)]).length, 0);
    // Pagar de más invierte el sentido.
    assert.deepEqual(saldosPorPar([p("a", "b", 100), l("a", "b", 130)])[0], { deudorId: "a", acreedorId: "b", saldo: 30, movimientos: 2 });
  });

  test("posiciones y pagos sugeridos dejan a todos en cero", () => {
    const pos = posiciones(saldosPorPar(hoja));
    assert.equal(pos.get("mezquital"), 82695.65);
    assert.equal(pos.get("villas"), 56150.18);
    assert.equal(pos.get("rosas"), -123360);
    const pagos = sugerirPagos(pos);
    assert.ok(pagos.length <= pos.size - 1);
    const despues = new Map(pos);
    for (const x of pagos) {
      despues.set(x.deudorId, Math.round((despues.get(x.deudorId)! + x.monto) * 100) / 100);
      despues.set(x.acreedorId, Math.round((despues.get(x.acreedorId)! - x.monto) * 100) / 100);
    }
    assert.ok([...despues.values()].every((v) => v === 0));
  });
});

describe("asignar pagos del Reporte General", () => {
  const pagado = new Map([
    ["victor", 12150],
    ["ruben", 72000],
  ]);
  test("un pago repartido entre varios; un préstamo por quien puso el dinero", () => {
    const g = agruparAsignaciones(
      [
        { movimientoSemanalId: "victor", acreedorId: "guadalupe", monto: 12000 },
        { movimientoSemanalId: "victor", acreedorId: "sergio", monto: 100 },
        { movimientoSemanalId: "victor", acreedorId: "villas", monto: 50 },
        { movimientoSemanalId: "ruben", acreedorId: "villas", monto: 72000 },
      ],
      pagado
    );
    assert.deepEqual(
      g.map((x) => [x.acreedorId, x.monto, x.pagos.length]),
      [
        ["guadalupe", 12000, 1],
        ["sergio", 100, 1],
        ["villas", 72050, 2],
      ]
    );
  });
  test("no se presta más de lo pagado ni pagos ajenos", () => {
    assert.throws(() => agruparAsignaciones([{ movimientoSemanalId: "ruben", acreedorId: "villas", monto: 72000.01 }], pagado), /mayor a lo pagado/);
    assert.throws(() => agruparAsignaciones([{ movimientoSemanalId: "otro", acreedorId: "villas", monto: 1 }], pagado), /no está en esta obra/);
  });
});
