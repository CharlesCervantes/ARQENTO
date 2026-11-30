// Fondo del cliente recibido antes de ARQENTO (diciembre 2026), contra
// PostgreSQL REAL: «fondo total histórico» y «saldo disponible al corte»,
// solo en Privado, sin ingreso nuevo y sin descontar dos veces las
// estimaciones importadas. Cifras ficticias.
import { after, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/server/db";
import {
  cancelarMovimientoFinancieroCliente,
  editarMontoAportacionFondo,
  obtenerAportacionesFondo,
  obtenerControlContractual,
  registrarAportacionFondo,
} from "@/lib/server/control-de-obra/financiero-cliente";
import { aplicarFondoHistorico } from "@/lib/server/control-de-obra/fondo-historico";
import { obtenerEstimacionesExternas } from "@/lib/server/control-de-obra/estimaciones-externas";
import { obtenerIngresos, guardarDecoracionIngreso } from "@/lib/server/contabilidad/ingresos";
import { cerrarSemana } from "@/lib/server/control-de-obra/cierre-semana";
import { emitirEstimacion } from "@/lib/server/control-de-obra/estimacion-cliente";
import { guardarAvanceSemanal, cambiarEstatusAprobacionAvance } from "@/lib/server/control-de-obra/avance";
import { asignarConcepto, crearContratoContratista } from "@/lib/server/control-de-obra/estructura-contractual";
import { usuarioDePrueba } from "../helpers/usuarios";
import { EMPRESA, PROYECTO, SEMANA, admin, baseLimpiaConDatos, supervisor } from "./apoyo/base";

const S42 = "semana-fh-42";
const S43 = "semana-fh-43";
const C = "concepto-fh";
const sinVista = { ...usuarioDePrueba({ rol: "ADMINISTRADOR", empresaId: EMPRESA, vistaPrivadaActiva: false }), id: admin.id };
const sup = { ...usuarioDePrueba({ rol: "SUPERVISOR", empresaId: EMPRESA }), id: supervisor.id };
// Importes privados importados (con 6 decimales, como el importador): Σ al centavo = 3,500.56.
const EXTERNAS_PRIV = [[SEMANA, 1, 1000.004], [S42, 2, 2500.555]] as const;
const FECHA_HISTORICA = "2026-11-28";

after(() => db.$disconnect());
beforeEach(async () => {
  await baseLimpiaConDatos();
  await db.empresa.update({ where: { id: EMPRESA }, data: { privadoHabilitado: true } });
  await db.proyecto.update({
    where: { id: PROYECTO },
    data: { esquemaContractual: "ADMINISTRACION", porcentajeAdministracionDefault: 15, porcentajeAdministracionPrivadoDefault: 15, ultimoNumeroEstimacionOperativo: 2, ultimoNumeroEstimacionPrivado: 2 },
  });
  await db.semana.createMany({
    data: [
      { id: S42, empresaId: EMPRESA, numero: 42, anio: 2026, fechaInicio: new Date(Date.UTC(2026, 9, 12)), fechaFin: new Date(Date.UTC(2026, 9, 17)) },
      { id: S43, empresaId: EMPRESA, numero: 43, anio: 2026, fechaInicio: new Date(Date.UTC(2026, 9, 19)), fechaFin: new Date(Date.UTC(2026, 9, 24)) },
    ],
  });
  const partida = await db.partida.create({ data: { proyectoId: PROYECTO, nombre: "Obra civil" } });
  await db.concepto.create({ data: { id: C, partidaId: partida.id, descripcion: "M2 de construcción", unidad: "M2", cantidadContratada: 100, precioUnitarioContratista: 100, precioUnitarioContratistaPrivado: 130 } });
  for (const [semanaId, numero, importe] of EXTERNAS_PRIV) {
    await db.cierreSemanaProyecto.create({ data: { empresaId: EMPRESA, proyectoId: PROYECTO, semanaId, cerradoPorId: admin.id, historicoImportado: true } });
    await db.avanceConcepto.create({ data: { empresaId: EMPRESA, conceptoId: C, semanaId, cantidadEjecutada: 5, estatusAprobacion: "APROBADO", registradoPorId: admin.id } });
    await db.estimacionExterna.create({ data: { empresaId: EMPRESA, proyectoId: PROYECTO, semanaId, capa: "PRIVADO", numero, importe, iva: 0, importeNeto: importe, origen: "prueba" } });
    await db.estimacionExterna.create({ data: { empresaId: EMPRESA, proyectoId: PROYECTO, semanaId, capa: "OPERATIVO", numero, importe: 575, iva: 0, importeNeto: 575, origen: "prueba" } });
  }
});

const historico = (monto: number, modalidadHistorica: "FONDO_TOTAL_HISTORICO" | "SALDO_AL_CORTE") =>
  registrarAportacionFondo(admin, PROYECTO, { monto, fecha: FECHA_HISTORICA, referencia: "Excel al corte de la Est. 2", modalidadHistorica });
const fondo = async (u = admin) => ({
  g: (await obtenerControlContractual(u, PROYECTO, "operativo")).financiero,
  p: (await obtenerControlContractual(admin, PROYECTO, "privado")).financiero!,
});
const aplicacionesHistoricas = () => db.movimientoFinancieroCliente.findMany({ where: { estimacionExternaId: { not: null }, estatus: "VIGENTE" }, orderBy: { monto: "asc" } });

// Estimación nueva (folio 3) en la semana 43, con 10 M2: General 1,150 y Privado 1,495 (con 15 %).
async function estimacion43() {
  const k = await crearContratoContratista(admin, PROYECTO, { nombreNuevoContratista: "Contratista", descripcion: "Prueba" });
  await asignarConcepto(admin, k.id, { conceptoId: C });
  await guardarAvanceSemanal(admin, PROYECTO, { semanaId: S43, filas: [{ conceptoId: C, cantidadEjecutada: 10 }] });
  await cambiarEstatusAprobacionAvance(admin, C, S43, "APROBADO");
  await cerrarSemana(admin, PROYECTO, S43);
  const capas = await db.estimacionClienteCapa.findMany({ where: { estimacionCliente: { proyectoId: PROYECTO, semanaId: S43 } } });
  return { general: capas.find((c) => c.capa === "OPERATIVO")!, privado: capas.find((c) => c.capa === "PRIVADO")! };
}
const aplicadoA = async (capaId: string) =>
  Number((await db.movimientoFinancieroCliente.aggregate({ where: { estimacionClienteCapaId: capaId, tipo: "APLICACION_ESTIMACION", estatus: "VIGENTE" }, _sum: { monto: true } }))._sum.monto ?? 0);

describe("Fondo total histórico", () => {
  test("se aplica una sola vez a las privadas importadas; el resto queda para la Est. 43 privada", async () => {
    const r = await historico(10000, "FONDO_TOTAL_HISTORICO");
    assert.deepEqual(r.historico, { aplicado: 3500.56, estimaciones: 2 });
    assert.deepEqual((await aplicacionesHistoricas()).map((m) => Number(m.monto)), [1000, 2500.56]);

    const { g, p } = await fondo();
    assert.deepEqual(p.fondo, { aportado: 10000, aplicado: 3500.56, disponible: 6499.44 });
    assert.equal(p.fondoHistorico!.aplicadoHistorico, 3500.56);
    assert.equal(p.fondoHistorico!.pendienteHistorico, 0);
    assert.deepEqual([p.fondoHistorico!.estimacionesCubiertas, p.fondoHistorico!.estimacionesImportadas], [2, 2]);
    assert.equal(g!.fondo, null, "General no ve el fondo histórico");

    // Repetir la aplicación no descuenta otra vez.
    assert.deepEqual(await aplicarFondoHistorico(admin, PROYECTO), { aplicado: 0, estimaciones: 0 });
    assert.equal((await aplicacionesHistoricas()).length, 2);
    assert.equal((await fondo()).p.fondo!.disponible, 6499.44);

    // Las estimaciones importadas no cambian (folio, importe), y muestran lo cubierto.
    const externas = await obtenerEstimacionesExternas(admin, PROYECTO, "privado");
    assert.deepEqual(externas.map((e) => [e.numero, e.importeNeto, e.fondoAplicado]), [[1, 1000.004, 1000], [2, 2500.555, 2500.56]]);
    assert.ok((await obtenerEstimacionesExternas(admin, PROYECTO, "operativo")).every((e) => e.fondoAplicado === null));
    assert.equal((await obtenerControlContractual(admin, PROYECTO, "privado")).avanceContractual.estimadoExterno, 3500.559);
  });

  test("Est. 43: General emitida primero con «aplicar fondo» no consume nada; Privado sí", async () => {
    await historico(10000, "FONDO_TOTAL_HISTORICO");
    const { general, privado } = await estimacion43();
    await emitirEstimacion(admin, general.id, true);
    assert.equal(await aplicadoA(general.id), 0);
    assert.equal((await fondo()).p.fondo!.disponible, 6499.44);

    await emitirEstimacion(admin, privado.id, true);
    const totalPrivado = Number((await db.estimacionClienteCapa.findUniqueOrThrow({ where: { id: privado.id } })).total);
    assert.equal(await aplicadoA(privado.id), totalPrivado);
    assert.equal((await fondo()).p.fondo!.disponible, Math.round((6499.44 - totalPrivado) * 100) / 100);
    assert.equal((await fondo()).g!.fondo, null);
  });

  test("fondo insuficiente: cubre hasta donde alcanza y marca lo que falta; sin disponible para la 43", async () => {
    await historico(2000, "FONDO_TOTAL_HISTORICO");
    const { p } = await fondo();
    assert.deepEqual([p.fondoHistorico!.aplicadoHistorico, p.fondoHistorico!.pendienteHistorico, p.fondo!.disponible], [2000, 1500.56, 0]);
    assert.equal(p.fondoHistorico!.estimacionesCubiertas, 1);
  });

  test("monto no editable; cancelar el fondo total cancela también sus aplicaciones al histórico", async () => {
    const r = await historico(10000, "FONDO_TOTAL_HISTORICO");
    await assert.rejects(editarMontoAportacionFondo(admin, r.id, 12000), /cancélalo y captúralo de nuevo/);
    await cancelarMovimientoFinancieroCliente(admin, r.id, { motivo: "Importe por confirmar" });
    assert.equal((await aplicacionesHistoricas()).length, 0);
    const canceladas = await db.movimientoFinancieroCliente.count({ where: { estimacionExternaId: { not: null }, estatus: "CANCELADO" } });
    assert.equal(canceladas, 2, "se conservan canceladas, no se borran");
    assert.equal((await fondo()).p.fondo, null);
  });

  test("cancelar se bloquea si el fondo ya cubrió la Est. 43", async () => {
    const r = await historico(10000, "FONDO_TOTAL_HISTORICO");
    const { privado } = await estimacion43();
    await emitirEstimacion(admin, privado.id, true);
    await assert.rejects(cancelarMovimientoFinancieroCliente(admin, r.id, { motivo: "Prueba" }), /aplicaciones de fondo/);
  });
});

describe("Saldo disponible al corte", () => {
  test("no se aplica al histórico y queda completo para la Est. 43 privada; General no lo ve ni lo consume", async () => {
    await historico(6000, "SALDO_AL_CORTE");
    assert.equal((await aplicacionesHistoricas()).length, 0);
    await assert.rejects(aplicarFondoHistorico(admin, PROYECTO), /Solo un fondo total/);
    const { g, p } = await fondo();
    assert.deepEqual(p.fondo, { aportado: 6000, aplicado: 0, disponible: 6000 });
    assert.equal(p.fondoHistorico!.pendienteHistorico, 0);
    assert.equal(g!.fondo, null);

    const { general, privado } = await estimacion43();
    await emitirEstimacion(admin, general.id, true);
    assert.equal(await aplicadoA(general.id), 0);
    await emitirEstimacion(admin, privado.id, true);
    const totalPrivado = Number((await db.estimacionClienteCapa.findUniqueOrThrow({ where: { id: privado.id } })).total);
    assert.equal(await aplicadoA(privado.id), totalPrivado);
  });

  test("un solo fondo anterior a ARQENTO vigente por obra", async () => {
    await historico(6000, "SALDO_AL_CORTE");
    await assert.rejects(historico(16000, "FONDO_TOTAL_HISTORICO"), /ya tiene un fondo anterior a ARQENTO/);
  });
});

describe("Visibilidad, ingresos y abonos normales", () => {
  test("no aparece como ingreso en Contabilidad ni se puede decorar; sin permiso privado no se lista", async () => {
    const r = await historico(10000, "FONDO_TOTAL_HISTORICO");
    for (const u of [admin, sinVista]) assert.equal((await obtenerIngresos(u, 2026, 11)).length, 0);
    await assert.rejects(guardarDecoracionIngreso(admin, r.id, { comentarios: "x" }));
    assert.equal((await obtenerAportacionesFondo(admin, PROYECTO, "privado")).length, 1);
    assert.equal((await obtenerAportacionesFondo(admin, PROYECTO, "operativo")).length, 0, "General nunca lista el fondo anterior a ARQENTO");
    assert.equal((await obtenerAportacionesFondo(sinVista, PROYECTO, "privado")).length, 0);
    assert.equal((await obtenerAportacionesFondo(sinVista, PROYECTO, "operativo")).length, 0);
    assert.equal((await obtenerControlContractual(sinVista, PROYECTO, "operativo")).financiero!.fondo, null);
    await assert.rejects(obtenerControlContractual(sup, PROYECTO, "privado"));
    await assert.rejects(registrarAportacionFondo(sinVista, PROYECTO, { monto: 1, fecha: FECHA_HISTORICA, modalidadHistorica: "SALDO_AL_CORTE" }));
  });

  test("un abono normal sigue igual: compartido por ambas capas y visible como ingreso", async () => {
    await historico(6000, "SALDO_AL_CORTE");
    await registrarAportacionFondo(admin, PROYECTO, { monto: 1000, fecha: "2026-11-30" });
    const { g, p } = await fondo();
    assert.deepEqual(g!.fondo, { aportado: 1000, aplicado: 0, disponible: 1000 });
    assert.deepEqual(p.fondo, { aportado: 7000, aplicado: 0, disponible: 7000 });
    const ingresos = await obtenerIngresos(admin, 2026, 11);
    assert.deepEqual(ingresos.map((i) => [i.concepto, i.monto]), [["Aportación de fondo", 1000]]);
    assert.equal((await obtenerAportacionesFondo(sinVista, PROYECTO, "operativo")).length, 1);
    assert.equal((await obtenerAportacionesFondo(admin, PROYECTO, "operativo")).length, 1, "General lista la normal");
    assert.equal((await obtenerAportacionesFondo(admin, PROYECTO, "privado")).length, 2);
  });

  test("la base impide mezclar: modalidad solo en aportaciones; estimación importada solo en aplicaciones", async () => {
    const [ext] = await db.estimacionExterna.findMany({ where: { capa: "PRIVADO" }, take: 1 });
    const base = { empresaId: EMPRESA, proyectoId: PROYECTO, monto: 1, fecha: new Date(), registradoPorId: admin.id };
    await assert.rejects(db.movimientoFinancieroCliente.create({ data: { ...base, tipo: "PAGO_ESTIMACION", modalidadHistorica: "SALDO_AL_CORTE" } }));
    await assert.rejects(db.movimientoFinancieroCliente.create({ data: { ...base, tipo: "APORTACION_FONDO", estimacionExternaId: ext.id } }));
  });
});
