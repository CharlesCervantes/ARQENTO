// Agrupación del Reporte General por tipo de pago (rediseño, diciembre 2026).
// Cifras de la semana 49 de MISSISSIPPI más una administración interna
// ficticia; nombres de prueba.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { agruparObra, agruparPorPersona, coincideTexto, desgloseObra, sumarDesgloses } from "@/lib/reporte-general/grupos";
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
  ...extra,
});
const reposicion = { total: 0, abonado: 0, saldoPendiente: 0, estado: "PENDIENTE", requiereRevision: false, gastos: [] };

function obra(nombre: string, filas: { contratistas?: Fila[]; proveedores?: Fila[]; administracion?: Fila[] }, totales: { totalSemana: number; pendienteAnteriores?: number }): ReporteObra {
  return {
    proyecto: { id: nombre, nombre, tipo: "FORMAL", estatus: "ACTIVO" },
    contratistas: filas.contratistas ?? [],
    proveedores: filas.proveedores ?? [],
    administracion: filas.administracion ?? [],
    totalEntreSemana: 0,
    totalFinSemana: totales.totalSemana,
    totalSemana: totales.totalSemana,
    pendienteSemana: totales.totalSemana,
    pendienteAnteriores: totales.pendienteAnteriores ?? 0,
  } as unknown as ReporteObra;
}

const mississippi = obra(
  "MISSISSIPPI",
  {
    contratistas: [fila("Ruben", 90000), fila("Silvestre", 8000), fila("Victor", 6800), fila("Eusebio", 5000)],
    administracion: [
      fila("Andres", 33097.96, { origen: "REPOSICION_GASTOS", reposicion }),
      fila("Andres", 3522.58, { origen: "ADMINISTRACION_INTERNA" }),
      fila("Charles", 803.4, { origen: "ADMINISTRACION_INTERNA" }),
      fila("Sergio", 69259.03, { origen: "REPOSICION_GASTOS", reposicion, deSemana: "Semana 48 · 2026" }),
      // En revisión (no aprobado): no suma.
      fila("Pago manual", 500, { origen: "MANUAL", estatusAprobacion: "PENDIENTE_VALIDACION" }),
    ],
  },
  { totalSemana: 147223.94, pendienteAnteriores: 69259.03 }
);

describe("agrupación por tipo de pago", () => {
  test("las columnas Contratistas + Administración + Gastos cuadran con el total de la semana", () => {
    const d = desgloseObra(mississippi);
    assert.deepEqual(d, { contratistas: 109800, administracionInterna: 4325.98, administracionOtros: 0, gastos: 33097.96 });
    assert.equal(Math.round((d.contratistas + d.administracionInterna + d.administracionOtros + d.gastos) * 100) / 100, mississippi.totalSemana);
  });

  test("lo de semanas anteriores va aparte y no suma en la semana", () => {
    const g = agruparObra(mississippi);
    assert.deepEqual(g.anteriores.map((f) => f.nombre), ["Sergio"]);
    assert.equal(g.gastos.length, 1);
    assert.deepEqual(g.administracionInterna.map((f) => f.nombre), ["Andres", "Charles"]);
    assert.deepEqual(g.administracionOtros.map((f) => f.nombre), ["Pago manual"]);
  });

  test("una supervisión de Administración por corte cuenta en «Supervisión y otros»; un proveedor, en Gastos", () => {
    const cienega = obra(
      "CIENEGA",
      {
        contratistas: [fila("Contratista", 1700)],
        administracion: [fila("Supervisor", 2000), fila("Andres", 502.19, { origen: "REPOSICION_GASTOS", reposicion })],
        proveedores: [fila("Ferretería", 300, { origen: "ORDEN_COMPRA" })],
      },
      { totalSemana: 4502.19 }
    );
    assert.deepEqual(desgloseObra(cienega), { contratistas: 1700, administracionInterna: 0, administracionOtros: 2000, gastos: 802.19 });
    assert.deepEqual(sumarDesgloses([desgloseObra(cienega), desgloseObra(mississippi)]).contratistas, 111500);
  });
});

describe("solo quien tiene pago esta semana", () => {
  test("los de $0 sin pagar no se listan; un pago hecho sí; el total no cambia", () => {
    const o = obra(
      "VILLAS",
      {
        contratistas: [fila("Ruben", 5000), fila("Sin trabajo", 0, { estatusPago: "SIN_MOVIMIENTO" }), fila("Pagado", 1200, { estatusPago: "LIQUIDADO" })],
        administracion: [fila("Andres", 0, { origen: "ADMINISTRACION_INTERNA", estatusPago: "SIN_MOVIMIENTO" }), fila("Charles", 0, { origen: "ADMINISTRACION_INTERNA", estatusPago: "LIQUIDADO" })],
        proveedores: [fila("Ferretería", 0, { origen: "ORDEN_COMPRA", estatusPago: "SIN_MOVIMIENTO" })],
      },
      { totalSemana: 6200 }
    );
    const g = agruparObra(o);
    assert.deepEqual(g.contratistas.map((f) => f.nombre), ["Ruben", "Pagado"]);
    assert.deepEqual(g.administracionInterna.map((f) => f.nombre), ["Charles"]);
    assert.deepEqual(g.gastos, []);
    assert.equal(desgloseObra(o).contratistas, 6200);
    assert.equal(agruparPorPersona([o]).some((p) => p.nombre === "Sin trabajo"), false);
  });
});

describe("vista por persona", () => {
  test("suma todas las obras de la persona; lo no aprobado no cuenta", () => {
    const personas = agruparPorPersona([mississippi]);
    const andres = personas.find((p) => p.nombre === "Andres")!;
    assert.equal(andres.pagos.length, 2);
    assert.equal(Math.round(andres.total * 100) / 100, 36620.54);
    assert.equal(personas.find((p) => p.nombre === "Pago manual")!.total, 0);
    assert.equal(personas[0].nombre, "Ruben", "ordenadas por total");
  });

  test("la búsqueda no depende de acentos ni mayúsculas", () => {
    assert.equal(coincideTexto("Andrés Garza", "andres"), true);
    assert.equal(coincideTexto("MISSISSIPPI", "missi"), true);
    assert.equal(coincideTexto("CIENEGA", "lomas"), false);
  });
});
