// Conceptos solo privados (diciembre 2026), contra PostgreSQL REAL de pruebas:
// nunca en Contrato General ni en Cliente General (ni en su monto de
// contrato); en Avance y Contratistas solo para quien tiene permiso privado;
// Contrato General Priv. y Cliente Priv. sí los incluyen. Cifras ficticias.
import { cerrarSesionSimulada, iniciarSesionSimulada } from "./apoyo/sesion-simulada"; // primero: registra next/headers simulado
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/server/db";
import {
  obtenerPartidasProyecto,
  obtenerPartidasProyectoPrivado,
  obtenerContratistasProyecto,
  obtenerEstructuraContractual,
  asignarConcepto,
  crearContratoContratista,
  crearPartida,
  crearConcepto,
  editarPUPrivado,
} from "@/lib/server/control-de-obra/estructura-contractual";
import { obtenerResumenCierreSemana } from "@/lib/server/control-de-obra/cierre-semana";
import { obtenerResumenContratoAvance } from "@/lib/server/control-de-obra/resumen-contrato-avance";
import { guardarCantidadesPrivadasSemana } from "@/lib/server/control-de-obra/estimado-privado";
import { proponerConcepto } from "@/lib/server/control-de-obra/propuestas-contrato";
import { obtenerCapaPrivadaAvance } from "@/lib/server/control-de-obra/avance-privado";
import { SinPermisoError } from "@/lib/server/control-de-obra/proyectos";
import { obtenerAvanceSemanal, guardarAvanceSemanal, cambiarEstatusAprobacionAvance } from "@/lib/server/control-de-obra/avance";
import { obtenerEstimacionSemanalEnVivo } from "@/lib/server/control-de-obra/estimacion-cliente";
import { calcularMontoContrato } from "@/lib/server/control-de-obra/financiero-cliente";
import { usuarioDePrueba } from "../helpers/usuarios";
import { EMPRESA, PROYECTO, SEMANA, admin, baseLimpiaConDatos, supervisor } from "./apoyo/base";

type Handler = (request: Request, ctx: { params: Promise<{ id: string }> }) => Promise<Response>;
let getEstructura: Handler;

const NORMAL = "concepto-normal";
const PRIVADO = "concepto-solo-privado";
const adminSinVista = usuarioDePrueba({ rol: "ADMINISTRADOR", empresaId: EMPRESA, vistaPrivadaActiva: false });
const semana41 = { id: SEMANA, fechaInicio: new Date(Date.UTC(2026, 9, 5)) };
const porcentajes = { utilidad: null, administracion: 15, administracionPrivado: 15 };

before(async () => {
  ({ GET: getEstructura } = (await import("@/app/api/control-de-obra/proyectos/[id]/estructura/route")) as unknown as { GET: Handler });
});
after(() => db.$disconnect());

beforeEach(async () => {
  cerrarSesionSimulada();
  await baseLimpiaConDatos();
  await db.empresa.update({ where: { id: EMPRESA }, data: { privadoHabilitado: true } });
  await db.proyecto.update({
    where: { id: PROYECTO },
    data: { esquemaContractual: "ADMINISTRACION", porcentajeAdministracionDefault: 15, porcentajeAdministracionPrivadoDefault: 15 },
  });
  const partida = await db.partida.create({ data: { proyectoId: PROYECTO, nombre: "ADITIVAS" } });
  await db.concepto.createMany({
    data: [
      { id: NORMAL, partidaId: partida.id, descripcion: "Muro de block", unidad: "M2", cantidadContratada: 10, precioUnitarioContratista: 100, precioUnitarioContratistaPrivado: 120 },
      {
        id: PRIVADO, partidaId: partida.id, descripcion: "Mobiliario ficticio", unidad: "LOTE", cantidadContratada: 1,
        precioUnitarioContratista: 500, precioUnitarioContratistaPrivado: 1000, soloPrivado: true,
      },
    ],
  });
});

const ids = (partidas: { conceptos: { id: string }[] }[]) => partidas.flatMap((p) => p.conceptos.map((c) => c.id)).sort();

describe("Concepto solo privado", () => {
  test("Contrato General nunca lo muestra, ni al Administrador; Contrato General Priv. sí", async () => {
    assert.deepEqual(ids(await obtenerPartidasProyecto(admin, PROYECTO)), [NORMAL]);
    assert.deepEqual(ids(await obtenerPartidasProyecto(supervisor, PROYECTO)), [NORMAL]);
    assert.deepEqual(ids(await obtenerPartidasProyectoPrivado(admin, PROYECTO)), [PRIVADO, NORMAL].sort());
  });

  test("la estructura por API no lo entrega sin permiso privado", async () => {
    const llamar = async (usuarioId: string) => {
      cerrarSesionSimulada();
      await iniciarSesionSimulada(usuarioId);
      const res = await getEstructura(new Request(`http://prueba.invalid/api/control-de-obra/proyectos/${PROYECTO}/estructura`), {
        params: Promise.resolve({ id: PROYECTO }),
      });
      assert.equal(res.status, 200);
      return ids(((await res.json()) as { partidas: { conceptos: { id: string }[] }[] }).partidas);
    };
    assert.deepEqual(await llamar(supervisor.id), [NORMAL]);
    assert.deepEqual(await llamar(admin.id), [PRIVADO, NORMAL].sort());
  });

  test("Avance y Contratistas: solo quien tiene permiso privado lo ve", async () => {
    // Avance de obra (normal): nunca trae lo solo privado, ni al Administrador.
    const avance = async (u: typeof admin) => ids(await obtenerAvanceSemanal(u, PROYECTO, semana41));
    assert.deepEqual(await avance(supervisor), [NORMAL]);
    assert.deepEqual(await avance(adminSinVista), [NORMAL]);
    assert.deepEqual(await avance(admin), [NORMAL]);
    // Avance de obra Priv.: lo pide, y sin permiso privado no sale aunque lo pida.
    const priv = async (u: typeof admin) => ids(await obtenerAvanceSemanal(u, PROYECTO, semana41, { incluirSoloPrivado: true }));
    assert.deepEqual(await priv(supervisor), [NORMAL]);
    assert.deepEqual(await priv(adminSinVista), [NORMAL]);
    assert.deepEqual(await priv(admin), [PRIVADO, NORMAL].sort());

    const contratista = async (u: typeof admin) => ids((await obtenerContratistasProyecto(u, PROYECTO)).partidas);
    assert.deepEqual(await contratista(supervisor), [NORMAL]);
    assert.deepEqual(await contratista(admin), [PRIVADO, NORMAL].sort());
  });

  test("Avance de obra trae el nombre del contratista asignado (null sin contratista)", async () => {
    const contrato = await crearContratoContratista(admin, PROYECTO, { nombreNuevoContratista: "Albañil ficticio", descripcion: "Prueba" });
    await asignarConcepto(admin, contrato.id, { conceptoId: NORMAL });
    const conceptos = (await obtenerAvanceSemanal(admin, PROYECTO, semana41, { incluirSoloPrivado: true })).flatMap((p) => p.conceptos);
    assert.equal(conceptos.find((c) => c.id === NORMAL)!.nombreContratista, "Albañil ficticio");
    assert.equal(conceptos.find((c) => c.id === PRIVADO)!.nombreContratista, null);
    const delSupervisor = (await obtenerAvanceSemanal(supervisor, PROYECTO, semana41)).flatMap((p) => p.conceptos);
    assert.equal(delSupervisor.find((c) => c.id === NORMAL)!.nombreContratista, "Albañil ficticio");
  });

  test("sin permiso privado no se puede capturar avance ni asignarlo mandando su id", async () => {
    const r = await guardarAvanceSemanal(supervisor, PROYECTO, { semanaId: SEMANA, filas: [{ conceptoId: PRIVADO, cantidadEjecutada: 0.5 }] });
    assert.equal(r.guardados, 0);
    assert.equal(await db.avanceConcepto.count({ where: { conceptoId: PRIVADO } }), 0);

    const contrato = await crearContratoContratista(admin, PROYECTO, { nombreNuevoContratista: "Carpintero ficticio", descripcion: "Prueba" });
    await assert.rejects(asignarConcepto(adminSinVista, contrato.id, { conceptoId: PRIVADO }), /concepto/i);
    await asignarConcepto(admin, contrato.id, { conceptoId: PRIVADO });
    const contratos = (await obtenerContratistasProyecto(supervisor, PROYECTO)).contratos;
    assert.equal(contratos.flatMap((c) => c.conceptos).length, 0, "el Supervisor no ve la asignación");
  });

  test("con avance físico entra a Cliente Priv. pero nunca a Cliente General ni a su monto de contrato", async () => {
    await guardarAvanceSemanal(admin, PROYECTO, {
      semanaId: SEMANA,
      filas: [
        { conceptoId: NORMAL, cantidadEjecutada: 2 },
        { conceptoId: PRIVADO, cantidadEjecutada: 0.6 },
      ],
    });
    await cambiarEstatusAprobacionAvance(admin, NORMAL, SEMANA, "APROBADO");
    await cambiarEstatusAprobacionAvance(admin, PRIVADO, SEMANA, "APROBADO");

    const enVivo = await obtenerEstimacionSemanalEnVivo(admin, PROYECTO, semana41);
    assert.deepEqual(enVivo.capas.OPERATIVO.map((f) => f.conceptoId), [NORMAL]);
    assert.deepEqual(enVivo.capas.PRIVADO.map((f) => f.conceptoId).sort(), [PRIVADO, NORMAL].sort());
    const filaPrivada = enVivo.capas.PRIVADO.find((f) => f.conceptoId === PRIVADO)!;
    assert.equal(Math.round(filaPrivada.importeEstaSemanaBase * 100) / 100, 600);

    // General: solo el muro (10 × 100 + 15 %). Privado: muro (10 × 120) + mobiliario (1 × 1000), + 15 %.
    assert.equal(Math.round(await calcularMontoContrato(PROYECTO, "ADMINISTRACION", porcentajes, "operativo")), 1150);
    assert.equal(Math.round(await calcularMontoContrato(PROYECTO, "ADMINISTRACION", porcentajes, "privado")), 2530);
  });

  test("partida solo privada: exige Vista privada y el Supervisor no la ve en ninguna parte", async () => {
    await assert.rejects(crearPartida(adminSinVista, PROYECTO, { nombre: "Mobiliario" }, { soloPrivado: true }), SinPermisoError);
    const partida = await crearPartida(admin, PROYECTO, { nombre: "Mobiliario" }, { soloPrivado: true });
    assert.equal(partida.soloPrivado, true);

    const nombres = (ps: { nombre: string }[]) => ps.map((p) => p.nombre);
    assert.ok(!nombres(await obtenerAvanceSemanal(supervisor, PROYECTO, semana41)).includes("Mobiliario"));
    assert.ok(!nombres((await obtenerEstructuraContractual(supervisor, PROYECTO)).partidas).includes("Mobiliario"));
    assert.ok(!nombres((await obtenerContratistasProyecto(supervisor, PROYECTO)).partidas).includes("Mobiliario"));
    assert.ok(!nombres(await obtenerPartidasProyecto(admin, PROYECTO)).includes("Mobiliario"), "Contrato General tampoco");
    assert.ok(!nombres(await obtenerAvanceSemanal(adminSinVista, PROYECTO, semana41)).includes("Mobiliario"));
    assert.ok(!nombres(await obtenerAvanceSemanal(admin, PROYECTO, semana41)).includes("Mobiliario"), "Avance normal tampoco");
    assert.ok(nombres(await obtenerAvanceSemanal(admin, PROYECTO, semana41, { incluirSoloPrivado: true })).includes("Mobiliario"));

    // El Supervisor no puede proponer en ella ni un Admin sin Vista privada crear ahí.
    await assert.rejects(proponerConcepto(supervisor, PROYECTO, { partidaId: partida.id }, { descripcion: "x", unidad: "PZA", cantidadContratada: 1 }), /partida/i);
    await assert.rejects(crearConcepto(adminSinVista, partida.id, { descripcion: "x", unidad: "PZA", cantidadContratada: 1 }), /partida/i);

    // Todo concepto en ella nace solo privado y necesita su P.U. privado.
    await assert.rejects(crearConcepto(admin, partida.id, { descripcion: "Mesa", unidad: "PZA", cantidadContratada: 2, precioUnitarioContratista: 800 }), /P\.U\. privado/);
    const mesa = await crearConcepto(admin, partida.id, { descripcion: "Mesa", unidad: "PZA", cantidadContratada: 2, precioUnitarioContratista: 800 }, { precioUnitarioContratistaPrivado: 1200 });
    assert.equal(mesa.soloPrivado, true);
    assert.equal(Number(mesa.precioUnitarioContratistaPrivado), 1200);
  });

  test("concepto solo privado en partida general: exige Vista privada", async () => {
    const partida = await db.partida.findFirstOrThrow({ where: { proyectoId: PROYECTO, soloPrivado: false } });
    const datos = { descripcion: "Cancel", unidad: "PZA", cantidadContratada: 1, precioUnitarioContratista: 300 };
    await assert.rejects(crearConcepto(adminSinVista, partida.id, datos, { soloPrivado: true, precioUnitarioContratistaPrivado: 500 }), SinPermisoError);
    await assert.rejects(crearConcepto(adminSinVista, partida.id, datos, { precioUnitarioContratistaPrivado: 500 }), SinPermisoError);
    const cancel = await crearConcepto(admin, partida.id, datos, { soloPrivado: true, precioUnitarioContratistaPrivado: 500 });
    assert.equal(cancel.soloPrivado, true);
    const general = await crearConcepto(admin, partida.id, { ...datos, descripcion: "Cancel general" });
    assert.equal(general.soloPrivado, false);
    assert.ok(!(await obtenerAvanceSemanal(supervisor, PROYECTO, semana41)).flatMap((p) => p.conceptos).some((c) => c.id === cancel.id));
  });

  test("la capa privada de Avance solo sale con Vista privada", async () => {
    await assert.rejects(obtenerCapaPrivadaAvance(supervisor, PROYECTO, semana41), SinPermisoError);
    await assert.rejects(obtenerCapaPrivadaAvance(adminSinVista, PROYECTO, semana41), SinPermisoError);
    const capa = await obtenerCapaPrivadaAvance(admin, PROYECTO, semana41);
    // El P.U. privado tal cual se capturó: nunca calculado ni con el % encima.
    assert.equal(capa.porConcepto[NORMAL].precioUnitarioPrivado, 120);
    assert.equal(capa.porConcepto[PRIVADO].precioUnitarioPrivado, 1000);
    assert.equal(capa.porConcepto[NORMAL].cantidadSemana, null, "sin ajuste: hereda el físico");
  });

  test("clic en el P.U. privado: cambia solo ese P.U., con bitácora, y exige Vista privada", async () => {
    await db.concepto.update({ where: { id: NORMAL }, data: { precioUnitarioContratistaPrivado: null, porcentajeAdministracion: 12, descripcionPrivado: "Texto privado" } });
    await assert.rejects(editarPUPrivado(supervisor, NORMAL, 150), SinPermisoError);
    await assert.rejects(editarPUPrivado(adminSinVista, NORMAL, 150), SinPermisoError);
    await editarPUPrivado(admin, NORMAL, "150");
    let c = await db.concepto.findUniqueOrThrow({ where: { id: NORMAL } });
    assert.equal(Number(c.precioUnitarioContratistaPrivado), 150);
    assert.equal(Number(c.porcentajeAdministracion), 12, "no toca el %");
    assert.equal(c.descripcionPrivado, "Texto privado", "no toca otros datos privados");
    assert.equal(Number(c.precioUnitarioContratista), 100, "no toca el P.U. del contratista");
    assert.equal(await db.registroAuditoria.count({ where: { entidad: "ConceptoPrivado", entidadId: NORMAL } }), 1);
    await editarPUPrivado(admin, NORMAL, "");
    c = await db.concepto.findUniqueOrThrow({ where: { id: NORMAL } });
    assert.equal(c.precioUnitarioContratistaPrivado, null, "vacío = vuelve a heredar el del contratista");
    await assert.rejects(editarPUPrivado(admin, NORMAL, "-1"), /negativo/);
  });

  test("resumen de cierre: sin permiso privado no aparece nada solo privado", async () => {
    await guardarAvanceSemanal(admin, PROYECTO, {
      semanaId: SEMANA,
      filas: [
        { conceptoId: NORMAL, cantidadEjecutada: 2 },
        { conceptoId: PRIVADO, cantidadEjecutada: 0.6 },
      ],
    });
    await cambiarEstatusAprobacionAvance(admin, NORMAL, SEMANA, "APROBADO");
    const delSupervisor = await obtenerResumenCierreSemana(supervisor, PROYECTO, SEMANA);
    assert.equal(delSupervisor.conceptosConAvance, 1);
    assert.equal(delSupervisor.pendientesPorAprobar, 0, "el avance pendiente del solo privado no se le cuenta");
    assert.ok(!JSON.stringify(delSupervisor).includes("Mobiliario"));
    await cambiarEstatusAprobacionAvance(admin, PRIVADO, SEMANA, "APROBADO");
    const delSupervisor2 = await obtenerResumenCierreSemana(supervisor, PROYECTO, SEMANA);
    assert.ok(!delSupervisor2.conceptosSinContratista.some((c) => c.id === PRIVADO));
    const delAdmin = await obtenerResumenCierreSemana(admin, PROYECTO, SEMANA);
    assert.equal(delAdmin.conceptosConAvance, 2);
    assert.ok(delAdmin.conceptosSinContratista.some((c) => c.id === PRIVADO));
  });

  test("cuadro del contrato: general para todos (Supervisor incluido), privado solo con Vista privada", async () => {
    const general = await obtenerResumenContratoAvance(supervisor, PROYECTO, "operativo");
    // General: muro 10 × 100 = 1,000 + 15 % = 150 → 1,150 (el solo privado no cuenta).
    assert.equal(Math.round(general.subtotal), 1000);
    assert.equal(Math.round(general.cargo), 150);
    assert.equal(Math.round(general.total), 1150);
    assert.equal(general.porcentajeCargo, 15);
    await assert.rejects(obtenerResumenContratoAvance(supervisor, PROYECTO, "privado"), SinPermisoError);
    await assert.rejects(obtenerResumenContratoAvance(adminSinVista, PROYECTO, "privado"), SinPermisoError);
    const privado = await obtenerResumenContratoAvance(admin, PROYECTO, "privado");
    // Privado: muro 10 × 120 + mobiliario 1 × 1,000 = 2,200 + 15 % = 330 → 2,530.
    assert.equal(Math.round(privado.subtotal), 2200);
    assert.equal(Math.round(privado.cargo), 330);
    assert.equal(Math.round(privado.total), 2530);
  });

  test("cantidades privadas de la semana: heredan, se ajustan, vuelven a heredar y amplían lo contratado privado", async () => {
    await guardarAvanceSemanal(admin, PROYECTO, { semanaId: SEMANA, filas: [{ conceptoId: NORMAL, cantidadEjecutada: 2 }] });
    await cambiarEstatusAprobacionAvance(admin, NORMAL, SEMANA, "APROBADO");
    await assert.rejects(guardarCantidadesPrivadasSemana(supervisor, PROYECTO, SEMANA, [{ conceptoId: NORMAL, cantidad: 3 }]), SinPermisoError);

    // Ajuste: 3 en Privado; el físico sigue en 2 y Cliente General también.
    await guardarCantidadesPrivadasSemana(admin, PROYECTO, SEMANA, [{ conceptoId: NORMAL, cantidad: 3 }]);
    assert.equal((await obtenerCapaPrivadaAvance(admin, PROYECTO, semana41)).porConcepto[NORMAL].cantidadSemana, 3);
    assert.equal(Number((await db.avanceConcepto.findFirstOrThrow({ where: { conceptoId: NORMAL, semanaId: SEMANA } })).cantidadEjecutada), 2);
    const vivo = await obtenerEstimacionSemanalEnVivo(admin, PROYECTO, semana41);
    assert.equal(vivo.capas.PRIVADO.find((f) => f.conceptoId === NORMAL)!.cantidadEstaSemana, 3);
    assert.equal(vivo.capas.OPERATIVO.find((f) => f.conceptoId === NORMAL)!.cantidadEstaSemana, 2);

    // Igual al general: se borra el ajuste y vuelve a heredar.
    await guardarCantidadesPrivadasSemana(admin, PROYECTO, SEMANA, [{ conceptoId: NORMAL, cantidad: 2 }]);
    assert.equal((await obtenerCapaPrivadaAvance(admin, PROYECTO, semana41)).porConcepto[NORMAL].cantidadSemana, null);
    assert.equal(await db.estimadoCapaConcepto.count({ where: { conceptoId: NORMAL, capa: "PRIVADO" } }), 0);

    // Pasar lo contratado (10): se guarda y el contratado privado se amplía a 12; el general no cambia.
    const r = await guardarCantidadesPrivadasSemana(admin, PROYECTO, SEMANA, [{ conceptoId: NORMAL, cantidad: 12 }]);
    assert.deepEqual(r.ampliados, [{ conceptoId: NORMAL, de: 10, a: 12 }]);
    const c = await db.concepto.findUniqueOrThrow({ where: { id: NORMAL } });
    assert.equal(Number(c.cantidadContratadaPrivado), 12);
    assert.equal(Number(c.cantidadContratada), 10, "el contrato general no cambia");
    assert.ok(await db.registroAuditoria.findFirst({ where: { entidad: "ConceptoPrivado", entidadId: NORMAL } }));
    assert.equal(await db.contratoConcepto.count(), 0, "ni contratistas");
  });
});
