// Hoja del Reporte General en dos semanas (rediseño tipo Excel, diciembre
// 2026). Cifras y nombres ficticios.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { armarHoja, estadoCobro, extrasVacios, utilidadResumen, type ExtrasObraSemana } from "@/lib/reporte-general/hoja";
import { hojaACsv } from "@/lib/reporte-general/hoja-csv";
import type { ReporteObra } from "@/lib/server/reporte-general/queries";

type Fila = Record<string, unknown>;
const fila = (nombre: string, monto: number, extra: Fila = {}): Fila => ({
  id: `bp-${nombre}`,
  movimientoId: `m-${nombre}-${monto}`,
  origen: "CORTE_CONTRATISTA",
  nombre,
  montoEntreSemana: 0,
  montoFinSemana: monto,
  estatusAprobacion: "APROBADO",
  estatusPago: "PENDIENTE_PAGO",
  fechaPago: null,
  reposicion: null,
  administracionInterna: null,
  deSemana: null,
  conceptos: [],
  pago: { saldoPendiente: monto },
  ...extra,
});
const reposicion = { total: 0, abonado: 0, saldoPendiente: 0, estado: "PENDIENTE", requiereRevision: false, gastos: [] };

function obra(id: string, filas: { contratistas?: Fila[]; proveedores?: Fila[]; administracion?: Fila[] }, pendiente = 0, anteriores = 0): ReporteObra {
  return {
    proyecto: { id, nombre: id, tipo: "FORMAL", estatus: "ACTIVO" },
    contratistas: filas.contratistas ?? [],
    proveedores: filas.proveedores ?? [],
    administracion: filas.administracion ?? [],
    totalEntreSemana: 0,
    totalFinSemana: 0,
    totalSemana: 0,
    pendienteSemana: pendiente,
    pendienteAnteriores: anteriores,
  } as unknown as ReporteObra;
}

const extras = (e: Partial<ExtrasObraSemana>): ExtrasObraSemana => ({ ...extrasVacios(), ...e });
const emitida = (importe: number, numero = 1) => ({ numero, estatus: "EMITIDA" as const, importe, cobro: "POR_COBRAR" as const });

// S51 (izquierda) y S52 (derecha) de una obra con General y Privada.
const s52 = obra(
  "LOMAS",
  {
    contratistas: [
      fila("Albañil", 12000),
      // Pendiente de S51 arrastrado a la semana actual: ya está en su columna.
      fila("Yesero", 3000, { movimientoId: "m-yeso-51", deSemana: "Semana 51 · 2026" }),
      // Sin validar: se lista, no suma.
      fila("Pintor", 900, { estatusAprobacion: "PENDIENTE_VALIDACION" }),
    ],
    administracion: [fila("Persona A", 800, { origen: "REPOSICION_GASTOS", reposicion })],
  },
  12800
);
const s51ConYeso = obra("LOMAS", {
  ...{ contratistas: [fila("Albañil", 10000, { estatusPago: "LIQUIDADO" }), fila("Yesero", 3000, { movimientoId: "m-yeso-51" })] },
  administracion: [fila("Admin", 1500, { origen: "ADMINISTRACION_INTERNA", estatusPago: "LIQUIDADO" })],
});

const ex51 = extras({
  gastos: [{ id: "g1", descripcion: "Cemento", monto: 2000, aprobado: true, soloPrivado: false, prestamista: null }],
  general: emitida(20000, 45),
  privada: emitida(25000, 3),
});
const ex52 = extras({
  gastos: [
    { id: "g2", descripcion: "Mobiliario", monto: 4000, aprobado: true, soloPrivado: true, prestamista: null },
    { id: "g3", descripcion: "Material", monto: 700, aprobado: true, soloPrivado: false, prestamista: "Persona B" },
    { id: "g4", descripcion: "Pendiente", monto: 999, aprobado: false, soloPrivado: false, prestamista: null },
  ],
  prestamos: [{ id: "p1", tipo: "PRESTAMO", rol: "deudor", monto: 700, contraparte: "Persona B", concepto: "Material" }],
  general: emitida(15000, 46),
  privada: { numero: null, estatus: "BORRADOR", importe: 0, cobro: null },
});

const mapa = (e: ExtrasObraSemana) => new Map([["LOMAS", e]]);

describe("hoja de dos semanas", () => {
  const [h] = armarHoja([[s51ConYeso], [s52]], [mapa(ex51), mapa(ex52)], true);

  test("total de la semana = personas + gastos aprobados; los préstamos no suman", () => {
    assert.deepEqual(h.totalPersonas, [14500, 12000]);
    // S51: cemento 2000. S52: reposición 800 + mobiliario 4000 + material 700 (el pendiente no cuenta).
    assert.deepEqual(h.totalGastos, [2000, 5500]);
    assert.deepEqual(h.total, [16500, 17500]);
    assert.equal(h.prestamos.length, 1);
    assert.equal(h.prestamos[0].nombre, "Recibió préstamo de");
  });

  test("lo arrastrado que ya está en la columna izquierda no se repite", () => {
    const yesero = h.personas.filter((f) => f.nombre === "Yesero");
    assert.equal(yesero.length, 1);
    assert.deepEqual(yesero[0].importes, [3000, 0]);
  });

  test("lo sin validar se lista pero no suma", () => {
    const pintor = h.personas.find((f) => f.nombre === "Pintor")!;
    assert.deepEqual(pintor.importes, [0, 0]);
    assert.equal(pintor.celdas[1].length, 1);
  });

  test("utilidad: General contra salidas sin «solo privado»; Privada contra el total, solo emitida", () => {
    assert.deepEqual(h.totalGeneral, [16500, 13500]);
    assert.deepEqual(h.utilidadGeneral, [3500, 1500]);
    // S52 privada en borrador: todavía no hay utilidad.
    assert.deepEqual(h.utilidadPrivada, [8500, null]);
    assert.equal(utilidadResumen(h), 8500);
  });

  test("gastos sin reposición se agrupan por quién pagó", () => {
    const nombres = h.gastos.map((f) => f.nombre);
    assert.ok(nombres.includes("Pagó la empresa"));
    assert.ok(nombres.includes("Pagó Persona B"));
    assert.ok(nombres.includes("Persona A"));
  });

  test("pendiente: solo lo pendiente de pago que se ve, sin repetir lo arrastrado ni contar el puente", () => {
    const pago = (monto: number) => ({ saldoPendiente: monto });
    const izq = obra("LOMAS", { contratistas: [fila("Yesero", 3000, { movimientoId: "m-y", pago: pago(3000) })] });
    const der = obra("LOMAS", {
      contratistas: [
        fila("Albañil", 500, { pago: pago(500) }),
        fila("Yesero", 3000, { movimientoId: "m-y", deSemana: "S51", pago: pago(3000) }),
        fila("Puente", 900, { estatusPago: "PAGADO_PUENTE", pago: pago(0) }),
      ],
    });
    const [p] = armarHoja([[izq], [der]], [new Map(), new Map()], true);
    assert.equal(p.pendiente, 3500);
    assert.equal(p.pagosPendientes, 2);
  });
});

describe("vista general (sin permiso de lo privado)", () => {
  const [h] = armarHoja([[s51ConYeso], [s52]], [mapa(ex51), mapa(ex52)], false);

  test("sin Estimación Privada, sin gastos «solo privado» ni su utilidad", () => {
    assert.deepEqual(h.privada, [null, null]);
    assert.deepEqual(h.utilidadPrivada, [null, null]);
    assert.ok(!h.gastos.some((f) => f.celdas.flat().some((c) => c.tipo === "directo" && c.gasto.soloPrivado)));
    assert.deepEqual(h.total, [16500, 13500]);
    assert.deepEqual(h.utilidadGeneral, [3500, 1500]);
    assert.equal(utilidadResumen(h), 5000);
  });

  test("el CSV tampoco trae lo privado", () => {
    const csv = hojaACsv({
      semanas: [
        { numero: 51, anio: 2026 },
        { numero: 52, anio: 2026 },
      ],
      obras: [h],
      gastosEmpresa: null,
      privado: false,
      verPrestamos: true,
    });
    assert.ok(!/Privad/.test(csv));
    assert.ok(!/Mobiliario/.test(csv));
    assert.match(csv, /Total de la semana \(personas \+ gastos\),16500\.00,,13500\.00,,30000\.00/);
  });
});

describe("obra sin nada en las dos semanas", () => {
  test("queda sin movimiento", () => {
    const [h] = armarHoja([[obra("VACIA", {})], [obra("VACIA", { contratistas: [fila("Nadie", 0)] })]], [new Map(), new Map()], true);
    assert.equal(h.conMovimiento, false);
  });
});

describe("estado de cobro de una estimación emitida", () => {
  test("cubierta con fondo, cobrada, parcial y por cobrar", () => {
    assert.equal(estadoCobro(1000, 0, 1000), "CUBIERTA_FONDO");
    assert.equal(estadoCobro(1000, 1000, 0), "COBRADA");
    assert.equal(estadoCobro(1000, 400, 0), "PARCIAL");
    assert.equal(estadoCobro(1000, 0, 0), "POR_COBRAR");
  });
});
