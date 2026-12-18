import { after, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/server/db";
import { cerrarSemana } from "@/lib/server/control-de-obra/cierre-semana";
import { guardarAvanceSemanal, cambiarEstatusAprobacionAvance } from "@/lib/server/control-de-obra/avance";
import { asignarConcepto, crearContratoContratista } from "@/lib/server/control-de-obra/estructura-contractual";
import { emitirEstimacion, estatusEstimacionGeneral, semanasPorEmitirPorProyecto } from "@/lib/server/control-de-obra/estimacion-cliente";
import { EMPRESA, PROYECTO, SEMANA, admin, baseLimpiaConDatos } from "./apoyo/base";

// Las estimaciones van en orden de semana (diciembre 2026): una semana no se
// emite mientras una semana anterior de la misma capa siga en borrador con
// importe, para que el folio siga el orden de las semanas (caso ASADOR
// GUADALUPE: se emitió primero la semana 49 y tomó el folio 1). Contra
// PostgreSQL REAL; cifras ficticias.

const S42 = "semana-int-42";
after(() => db.$disconnect());

// Concepto A con avance en la semana 41 y B en la 42, cada uno con su P.U.
// General (0 = la General de esa semana no tiene importe).
async function dosSemanasCerradas({ generalA = 300, generalB = 300 } = {}) {
  await db.semana.create({
    data: { id: S42, empresaId: EMPRESA, numero: 42, anio: 2026, fechaInicio: new Date(Date.UTC(2026, 9, 12)), fechaFin: new Date(Date.UTC(2026, 9, 18)) },
  });
  const partida = await db.partida.create({ data: { proyectoId: PROYECTO, nombre: "Albañilería" } });
  const k = await crearContratoContratista(admin, PROYECTO, { nombreNuevoContratista: "Contratista prueba", descripcion: "Prueba" });
  for (const [id, precio, semanaId] of [["concepto-a", generalA, SEMANA], ["concepto-b", generalB, S42]] as const) {
    await db.concepto.create({
      data: { id, partidaId: partida.id, descripcion: `Muro ${id}`, unidad: "m2", cantidadContratada: 100, precioUnitarioContratista: precio, precioUnitarioContratistaPrivado: 400 },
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

describe("Estimaciones en orden de semana", () => {
  beforeEach(() => baseLimpiaConDatos());

  test("no se emite la semana 42 mientras la 41 siga en borrador; en orden, los folios siguen las semanas", async () => {
    await dosSemanasCerradas();
    await assert.rejects(emitirEstimacion(admin, (await capa(S42, "OPERATIVO")).id, false), /Primero emite la estimación General de la semana 41/);
    await assert.rejects(emitirEstimacion(admin, (await capa(S42, "PRIVADO")).id, false), /Primero emite la estimación Privada de la semana 41/);
    assert.equal((await capa(S42, "OPERATIVO")).estatus, "BORRADOR", "nada se emitió");
    assert.equal((await db.proyecto.findUniqueOrThrow({ where: { id: PROYECTO } })).ultimoNumeroEstimacionOperativo, 0);

    await emitirEstimacion(admin, (await capa(SEMANA, "OPERATIVO")).id, false);
    await emitirEstimacion(admin, (await capa(S42, "OPERATIVO")).id, false);
    assert.deepEqual([(await capa(SEMANA, "OPERATIVO")).numero, (await capa(S42, "OPERATIVO")).numero], [1, 2]);
  });

  test("una semana anterior sin importe no bloquea", async () => {
    await dosSemanasCerradas({ generalA: 0 });
    const r = await emitirEstimacion(admin, (await capa(S42, "OPERATIVO")).id, false);
    assert.equal(r.numero, 1);
    assert.equal((await capa(SEMANA, "OPERATIVO")).estatus, "BORRADOR");
  });

  test("al emitir la Privada, la General no se emite sola si una General anterior sigue pendiente", async () => {
    await dosSemanasCerradas({ generalA: 0 });
    // La Privada 41 se emite sola (la General 41 no tenía importe)...
    await emitirEstimacion(admin, (await capa(SEMANA, "PRIVADO")).id, false);
    assert.equal((await capa(SEMANA, "OPERATIVO")).estatus, "BORRADOR");
    // ...y después la General 41 sí tiene importe.
    await db.concepto.update({ where: { id: "concepto-a" }, data: { precioUnitarioContratista: 300 } });

    assert.equal(await estatusEstimacionGeneral(admin, PROYECTO, S42), "EN_ESPERA", "la ventana no anuncia que se emitirá la General");
    const r = await emitirEstimacion(admin, (await capa(S42, "PRIVADO")).id, false);
    assert.equal(r.general?.emitida, false);
    assert.match(r.general && !r.general.emitida ? r.general.motivo : "", /semana 41/);
    assert.deepEqual([(await capa(S42, "PRIVADO")).estatus, (await capa(S42, "PRIVADO")).numero], ["EMITIDA", 2]);
    assert.equal((await capa(S42, "OPERATIVO")).estatus, "BORRADOR");
  });
});

// «Por emitir» en Proyectos (diciembre 2026): semanas cerradas con
// estimación en borrador con importe.
describe("Semanas por emitir en Proyectos", () => {
  beforeEach(() => baseLimpiaConDatos());

  const porEmitir = async (incluirPrivado: boolean) => (await semanasPorEmitirPorProyecto(EMPRESA, [PROYECTO], incluirPrivado)).get(PROYECTO) ?? [];

  test("solo semanas cerradas con importe; la Privada solo con incluirPrivado; desaparecen al emitir", async () => {
    await dosSemanasCerradas({ generalA: 0 });
    assert.deepEqual(await porEmitir(false), [{ numero: 42, anio: 2026, capas: ["OPERATIVO"] }], "la General 41 sin importe no se avisa");
    assert.deepEqual(await porEmitir(true), [
      { numero: 41, anio: 2026, capas: ["PRIVADO"] },
      { numero: 42, anio: 2026, capas: ["OPERATIVO", "PRIVADO"] },
    ]);

    await emitirEstimacion(admin, (await capa(SEMANA, "PRIVADO")).id, false);
    await emitirEstimacion(admin, (await capa(S42, "OPERATIVO")).id, false);
    assert.deepEqual(await porEmitir(true), [{ numero: 42, anio: 2026, capas: ["PRIVADO"] }]);
    await emitirEstimacion(admin, (await capa(S42, "PRIVADO")).id, false);
    assert.deepEqual(await porEmitir(true), []);
  });

  test("una semana abierta o una obra con estimaciones bloqueadas no se avisa", async () => {
    await dosSemanasCerradas();
    await db.cierreSemanaProyecto.updateMany({ where: { proyectoId: PROYECTO, semanaId: S42 }, data: { estatus: "ABIERTA" } });
    assert.deepEqual((await porEmitir(false)).map((s) => s.numero), [41]);
    await db.proyecto.update({ where: { id: PROYECTO }, data: { motivoBloqueoEstimaciones: "Migración en revisión" } });
    assert.deepEqual(await porEmitir(true), []);
  });
});
