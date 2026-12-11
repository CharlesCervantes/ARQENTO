// Recibo de contratista con pago parcial (diciembre 2026), contra PostgreSQL
// REAL de pruebas. El recibo del corte muestra la estimación completa y lo
// realmente pagado; el saldo trasladado lleva su propio recibo (folio nuevo).
// Cifras y nombres ficticios.
import { after, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/server/db";
import {
  generarRecibo,
  generarReciboSaldo,
  obtenerDatosPdfRecibo,
  obtenerDatosPdfRecibosSemana,
  obtenerDetalleCorte,
} from "@/lib/server/control-de-obra/recibos";
import { liquidarMovimiento } from "@/lib/server/reporte-general/liquidar";
import { obtenerReporteSemana } from "@/lib/server/reporte-general/queries";
import { EMPRESA, PROYECTO, SEMANA, admin, baseLimpiaConDatos } from "./apoyo/base";

after(() => db.$disconnect());
beforeEach(() => baseLimpiaConDatos());

const PAGO = { fechaPago: "2026-10-09", metodoPago: "EFECTIVO" };

async function corteDe10000() {
  const contratista = await db.beneficiario.create({ data: { id: "contratista-parcial", empresaId: EMPRESA, tipo: "CONTRATISTA", nombre: "Albañil ficticio" } });
  const bp = await db.beneficiarioProyecto.create({ data: { beneficiarioId: contratista.id, proyectoId: PROYECTO } });
  const cierre = await db.cierreSemanaProyecto.create({ data: { empresaId: EMPRESA, proyectoId: PROYECTO, semanaId: SEMANA, estatus: "CERRADA", cerradoPorId: admin.id } });
  const mov = await db.movimientoSemanal.create({
    data: { beneficiarioProyectoId: bp.id, semanaId: SEMANA, origen: "CORTE_CONTRATISTA", montoFinSemana: "10000.00", estatusAprobacion: "APROBADO", estatusPago: "PENDIENTE_PAGO", enviadoPorId: admin.id, aprobadoPorId: admin.id },
  });
  await db.corteSemanal.create({
    data: { id: "c1", empresaId: EMPRESA, proyectoId: PROYECTO, semanaId: SEMANA, cierreSemanaProyectoId: cierre.id, beneficiarioProyectoId: bp.id, numero: 1, montoBruto: "10000.00", montoNeto: "10000.00", movimientoSemanalId: mov.id, generadoPorId: admin.id },
  });
  return mov.id;
}

describe("Recibo con pago parcial", () => {
  test("el recibo del corte: estimación completa, lo pagado y el saldo a la semana siguiente", async () => {
    const movId = await corteDe10000();
    const recibo = await generarRecibo(admin, "c1");
    assert.equal((await obtenerDatosPdfRecibo(admin, recibo.id)).pago, null, "sin pagar: como siempre");

    await liquidarMovimiento(admin, movId, PAGO, { montoPagado: "4000", decision: "PASAR_SALDO", pendienteMostrado: "10000" });
    const pdf = await obtenerDatosPdfRecibo(admin, recibo.id);
    assert.equal(pdf.total, 10000, "el total de la estimación no cambia");
    assert.equal(pdf.pago?.esteRecibo, 4000);
    assert.equal(pdf.pago?.diferencia, 6000);
    assert.equal(pdf.pago?.tipoDiferencia, "PENDIENTE_SIGUIENTE_SEMANA");
    assert.ok(pdf.pago?.semanaSiguiente);
  });

  test("recibo del saldo: folio nuevo, no reemplaza al del corte, y se puede regenerar", async () => {
    const movId = await corteDe10000();
    const delCorte = await generarRecibo(admin, "c1");
    await liquidarMovimiento(admin, movId, PAGO, { montoPagado: "4000", decision: "PASAR_SALDO", pendienteMostrado: "10000" });
    const saldo = await db.movimientoSemanal.findFirstOrThrow({ where: { movimientoOrigenSaldoId: movId } });

    const r1 = await generarReciboSaldo(admin, saldo.id);
    assert.notEqual(r1.folio, delCorte.folio);
    let pdf = await obtenerDatosPdfRecibo(admin, r1.id);
    assert.equal(pdf.pago?.esSaldo, true);
    assert.equal(pdf.pago?.liquidado, false);
    assert.equal(pdf.pago?.pagadoAntes, 4000);
    assert.equal(pdf.pago?.esteRecibo, 6000);
    assert.equal(pdf.contratistaNombre, "Albañil ficticio");

    await liquidarMovimiento(admin, saldo.id, PAGO, { montoPagado: "6000", pendienteMostrado: "6000" });
    pdf = await obtenerDatosPdfRecibo(admin, r1.id);
    assert.equal(pdf.pago?.liquidado, true);
    assert.equal(pdf.pago?.esteRecibo, 6000);
    assert.equal(pdf.pago?.diferencia, 0);

    // El recibo del corte sigue siendo el suyo en Contratistas y en la descarga de la semana.
    assert.equal((await obtenerDetalleCorte(admin, "c1")).reciboVigente?.id, delCorte.id);
    assert.deepEqual((await obtenerDatosPdfRecibosSemana(admin, PROYECTO, SEMANA)).map((r) => r.folio), [delCorte.folio]);

    const r2 = await generarReciboSaldo(admin, saldo.id);
    assert.equal((await db.reciboPago.findUniqueOrThrow({ where: { id: r1.id } })).estatus, "SUPERSEDIDO");
    assert.equal((await db.reciboPago.findUniqueOrThrow({ where: { id: delCorte.id } })).estatus, "VIGENTE");
    assert.equal((await db.reciboPago.findUniqueOrThrow({ where: { id: r2.id } })).movimientoSaldoId, saldo.id);
  });

  test("Reporte General: la fila del saldo ofrece su propio recibo", async () => {
    const movId = await corteDe10000();
    await liquidarMovimiento(admin, movId, PAGO, { montoPagado: "4000", decision: "PASAR_SALDO", pendienteMostrado: "10000" });
    const saldo = await db.movimientoSemanal.findFirstOrThrow({ where: { movimientoOrigenSaldoId: movId } });
    const recibo = await generarReciboSaldo(admin, saldo.id);

    const [obra] = (await obtenerReporteSemana(EMPRESA, saldo.semanaId)).filter((o) => o.proyecto.id === PROYECTO);
    const fila = obra.contratistas.find((f) => f.movimientoId === saldo.id);
    assert.equal(fila?.reciboDeSaldo, true);
    assert.equal(fila?.reciboId, recibo.id);
  });

  test("un saldo que no viene de un corte no lleva recibo de contratista", async () => {
    const proveedor = await db.beneficiario.create({ data: { empresaId: EMPRESA, tipo: "PROVEEDOR", nombre: "Proveedor ficticio" } });
    const bp = await db.beneficiarioProyecto.create({ data: { beneficiarioId: proveedor.id, proyectoId: PROYECTO } });
    const origen = await db.movimientoSemanal.create({
      data: { beneficiarioProyectoId: bp.id, semanaId: SEMANA, origen: "MANUAL", montoFinSemana: "500", estatusAprobacion: "APROBADO", estatusPago: "LIQUIDADO", enviadoPorId: admin.id },
    });
    const saldo = await db.movimientoSemanal.create({
      data: { beneficiarioProyectoId: bp.id, semanaId: SEMANA, origen: "SALDO_TRASLADADO", montoFinSemana: "200", estatusAprobacion: "APROBADO", estatusPago: "PENDIENTE_PAGO", enviadoPorId: admin.id, movimientoOrigenSaldoId: origen.id },
    });
    await assert.rejects(generarReciboSaldo(admin, saldo.id), /no viene de un corte/);
  });
});
