// Utilidades por obra (diciembre 2026), contra PostgreSQL REAL. Datos ficticios.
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

const MODULOS = ["utilidades"];
const admin: UsuarioSesion = { ...usuarioDePrueba({ rol: "ADMINISTRADOR", empresaId: EMPRESA, modulos: MODULOS }), id: adminBase.id };
const director: UsuarioSesion = { ...usuarioDePrueba({ rol: "DIRECTOR", empresaId: EMPRESA, modulos: MODULOS }), id: adminBase.id };
const supervisor: UsuarioSesion = { ...usuarioDePrueba({ rol: "SUPERVISOR", empresaId: EMPRESA, modulos: MODULOS }), id: supervisorBase.id };
const adminSinModulo: UsuarioSesion = { ...usuarioDePrueba({ rol: "ADMINISTRADOR", empresaId: EMPRESA, modulos: [] }), id: adminBase.id };
const adminSinVistaPrivada: UsuarioSesion = { ...admin, vistaPrivadaActiva: false };

let u: typeof import("@/lib/server/utilidades");
let fin: typeof import("@/lib/server/control-de-obra/financiero-cliente");

after(() => db.$disconnect());
before(async () => {
  u = await import("@/lib/server/utilidades");
  fin = await import("@/lib/server/control-de-obra/financiero-cliente");
});

let capaId: string;
beforeEach(async () => {
  await baseLimpiaConDatos();
  // Estimación Priv. emitida: total 116 con IVA 16. Cobrados 58 (más un pago cancelado que no cuenta).
  const est = await db.estimacionCliente.create({ data: { empresaId: EMPRESA, proyectoId: PROYECTO, semanaId: SEMANA, generadoPorId: admin.id } });
  await db.estimacionClienteCapa.create({ data: { estimacionClienteId: est.id, capa: "OPERATIVO", estatus: "EMITIDA", numero: 1, total: 100, generadoPorId: admin.id } });
  const capa = await db.estimacionClienteCapa.create({
    data: { estimacionClienteId: est.id, capa: "PRIVADO", estatus: "EMITIDA", numero: 1, subtotal: 100, montoIVA: 16, total: 116, aplicaIVA: true, generadoPorId: admin.id },
  });
  capaId = capa.id;
  const cobro = { empresaId: EMPRESA, proyectoId: PROYECTO, tipo: "PAGO_ESTIMACION" as const, fecha: new Date(Date.UTC(2026, 9, 6)), registradoPorId: admin.id, estimacionClienteCapaId: capa.id };
  await db.movimientoFinancieroCliente.create({ data: { ...cobro, monto: 58 } });
  await db.movimientoFinancieroCliente.create({ data: { ...cobro, monto: 50, estatus: "CANCELADO" } });
  // Un depósito al fondo sin aplicar no es cobrado.
  await db.movimientoFinancieroCliente.create({ data: { empresaId: EMPRESA, proyectoId: PROYECTO, tipo: "APORTACION_FONDO", monto: 1000, fecha: new Date(Date.UTC(2026, 9, 6)), registradoPorId: admin.id } });

  const bp = await db.beneficiarioProyecto.create({ data: { beneficiarioId: BENEFICIARIO, proyectoId: PROYECTO } });
  const m = { beneficiarioProyectoId: bp.id, semanaId: SEMANA, enviadoPorId: admin.id, estatusAprobacion: "APROBADO" as const };
  await db.movimientoSemanal.create({ data: { ...m, origen: "CORTE_CONTRATISTA", montoFinSemana: 30, estatusPago: "LIQUIDADO", montoPagado: 31 } });
  await db.movimientoSemanal.create({ data: { ...m, origen: "NOMINA", montoFinSemana: 5, estatusPago: "PAGADO_PUENTE" } });
  await db.movimientoSemanal.create({ data: { ...m, origen: "REPOSICION_GASTOS", montoFinSemana: 10, estatusPago: "PENDIENTE_PAGO" } });
  await db.movimientoSemanal.create({ data: { ...m, origen: "MANUAL", montoFinSemana: 999, estatusAprobacion: "RECHAZADO", estatusPago: "PENDIENTE_PAGO" } });
  // Gasto pagado directo por la empresa (sin reposición): sí es egreso.
  await db.gastoObra.create({
    data: { empresaId: EMPRESA, proyectoId: PROYECTO, semanaId: SEMANA, fecha: new Date(Date.UTC(2026, 9, 6)), descripcion: "Renta de equipo", categoria: "MATERIALES", monto: 4, metodoPago: "TRANSFERENCIA", estatus: "APROBADO", capturadoPorId: admin.id },
  });
});

describe("Utilidades por obra", () => {
  test("solo Director y Administrador con el módulo y Vista privada", async () => {
    await u.obtenerUtilidadesPorObra(admin);
    await u.obtenerUtilidadesPorObra(director);
    for (const sin of [supervisor, adminSinModulo, adminSinVistaPrivada]) {
      await assert.rejects(u.obtenerUtilidadesPorObra(sin), (e: Error) => e.name === "SinPermisoError");
      await assert.rejects(u.registrarRetiroUtilidad(sin, PROYECTO, { monto: 1, fecha: "2026-12-03", metodoPago: "EFECTIVO" }));
    }
  });

  test("calcula cobrado sin IVA, pagado real y pendiente", async () => {
    const [obra] = await u.obtenerUtilidadesPorObra(admin);
    assert.equal(obra.proyectoId, PROYECTO);
    const r = obra.resumen;
    assert.deepEqual([r.cobrado, r.ivaCobrado, r.ingresoNeto], [58, 8, 50]);
    assert.deepEqual([r.pagado.MANO_OBRA, r.pagado.NOMINA, r.pagado.GASTOS, r.pagado.OTROS], [31, 5, 4, 0]);
    assert.equal(r.utilidadReal, 10);
    assert.deepEqual([r.porCobrar, r.porPagar, r.proyectada], [50, 10, 50]);
    assert.equal(obra.historicoIncompleto, false);
  });

  test("retiros: restan del disponible, se cancelan con motivo y quedan en bitácora", async () => {
    const retiro = await u.registrarRetiroUtilidad(admin, PROYECTO, { monto: "7.50", fecha: "2026-12-03", metodoPago: "TRANSFERENCIA", notas: "Parcial" });
    let d = await u.obtenerDetalleUtilidad(admin, PROYECTO);
    assert.deepEqual([d.resumen.retirado, d.resumen.disponible], [7.5, 2.5]);
    await assert.rejects(u.cancelarRetiroUtilidad(admin, retiro.id, ""), /motivo/);
    await u.cancelarRetiroUtilidad(admin, retiro.id, "Capturado dos veces");
    d = await u.obtenerDetalleUtilidad(admin, PROYECTO);
    assert.deepEqual([d.resumen.retirado, d.retiros[0].estatus, d.retiros[0].motivoCancelacion], [0, "CANCELADO", "Capturado dos veces"]);
    const bitacora = await db.registroAuditoria.findMany({ where: { entidad: "RetiroUtilidad", entidadId: retiro.id }, orderBy: { createdAt: "asc" } });
    assert.deepEqual(bitacora.map((b) => b.accion), ["CREAR", "CAMBIAR_ESTATUS"]);
    await assert.rejects(u.registrarRetiroUtilidad(admin, PROYECTO, { monto: 0, fecha: "2026-12-03", metodoPago: "EFECTIVO" }), /mayor a cero/);
  });

  test("obra migrada: histórico incompleto hasta capturar el saldo inicial; cada cambio en bitácora", async () => {
    await db.estimacionExterna.create({
      data: { empresaId: EMPRESA, proyectoId: PROYECTO, semanaId: SEMANA, capa: "PRIVADO", numero: 1, importe: 900, iva: 144, importeNeto: 1044, fechaPago: "1 marzo 2026", origen: "prueba" },
    });
    let d = await u.obtenerDetalleUtilidad(admin, PROYECTO);
    assert.equal(d.historicoIncompleto, true);
    assert.deepEqual(d.referenciaSaldoInicial, { importe: 900, estimaciones: 1 });
    await u.guardarSaldoInicialUtilidad(admin, PROYECTO, { cobradoSinIva: 900, pagado: 600, fechaCorte: "2026-11-20" });
    await u.guardarSaldoInicialUtilidad(admin, PROYECTO, { cobradoSinIva: 950, pagado: 600, fechaCorte: "2026-11-20", notas: "Corregido" });
    d = await u.obtenerDetalleUtilidad(admin, PROYECTO);
    assert.equal(d.historicoIncompleto, false);
    assert.equal(d.resumen.utilidadReal, 10 + 350);
    const log = await db.registroAuditoria.findMany({ where: { entidad: "SaldoInicialUtilidad" }, orderBy: { createdAt: "asc" } });
    assert.deepEqual(log.map((l) => l.accion), ["CREAR", "EDITAR"]);
    assert.deepEqual((log[1].valorAnterior as { cobradoSinIva: number }).cobradoSinIva, 900);
  });

  test("registrar pago del cliente desde Utilidades usa el mismo cobro y cubre la estimación", async () => {
    await fin.registrarPagoEstimacion(admin, capaId, { monto: 58, fecha: "2026-12-03" });
    const [e] = (await u.obtenerDetalleUtilidad(admin, PROYECTO)).estimaciones;
    assert.deepEqual([e.estado, e.cobrado, e.porCobrar], ["COBRADA", 116, 0]);
  });

  test("otra empresa no ve ni escribe en la obra", async () => {
    const ajeno: UsuarioSesion = { ...usuarioDePrueba({ rol: "ADMINISTRADOR", empresaId: adminAjeno.empresaId!, modulos: MODULOS }), id: adminAjeno.id };
    await assert.rejects(u.obtenerDetalleUtilidad(ajeno, PROYECTO), /no existe/);
    await assert.rejects(u.registrarRetiroUtilidad(ajeno, PROYECTO, { monto: 1, fecha: "2026-12-03", metodoPago: "EFECTIVO" }), /no existe/);
    assert.ok((await u.obtenerUtilidadesPorObra(ajeno)).every((o) => o.proyectoId === PROYECTO_AJENO));
  });
});
