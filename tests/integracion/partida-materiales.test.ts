import { after, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/server/db";
import { asignarConcepto, crearContratoContratista } from "@/lib/server/control-de-obra/estructura-contractual";
import { esPartidaMateriales } from "@/lib/control-de-obra/partida-materiales";
import { PROYECTO, admin, baseLimpiaConDatos } from "./apoyo/base";

// Partida de materiales y gastos («OTROS // MATERIALES», diciembre 2026): sus
// conceptos no se asignan a contratistas. Cifras ficticias.

after(() => db.$disconnect());
beforeEach(baseLimpiaConDatos);

describe("Partida de materiales y gastos", () => {
  test("se reconoce por el nombre, sin confundirla con trabajo que incluye material", () => {
    for (const nombre of ["OTROS // MATERIALES", "Otros / Materiales", "Materiales", "Material y Gastos", "OTROS - MATERIALES Y GASTOS"])
      assert.equal(esPartidaMateriales(nombre), true, nombre);
    for (const nombre of ["ELECTRICIDAD MANO DE OBRA Y MATERIAL", "OTROS", "GASTOS", "ADITIVAS", "Yeso", ""])
      assert.equal(esPartidaMateriales(nombre), false, nombre);
  });

  test("el servidor no asigna sus conceptos a un contratista; los de otras partidas sí", async () => {
    const materiales = await db.partida.create({ data: { proyectoId: PROYECTO, nombre: "OTROS // MATERIALES" } });
    const trabajo = await db.partida.create({ data: { proyectoId: PROYECTO, nombre: "ELECTRICIDAD MANO DE OBRA Y MATERIAL" } });
    const base = { unidad: "pza", cantidadContratada: 10, precioUnitarioContratista: 100 };
    const cMaterial = await db.concepto.create({ data: { ...base, partidaId: materiales.id, descripcion: "Cemento" } });
    const cTrabajo = await db.concepto.create({ data: { ...base, partidaId: trabajo.id, descripcion: "Salidas eléctricas" } });

    const k = await crearContratoContratista(admin, PROYECTO, { nombreNuevoContratista: "Contratista ficticio", descripcion: "Prueba" });
    await assert.rejects(asignarConcepto(admin, k.id, { conceptoId: cMaterial.id }), /no se asigna a contratistas/);
    assert.equal(await db.contratoConcepto.count({ where: { conceptoId: cMaterial.id } }), 0);

    const a = await asignarConcepto(admin, k.id, { conceptoId: cTrabajo.id });
    assert.equal(Number(a.cantidad), 10);
  });
});
