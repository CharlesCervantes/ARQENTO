// Reporte General → «Ver concepto» (diciembre 2026), contra PostgreSQL REAL de
// pruebas: muestra solo los conceptos del corte de ese pago; un saldo
// trasladado, los del corte de donde viene (aunque venga de otro saldo). Sin
// corte, el contrato completo. Cifras y nombres ficticios.
import { after, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/server/db";
import { liquidarMovimiento } from "@/lib/server/reporte-general/liquidar";
import { obtenerReporteSemana } from "@/lib/server/reporte-general/queries";
import { EMPRESA, PROYECTO, SEMANA, admin, baseLimpiaConDatos } from "./apoyo/base";

after(() => db.$disconnect());
beforeEach(() => baseLimpiaConDatos());

const PAGO = { fechaPago: "2026-10-09", metodoPago: "EFECTIVO" };

// Contratista con 3 conceptos contratados; su corte solo trae el «Muro».
async function corteConUnConcepto() {
  const contratista = await db.beneficiario.create({ data: { empresaId: EMPRESA, tipo: "CONTRATISTA", nombre: "Albañil ficticio" } });
  const bp = await db.beneficiarioProyecto.create({ data: { beneficiarioId: contratista.id, proyectoId: PROYECTO } });
  const contrato = await db.contratoContratista.create({ data: { beneficiarioProyectoId: bp.id } });
  const partida = await db.partida.create({ data: { proyectoId: PROYECTO, nombre: "Obra civil" } });
  const conceptos = [];
  for (const [i, descripcion] of ["Muro", "Firme", "Aplanado"].entries()) {
    const c = await db.concepto.create({
      data: { partidaId: partida.id, descripcion, unidad: "M2", orden: i, cantidadContratada: 100, precioUnitarioContratista: 100 },
    });
    await db.contratoConcepto.create({ data: { contratoContratistaId: contrato.id, conceptoId: c.id, cantidad: 100, precioUnitarioContratista: 100 } });
    conceptos.push(c);
  }
  const cierre = await db.cierreSemanaProyecto.create({ data: { empresaId: EMPRESA, proyectoId: PROYECTO, semanaId: SEMANA, estatus: "CERRADA", cerradoPorId: admin.id } });
  const mov = await db.movimientoSemanal.create({
    data: { beneficiarioProyectoId: bp.id, semanaId: SEMANA, origen: "CORTE_CONTRATISTA", montoFinSemana: "1000.00", estatusAprobacion: "APROBADO", estatusPago: "PENDIENTE_PAGO", enviadoPorId: admin.id, aprobadoPorId: admin.id },
  });
  const muro = conceptos[0];
  const avance = await db.avanceConcepto.create({ data: { empresaId: EMPRESA, conceptoId: muro.id, semanaId: SEMANA, cantidadEjecutada: 10, estatusAprobacion: "APROBADO", registradoPorId: admin.id } });
  const contratoConcepto = await db.contratoConcepto.findUniqueOrThrow({ where: { conceptoId: muro.id } });
  await db.corteSemanal.create({
    data: {
      empresaId: EMPRESA, proyectoId: PROYECTO, semanaId: SEMANA, cierreSemanaProyectoId: cierre.id, beneficiarioProyectoId: bp.id, numero: 1,
      montoBruto: "1000.00", montoNeto: "1000.00", movimientoSemanalId: mov.id, generadoPorId: admin.id,
      detalle: {
        create: [{ conceptoId: muro.id, contratoConceptoId: contratoConcepto.id, avanceConceptoId: avance.id, descripcionConcepto: "Muro", unidad: "M2", cantidadEjecutada: 10, precioUnitarioContratista: 100, importe: "1000.00" }],
      },
    },
  });
  return { movId: mov.id, bpId: bp.id };
}

const fila = async (semanaId: string, movimientoId: string) => {
  const [obra] = (await obtenerReporteSemana(EMPRESA, semanaId)).filter((o) => o.proyecto.id === PROYECTO);
  return obra.contratistas.find((f) => f.movimientoId === movimientoId)!;
};

describe("Reporte General: Ver concepto del pago", () => {
  test("un corte muestra solo sus conceptos, no todo el contrato", async () => {
    const { movId } = await corteConUnConcepto();
    const f = await fila(SEMANA, movId);
    assert.deepEqual(f.conceptos, [{ descripcion: "Muro", unidad: "M2", cantidad: 10, importe: 1000 }]);
    assert.equal(f.fuenteConceptos.tipo, "CORTE");
  });

  test("un saldo trasladado (y el saldo de un saldo) muestra el concepto del corte de donde viene", async () => {
    const { movId } = await corteConUnConcepto();
    await liquidarMovimiento(admin, movId, PAGO, { montoPagado: "400", decision: "PASAR_SALDO", pendienteMostrado: "1000" });
    const saldo = await db.movimientoSemanal.findFirstOrThrow({ where: { movimientoOrigenSaldoId: movId } });
    let f = await fila(saldo.semanaId, saldo.id);
    assert.deepEqual(f.conceptos.map((c) => c.descripcion), ["Muro"]);
    assert.ok(f.fuenteConceptos.tipo === "CORTE" && f.fuenteConceptos.semana.startsWith("Semana "));

    await liquidarMovimiento(admin, saldo.id, PAGO, { montoPagado: "100", decision: "PASAR_SALDO", pendienteMostrado: "600" });
    const saldo2 = await db.movimientoSemanal.findFirstOrThrow({ where: { movimientoOrigenSaldoId: saldo.id } });
    f = await fila(saldo2.semanaId, saldo2.id);
    assert.deepEqual(f.conceptos.map((c) => c.descripcion), ["Muro"], "sube por la cadena hasta el corte");
  });

  test("un pago sin corte muestra el contrato completo", async () => {
    const { bpId } = await corteConUnConcepto();
    const manual = await db.movimientoSemanal.create({
      data: { beneficiarioProyectoId: bpId, semanaId: SEMANA, origen: "MANUAL", montoFinSemana: "300", estatusAprobacion: "APROBADO", estatusPago: "PENDIENTE_PAGO", enviadoPorId: admin.id },
    });
    const f = await fila(SEMANA, manual.id);
    assert.deepEqual(f.conceptos.map((c) => c.descripcion), ["Muro", "Firme", "Aplanado"]);
    assert.equal(f.fuenteConceptos.tipo, "CONTRATO");
  });
});
