import { after, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/server/db";
import { cerrarSemana } from "@/lib/server/control-de-obra/cierre-semana";
import { guardarAvanceSemanal, cambiarEstatusAprobacionAvance } from "@/lib/server/control-de-obra/avance";
import { asignarConcepto, crearContratoContratista } from "@/lib/server/control-de-obra/estructura-contractual";
import { configurarIvaEstimacion, emitirEstimacion, estatusEstimacionGeneral } from "@/lib/server/control-de-obra/estimacion-cliente";
import { PROYECTO, SEMANA, admin, baseLimpiaConDatos } from "./apoyo/base";

// Emitir la estimación Privada emite también la General de la misma semana
// (diciembre 2026); emitir la General nunca emite la Privada. Contra
// PostgreSQL REAL.

const CONCEPTO = "concepto-priv-gen";
after(() => db.$disconnect());

async function semanaCerrada(precioGeneral = 300) {
  const partida = await db.partida.create({ data: { proyectoId: PROYECTO, nombre: "Albañilería" } });
  await db.concepto.create({
    data: { id: CONCEPTO, partidaId: partida.id, descripcion: "Muro", unidad: "m2", cantidadContratada: 100, precioUnitarioContratista: precioGeneral, precioUnitarioContratistaPrivado: 400 },
  });
  const k = await crearContratoContratista(admin, PROYECTO, { nombreNuevoContratista: "Contratista prueba", descripcion: "Prueba" });
  await asignarConcepto(admin, k.id, { conceptoId: CONCEPTO });
  await guardarAvanceSemanal(admin, PROYECTO, { semanaId: SEMANA, filas: [{ conceptoId: CONCEPTO, cantidadEjecutada: 10 }] });
  await cambiarEstatusAprobacionAvance(admin, CONCEPTO, SEMANA, "APROBADO");
  await cerrarSemana(admin, PROYECTO, SEMANA);
}
const capa = (c: "OPERATIVO" | "PRIVADO") =>
  db.estimacionClienteCapa.findFirstOrThrow({ where: { capa: c, estimacionCliente: { proyectoId: PROYECTO, semanaId: SEMANA } } });

describe("Emitir la Privada emite también la General", () => {
  beforeEach(() => baseLimpiaConDatos());

  test("la General se emite en el mismo paso, con su folio y su propio IVA", async () => {
    await semanaCerrada();
    const priv = await capa("PRIVADO");
    await configurarIvaEstimacion(admin, priv.id, { aplicaIVA: true, porcentajeIVA: 16 });
    assert.equal(await estatusEstimacionGeneral(admin, PROYECTO, SEMANA), "BORRADOR");

    const r = await emitirEstimacion(admin, priv.id, false);
    assert.deepEqual(r.general, { emitida: true, numero: 1 });

    const [p, g] = [await capa("PRIVADO"), await capa("OPERATIVO")];
    assert.deepEqual([p.estatus, p.numero, g.estatus, g.numero], ["EMITIDA", 1, "EMITIDA", 1]);
    assert.ok(Number(p.montoIVA) > 0, "la Privada lleva su IVA");
    assert.equal(Number(g.montoIVA), 0, "la General conserva el suyo (sin IVA)");
    assert.ok(Number(g.total) > 0);
    assert.ok((await db.estimacionClienteCapaConcepto.count({ where: { estimacionClienteCapaId: g.id } })) > 0, "la General guarda su snapshot");
    const auditoria = await db.registroAuditoria.count({ where: { entidad: "EstimacionClienteCapa", entidadId: { in: [p.id, g.id] }, accion: "CAMBIAR_ESTATUS" } });
    assert.equal(auditoria, 2);
    const proyecto = await db.proyecto.findUniqueOrThrow({ where: { id: PROYECTO } });
    assert.deepEqual([proyecto.ultimoNumeroEstimacionOperativo, proyecto.ultimoNumeroEstimacionPrivado], [1, 1]);
  });

  test("emitir la General no emite la Privada", async () => {
    await semanaCerrada();
    const r = await emitirEstimacion(admin, (await capa("OPERATIVO")).id, false);
    assert.equal(r.general, null);
    assert.equal((await capa("PRIVADO")).estatus, "BORRADOR");

    // Después, emitir la Privada no vuelve a tocar la General ya emitida.
    const r2 = await emitirEstimacion(admin, (await capa("PRIVADO")).id, false);
    assert.equal(r2.general, null);
    assert.equal((await capa("OPERATIVO")).numero, 1);
  });

  test("si la General no tiene importe, la Privada se emite sola y se avisa", async () => {
    await semanaCerrada(0);
    const r = await emitirEstimacion(admin, (await capa("PRIVADO")).id, false);
    assert.equal(r.general?.emitida, false);
    assert.equal((await capa("PRIVADO")).estatus, "EMITIDA");
    const g = await capa("OPERATIVO");
    assert.deepEqual([g.estatus, g.numero], ["BORRADOR", null]);
    assert.equal((await db.proyecto.findUniqueOrThrow({ where: { id: PROYECTO } })).ultimoNumeroEstimacionOperativo, 0);
  });
});
