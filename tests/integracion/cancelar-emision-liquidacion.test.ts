// Cancelar emisión y cancelar liquidación (diciembre 2026), contra PostgreSQL
// REAL de pruebas. Cifras ficticias.
import { cerrarSesionSimulada } from "./apoyo/sesion-simulada"; // primero: registra next/headers simulado
import { after, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/server/db";
import { cerrarSemana } from "@/lib/server/control-de-obra/cierre-semana";
import { guardarAvanceSemanal, cambiarEstatusAprobacionAvance } from "@/lib/server/control-de-obra/avance";
import { asignarConcepto, crearContratoContratista } from "@/lib/server/control-de-obra/estructura-contractual";
import { cancelarEmisionEstimacion, emitirEstimacion, puedeCancelarseEmision } from "@/lib/server/control-de-obra/estimacion-cliente";
import { cancelarLiquidacion, liquidarMovimiento } from "@/lib/server/reporte-general/liquidar";
import { EMPRESA, PROYECTO, SEMANA, admin, baseLimpiaConDatos, supervisor } from "./apoyo/base";

const S42 = "semana-cancelar-42";
after(() => db.$disconnect());
beforeEach(async () => {
  cerrarSesionSimulada();
  await baseLimpiaConDatos();
});

async function dosSemanasCerradas() {
  await db.semana.create({
    data: { id: S42, empresaId: EMPRESA, numero: 42, anio: 2026, fechaInicio: new Date(Date.UTC(2026, 9, 12)), fechaFin: new Date(Date.UTC(2026, 9, 18)) },
  });
  const partida = await db.partida.create({ data: { proyectoId: PROYECTO, nombre: "Albañilería" } });
  const k = await crearContratoContratista(admin, PROYECTO, { nombreNuevoContratista: "Contratista prueba", descripcion: "Prueba" });
  for (const [id, semanaId] of [["concepto-a", SEMANA], ["concepto-b", S42]] as const) {
    await db.concepto.create({
      data: { id, partidaId: partida.id, descripcion: `Muro ${id}`, unidad: "m2", cantidadContratada: 100, precioUnitarioContratista: 300, precioUnitarioContratistaPrivado: 400 },
    });
    await asignarConcepto(admin, k.id, { conceptoId: id });
    await guardarAvanceSemanal(admin, PROYECTO, { semanaId, filas: [{ conceptoId: id, cantidadEjecutada: 10 }] });
    await cambiarEstatusAprobacionAvance(admin, id, semanaId, "APROBADO");
  }
  await cerrarSemana(admin, PROYECTO, SEMANA);
  await cerrarSemana(admin, PROYECTO, S42);
}
const capa = (semanaId: string, c: "OPERATIVO" | "PRIVADO") =>
  db.estimacionClienteCapa.findFirstOrThrow({ where: { capa: c, estimacionCliente: { proyectoId: PROYECTO, semanaId } } });
const contadores = async () => {
  const p = await db.proyecto.findUniqueOrThrow({ where: { id: PROYECTO } });
  return [p.ultimoNumeroEstimacionOperativo, p.ultimoNumeroEstimacionPrivado];
};
const motivo = "Se emitió antes de capturar precios";

describe("Cancelar emisión", () => {
  test("la Privada regresa a borrador con su folio (y la General si se pide); al reemitir toma el mismo número", async () => {
    await dosSemanasCerradas();
    await emitirEstimacion(admin, (await capa(SEMANA, "PRIVADO")).id, false); // emite también la General
    assert.deepEqual(await contadores(), [1, 1]);
    const consulta = await puedeCancelarseEmision(admin, (await capa(SEMANA, "PRIVADO")).id);
    assert.deepEqual(consulta, { cancelable: true, motivo: null, general: { numero: 1, cancelable: true } });

    await assert.rejects(cancelarEmisionEstimacion(admin, (await capa(SEMANA, "PRIVADO")).id, { motivo: "" }), /motivo/);
    await assert.rejects(cancelarEmisionEstimacion(supervisor, (await capa(SEMANA, "PRIVADO")).id, { motivo }));

    // Documento ya descargado: sus datos congelados se limpian al cancelar.
    await db.estimacionClienteCapa.update({ where: { id: (await capa(SEMANA, "PRIVADO")).id }, data: { fechaCorteDocumento: new Date(), montoContratoCongelado: 4000 } });
    const r = await cancelarEmisionEstimacion(admin, (await capa(SEMANA, "PRIVADO")).id, { motivo, incluirGeneral: true });
    assert.deepEqual(r, [{ capa: "PRIVADO", numero: 1 }, { capa: "OPERATIVO", numero: 1 }]);
    for (const c of ["PRIVADO", "OPERATIVO"] as const) {
      const x = await capa(SEMANA, c);
      assert.deepEqual([x.estatus, x.numero, Number(x.total), x.fechaCorteDocumento, x.montoContratoCongelado], ["BORRADOR", null, 0, null, null]);
      assert.equal(await db.estimacionClienteCapaConcepto.count({ where: { estimacionClienteCapaId: x.id } }), 0, "sin congelado");
      const bitacora = await db.registroAuditoria.findFirstOrThrow({ where: { entidadId: x.id, accion: "CAMBIAR_ESTATUS" }, orderBy: { createdAt: "desc" } });
      assert.match(JSON.stringify(bitacora.valorNuevo), /Emisión cancelada: Se emitió antes/);
      assert.equal((bitacora.valorAnterior as { numero: number }).numero, 1);
    }
    assert.deepEqual(await contadores(), [0, 0]);

    // Reemitir: mismo folio.
    await emitirEstimacion(admin, (await capa(SEMANA, "OPERATIVO")).id, false);
    assert.equal((await capa(SEMANA, "OPERATIVO")).numero, 1);
  });

  test("sin incluirGeneral, solo la Privada; solo la última; no con cobros vigentes", async () => {
    await dosSemanasCerradas();
    await emitirEstimacion(admin, (await capa(SEMANA, "PRIVADO")).id, false);
    await emitirEstimacion(admin, (await capa(S42, "OPERATIVO")).id, false);
    assert.deepEqual(await contadores(), [2, 1]);

    await assert.rejects(cancelarEmisionEstimacion(admin, (await capa(SEMANA, "OPERATIVO")).id, { motivo }), /Solo se puede cancelar la última estimación General emitida \(la 2\)/);
    assert.equal((await puedeCancelarseEmision(admin, (await capa(SEMANA, "PRIVADO")).id)).general?.cancelable, false);

    await cancelarEmisionEstimacion(admin, (await capa(SEMANA, "PRIVADO")).id, { motivo });
    assert.equal((await capa(SEMANA, "PRIVADO")).estatus, "BORRADOR");
    assert.equal((await capa(SEMANA, "OPERATIVO")).estatus, "EMITIDA", "la General no se tocó");
    assert.deepEqual(await contadores(), [2, 0]);

    const g42 = await capa(S42, "OPERATIVO");
    const cobro = await db.movimientoFinancieroCliente.create({
      data: { empresaId: EMPRESA, proyectoId: PROYECTO, tipo: "PAGO_ESTIMACION", monto: 100, fecha: new Date(), estimacionClienteCapaId: g42.id, registradoPorId: admin.id },
    });
    await assert.rejects(cancelarEmisionEstimacion(admin, g42.id, { motivo }), /cobros o fondo aplicado/);
    await db.movimientoFinancieroCliente.update({ where: { id: cobro.id }, data: { estatus: "CANCELADO" } });
    await cancelarEmisionEstimacion(admin, g42.id, { motivo });
    assert.deepEqual(await contadores(), [1, 0]);
  });
});

describe("Cancelar liquidación", () => {
  let n = 0;
  const movimiento = async (monto: number) => {
    n += 1;
    const b = await db.beneficiario.create({ data: { empresaId: EMPRESA, tipo: "ADMINISTRACION", nombre: `Persona ficticia ${n}` } });
    const p = await db.beneficiarioProyecto.create({ data: { beneficiarioId: b.id, proyectoId: PROYECTO } });
    return db.movimientoSemanal.create({
      data: { beneficiarioProyectoId: p.id, semanaId: SEMANA, origen: "MANUAL", montoFinSemana: monto, estatusAprobacion: "APROBADO", estatusPago: "PENDIENTE_PAGO", enviadoPorId: admin.id },
    });
  };
  const datosPago = { fechaPago: "2026-10-09T12:00:00.000Z", metodoPago: "EFECTIVO" };

  test("regresa a pendiente, cancela el saldo trasladado pendiente y se puede volver a liquidar", async () => {
    const m = await movimiento(1000);
    await liquidarMovimiento(admin, m.id, datosPago, { montoPagado: "600", decision: "PASAR_SALDO", pendienteMostrado: "1000" });
    const saldo = await db.movimientoSemanal.findFirstOrThrow({ where: { movimientoOrigenSaldoId: m.id } });

    await assert.rejects(cancelarLiquidacion(admin, m.id, ""), /motivo/);
    await assert.rejects(cancelarLiquidacion(supervisor, m.id, "Cantidad equivocada"));
    await cancelarLiquidacion(admin, m.id, "Cantidad equivocada");

    const d = await db.movimientoSemanal.findUniqueOrThrow({ where: { id: m.id } });
    assert.deepEqual([d.estatusPago, d.montoPagado, d.fechaPago, d.resultadoLiquidacion, Number(d.montoFinSemana)], ["PENDIENTE_PAGO", null, null, null, 1000]);
    assert.equal((await db.movimientoSemanal.findUniqueOrThrow({ where: { id: saldo.id } })).estatusAprobacion, "CANCELADO");
    const bitacora = await db.registroAuditoria.findFirstOrThrow({ where: { entidadId: m.id, accion: "CAMBIAR_ESTATUS" } });
    assert.equal((bitacora.valorAnterior as { montoPagado: number }).montoPagado, 600);

    await assert.rejects(cancelarLiquidacion(admin, m.id, "Otra vez"), /no está liquidado/);
    await liquidarMovimiento(admin, m.id, datosPago, { montoPagado: "1000", pendienteMostrado: "1000" });
    assert.equal(Number((await db.movimientoSemanal.findUniqueOrThrow({ where: { id: m.id } })).montoPagado), 1000);
  });

  test("no se puede si el saldo trasladado ya se pagó", async () => {
    const m = await movimiento(1000);
    await liquidarMovimiento(admin, m.id, datosPago, { montoPagado: "600", decision: "PASAR_SALDO", pendienteMostrado: "1000" });
    const saldo = await db.movimientoSemanal.findFirstOrThrow({ where: { movimientoOrigenSaldoId: m.id } });
    await liquidarMovimiento(admin, saldo.id, datosPago, { montoPagado: "400", pendienteMostrado: "400" });
    await assert.rejects(cancelarLiquidacion(admin, m.id, "Cantidad equivocada"), /ya se pagó/);
    assert.equal((await db.movimientoSemanal.findUniqueOrThrow({ where: { id: m.id } })).estatusPago, "LIQUIDADO");
  });
});
