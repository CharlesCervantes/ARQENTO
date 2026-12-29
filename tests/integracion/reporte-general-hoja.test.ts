// Reporte General en dos semanas (diciembre 2026), contra PostgreSQL REAL.
// Datos ficticios. Semana 41 (la de la base) a la izquierda y la 42 a la derecha.
import "./apoyo/sesion-simulada"; // primero: registra next/headers simulado
import { registerHooks } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/server/db";
import { EMPRESA, PROYECTO, SEMANA, admin as adminBase, baseLimpiaConDatos } from "./apoyo/base";
import { usuarioDePrueba } from "../helpers/usuarios";
import type { UsuarioSesion } from "@/lib/server/session";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "next/cache") return { url: new URL("./apoyo/next-cache-simulado.mjs", import.meta.url).href, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

const MODULOS = ["control_prestamos", "reporte_general"];
const admin: UsuarioSesion = { ...usuarioDePrueba({ rol: "ADMINISTRADOR", empresaId: EMPRESA, modulos: MODULOS }), id: adminBase.id };
const sinPrivado: UsuarioSesion = {
  ...usuarioDePrueba({ rol: "ADMINISTRADOR", empresaId: EMPRESA, modulos: MODULOS, vistaPrivadaActiva: false }),
  id: adminBase.id,
};

const CUMBRES = "obra-cumbres";
const HOY = new Date(Date.UTC(2026, 9, 13, 18)); // martes de la semana 42
let h: typeof import("@/lib/server/reporte-general/hoja");
let p: typeof import("@/lib/server/prestamos");

after(() => db.$disconnect());
before(async () => {
  h = await import("@/lib/server/reporte-general/hoja");
  p = await import("@/lib/server/prestamos");
});

const gasto = (descripcion: string, monto: number, extra: Record<string, unknown> = {}) =>
  db.gastoObra.create({
    data: {
      empresaId: EMPRESA,
      proyectoId: PROYECTO,
      semanaId: SEMANA,
      fecha: new Date(Date.UTC(2026, 9, 6)),
      descripcion,
      categoria: "MATERIAL",
      monto,
      metodoPago: "TRANSFERENCIA",
      estatus: "APROBADO",
      capturadoPorId: admin.id,
      ...extra,
    },
  });

beforeEach(async () => {
  await baseLimpiaConDatos();
  await db.proyecto.create({ data: { id: CUMBRES, empresaId: EMPRESA, nombre: "Cumbres (ficticia)" } });
  await gasto("Cemento", 2000);
  await gasto("Mobiliario", 4000, { tratamientoCliente: "COBRABLE_SOLO_PRIVADO" });
  await gasto("En revisión", 999, { estatus: "PENDIENTE_REVISION" });
  await gasto("Rechazado", 555, { estatus: "RECHAZADO" });
  await db.estimacionCliente.create({
    data: {
      empresaId: EMPRESA,
      proyectoId: PROYECTO,
      semanaId: SEMANA,
      generadoPorId: admin.id,
      capas: {
        create: [
          { capa: "OPERATIVO", estatus: "EMITIDA", numero: 7, total: 10000, generadoPorId: admin.id, emitidoPorId: admin.id, emitidoEn: new Date() },
          {
            capa: "PRIVADO",
            estatus: "EMITIDA",
            numero: 3,
            total: 11600,
            montoIVA: 1600,
            generadoPorId: admin.id,
            emitidoPorId: admin.id,
            emitidoEn: new Date(),
            movimientosFinancieros: {
              create: [{ empresaId: EMPRESA, proyectoId: PROYECTO, tipo: "APLICACION_ESTIMACION", monto: 11600, fecha: new Date("2026-10-07"), registradoPorId: admin.id }],
            },
          },
        ],
      },
    },
  });
  // Préstamo manual con fecha de la semana 41: Cumbres le prestó a Obra Prueba.
  await p.registrarPrestamo(admin, { presta: `obra:${CUMBRES}`, recibe: `obra:${PROYECTO}`, fecha: "2026-10-07", monto: 300, concepto: "Pago de material" });
  // Uno fuera de las dos semanas: no sale.
  await p.registrarPrestamo(admin, { presta: `obra:${CUMBRES}`, recibe: `obra:${PROYECTO}`, fecha: "2026-09-01", monto: 50, concepto: "Viejo" });
});

describe("Reporte General en dos semanas", () => {
  test("la semana pedida a la derecha y la anterior a la izquierda; la actual marcada", async () => {
    const hoja = await h.obtenerHojaReporte(admin, "2026-10-12", HOY);
    assert.deepEqual(hoja.semanas.map((s) => [s.numero, s.esActual]), [[41, false], [42, true]]);
    assert.equal(hoja.semanaActual.numero, 42);
  });

  test("gastos sin reposición, estimaciones y préstamos de cada obra", async () => {
    const hoja = await h.obtenerHojaReporte(admin, "2026-10-12", HOY);
    const obra = hoja.obras.find((o) => o.proyecto.id === PROYECTO)!;
    const empresa = obra.gastos.find((f) => f.nombre === "Pagó la empresa")!;
    assert.deepEqual(empresa.celdas[0].map((c) => (c.tipo === "directo" ? c.gasto.descripcion : "")), ["Cemento", "Mobiliario", "En revisión"]);
    assert.deepEqual(obra.total, [6000, 0]);
    assert.deepEqual(obra.general[0], { numero: 7, estatus: "EMITIDA", importe: 10000, cobro: "POR_COBRAR" });
    assert.deepEqual(obra.privada[0], { numero: 3, estatus: "EMITIDA", importe: 10000, cobro: "CUBIERTA_FONDO" });
    // General: 10,000 − (6,000 − 4,000 solo privado). Privada: 10,000 sin IVA − 6,000.
    assert.deepEqual(obra.utilidadGeneral, [8000, null]);
    assert.deepEqual(obra.utilidadPrivada, [4000, null]);
    assert.deepEqual(obra.prestamos.map((f) => [f.nombre, f.importes]), [["Recibió préstamo de", [300, 0]]]);
    const cumbres = hoja.obras.find((o) => o.proyecto.id === CUMBRES)!;
    assert.deepEqual(cumbres.prestamos.map((f) => [f.nombre, f.celdas[0].map((m) => m.contraparte)]), [["Prestó a", ["Obra Prueba"]]]);
    assert.deepEqual(cumbres.total, [0, 0]);
    assert.equal(cumbres.conMovimiento, true);
  });

  test("sin vista privada: ni Privada ni gastos «solo privado»", async () => {
    const hoja = await h.obtenerHojaReporte(sinPrivado, "2026-10-12", HOY);
    assert.equal(hoja.privado, false);
    const obra = hoja.obras.find((o) => o.proyecto.id === PROYECTO)!;
    assert.deepEqual(obra.privada, [null, null]);
    assert.deepEqual(obra.total, [2000, 0]);
    assert.deepEqual(obra.utilidadGeneral, [8000, null]);
  });

  test("al movernos dos semanas atrás, la 41 ya no se ve", async () => {
    const hoja = await h.obtenerHojaReporte(admin, "2026-09-28", HOY);
    assert.deepEqual(hoja.semanas.map((s) => s.numero), [39, 40]);
    const obra = hoja.obras.find((o) => o.proyecto.id === PROYECTO)!;
    assert.equal(obra.conMovimiento, false);
  });
});
