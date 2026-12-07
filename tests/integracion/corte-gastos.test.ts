// Corte semanal de gastos (Configuración, noviembre 2026), contra PostgreSQL
// REAL de pruebas. Semana 41 de 2026 = lunes 5 a sábado 10 de octubre; corte
// jueves 16:00 en America/Monterrey (UTC−6, sin horario de verano), es decir
// jueves 8 de octubre a las 22:00 UTC. Cifras ficticias.
import { after, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/server/db";
import { crearGasto, aprobarGasto, obtenerGastos } from "@/lib/server/control-de-obra/gastos";
import { SinPermisoError, ValidacionError } from "@/lib/server/control-de-obra/proyectos";
import {
  aplicarCorteAlRegistrarGasto,
  guardarCorteGastos,
  obtenerConfiguracionCorteGastos,
} from "@/lib/server/configuracion/corte-gastos";
import { BENEFICIARIO, EMPRESA, EMPRESA_AJENA, PROYECTO, SEMANA, SEMANA_AJENA, admin, adminAjeno, baseLimpiaConDatos, supervisor } from "./apoyo/base";

after(() => db.$disconnect());
beforeEach(async () => {
  await baseLimpiaConDatos();
});

// Instante en Monterrey (UTC−6) → Date.
const mty = (dia: number, hora: number, minuto = 0, segundo = 0) => new Date(Date.UTC(2026, 9, dia, hora + 6, minuto, segundo));
const configurarJueves16 = () => guardarCorteGastos(admin, { configurado: true, dia: 4, hora: "16:00" });
const datosGasto = (extra: Record<string, unknown> = {}) => ({
  fecha: "2026-10-07", descripcion: "Cemento", categoria: "MATERIAL", monto: 100, metodoPago: "EFECTIVO", quienPagoModo: "EMPRESA", ...extra,
});
async function semanaDe(gastoId: string) {
  const g = await db.gastoObra.findUniqueOrThrow({ where: { id: gastoId }, include: { semana: true } });
  return { numero: g.semana.numero, anio: g.semana.anio, fecha: g.fecha, estatus: g.estatus };
}

describe("Regla al registrar", () => {
  test("jueves 15:59 y 16:00 (incluso 16:00:59) siguen en la semana actual; 16:01 pasa a la siguiente", async () => {
    await configurarJueves16();
    for (const [instante, esperada] of [[mty(8, 15, 59), 41], [mty(8, 16, 0), 41], [mty(8, 16, 0, 59), 41], [mty(8, 16, 1), 42]] as const) {
      const g = await crearGasto(admin, PROYECTO, SEMANA, datosGasto(), { ahora: instante });
      const s = await semanaDe(g.id);
      assert.equal(s.numero, esperada, instante.toISOString());
      assert.equal(s.estatus, "PENDIENTE_REVISION");
      assert.equal(g.corte.movidoPorCorte, esperada === 42);
    }
    assert.match((await crearGasto(admin, PROYECTO, SEMANA, datosGasto(), { ahora: mty(8, 16, 1) })).corte.semanaAsignada, /^Semana 42 · 12 oct – 17 oct 2026$/);
  });

  test("manda la hora de registro: ticket del miércoles registrado el viernes → semana siguiente, fecha del ticket intacta", async () => {
    await configurarJueves16();
    const g = await crearGasto(admin, PROYECTO, SEMANA, datosGasto({ fecha: "2026-10-07" }), { ahora: mty(9, 10, 0) });
    const s = await semanaDe(g.id);
    assert.equal(s.numero, 42);
    assert.equal(s.fecha.toISOString().slice(0, 10), "2026-10-07");
  });

  test("todos los roles: un Supervisor que registra después del corte también pasa a la siguiente", async () => {
    await configurarJueves16();
    await db.beneficiario.update({ where: { id: BENEFICIARIO }, data: { usuarioId: supervisor.id } });
    const g = await crearGasto(supervisor, PROYECTO, SEMANA, datosGasto({ quienPagoModo: "YO" }), { ahora: mty(10, 9, 0) });
    assert.equal((await semanaDe(g.id)).numero, 42);
  });

  test("semana anterior a la actual: el servidor rechaza; semana futura: se respeta", async () => {
    await configurarJueves16();
    await assert.rejects(crearGasto(admin, PROYECTO, SEMANA, datosGasto(), { ahora: mty(13, 9, 0) }), (e: Error) => e instanceof ValidacionError && /semana 41 ya pasó su corte/.test(e.message) && /Semana 42/.test(e.message));
    const s43 = await db.semana.create({ data: { empresaId: EMPRESA, numero: 43, anio: 2026, fechaInicio: new Date(2026, 9, 19), fechaFin: new Date(2026, 9, 24) } });
    const g = await crearGasto(admin, PROYECTO, s43.id, datosGasto(), { ahora: mty(8, 17, 0) });
    assert.equal((await semanaDe(g.id)).numero, 43);
  });

  test("la semana destino se crea si no existe y se reutiliza si ya existe", async () => {
    await configurarJueves16();
    assert.equal(await db.semana.count({ where: { empresaId: EMPRESA, numero: 42, anio: 2026 } }), 0);
    const a = await crearGasto(admin, PROYECTO, SEMANA, datosGasto(), { ahora: mty(8, 18, 0) });
    const b = await crearGasto(admin, PROYECTO, SEMANA, datosGasto(), { ahora: mty(9, 8, 0) });
    assert.equal(await db.semana.count({ where: { empresaId: EMPRESA, numero: 42, anio: 2026 } }), 1);
    const ga = await db.gastoObra.findUniqueOrThrow({ where: { id: a.id } }), gb = await db.gastoObra.findUniqueOrThrow({ where: { id: b.id } });
    assert.equal(ga.semanaId, gb.semanaId);
  });

  test("empresa sin corte configurado: todo sigue como hoy (incluso semanas pasadas)", async () => {
    const tarde = await crearGasto(admin, PROYECTO, SEMANA, datosGasto(), { ahora: mty(9, 23, 0) });
    const pasada = await crearGasto(admin, PROYECTO, SEMANA, datosGasto(), { ahora: mty(20, 9, 0) });
    assert.equal((await semanaDe(tarde.id)).numero, 41);
    assert.equal((await semanaDe(pasada.id)).numero, 41);
    assert.equal(tarde.corte.movidoPorCorte, false);
  });

  test("el gasto movido se ve de inmediato en su semana asignada y, aprobado, solo afecta esa semana (reposición y Reporte General)", async () => {
    await configurarJueves16();
    const g = await crearGasto(admin, PROYECTO, SEMANA, datosGasto({ quienPagoModo: "OTRO", pagadorBeneficiarioId: BENEFICIARIO }), { ahora: mty(8, 16, 30) });
    const s42 = await db.semana.findFirstOrThrow({ where: { empresaId: EMPRESA, numero: 42, anio: 2026 } });
    assert.equal((await obtenerGastos(admin, PROYECTO, SEMANA)).length, 0);
    assert.deepEqual((await obtenerGastos(admin, PROYECTO, s42.id)).map((x) => x.id), [g.id]);

    await aprobarGasto(admin, g.id);
    const aprobado = await db.gastoObra.findUniqueOrThrow({ where: { id: g.id }, include: { reposicion: { include: { movimientoSemanal: true } } } });
    assert.equal(aprobado.estatus, "APROBADO");
    assert.equal(aprobado.semanaId, s42.id);
    assert.equal(aprobado.reposicion?.semanaId, s42.id);
    assert.equal(aprobado.reposicion?.movimientoSemanal?.semanaId ?? s42.id, s42.id);
    assert.equal(await db.movimientoSemanal.count({ where: { semanaId: SEMANA } }), 0);
    assert.equal(await db.reposicionGastos.count({ where: { semanaId: SEMANA } }), 0);
  });
});

describe("Configuración y permisos", () => {
  test("Supervisor consulta el corte pero el servidor rechaza que lo edite", async () => {
    await configurarJueves16();
    const vista = await obtenerConfiguracionCorteGastos(supervisor);
    assert.deepEqual({ dia: vista.corte?.dia, minuto: vista.corte?.minuto, zona: vista.zona, puedeEditar: vista.puedeEditar }, { dia: 4, minuto: 960, zona: "America/Monterrey", puedeEditar: false });
    await assert.rejects(guardarCorteGastos(supervisor, { configurado: true, dia: 1, hora: "08:00" }), SinPermisoError);
    await assert.rejects(guardarCorteGastos(supervisor, { configurado: false }), SinPermisoError);
    const empresa = await db.empresa.findUniqueOrThrow({ where: { id: EMPRESA } });
    assert.deepEqual([empresa.corteGastosDia, empresa.corteGastosMinuto], [4, 960]);
  });

  test("sin configurar → null; Administrador guarda, queda en bitácora y puede volver a «Sin configurar»", async () => {
    assert.equal((await obtenerConfiguracionCorteGastos(admin)).corte, null);
    const v = await configurarJueves16();
    assert.equal(v.puedeEditar, true);
    assert.equal(await db.registroAuditoria.count({ where: { empresaId: EMPRESA, entidad: "Empresa", accion: "EDITAR" } }), 1);
    assert.equal((await guardarCorteGastos(admin, { configurado: false })).corte, null);
    await assert.rejects(guardarCorteGastos(admin, { configurado: true, dia: 4, hora: "25:00" }));
    await assert.rejects(guardarCorteGastos(admin, { configurado: true, dia: 8, hora: "10:00" }));
  });

  test("cada empresa tiene su propio horario y la empresa sale de la sesión", async () => {
    await configurarJueves16();
    await guardarCorteGastos(adminAjeno, { configurado: true, dia: 1, hora: "09:00" });
    const [propia, ajena] = await Promise.all([db.empresa.findUniqueOrThrow({ where: { id: EMPRESA } }), db.empresa.findUniqueOrThrow({ where: { id: EMPRESA_AJENA } })]);
    assert.deepEqual([propia.corteGastosDia, propia.corteGastosMinuto], [4, 960]);
    assert.deepEqual([ajena.corteGastosDia, ajena.corteGastosMinuto], [1, 540]);
    // Mismo instante (martes 10:00): antes del corte de jueves, después del de lunes.
    const semana = (id: string) => db.semana.findUniqueOrThrow({ where: { id } });
    const r1 = await aplicarCorteAlRegistrarGasto(EMPRESA, await semana(SEMANA), mty(6, 10, 0));
    const r2 = await aplicarCorteAlRegistrarGasto(EMPRESA_AJENA, await semana(SEMANA_AJENA), mty(6, 10, 0));
    assert.deepEqual([r1.movidoPorCorte, r1.semana.numero], [false, 41]);
    assert.deepEqual([r2.movidoPorCorte, r2.semana.numero], [true, 42]);
  });
});

// Excepción de Administrador/Director (diciembre 2026): con la casilla «fuera
// de corte» se registra en la semana actual después del corte, o en la semana
// pasada hasta el corte de esta. Sin casilla, la regla de siempre.
describe("Fuera de corte (Administrador/Director)", () => {
  const fuera = { fueraDeCorte: true };
  const s42 = () => db.semana.create({ data: { empresaId: EMPRESA, numero: 42, anio: 2026, fechaInicio: new Date(2026, 9, 12), fechaFin: new Date(2026, 9, 17) } });

  test("viernes después del corte: con la casilla queda en la semana actual y queda en bitácora", async () => {
    await configurarJueves16();
    const g = await crearGasto(admin, PROYECTO, SEMANA, datosGasto(), { ahora: mty(9, 10, 0), ...fuera });
    assert.equal((await semanaDe(g.id)).numero, 41);
    assert.equal(g.corte.fueraDeCorte, true);
    assert.equal(g.corte.movidoPorCorte, false);
    const bitacora = await db.registroAuditoria.findFirstOrThrow({ where: { entidad: "GastoObra", entidadId: g.id, accion: "CREAR" } });
    assert.match(JSON.stringify(bitacora.valorNuevo), /fuera de corte/);
    // Sin casilla, igual que siempre: a la siguiente.
    const sin = await crearGasto(admin, PROYECTO, SEMANA, datosGasto(), { ahora: mty(9, 10, 0) });
    assert.equal((await semanaDe(sin.id)).numero, 42);
  });

  test("lunes siguiente, antes del corte: la semana pasada admite el gasto (desde esa semana o desde la actual)", async () => {
    await configurarJueves16();
    const actual = await s42();
    const desdePasada = await crearGasto(admin, PROYECTO, SEMANA, datosGasto(), { ahora: mty(12, 9, 0), ...fuera });
    assert.equal((await semanaDe(desdePasada.id)).numero, 41);
    const desdeActual = await crearGasto(admin, PROYECTO, actual.id, datosGasto(), { ahora: mty(13, 18, 0), ...fuera });
    assert.equal((await semanaDe(desdeActual.id)).numero, 41);
    // Sin casilla, la semana pasada se sigue rechazando.
    await assert.rejects(crearGasto(admin, PROYECTO, SEMANA, datosGasto(), { ahora: mty(12, 9, 0) }), ValidacionError);
  });

  test("pasado el corte de esta semana, la semana pasada queda cerrada para todos", async () => {
    await configurarJueves16();
    await s42();
    await assert.rejects(
      crearGasto(admin, PROYECTO, SEMANA, datosGasto(), { ahora: mty(15, 16, 1), ...fuera }),
      (e: Error) => e instanceof ValidacionError && /semana 41 ya pasó su corte/.test(e.message)
    );
  });

  test("el Supervisor no puede usar la excepción (lo valida el servidor)", async () => {
    await configurarJueves16();
    await db.beneficiario.update({ where: { id: BENEFICIARIO }, data: { usuarioId: supervisor.id } });
    await assert.rejects(
      crearGasto(supervisor, PROYECTO, SEMANA, datosGasto({ quienPagoModo: "YO" }), { ahora: mty(9, 10, 0), ...fuera }),
      SinPermisoError
    );
  });
});
