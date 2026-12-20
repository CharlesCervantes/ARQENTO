// Estado de cuenta del cliente (diciembre 2026), contra PostgreSQL REAL. Datos ficticios.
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

const MODULOS = ["control_prestamos", "catalogos"];
const admin: UsuarioSesion = { ...usuarioDePrueba({ rol: "ADMINISTRADOR", empresaId: EMPRESA, modulos: MODULOS }), id: adminBase.id };
const sinPrestamos: UsuarioSesion = { ...usuarioDePrueba({ rol: "ADMINISTRADOR", empresaId: EMPRESA, modulos: ["catalogos"] }), id: adminBase.id };
const sinVistaPrivada: UsuarioSesion = { ...usuarioDePrueba({ rol: "ADMINISTRADOR", empresaId: EMPRESA, modulos: MODULOS, vistaPrivadaActiva: false }), id: adminBase.id };
const supervisor: UsuarioSesion = { ...usuarioDePrueba({ rol: "SUPERVISOR", empresaId: EMPRESA, modulos: MODULOS }) };

let ec: typeof import("@/lib/server/estado-cuenta-cliente");
let p: typeof import("@/lib/server/prestamos");

after(() => db.$disconnect());
before(async () => {
  ec = await import("@/lib/server/estado-cuenta-cliente");
  p = await import("@/lib/server/prestamos");
});

let ARTURO: string;
beforeEach(async () => {
  await baseLimpiaConDatos();
  ARTURO = (await db.clienteObra.create({ data: { empresaId: EMPRESA, nombre: "Sr Arturo" } })).id;
  const miguel = await db.clienteObra.create({ data: { empresaId: EMPRESA, nombre: "Miguel Pérez" } });
  await db.proyecto.createMany({
    data: [
      { id: "villas", empresaId: EMPRESA, nombre: "Villas (ficticia)", clienteObraId: ARTURO },
      { id: "estanzuela", empresaId: EMPRESA, nombre: "Estanzuela (ficticia)", clienteObraId: ARTURO },
      { id: "mezquital", empresaId: EMPRESA, nombre: "Mezquital (ficticia)", clienteObraId: miguel.id },
    ],
  });
  const mov = (proyectoId: string, tipo: "APORTACION_FONDO" | "PAGO_ESTIMACION", monto: number, extra: Record<string, unknown> = {}) =>
    db.movimientoFinancieroCliente.create({ data: { empresaId: EMPRESA, proyectoId, tipo, monto, fecha: new Date("2026-02-03"), registradoPorId: admin.id, ...extra } });
  // Fondo dado «a Villas» (anterior al sistema), más un pago directo en Estanzuela y uno cancelado.
  await mov("villas", "APORTACION_FONDO", 16000, { modalidadHistorica: "SALDO_AL_CORTE", notas: "Anticipo $16 mil" });
  await mov("estanzuela", "PAGO_ESTIMACION", 500);
  await mov("estanzuela", "PAGO_ESTIMACION", 999, { estatus: "CANCELADO" });
  // Fondo de otro cliente: no cuenta.
  await mov("mezquital", "APORTACION_FONDO", 7777);

  // Privadas importadas (antes del sistema) y una emitida en ARQENTO; la General no cuenta.
  await db.estimacionExterna.createMany({
    data: [
      { empresaId: EMPRESA, proyectoId: "villas", semanaId: SEMANA, capa: "PRIVADO", numero: 1, importe: 9000.004, iva: 0, importeNeto: 9000.004, origen: "prueba" },
      { empresaId: EMPRESA, proyectoId: "villas", semanaId: SEMANA, capa: "OPERATIVO", numero: 1, importe: 5000, iva: 0, importeNeto: 5000, origen: "prueba" },
    ],
  });
  await db.estimacionCliente.create({
    data: {
      empresaId: EMPRESA,
      proyectoId: "estanzuela",
      semanaId: SEMANA,
      generadoPorId: admin.id,
      capas: {
        create: [
          { capa: "PRIVADO", estatus: "EMITIDA", numero: 1, total: 3000, generadoPorId: admin.id, emitidoPorId: admin.id, emitidoEn: new Date() },
          { capa: "OPERATIVO", estatus: "EMITIDA", numero: 1, total: 2500, generadoPorId: admin.id, emitidoPorId: admin.id, emitidoEn: new Date() },
        ],
      },
    },
  });

  // Préstamos: Mezquital pagó algo de él en persona; Villas le prestó a Mezquital (otro cliente);
  // Villas le prestó a Estanzuela (interno, no cuenta); Obra Prueba (sin cliente) le prestó a Estanzuela.
  const parte = await p.crearPartePrestamo(admin, { nombre: "Sr. Arturo", tipo: "CLIENTE" });
  await db.partePrestamo.update({ where: { id: parte.id }, data: { clienteObraId: ARTURO } });
  const prestamo = (presta: string, recibe: string, monto: number, concepto: string) =>
    p.registrarPrestamo(admin, { presta, recibe, fecha: "2026-11-13", monto, concepto });
  await prestamo("obra:mezquital", `parte:${parte.id}`, 268.84, "Material GAFI Quinta");
  await prestamo("obra:villas", "obra:mezquital", 1200, "Pago de Mezquital con dinero de Villas");
  await prestamo("obra:villas", "obra:estanzuela", 700, "Interno");
  await prestamo(`obra:${PROYECTO}`, "obra:estanzuela", 50, "Material");
});

describe("Estado de cuenta del cliente", () => {
  test("puesto − cobrado privado de todas sus obras − otros cargos; lo interno solo para Dirección", async () => {
    const e = await ec.obtenerEstadoCuentaCliente(admin, ARTURO);
    assert.deepEqual(e.totales, { aportado: 16000, pagosDirectos: 500, puesto: 16500, cobrado: 12000, otrosCargos: 268.84, saldo: 4231.16 });
    assert.deepEqual(e.obras.map((o) => [o.nombre, o.estimaciones, o.cobrado]), [["Villas (ficticia)", 1, 9000], ["Estanzuela (ficticia)", 1, 3000]]);
    assert.deepEqual(e.aportaciones.map((a) => [a.obra, a.monto, a.anteriorAArqento]), [["Villas (ficticia)", 16000, true]]);
    assert.deepEqual(e.otrosCargos.map((c) => [c.concepto, c.monto]), [["Material GAFI Quinta", 268.84]]);
    // Villas le prestó 1,200 a Mezquital y Obra Prueba le prestó 50 a Estanzuela: neto prestado 1,150.
    assert.equal(e.interno!.netoPrestado, 1150);
    assert.equal(e.interno!.enCaja, 3081.16);
    assert.deepEqual(e.interno!.pares.map((x) => [x.obra, x.contraparte, x.sentido, x.saldo]).sort(), [
      ["Estanzuela (ficticia)", "Obra Prueba", "DEBE", 50],
      ["Villas (ficticia)", "Mezquital (ficticia)", "LE_DEBEN", 1200],
    ]);
  });

  test("lo que él paga de su bolsa reduce el cargo; sin Préstamos no hay parte interna", async () => {
    const parte = await db.partePrestamo.findFirstOrThrow({ where: { clienteObraId: ARTURO } });
    const cargo = await db.movimientoPrestamo.findFirstOrThrow({ where: { deudorId: parte.id } });
    await p.registrarLiquidacion(admin, { prestamoId: cargo.id, fecha: "2026-11-20", monto: 100, forma: "EFECTIVO" });
    const e = await ec.obtenerEstadoCuentaCliente(sinPrestamos, ARTURO);
    assert.equal(e.totales.otrosCargos, 168.84);
    assert.equal(e.interno, null);
  });

  test("solo Administrador o Director con Vista privada", async () => {
    await assert.rejects(ec.obtenerEstadoCuentaCliente(sinVistaPrivada, ARTURO), (e: Error) => e.name === "SinPermisoError");
    await assert.rejects(ec.obtenerEstadoCuentaCliente(supervisor, ARTURO), (e: Error) => e.name === "SinPermisoError");
  });
});
