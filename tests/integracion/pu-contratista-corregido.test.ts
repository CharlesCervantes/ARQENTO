import { after, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/server/db";
import { cambiarEstatusAprobacionAvance, guardarAvanceSemanal, obtenerAvanceSemanal } from "@/lib/server/control-de-obra/avance";
import { asignarConcepto, crearContratoContratista, editarConceptoEstructural } from "@/lib/server/control-de-obra/estructura-contractual";
import { cerrarSemana } from "@/lib/server/control-de-obra/cierre-semana";
import { EMPRESA, PROYECTO, SEMANA, admin, baseLimpiaConDatos } from "./apoyo/base";

// Caso MEZQUITAL PA (diciembre 2026): se corrige el P.U. de contratista de un
// concepto ya asignado y con avance capturado en una semana abierta.
const C = "concepto-pu", CERRADA = "semana-cerrada";
const DATOS = { descripcion: "Salida en muro", unidad: "SAL", cantidadContratada: 4 };
after(() => db.$disconnect());
beforeEach(async () => {
  await baseLimpiaConDatos();
  await db.proyecto.update({ where: { id: PROYECTO }, data: { esquemaContractual: "ADMINISTRACION", porcentajeAdministracionDefault: 10 } });
  const partida = await db.partida.create({ data: { proyectoId: PROYECTO, nombre: "INSTALACIONES ELECTRICAS" } });
  await db.concepto.create({ data: { id: C, partidaId: partida.id, ...DATOS, precioUnitarioContratista: 787.5 } });
});
const asignar = async () => asignarConcepto(admin, (await crearContratoContratista(admin, PROYECTO, { nombreNuevoContratista: "Sergio", descripcion: "x" })).id, { conceptoId: C });
const capturar = async () => {
  await guardarAvanceSemanal(admin, PROYECTO, { semanaId: SEMANA, filas: [{ conceptoId: C, cantidadEjecutada: 1, montoEjecutado: 787.5 }] });
  await cambiarEstatusAprobacionAvance(admin, C, SEMANA, "APROBADO");
};
const corregir = (precioUnitarioContratista: number) => editarConceptoEstructural(admin, C, { ...DATOS, precioUnitarioContratista });
const avance = (semanaId = SEMANA) => db.avanceConcepto.findUniqueOrThrow({ where: { conceptoId_semanaId: { conceptoId: C, semanaId } } });
const asignacion = () => db.contratoConcepto.findUniqueOrThrow({ where: { conceptoId: C } });

describe("Corregir el P.U. de contratista de un concepto", () => {
  test("la asignación y el avance de la semana abierta toman el P.U. nuevo, conservando la aprobación", async () => {
    await asignar();
    await capturar();
    const r = await corregir(250);
    assert.equal(r.avisoPrecio, null);
    assert.equal(Number((await asignacion()).precioUnitarioContratista), 250);
    const a = await avance();
    assert.deepEqual([Number(a.cantidadEjecutada), Number(a.montoEjecutado), a.estatusAprobacion], [1, 250, "APROBADO"]);
    const semana = await db.semana.findUniqueOrThrow({ where: { id: SEMANA } });
    const fila = (await obtenerAvanceSemanal(admin, PROYECTO, semana)).flatMap((p) => p.conceptos).find((x) => x.id === C)!;
    assert.equal(fila.precioUnitarioContratistaContratado, 250, "Avance de obra captura con el P.U. nuevo");
    const logs = await db.registroAuditoria.findMany({ where: { accion: "EDITAR", entidad: { in: ["ContratoConcepto", "AvanceConcepto"] } } });
    assert.deepEqual(logs.map((l) => l.entidad).sort(), ["AvanceConcepto", "ContratoConcepto"]);
    await cerrarSemana(admin, PROYECTO, SEMANA);
    const det = await db.corteSemanalConcepto.findFirstOrThrow();
    assert.deepEqual([Number(det.precioUnitarioContratista), Number(det.importe)], [250, 250]);
  });

  test("una semana ya cerrada no se recalcula", async () => {
    await db.semana.create({ data: { id: CERRADA, empresaId: EMPRESA, numero: 40, anio: 2026, fechaInicio: new Date(Date.UTC(2026, 8, 28)), fechaFin: new Date(Date.UTC(2026, 9, 3)) } });
    await db.cierreSemanaProyecto.create({ data: { empresaId: EMPRESA, proyectoId: PROYECTO, semanaId: CERRADA, cerradoPorId: admin.id } });
    await db.avanceConcepto.create({ data: { empresaId: EMPRESA, conceptoId: C, semanaId: CERRADA, cantidadEjecutada: 1, montoEjecutado: 787.5, estatusAprobacion: "APROBADO", registradoPorId: admin.id } });
    await corregir(250);
    assert.equal(Number((await avance(CERRADA)).montoEjecutado), 787.5);
  });

  test("si el concepto ya está en un corte, el contrato y el avance no cambian y avisa", async () => {
    await asignar();
    await capturar();
    await cerrarSemana(admin, PROYECTO, SEMANA);
    const r = await corregir(250);
    assert.match(r.avisoPrecio ?? "", /ya está en un corte/);
    assert.equal(Number((await asignacion()).precioUnitarioContratista), 787.5);
    assert.equal(Number((await avance()).montoEjecutado), 787.5);
    assert.equal(Number((await db.concepto.findUniqueOrThrow({ where: { id: C } })).precioUnitarioContratista), 250);
  });

  test("sin contratista asignado, el avance de la semana abierta también se recalcula", async () => {
    await capturar();
    await corregir(250);
    assert.equal(Number((await avance()).montoEjecutado), 250);
  });

  test("cambiar otro dato sin tocar el P.U. no recalcula nada", async () => {
    await asignar();
    await capturar();
    await editarConceptoEstructural(admin, C, { ...DATOS, descripcion: "Otra", precioUnitarioContratista: 787.5 });
    assert.equal(Number((await avance()).montoEjecutado), 787.5);
    assert.equal(await db.registroAuditoria.count({ where: { entidad: "AvanceConcepto", accion: "EDITAR" } }), 0);
  });
});
