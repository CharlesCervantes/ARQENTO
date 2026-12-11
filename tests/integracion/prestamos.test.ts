// Préstamos entre obras (diciembre 2026), contra PostgreSQL REAL. Datos ficticios.
import "./apoyo/sesion-simulada"; // primero: registra next/headers simulado
import { registerHooks } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/server/db";
import { BENEFICIARIO, EMPRESA, PROYECTO, PROYECTO_AJENO, SEMANA, admin as adminBase, adminAjeno, baseLimpiaConDatos, supervisor as supervisorBase } from "./apoyo/base";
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
const director: UsuarioSesion = { ...usuarioDePrueba({ rol: "DIRECTOR", empresaId: EMPRESA, modulos: MODULOS }), id: adminBase.id };
const supervisor: UsuarioSesion = { ...usuarioDePrueba({ rol: "SUPERVISOR", empresaId: EMPRESA, modulos: MODULOS }), id: supervisorBase.id };
const sinModulo: UsuarioSesion = { ...usuarioDePrueba({ rol: "ADMINISTRADOR", empresaId: EMPRESA, modulos: [] }), id: adminBase.id };

const VILLAS = "obra-villas";
let p: typeof import("@/lib/server/prestamos");

after(() => db.$disconnect());
before(async () => {
  p = await import("@/lib/server/prestamos");
});

let pagoA: string, pagoB: string, pagoPendiente: string;
beforeEach(async () => {
  await baseLimpiaConDatos();
  await db.proyecto.create({ data: { id: VILLAS, empresaId: EMPRESA, nombre: "Villas (ficticia)" } });
  // Un pago por participación y semana: tres contratistas ficticios.
  const pago = async (n: number, datos: { montoFinSemana: number; estatusPago: "LIQUIDADO" | "PENDIENTE_PAGO"; montoPagado?: number }) => {
    const b = n === 0 ? BENEFICIARIO : (await db.beneficiario.create({ data: { empresaId: EMPRESA, tipo: "CONTRATISTA", nombre: `Contratista ${n} (ficticio)` } })).id;
    const bp = await db.beneficiarioProyecto.create({ data: { beneficiarioId: b, proyectoId: PROYECTO, concepto: "Obra civil" } });
    return (await db.movimientoSemanal.create({ data: { beneficiarioProyectoId: bp.id, semanaId: SEMANA, enviadoPorId: admin.id, estatusAprobacion: "APROBADO", origen: "CORTE_CONTRATISTA", ...datos } })).id;
  };
  pagoA = await pago(0, { montoFinSemana: 12150, estatusPago: "LIQUIDADO" });
  pagoB = await pago(1, { montoFinSemana: 1000, estatusPago: "LIQUIDADO", montoPagado: 1100 });
  pagoPendiente = await pago(2, { montoFinSemana: 500, estatusPago: "PENDIENTE_PAGO" });
});

const obra = (id: string) => `obra:${id}`;

describe("Préstamos entre obras", () => {
  test("solo Director y Administrador con el módulo", async () => {
    await p.obtenerPanelPrestamos(admin);
    await p.obtenerPanelPrestamos(director);
    for (const u of [supervisor, sinModulo]) {
      await assert.rejects(p.obtenerPanelPrestamos(u), (e: Error) => e.name === "SinPermisoError");
      await assert.rejects(p.registrarPrestamo(u, { presta: obra(VILLAS), recibe: obra(PROYECTO), fecha: "2026-12-03", monto: 1, concepto: "Prueba" }));
    }
  });

  test("captura, saldo compensado, liquidación parcial y cancelación con bitácora", async () => {
    const sergio = await p.crearPartePrestamo(admin, { nombre: "Sergio", tipo: "PERSONA" });
    await assert.rejects(p.crearPartePrestamo(admin, { nombre: "sergio", tipo: "PERSONA" }), /Ya existe/);
    await assert.rejects(p.crearPartePrestamo(admin, { nombre: "Obra Prueba", tipo: "OBRA_EXTERNA" }), /Ya hay una obra/);

    await p.registrarPrestamo(admin, { presta: obra(VILLAS), recibe: obra(PROYECTO), fecha: "2026-11-20", monto: "1000", concepto: "Material La Noria" });
    await p.registrarPrestamo(admin, { presta: obra(PROYECTO), recibe: obra(VILLAS), fecha: "2026-11-21", monto: 300, concepto: "Pago Nelson" });
    await p.registrarPrestamo(admin, { presta: `parte:${sergio.id}`, recibe: obra(PROYECTO), fecha: "2026-11-21", monto: 50, concepto: "Adm." });
    await assert.rejects(p.registrarPrestamo(admin, { presta: obra(VILLAS), recibe: obra(VILLAS), fecha: "2026-11-21", monto: 1, concepto: "Prueba" }), /distintos/);

    let panel = await p.obtenerPanelPrestamos(admin);
    assert.deepEqual(
      panel.pares.map((x) => [x.deudor, x.acreedor, x.saldo]),
      [
        ["Obra Prueba", "Villas (ficticia)", 700],
        ["Obra Prueba", "Sergio", 50],
      ]
    );
    assert.deepEqual(panel.posiciones.map((x) => [x.nombre, x.saldo]), [["Villas (ficticia)", 700], ["Sergio", 50], ["Obra Prueba", -750]]);

    await p.registrarLiquidacion(admin, { paga: obra(PROYECTO), recibe: obra(VILLAS), fecha: "2026-12-01", monto: 200, forma: "COMPENSACION" });
    panel = await p.obtenerPanelPrestamos(admin);
    assert.equal(panel.pares.find((x) => x.acreedor === "Villas (ficticia)")!.saldo, 500);

    const liq = panel.movimientos.find((m) => m.tipo === "LIQUIDACION")!;
    await p.cancelarMovimientoPrestamo(admin, liq.id, "Era de otra semana");
    panel = await p.obtenerPanelPrestamos(admin);
    assert.equal(panel.pares.find((x) => x.acreedor === "Villas (ficticia)")!.saldo, 700);
    assert.equal(panel.movimientos.find((m) => m.id === liq.id)!.estatus, "CANCELADO");
    const log = await db.registroAuditoria.findMany({ where: { entidad: "MovimientoPrestamo", entidadId: liq.id } });
    assert.deepEqual(log.map((l) => l.accion).sort(), ["CAMBIAR_ESTATUS", "CREAR"]);
  });

  test("Reporte General: un pago repartido entre varios, un préstamo por quien puso el dinero", async () => {
    const sergio = await p.crearPartePrestamo(admin, { nombre: "Sergio", tipo: "PERSONA" });
    const guadalupe = await p.crearPartePrestamo(admin, { nombre: "Guadalupe", tipo: "OBRA_EXTERNA" });
    const datos = await p.obtenerPagosParaPrestamo(admin, PROYECTO, SEMANA);
    assert.deepEqual(datos.pagos.map((x) => [x.pagado, x.concepto]).sort(), [[1100, "Contratista · Obra civil"], [12150, "Contratista · Obra civil"]]);
    assert.ok(!datos.pagos.some((x) => x.movimientoSemanalId === pagoPendiente), "lo pendiente no se presta");
    assert.ok(!datos.opciones.some((o) => o.valor === obra(PROYECTO)), "la obra no se presta a sí misma");

    const asignaciones = [
      { movimientoSemanalId: pagoA, valorParte: `parte:${guadalupe.id}`, monto: 12000 },
      { movimientoSemanalId: pagoA, valorParte: `parte:${sergio.id}`, monto: 100 },
      { movimientoSemanalId: pagoA, valorParte: obra(VILLAS), monto: 50 },
      { movimientoSemanalId: pagoB, valorParte: obra(VILLAS), monto: 1100 },
    ];
    assert.deepEqual(await p.guardarPrestamosObraSemana(admin, PROYECTO, SEMANA, asignaciones), { cambios: true, prestamos: 3 });
    // Guardar lo mismo no duplica ni toca nada.
    assert.deepEqual(await p.guardarPrestamosObraSemana(admin, PROYECTO, SEMANA, asignaciones), { cambios: false, prestamos: 3 });
    let movs = await db.movimientoPrestamo.findMany({ where: { estatus: "VIGENTE" }, include: { pagos: true } });
    assert.deepEqual(movs.map((m) => Number(m.monto)).sort((a, b) => a - b), [100, 1150, 12000]);
    assert.ok(movs.every((m) => m.origen === "REPORTE_GENERAL" && m.semanaId === SEMANA));
    assert.equal(movs.find((m) => Number(m.monto) === 1150)!.pagos.length, 2);

    const reabierto = await p.obtenerPagosParaPrestamo(admin, PROYECTO, SEMANA);
    assert.equal(reabierto.pagos.find((x) => x.movimientoSemanalId === pagoA)!.asignaciones.length, 3);
    const resumen = await p.resumenPrestamosSemana(admin, SEMANA);
    assert.match(resumen[PROYECTO], /4 pagos con préstamo/);

    // Cambiar: lo anterior se cancela (no se borra) y queda lo nuevo.
    await p.guardarPrestamosObraSemana(admin, PROYECTO, SEMANA, [{ movimientoSemanalId: pagoB, valorParte: obra(VILLAS), monto: 1100 }]);
    const todos = await db.movimientoPrestamo.findMany({ orderBy: { createdAt: "asc" } });
    assert.deepEqual([todos.filter((m) => m.estatus === "VIGENTE").length, todos.filter((m) => m.estatus === "CANCELADO").length], [1, 3]);

    // Validaciones.
    await assert.rejects(p.guardarPrestamosObraSemana(admin, PROYECTO, SEMANA, [{ movimientoSemanalId: pagoB, valorParte: obra(VILLAS), monto: 1100.01 }]), /mayor a lo pagado/);
    await assert.rejects(p.guardarPrestamosObraSemana(admin, PROYECTO, SEMANA, [{ movimientoSemanalId: pagoPendiente, valorParte: obra(VILLAS), monto: 1 }]), /no está pagado/);
    await assert.rejects(p.guardarPrestamosObraSemana(admin, PROYECTO, SEMANA, [{ movimientoSemanalId: pagoA, valorParte: obra(PROYECTO), monto: 1 }]), /sí misma/);
  });

  test("liquidar un préstamo en particular, parcial; no se cancela un préstamo con liquidaciones", async () => {
    await p.registrarPrestamo(admin, { presta: obra(VILLAS), recibe: obra(PROYECTO), fecha: "2026-11-01", monto: 1000, concepto: "Material viejo" });
    await p.registrarPrestamo(admin, { presta: obra(VILLAS), recibe: obra(PROYECTO), fecha: "2026-11-20", monto: 400, concepto: "Material nuevo" });
    let panel = await p.obtenerPanelPrestamos(admin);
    const nuevo = panel.movimientos.find((m) => m.concepto === "Material nuevo")!;
    assert.deepEqual([nuevo.pagado, nuevo.pendiente], [0, 400]);

    // Abono al más reciente, aunque haya uno más antiguo: paga y recibe salen del préstamo.
    await p.registrarLiquidacion(admin, { prestamoId: nuevo.id, fecha: "2026-12-01", monto: 150, forma: "TRANSFERENCIA" });
    await assert.rejects(p.registrarLiquidacion(admin, { prestamoId: nuevo.id, fecha: "2026-12-01", monto: 250.01, forma: "EFECTIVO" }), /solo le faltan/);
    panel = await p.obtenerPanelPrestamos(admin);
    const fila = (c: string) => panel.movimientos.find((m) => m.concepto === c)!;
    assert.deepEqual([fila("Material nuevo").pagado, fila("Material nuevo").pendiente], [150, 250]);
    assert.deepEqual([fila("Material viejo").pagado, fila("Material viejo").pendiente], [0, 1000]);
    assert.equal(panel.pares[0].saldo, 1250);
    const abono = panel.movimientos.find((m) => m.tipo === "LIQUIDACION")!;
    assert.equal(abono.abonaA, "Material nuevo");
    assert.equal(abono.pendiente, null);

    // Una liquidación del par (sin préstamo) cubre primero el más antiguo.
    await p.registrarLiquidacion(admin, { paga: obra(PROYECTO), recibe: obra(VILLAS), fecha: "2026-12-02", monto: 1000, forma: "EFECTIVO" });
    panel = await p.obtenerPanelPrestamos(admin);
    assert.deepEqual([fila("Material viejo").pendiente, fila("Material nuevo").pendiente], [0, 250]);
    await assert.rejects(p.registrarLiquidacion(admin, { prestamoId: fila("Material viejo").id, fecha: "2026-12-02", monto: 1, forma: "EFECTIVO" }), /ya está liquidado/);

    await assert.rejects(p.cancelarMovimientoPrestamo(admin, nuevo.id, "Prueba"), /cancélalas primero/);
    await p.cancelarMovimientoPrestamo(admin, abono.id, "Era de otro préstamo");
    await p.cancelarMovimientoPrestamo(admin, nuevo.id, "Duplicado");
  });

  test("Reporte General: al reemplazar un préstamo, sus liquidaciones pasan al nuevo", async () => {
    await p.guardarPrestamosObraSemana(admin, PROYECTO, SEMANA, [{ movimientoSemanalId: pagoA, valorParte: obra(VILLAS), monto: 12150 }]);
    const prestamo = (await db.movimientoPrestamo.findFirstOrThrow({ where: { estatus: "VIGENTE" } })).id;
    await p.registrarLiquidacion(admin, { prestamoId: prestamo, fecha: "2026-12-05", monto: 5000, forma: "TRANSFERENCIA" });

    // Agregar otro pago: el préstamo de Villas se reemplaza y el abono lo sigue.
    await p.guardarPrestamosObraSemana(admin, PROYECTO, SEMANA, [
      { movimientoSemanalId: pagoA, valorParte: obra(VILLAS), monto: 12150 },
      { movimientoSemanalId: pagoB, valorParte: obra(VILLAS), monto: 1100 },
    ]);
    const nuevo = await db.movimientoPrestamo.findFirstOrThrow({ where: { estatus: "VIGENTE", tipo: "PRESTAMO" } });
    const abono = await db.movimientoPrestamo.findFirstOrThrow({ where: { tipo: "LIQUIDACION" } });
    assert.equal(abono.prestamoLiquidadoId, nuevo.id);
    assert.ok(await db.registroAuditoria.findFirst({ where: { entidadId: abono.id, accion: "EDITAR" } }));

    // Dejar a Villas con menos de lo ya abonado: no se guarda.
    await assert.rejects(
      p.guardarPrestamosObraSemana(admin, PROYECTO, SEMANA, [{ movimientoSemanalId: pagoB, valorParte: obra(VILLAS), monto: 1100 }]),
      /cancélalas primero/
    );
  });

  test("avisa de préstamos capturados a mano para la misma obra y semana", async () => {
    await p.registrarPrestamo(admin, { presta: obra(VILLAS), recibe: obra(PROYECTO), fecha: "2026-10-10", monto: 500, concepto: "Carga inicial S41" });
    await db.movimientoPrestamo.updateMany({ data: { semanaId: SEMANA } });
    const datos = await p.obtenerPagosParaPrestamo(admin, PROYECTO, SEMANA);
    assert.deepEqual(datos.manuales, [{ concepto: "Carga inicial S41", monto: 500, acreedor: "Villas (ficticia)" }]);
  });

  test("otra empresa no ve ni usa obras ajenas", async () => {
    const ajeno: UsuarioSesion = { ...usuarioDePrueba({ rol: "ADMINISTRADOR", empresaId: adminAjeno.empresaId!, modulos: MODULOS }), id: adminAjeno.id };
    await assert.rejects(p.registrarPrestamo(ajeno, { presta: obra(PROYECTO_AJENO), recibe: obra(PROYECTO), fecha: "2026-12-03", monto: 1, concepto: "Prueba" }), /no existe/);
    await assert.rejects(p.obtenerPagosParaPrestamo(ajeno, PROYECTO, SEMANA), /no existen/);
    await p.registrarPrestamo(admin, { presta: obra(VILLAS), recibe: obra(PROYECTO), fecha: "2026-12-03", monto: 10, concepto: "Prueba" });
    assert.equal((await p.obtenerPanelPrestamos(ajeno)).movimientos.length, 0);
  });
});
