// Contrato de contratista solo privado (diciembre 2026), contra PostgreSQL REAL
// de pruebas: lo marcan Administrador y Director; solo lleva conceptos solo
// privados; nunca aparece en Avance de obra general ni para quien no tiene
// permiso privado (Contratistas, resumen de cierre). Cifras ficticias.
import { cerrarSesionSimulada } from "./apoyo/sesion-simulada"; // primero: registra next/headers simulado
import { after, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/server/db";
import {
  asignarConcepto,
  crearContratoContratista,
  marcarContratoSoloPrivado,
  obtenerContratistasProyecto,
} from "@/lib/server/control-de-obra/estructura-contractual";
import { contratosDeLaObra, crearConceptoSupervisor } from "@/lib/server/control-de-obra/conceptos-nuevos";
import { obtenerResumenCierreSemana } from "@/lib/server/control-de-obra/cierre-semana";
import { cambiarEstatusAprobacionAvance, guardarAvanceSemanal } from "@/lib/server/control-de-obra/avance";
import { EMPRESA, PROYECTO, SEMANA, admin, baseLimpiaConDatos, supervisor } from "./apoyo/base";

const NORMAL = "concepto-normal";
const PRIVADO = "concepto-solo-privado";
let partidaId: string;

after(() => db.$disconnect());

beforeEach(async () => {
  cerrarSesionSimulada();
  await baseLimpiaConDatos();
  await db.empresa.update({ where: { id: EMPRESA }, data: { privadoHabilitado: true } });
  await db.proyecto.update({
    where: { id: PROYECTO },
    data: { esquemaContractual: "ADMINISTRACION", porcentajeAdministracionDefault: 12, porcentajeAdministracionPrivadoDefault: 12 },
  });
  partidaId = (await db.partida.create({ data: { proyectoId: PROYECTO, nombre: "ADITIVAS" } })).id;
  await db.concepto.createMany({
    data: [
      { id: NORMAL, partidaId, descripcion: "Muro de block", unidad: "M2", cantidadContratada: 10, precioUnitarioContratista: 100 },
      { id: PRIVADO, partidaId, descripcion: "Jardinería ficticia", unidad: "LOTE", cantidadContratada: 1, precioUnitarioContratista: 500, precioUnitarioContratistaPrivado: 800, soloPrivado: true },
    ],
  });
});

const nuevoContrato = (u: typeof admin, nombre: string, soloPrivado = false) =>
  crearContratoContratista(u, PROYECTO, { nombreNuevoContratista: nombre, descripcion: "Contrato ficticio", soloPrivado });

describe("Contrato solo privado", () => {
  test("solo Administrador (o Director) lo marca al darlo de alta", async () => {
    await assert.rejects(nuevoContrato(supervisor, "Iris ficticia", true), (e: Error) => e.name === "SinPermisoError");
    const k = await nuevoContrato(admin, "Iris ficticia", true);
    assert.equal(k.soloPrivado, true);
    assert.equal((await nuevoContrato(supervisor, "Yesero ficticio")).soloPrivado, false);
  });

  test("Avance de obra general nunca lo ofrece; Avance de obra Priv. sí, solo con permiso privado", async () => {
    await nuevoContrato(admin, "Iris ficticia", true);
    await nuevoContrato(admin, "Yesero ficticio");
    const etiquetas = async (u: typeof admin, incluirSoloPrivado?: boolean) => (await contratosDeLaObra(u, PROYECTO, { incluirSoloPrivado })).map((o) => o.etiqueta);
    assert.deepEqual(await etiquetas(admin), ["Yesero ficticio"]);
    assert.deepEqual(await etiquetas(supervisor), ["Yesero ficticio"]);
    assert.deepEqual(await etiquetas(admin, true), ["Iris ficticia (solo privado)", "Yesero ficticio"]);
    assert.deepEqual(await etiquetas(supervisor, true), ["Yesero ficticio"], "sin permiso privado no se incluye aunque se pida");
  });

  test("Contratistas: el Supervisor no lo ve; el Administrador sí, con su marca", async () => {
    await nuevoContrato(admin, "Iris ficticia", true);
    await nuevoContrato(admin, "Yesero ficticio");
    const nombres = async (u: typeof admin) =>
      (await obtenerContratistasProyecto(u, PROYECTO)).contratos.map((c) => `${c.beneficiarioProyecto.beneficiario.nombre}${c.soloPrivado ? " *" : ""}`).sort();
    assert.deepEqual(await nombres(supervisor), ["Yesero ficticio"]);
    assert.deepEqual(await nombres(admin), ["Iris ficticia *", "Yesero ficticio"]);
  });

  test("solo lleva conceptos solo privados; un contrato normal acepta los dos", async () => {
    const privado = await nuevoContrato(admin, "Iris ficticia", true);
    await assert.rejects(asignarConcepto(admin, privado.id, { conceptoId: NORMAL }), /es solo privado/);
    await asignarConcepto(admin, privado.id, { conceptoId: PRIVADO });
    const normal = await nuevoContrato(admin, "Yesero ficticio");
    await asignarConcepto(admin, normal.id, { conceptoId: NORMAL });
  });

  test("el concepto nuevo del Supervisor no puede proponer un contrato solo privado", async () => {
    const privado = await nuevoContrato(admin, "Iris ficticia", true);
    await assert.rejects(
      crearConceptoSupervisor(supervisor, partidaId, { descripcion: "Resane", unidad: "M2", cantidadContratada: 5, precioUnitarioContratista: 200 }, { contratoContratistaId: privado.id }),
      /no tiene contrato en esta obra/
    );
  });

  test("marcar después: solo con conceptos solo privados, con bitácora; el Supervisor no puede", async () => {
    const k = await nuevoContrato(admin, "Iris ficticia");
    await asignarConcepto(admin, k.id, { conceptoId: NORMAL });
    await assert.rejects(marcarContratoSoloPrivado(admin, k.id, true), /concepto del contrato general/);
    await db.contratoConcepto.deleteMany({ where: { contratoContratistaId: k.id } });
    await asignarConcepto(admin, k.id, { conceptoId: PRIVADO });
    await assert.rejects(marcarContratoSoloPrivado(supervisor, k.id, true), (e: Error) => e.name === "SinPermisoError");
    assert.equal((await marcarContratoSoloPrivado(admin, k.id, true)).soloPrivado, true);
    const log = await db.registroAuditoria.findFirst({ where: { entidad: "ContratoContratista", entidadId: k.id, accion: "EDITAR" } });
    assert.deepEqual(log?.valorNuevo, { soloPrivado: true });
    assert.equal((await marcarContratoSoloPrivado(admin, k.id, false)).soloPrivado, false);
  });

  test("resumen de cierre: el Supervisor no ve el corte de un contratista solo privado", async () => {
    const k = await nuevoContrato(admin, "Iris ficticia", true);
    const bp = (await db.contratoContratista.findUniqueOrThrow({ where: { id: k.id } })).beneficiarioProyectoId;
    const cierre = await db.cierreSemanaProyecto.create({ data: { empresaId: EMPRESA, proyectoId: PROYECTO, semanaId: SEMANA, cerradoPorId: admin.id } });
    await db.corteSemanal.create({
      data: { empresaId: EMPRESA, proyectoId: PROYECTO, semanaId: SEMANA, cierreSemanaProyectoId: cierre.id, beneficiarioProyectoId: bp, numero: 1, montoBruto: 800, montoNeto: 800, generadoPorId: admin.id },
    });
    assert.deepEqual((await obtenerResumenCierreSemana(admin, PROYECTO, SEMANA)).cortes.map((c) => c.nombreContratista), ["Iris ficticia"]);
    assert.deepEqual((await obtenerResumenCierreSemana(supervisor, PROYECTO, SEMANA)).cortes, []);
  });
  test("resumen de la semana en Avance de obra general: sin el contratista solo privado, aun para el Administrador", async () => {
    const privado = await nuevoContrato(admin, "Iris ficticia", true);
    await asignarConcepto(admin, privado.id, { conceptoId: PRIVADO });
    const normal = await nuevoContrato(admin, "Yesero ficticio");
    await asignarConcepto(admin, normal.id, { conceptoId: NORMAL });
    await guardarAvanceSemanal(admin, PROYECTO, { semanaId: SEMANA, filas: [{ conceptoId: NORMAL, cantidadEjecutada: 2 }, { conceptoId: PRIVADO, cantidadEjecutada: 1 }] });
    await cambiarEstatusAprobacionAvance(admin, NORMAL, SEMANA, "APROBADO");
    await cambiarEstatusAprobacionAvance(admin, PRIVADO, SEMANA, "APROBADO");
    const general = await obtenerResumenCierreSemana(admin, PROYECTO, SEMANA, { vistaGeneral: true });
    assert.deepEqual(general.contratistasSemana.map((c) => c.nombre), ["Yesero ficticio"]);
    assert.equal(general.montoManoDeObraAprobado, 200);
    assert.equal(general.conceptosConAvance, 1);
    assert.equal(general.avancesAprobados, 1);
    assert.equal(general.contratistasInvolucrados, 1);
    assert.ok(!JSON.stringify(general).includes("Iris"));
    const priv = await obtenerResumenCierreSemana(admin, PROYECTO, SEMANA);
    assert.deepEqual(priv.contratistasSemana.map((c) => c.nombre).sort(), ["Iris ficticia", "Yesero ficticio"]);
    assert.equal(priv.montoManoDeObraAprobado, 700);
  });

  test("vista general: lo solo privado que impide cerrar se sigue avisando", async () => {
    await guardarAvanceSemanal(admin, PROYECTO, { semanaId: SEMANA, filas: [{ conceptoId: PRIVADO, cantidadEjecutada: 1 }] });
    await cambiarEstatusAprobacionAvance(admin, PRIVADO, SEMANA, "APROBADO");
    const general = await obtenerResumenCierreSemana(admin, PROYECTO, SEMANA, { vistaGeneral: true });
    assert.ok(general.conceptosSinContratista.some((c) => c.id === PRIVADO));
    assert.equal(general.puedeCerrar, false);
  });
});
