// Borrar conceptos desde Avance de obra Priv. (diciembre 2026, caso
// MISSISSIPPI): sin acumulado se borra (también del general si no es solo
// privado); con acumulado se rechaza. Cifras ficticias.
import { after, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/server/db";
import { eliminarConcepto } from "@/lib/server/control-de-obra/estructura-contractual";
import { guardarAvanceSemanal } from "@/lib/server/control-de-obra/avance";
import { SinPermisoError, ValidacionError } from "@/lib/server/control-de-obra/proyectos";
import { usuarioDePrueba } from "../helpers/usuarios";
import { EMPRESA, PROYECTO, SEMANA, admin, baseLimpiaConDatos } from "./apoyo/base";

const SOLO = "concepto-solo-priv", GENERAL = "concepto-general";
const adminSinVista = { ...usuarioDePrueba({ rol: "ADMINISTRADOR", empresaId: EMPRESA, vistaPrivadaActiva: false }), id: admin.id };
after(() => db.$disconnect());
beforeEach(async () => {
  await baseLimpiaConDatos();
  await db.empresa.update({ where: { id: EMPRESA }, data: { privadoHabilitado: true } });
  await db.proyecto.update({ where: { id: PROYECTO }, data: { esquemaContractual: "ADMINISTRACION", porcentajeAdministracionDefault: 12 } });
  const partida = await db.partida.create({ data: { proyectoId: PROYECTO, nombre: "RETIRO DE ESCOMBRO" } });
  await db.concepto.createMany({
    data: [
      { id: SOLO, partidaId: partida.id, descripcion: "Acarreo por error", unidad: "VIAJE", cantidadContratada: 5, precioUnitarioContratista: 0, precioUnitarioContratistaPrivado: 680, soloPrivado: true },
      { id: GENERAL, partidaId: partida.id, descripcion: "Acarreo general", unidad: "VIAJE", cantidadContratada: 5, precioUnitarioContratista: 500 },
    ],
  });
});
const borrarDesdePriv = (id: string, usuario = admin) => eliminarConcepto(usuario, id, "Capturado por error", { sinAcumulado: true });
const existe = async (id: string) => (await db.concepto.count({ where: { id } })) === 1;

describe("Borrar concepto desde Avance de obra Priv.", () => {
  test("un solo privado sin acumulado se borra por completo, con bitácora", async () => {
    assert.deepEqual(await borrarDesdePriv(SOLO), { resultado: "ELIMINADO" });
    assert.equal(await existe(SOLO), false);
    const log = await db.registroAuditoria.findFirstOrThrow({ where: { entidad: "Concepto", entidadId: SOLO, accion: "ELIMINAR" } });
    assert.equal((log.valorAnterior as { motivo: string }).motivo, "Capturado por error");
  });

  test("uno del general sin acumulado también se borra (desaparece del general)", async () => {
    assert.deepEqual(await borrarDesdePriv(GENERAL), { resultado: "ELIMINADO" });
    assert.equal(await existe(GENERAL), false);
  });

  test("con avance acumulado no se deja borrar ni cancelar", async () => {
    await guardarAvanceSemanal(admin, PROYECTO, { semanaId: SEMANA, filas: [{ conceptoId: GENERAL, cantidadEjecutada: 2 }] });
    await assert.rejects(borrarDesdePriv(GENERAL), (e: unknown) => e instanceof ValidacionError && /ya tiene avance acumulado/.test(e.message));
    const c = await db.concepto.findUniqueOrThrow({ where: { id: GENERAL } });
    assert.equal(c.estatus, "ACTIVO");
  });

  test("con estimado privado acumulado tampoco", async () => {
    await db.estimadoCapaConcepto.create({
      data: { empresaId: EMPRESA, proyectoId: PROYECTO, conceptoId: SOLO, semanaId: SEMANA, capa: "PRIVADO", cantidad: 1, origen: "prueba", registradoPorId: admin.id },
    });
    await assert.rejects(borrarDesdePriv(SOLO), ValidacionError);
    assert.equal(await existe(SOLO), true);
  });

  test("con un estimado en 0 (sin acumulado) no truena: queda cancelado", async () => {
    await db.estimadoCapaConcepto.create({
      data: { empresaId: EMPRESA, proyectoId: PROYECTO, conceptoId: SOLO, semanaId: SEMANA, capa: "PRIVADO", cantidad: 0, origen: "prueba", registradoPorId: admin.id },
    });
    assert.deepEqual(await borrarDesdePriv(SOLO), { resultado: "CANCELADO" });
    assert.equal((await db.concepto.findUniqueOrThrow({ where: { id: SOLO } })).estatus, "CANCELADO");
  });

  test("sin permiso privado no se puede borrar un solo privado", async () => {
    await assert.rejects(borrarDesdePriv(SOLO, adminSinVista), SinPermisoError);
    assert.equal(await existe(SOLO), true);
  });

  test("desde Contrato General, con avance de una semana ya cerrada queda cancelado (criterio de siempre)", async () => {
    await guardarAvanceSemanal(admin, PROYECTO, { semanaId: SEMANA, filas: [{ conceptoId: GENERAL, cantidadEjecutada: 2 }] });
    await db.cierreSemanaProyecto.create({ data: { empresaId: EMPRESA, proyectoId: PROYECTO, semanaId: SEMANA, cerradoPorId: admin.id } });
    assert.deepEqual(await eliminarConcepto(admin, GENERAL, "Ya no aplica"), { resultado: "CANCELADO" });
  });

  test("caso MISSISSIPPI: con avance por aprobar en la semana abierta no se borra por ningún camino", async () => {
    await guardarAvanceSemanal(admin, PROYECTO, { semanaId: SEMANA, filas: [{ conceptoId: SOLO, cantidadEjecutada: 1 }] });
    await assert.rejects(eliminarConcepto(admin, SOLO, "Prueba"), (e: unknown) => e instanceof ValidacionError && /sigue abierta/.test(e.message));
    assert.equal((await db.concepto.findUniqueOrThrow({ where: { id: SOLO } })).estatus, "ACTIVO");
  });
});
