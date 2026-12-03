// Nómina en Gastos recurrentes (diciembre 2026), contra PostgreSQL REAL. Caso
// real: practicante en una obra, $1,500 cada viernes; tiene que salir como
// pago a la persona en el Reporte General (no como gasto de la obra) para que
// el pagador la vea, la liquide y le haga su recibo. Nombres y cifras ficticios.
import { after, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/server/db";
import {
  asegurarGastosRecurrentesGenerados,
  crearGastoRecurrente,
  semanasDesdeInicioNomina,
} from "@/lib/server/control-de-obra/gastos-recurrentes";
import { obtenerReporteSemana } from "@/lib/server/reporte-general/queries";
import { liquidarMovimiento } from "@/lib/server/reporte-general/liquidar";
import { generarReciboPersonal, obtenerDatosPdfReciboPersonal } from "@/lib/server/reporte-general/recibos-personal";
import { agruparPorPersona } from "@/lib/reporte-general/grupos";
import { ValidacionError } from "@/lib/server/control-de-obra/proyectos";
import { EMPRESA, PROYECTO, SEMANA, admin, baseLimpiaConDatos } from "./apoyo/base";

const PRACTICANTE = "benef-practicante";
const CONTRATISTA = "benef-contratista-n";
const OFICINA = "proyecto-oficina-n";
const S42 = "semana-42";
const S43 = "semana-43";
after(() => db.$disconnect());
beforeEach(async () => {
  await baseLimpiaConDatos();
  await db.beneficiario.createMany({
    data: [
      { id: PRACTICANTE, empresaId: EMPRESA, tipo: "ADMINISTRACION", nombre: "Practicante ficticia" },
      { id: CONTRATISTA, empresaId: EMPRESA, tipo: "CONTRATISTA", nombre: "Contratista ficticio" },
    ],
  });
  await db.proyecto.create({ data: { id: OFICINA, empresaId: EMPRESA, nombre: "Oficina", tipo: "OFICINA" } });
  await db.semana.createMany({
    data: [
      { id: S42, empresaId: EMPRESA, numero: 42, anio: 2026, fechaInicio: new Date(Date.UTC(2026, 9, 12)), fechaFin: new Date(Date.UTC(2026, 9, 18)) },
      { id: S43, empresaId: EMPRESA, numero: 43, anio: 2026, fechaInicio: new Date(Date.UTC(2026, 9, 19)), fechaFin: new Date(Date.UTC(2026, 9, 25)) },
    ],
  });
});

// La semana de prueba (41) empieza el lunes 5-oct; la nómina, el viernes 9-oct.
const nomina = (extra: Record<string, unknown> = {}) =>
  crearGastoRecurrente(admin, {
    proyectoId: PROYECTO,
    descripcion: "Practicante",
    categoria: "NOMINA",
    frecuencia: "SEMANAL",
    montoFijo: 1500,
    personaBeneficiarioId: PRACTICANTE,
    fechaInicio: "2026-10-09",
    ...extra,
  });
const pagosNomina = () => db.movimientoSemanal.findMany({ where: { origen: "NOMINA" }, include: { semana: true }, orderBy: { semana: { fechaInicio: "asc" } } });

describe("Nómina en Gastos recurrentes", () => {
  test("pide persona de Personal / Administración y monto fijo", async () => {
    await assert.rejects(nomina({ personaBeneficiarioId: null }), (e: unknown) => e instanceof ValidacionError && /persona/.test(e.message));
    await assert.rejects(nomina({ montoFijo: null }), (e: unknown) => e instanceof ValidacionError && /monto fijo/.test(e.message));
    await assert.rejects(nomina({ personaBeneficiarioId: CONTRATISTA }), ValidacionError);
  });

  test("empezar el viernes paga esa misma semana: pago aprobado y pendiente, sin gasto de la obra; no se duplica", async () => {
    await nomina();
    await asegurarGastosRecurrentesGenerados(EMPRESA, SEMANA);
    await asegurarGastosRecurrentesGenerados(EMPRESA, SEMANA);
    const pagos = await pagosNomina();
    assert.deepEqual(
      pagos.map((m) => [m.semana.numero, Number(m.montoFinSemana), m.estatusAprobacion, m.estatusPago]),
      [[41, 1500, "APROBADO", "PENDIENTE_PAGO"]]
    );
    assert.equal(await db.gastoObra.count(), 0, "la nómina no es gasto de la obra");
    await asegurarGastosRecurrentesGenerados(EMPRESA, S42);
    assert.deepEqual((await pagosNomina()).map((m) => m.semana.numero), [41, 42]);
  });

  test("sale como pago a la persona en el Reporte General y su recibo dice Nómina", async () => {
    await nomina();
    await asegurarGastosRecurrentesGenerados(EMPRESA, SEMANA);
    const obra = (await obtenerReporteSemana(EMPRESA, SEMANA)).find((o) => o.proyecto.id === PROYECTO)!;
    const fila = obra.administracion.find((f) => f.origen === "NOMINA")!;
    assert.deepEqual([fila.nombre, fila.montoFinSemana, fila.estatusPago], ["Practicante ficticia", 1500, "PENDIENTE_PAGO"]);
    assert.equal(obra.totalSemana, 1500);
    const persona = agruparPorPersona([obra]).find((p) => p.nombre === "Practicante ficticia")!;
    assert.equal(persona.esPersonal, true);
    // El pagador redondea y liquida; el recibo dice lo que se le dio.
    await liquidarMovimiento(admin, fila.movimientoId!, { fechaPago: "2026-10-09", metodoPago: "EFECTIVO" }, { montoPagado: "1500", pendienteMostrado: "1500" });
    const r = await generarReciboPersonal(admin, PRACTICANTE, SEMANA);
    const pdf = await obtenerDatosPdfReciboPersonal(admin, r.id);
    assert.deepEqual(pdf.lineas.map((l) => [l.concepto, l.pagado]), [["Nómina", 1500]]);
  });

  test("quincenal: una semana sí y otra no, contando desde la semana de inicio", async () => {
    await nomina({ frecuencia: "QUINCENAL" });
    for (const s of [SEMANA, S42, S43]) await asegurarGastosRecurrentesGenerados(EMPRESA, s);
    assert.deepEqual((await pagosNomina()).map((m) => m.semana.numero), [41, 43]);
  });

  test("Nómina de Gastos de Empresa sigue siendo un gasto sin persona", async () => {
    await crearGastoRecurrente(admin, { proyectoId: OFICINA, descripcion: "Nómina oficina", categoria: "NOMINA", frecuencia: "SEMANAL", montoFijo: 8000, fechaInicio: "2026-10-05" });
    await asegurarGastosRecurrentesGenerados(EMPRESA, SEMANA);
    assert.equal((await pagosNomina()).length, 0);
    assert.equal(await db.gastoObra.count({ where: { categoria: "NOMINA" } }), 1);
  });

  test("semana de inicio: cuenta desde la semana que contiene la fecha", () => {
    const viernes = new Date(Date.UTC(2026, 9, 9));
    assert.equal(semanasDesdeInicioNomina(viernes, new Date(Date.UTC(2026, 9, 5))), 0);
    assert.equal(semanasDesdeInicioNomina(viernes, new Date(Date.UTC(2026, 9, 12))), 1);
    assert.equal(semanasDesdeInicioNomina(viernes, new Date(Date.UTC(2026, 8, 28))), null);
  });
});
