// Gasto pagado por otra obra (diciembre 2026), contra PostgreSQL REAL. Datos ficticios.
// Caso real: Mezquital pagó material de Villas en La Noria. El gasto se
// registra en Villas (se cobra al cliente de Villas) y, al aprobarlo, queda el
// préstamo Mezquital → Villas en Préstamos entre obras, sin reposición para nadie.
import "./apoyo/sesion-simulada"; // primero: registra next/headers simulado
import { registerHooks } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/server/db";
import { BENEFICIARIO, EMPRESA, PROYECTO, SEMANA, admin as adminBase, baseLimpiaConDatos, supervisor as supervisorBase } from "./apoyo/base";
import { usuarioDePrueba } from "../helpers/usuarios";
import type { UsuarioSesion } from "@/lib/server/session";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "next/cache") return { url: new URL("./apoyo/next-cache-simulado.mjs", import.meta.url).href, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

const MODULOS = ["control_prestamos"];
const admin: UsuarioSesion = { ...usuarioDePrueba({ rol: "ADMINISTRADOR", empresaId: EMPRESA, modulos: MODULOS }), id: adminBase.id };
const sinModulo: UsuarioSesion = { ...usuarioDePrueba({ rol: "ADMINISTRADOR", empresaId: EMPRESA, modulos: [] }), id: adminBase.id };
const supervisor: UsuarioSesion = { ...usuarioDePrueba({ rol: "SUPERVISOR", empresaId: EMPRESA, modulos: MODULOS }), id: supervisorBase.id };

const MEZQUITAL = "obra-mezquital";
const OFICINA = "obra-oficina";
let g: typeof import("@/lib/server/control-de-obra/gastos");
let p: typeof import("@/lib/server/prestamos");

after(() => db.$disconnect());
before(async () => {
  g = await import("@/lib/server/control-de-obra/gastos");
  p = await import("@/lib/server/prestamos");
});

beforeEach(async () => {
  await baseLimpiaConDatos();
  await db.proyecto.create({ data: { id: MEZQUITAL, empresaId: EMPRESA, nombre: "Mezquital (ficticia)" } });
  await db.proyecto.create({ data: { id: OFICINA, empresaId: EMPRESA, nombre: "Oficina (ficticia)", tipo: "OFICINA" } });
});

const datos = (extra: Record<string, unknown> = {}) => ({
  fecha: "2026-12-07",
  descripcion: "La Noria (arena mixta)",
  categoria: "MATERIAL",
  monto: 11880,
  metodoPago: "TRANSFERENCIA",
  quienPagoModo: "OBRA",
  obraPrestamistaId: MEZQUITAL,
  ...extra,
});

async function aprobado() {
  const gasto = await g.crearGasto(admin, PROYECTO, SEMANA, datos());
  await g.aprobarGasto(admin, gasto.id);
  return db.gastoObra.findUniqueOrThrow({ where: { id: gasto.id }, include: { prestamo: { include: { acreedor: true, deudor: true } } } });
}

describe("Gasto pagado por otra obra", () => {
  test("al aprobar: sin reposición ni pagador, y préstamo de la otra obra a esta por el mismo monto", async () => {
    const gasto = await g.crearGasto(admin, PROYECTO, SEMANA, datos());
    assert.equal(gasto.obraPrestamistaId, MEZQUITAL);
    assert.equal(gasto.pagadorBeneficiarioId, null);
    assert.equal(await db.movimientoPrestamo.count(), 0, "en revisión todavía no hay préstamo");

    await g.aprobarGasto(admin, gasto.id);
    const fila = await db.gastoObra.findUniqueOrThrow({ where: { id: gasto.id }, include: { prestamo: { include: { acreedor: true, deudor: true } } } });
    assert.equal(fila.reposicionGastosId, null);
    const prestamo = fila.prestamo!;
    assert.equal(prestamo.tipo, "PRESTAMO");
    assert.equal(prestamo.origen, "GASTO");
    assert.equal(prestamo.estatus, "VIGENTE");
    assert.equal(Number(prestamo.monto), 11880);
    assert.equal(prestamo.acreedor.proyectoId, MEZQUITAL);
    assert.equal(prestamo.deudor.proyectoId, PROYECTO);
    assert.match(prestamo.concepto, /La Noria \(arena mixta\)/);

    const panel = await p.obtenerPanelPrestamos(admin);
    assert.deepEqual(panel.pares.map((x) => [x.deudor, x.acreedor, x.saldo]), [["Obra Prueba", "Mezquital (ficticia)", 11880]]);
  });

  test("cancelar el gasto cancela su préstamo; el préstamo solo no se puede cancelar", async () => {
    const fila = await aprobado();
    await assert.rejects(p.cancelarMovimientoPrestamo(admin, fila.prestamo!.id, "Error"), /viene del gasto/);
    await g.cancelarGastoAprobado(admin, fila.id, "Capturado en la obra equivocada");
    const prestamo = await db.movimientoPrestamo.findUniqueOrThrow({ where: { id: fila.prestamo!.id } });
    assert.equal(prestamo.estatus, "CANCELADO");
    assert.equal((await p.obtenerPanelPrestamos(admin)).pares.length, 0);
  });

  test("si el préstamo ya tiene liquidaciones, no se cancela el gasto", async () => {
    const fila = await aprobado();
    await p.registrarLiquidacion(admin, { prestamoId: fila.prestamo!.id, fecha: "2026-12-10", monto: 1000, forma: "TRANSFERENCIA" });
    await assert.rejects(g.cancelarGastoAprobado(admin, fila.id, "Error"), /ya tiene liquidaciones/);
    assert.equal((await db.gastoObra.findUniqueOrThrow({ where: { id: fila.id } })).estatus, "APROBADO");
  });

  test("validaciones: otra obra distinta, no oficina, y solo quien ve Préstamos", async () => {
    await assert.rejects(g.crearGasto(admin, PROYECTO, SEMANA, datos({ obraPrestamistaId: PROYECTO })), /distinta/);
    await assert.rejects(g.crearGasto(admin, PROYECTO, SEMANA, datos({ obraPrestamistaId: OFICINA })), /no existe/);
    await assert.rejects(g.crearGasto(admin, PROYECTO, SEMANA, datos({ obraPrestamistaId: undefined })), /Elige la obra/);
    await assert.rejects(g.crearGasto(admin, OFICINA, SEMANA, datos()), /gasto de empresa/);
    await assert.rejects(g.crearGasto(sinModulo, PROYECTO, SEMANA, datos()), (e: Error) => e.name === "SinPermisoError");
    assert.equal(await db.gastoObra.count(), 0);
  });

  test("el Supervisor no elige: su gasto queda pagado por él", async () => {
    await db.beneficiario.update({ where: { id: BENEFICIARIO }, data: { usuarioId: supervisor.id } });
    const gasto = await g.crearGasto(supervisor, PROYECTO, SEMANA, datos());
    assert.equal(gasto.obraPrestamistaId, null);
    assert.equal(gasto.pagadorBeneficiarioId, BENEFICIARIO);
  });

  test("lista de obras que pueden pagar: sin oficina, y vacía sin permiso o para el Supervisor", async () => {
    const obras = await g.listarObrasPrestamistas(admin);
    assert.deepEqual(obras.map((o) => o.id).sort(), [MEZQUITAL, PROYECTO].sort());
    assert.deepEqual(await g.listarObrasPrestamistas(sinModulo), []);
    assert.deepEqual(await g.listarObrasPrestamistas(supervisor), []);
  });
});
