// Recibo de pagos de Personal / Administración (diciembre 2026), contra
// PostgreSQL REAL. Caso real: Sergio arma el sobre, redondea, liquida y
// después entrega el recibo, que tiene que decir lo mismo que el sobre.
// Cifras y nombres ficticios.
import { after, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/server/db";
import { liquidarMovimiento } from "@/lib/server/reporte-general/liquidar";
import {
  estadoRecibosPersonal,
  generarReciboPersonal,
  obtenerDatosPdfReciboPersonal,
} from "@/lib/server/reporte-general/recibos-personal";
import { SinPermisoError, ValidacionError } from "@/lib/server/control-de-obra/proyectos";
import { BENEFICIARIO, EMPRESA, PROYECTO, SEMANA, admin, baseLimpiaConDatos, supervisor } from "./apoyo/base";

const CHARLES = BENEFICIARIO; // tipo ADMINISTRACION en la base de pruebas
const CONTRATISTA = "benef-contratista";
const OTRA_OBRA = "obra-dos";
after(() => db.$disconnect());

let bpUno = "";
let bpDos = "";
beforeEach(async () => {
  await baseLimpiaConDatos();
  await db.proyecto.create({ data: { id: OTRA_OBRA, empresaId: EMPRESA, nombre: "Obra Dos" } });
  await db.beneficiario.create({ data: { id: CONTRATISTA, empresaId: EMPRESA, tipo: "CONTRATISTA", nombre: "Contratista ficticio" } });
  bpUno = (await db.beneficiarioProyecto.create({ data: { beneficiarioId: CHARLES, proyectoId: PROYECTO, puesto: "Administración" } })).id;
  bpDos = (await db.beneficiarioProyecto.create({ data: { beneficiarioId: CHARLES, proyectoId: OTRA_OBRA, puesto: "Administración" } })).id;
});

const pago = (bp: string, monto: number, origen: "ADMINISTRACION_INTERNA" | "REPOSICION_GASTOS" | "MANUAL" = "ADMINISTRACION_INTERNA") =>
  db.movimientoSemanal.create({
    data: { beneficiarioProyectoId: bp, semanaId: SEMANA, origen, montoFinSemana: monto, estatusAprobacion: "APROBADO", estatusPago: "PENDIENTE_PAGO", enviadoPorId: admin.id },
  });
const liquidar = (id: string, montoPagado: number, pendiente: number, extra: Record<string, unknown> = {}) =>
  liquidarMovimiento(admin, id, { fechaPago: "2026-10-09", metodoPago: "EFECTIVO" }, { montoPagado: String(montoPagado), pendienteMostrado: String(pendiente), ...extra });

describe("Recibo de Personal / Administración", () => {
  test("Sergio redondea $1,690 a $1,700 y liquida: el recibo dice $1,700 (el sobre)", async () => {
    const m = await pago(bpUno, 1690);
    await liquidar(m.id, 1700, 1690);
    const r = await generarReciboPersonal(admin, CHARLES, SEMANA);
    assert.equal(r.total, 1700);
    assert.match(r.folio, /^REC-\d{6}$/);
    const pdf = await obtenerDatosPdfReciboPersonal(admin, r.id);
    assert.deepEqual(
      pdf.lineas.map((l) => [l.obra, l.importeOriginal, l.pagado, l.diferencia, l.estado]),
      [["Obra Prueba", 1690, 1700, 10, "PAGADO"]]
    );
  });

  test("varias obras redondeadas y una pagada de menos: el total es lo liquidado; lo pendiente se lista sin sumar", async () => {
    const a = await pago(bpUno, 2853.17);
    const b = await pago(bpDos, 652.3);
    const c = await pago(bpDos, 33097.96, "REPOSICION_GASTOS");
    const pendiente = await pago(bpUno, 500, "MANUAL");
    await liquidar(a.id, 2850, 2853.17, { decision: "LIQUIDAR_CON_MONTO" });
    await liquidar(b.id, 700, 652.3);
    await liquidar(c.id, 33100, 33097.96);
    const r = await generarReciboPersonal(admin, CHARLES, SEMANA);
    assert.equal(r.total, 2850 + 700 + 33100);
    const pdf = await obtenerDatosPdfReciboPersonal(admin, r.id);
    assert.equal(pdf.lineas.length, 4);
    const pend = pdf.lineas.find((l) => l.movimientoId === pendiente.id)!;
    assert.deepEqual([pend.estado, pend.pagado], ["PENDIENTE", null]);
    assert.equal(pdf.lineas.find((l) => l.movimientoId === a.id)!.diferencia, -3.17);
  });

  test("si después se liquida otro pago, el recibo queda desactualizado; regenerar deja el anterior sustituido", async () => {
    const a = await pago(bpUno, 1000);
    const b = await pago(bpDos, 400);
    await liquidar(a.id, 1000, 1000);
    const primero = await generarReciboPersonal(admin, CHARLES, SEMANA);
    assert.equal((await estadoRecibosPersonal(admin, SEMANA, [CHARLES]))[CHARLES].desactualizado, false);
    await liquidar(b.id, 400, 400);
    const estado = (await estadoRecibosPersonal(admin, SEMANA, [CHARLES]))[CHARLES];
    assert.deepEqual([estado.folio, estado.desactualizado], [primero.folio, true]);
    const segundo = await generarReciboPersonal(admin, CHARLES, SEMANA);
    assert.equal(segundo.total, 1400);
    assert.notEqual(segundo.folio, primero.folio);
    assert.equal((await db.reciboPersonal.findUniqueOrThrow({ where: { id: primero.id } })).estatus, "SUPERSEDIDO");
    assert.equal((await obtenerDatosPdfReciboPersonal(admin, primero.id)).vigente, false);
    assert.equal((await estadoRecibosPersonal(admin, SEMANA, [CHARLES]))[CHARLES].desactualizado, false);
  });

  test("sin pagos liquidados no se genera; solo Personal / Administración; el Supervisor no genera", async () => {
    await pago(bpUno, 1000);
    await assert.rejects(generarReciboPersonal(admin, CHARLES, SEMANA), /liquidados/);
    await assert.rejects(generarReciboPersonal(admin, CONTRATISTA, SEMANA), ValidacionError);
    await assert.rejects(generarReciboPersonal(supervisor, CHARLES, SEMANA), SinPermisoError);
  });

  test("comparte la serie de folios con los recibos de contratistas", async () => {
    await db.empresa.update({ where: { id: EMPRESA }, data: { ultimoFolioRecibo: 41 } });
    const m = await pago(bpUno, 100);
    await liquidar(m.id, 100, 100);
    assert.equal((await generarReciboPersonal(admin, CHARLES, SEMANA)).folio, "REC-000042");
    assert.equal((await db.empresa.findUniqueOrThrow({ where: { id: EMPRESA } })).ultimoFolioRecibo, 42);
  });
});
