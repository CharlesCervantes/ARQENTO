// Concepto solo privado «solo para cobrar» (diciembre 2026): sin P.U. de
// contratista (vacío o 0) y sin asignar. No se le paga a nadie, así que no
// bloquea el cierre de semana ni genera corte. Cifras ficticias.
import { after, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/server/db";
import { crearConcepto, editarPUPrivado } from "@/lib/server/control-de-obra/estructura-contractual";
import { cerrarSemana, obtenerResumenCierreSemana } from "@/lib/server/control-de-obra/cierre-semana";
import { cambiarEstatusAprobacionAvance, guardarAvanceSemanal } from "@/lib/server/control-de-obra/avance";
import { ValidacionError } from "@/lib/server/control-de-obra/proyectos";
import { emitirEstimacion } from "@/lib/server/control-de-obra/estimacion-cliente";
import { EMPRESA, PROYECTO, SEMANA, admin, baseLimpiaConDatos } from "./apoyo/base";

let partidaId = "";
after(() => db.$disconnect());
beforeEach(async () => {
  await baseLimpiaConDatos();
  await db.empresa.update({ where: { id: EMPRESA }, data: { privadoHabilitado: true } });
  await db.proyecto.update({ where: { id: PROYECTO }, data: { esquemaContractual: "ADMINISTRACION", porcentajeAdministracionDefault: 15, porcentajeAdministracionPrivadoDefault: 15 } });
  partidaId = (await db.partida.create({ data: { proyectoId: PROYECTO, nombre: "ADITIVAS" } })).id;
});

const crear = (precioUnitarioContratista: string | null) =>
  crearConcepto(
    admin,
    partidaId,
    { descripcion: "Acarreo ficticio", unidad: "VIAJE", cantidadContratada: 10, precioUnitarioContratista },
    { soloPrivado: true, precioUnitarioContratistaPrivado: 680 }
  );
const avanceAprobado = async (conceptoId: string) => {
  await guardarAvanceSemanal(admin, PROYECTO, { semanaId: SEMANA, filas: [{ conceptoId, cantidadEjecutada: 3 }] });
  await cambiarEstatusAprobacionAvance(admin, conceptoId, SEMANA, "APROBADO");
};

describe("Concepto solo privado sin contratista", () => {
  for (const [caso, pu] of [["vacío", null], ["en 0", "0"]] as const) {
    test(`con P.U. contratista ${caso}: se crea y no impide cerrar la semana, sin corte`, async () => {
      const c = await crear(pu);
      assert.equal(c.soloPrivado, true);
      await avanceAprobado(c.id);
      const resumen = await obtenerResumenCierreSemana(admin, PROYECTO, SEMANA);
      assert.deepEqual([resumen.puedeCerrar, resumen.conceptosSinContratista.length], [true, 0]);
      await cerrarSemana(admin, PROYECTO, SEMANA);
      assert.equal(await db.corteSemanal.count(), 0);
      assert.equal((await db.cierreSemanaProyecto.findFirstOrThrow()).estatus, "CERRADA");
      // Cliente Priv. lo cobra con su P.U. privado y se emite sin problema.
      const priv = await db.estimacionClienteCapa.findFirstOrThrow({ where: { capa: "PRIVADO", estimacionCliente: { proyectoId: PROYECTO, semanaId: SEMANA } } });
      await emitirEstimacion(admin, priv.id, false);
      const emitida = await db.estimacionClienteCapa.findUniqueOrThrow({ where: { id: priv.id } });
      assert.deepEqual([emitida.estatus, Number(emitida.subtotal)], ["EMITIDA", 2040]);
    });
  }

  test("un concepto con P.U. contratista y sin asignar sigue bloqueando el cierre", async () => {
    const c = await crear("500");
    await avanceAprobado(c.id);
    const resumen = await obtenerResumenCierreSemana(admin, PROYECTO, SEMANA);
    assert.deepEqual([resumen.puedeCerrar, resumen.conceptosSinContratista.length], [false, 1]);
    await assert.rejects(cerrarSemana(admin, PROYECTO, SEMANA), /no tiene contratista asignado/);
  });

  test("sin P.U. contratista, su P.U. privado no puede quedar vacío", async () => {
    const c = await crear(null);
    await assert.rejects(editarPUPrivado(admin, c.id, ""), ValidacionError);
    await editarPUPrivado(admin, c.id, "700");
    assert.equal(Number((await db.concepto.findUniqueOrThrow({ where: { id: c.id } })).precioUnitarioContratistaPrivado), 700);
  });
});
