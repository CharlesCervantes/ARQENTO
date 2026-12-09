// Partidas y conceptos nuevos del Supervisor (diciembre 2026), contra
// PostgreSQL REAL de pruebas: existen de inmediato y se les captura avance,
// pero quedan por aprobar; Admin/Director aprueba concepto y avance en un
// paso o rechaza con motivo; mientras tanto no cuentan en contrato,
// contratistas ni estimaciones y la semana no cierra. Cifras ficticias.
import { cerrarSesionSimulada } from "./apoyo/sesion-simulada"; // primero: registra next/headers simulado
import { after, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/server/db";
import {
  crearConceptoSupervisor,
  crearPartidaSupervisor,
  aprobarConceptoNuevo,
  rechazarConceptoNuevo,
  retirarConceptoNuevo,
  rechazarPartidaNueva,
  elegirContratistaConcepto,
  contratosDeLaObra,
} from "@/lib/server/control-de-obra/conceptos-nuevos";
import {
  obtenerContratistasProyecto,
  crearContratoContratista,
  asignarConcepto,
  editarConceptoEstructural,
  obtenerConceptoDetalle,
} from "@/lib/server/control-de-obra/estructura-contractual";
import { obtenerAvanceSemanal, guardarAvanceSemanal, cambiarEstatusAprobacionAvance } from "@/lib/server/control-de-obra/avance";
import { obtenerEstimacionSemanalEnVivo } from "@/lib/server/control-de-obra/estimacion-cliente";
import { calcularDesgloseContrato } from "@/lib/server/control-de-obra/financiero-cliente";
import { cerrarSemana } from "@/lib/server/control-de-obra/cierre-semana";
import { SinPermisoError } from "@/lib/server/control-de-obra/proyectos";
import { proponerConcepto, aprobarPropuesta } from "@/lib/server/control-de-obra/propuestas-contrato";
import { usuarioDePrueba } from "../helpers/usuarios";
import { EMPRESA, PROYECTO, SEMANA, admin, baseLimpiaConDatos, supervisor } from "./apoyo/base";

const NORMAL = "concepto-aprobado";
const OTRO_SUPERVISOR = "usuario-supervisor-dos";
const supervisor2 = { ...usuarioDePrueba({ rol: "SUPERVISOR", empresaId: EMPRESA }), id: OTRO_SUPERVISOR };
const semana41 = { id: SEMANA, fechaInicio: new Date(Date.UTC(2026, 9, 5)) };
const porcentajes = { utilidad: null, administracion: 15, administracionPrivado: 15 };
let partidaId = "";

after(() => db.$disconnect());

beforeEach(async () => {
  cerrarSesionSimulada();
  await baseLimpiaConDatos();
  await db.empresa.update({ where: { id: EMPRESA }, data: { privadoHabilitado: true } });
  await db.proyecto.update({
    where: { id: PROYECTO },
    data: { esquemaContractual: "ADMINISTRACION", porcentajeAdministracionDefault: 15, porcentajeAdministracionPrivadoDefault: 15 },
  });
  await db.usuario.create({ data: { id: OTRO_SUPERVISOR, nombre: "Supervisor Dos", email: "sup2@prueba.invalid", passwordHash: "sin-acceso", rol: "SUPERVISOR", empresaId: EMPRESA } });
  await db.accesoObra.create({ data: { usuarioId: OTRO_SUPERVISOR, proyectoId: PROYECTO } });
  const partida = await db.partida.create({ data: { proyectoId: PROYECTO, nombre: "ALBAÑILERÍA" } });
  partidaId = partida.id;
  await db.concepto.create({ data: { id: NORMAL, partidaId, descripcion: "Muro de block", unidad: "M2", cantidadContratada: 10, precioUnitarioContratista: 100 } });
});

const nuevo = (descripcion = "Resane extra") =>
  crearConceptoSupervisor(supervisor, partidaId, { descripcion, unidad: "M2", cantidadContratada: 5, precioUnitarioContratista: 200 });
const conceptosDe = async (u: typeof admin) => (await obtenerAvanceSemanal(u, PROYECTO, semana41)).flatMap((p) => p.conceptos);

describe("Conceptos nuevos del Supervisor", () => {
  test("existe de inmediato, por aprobar, y no cuenta en contrato ni contratistas", async () => {
    const c = await nuevo();
    assert.equal(c.aprobacion, "PENDIENTE");
    assert.equal(c.creadoPorId, supervisor.id);
    const enAvance = (await conceptosDe(supervisor)).find((x) => x.id === c.id)!;
    assert.equal(enAvance.aprobacion, "PENDIENTE");
    assert.equal(enAvance.creadoPor?.nombre, "Supervisor Prueba");

    const desglose = await calcularDesgloseContrato(PROYECTO, "ADMINISTRACION", porcentajes, "operativo");
    assert.equal(Math.round(desglose.total), 1150, "solo el muro aprobado (10 × 100 + 15 %)");
    const selector = (await obtenerContratistasProyecto(admin, PROYECTO)).partidas.flatMap((p) => p.conceptos).map((x) => x.id);
    assert.ok(!selector.includes(c.id));
    const contrato = await crearContratoContratista(admin, PROYECTO, { nombreNuevoContratista: "Yesero ficticio", descripcion: "Prueba" });
    await assert.rejects(asignarConcepto(admin, contrato.id, { conceptoId: c.id }), /concepto/i);
  });

  test("con avance: no se estima ni cierra la semana hasta aprobar; aprobar el avance aprueba el concepto", async () => {
    const c = await nuevo();
    await guardarAvanceSemanal(supervisor, PROYECTO, { semanaId: SEMANA, filas: [{ conceptoId: c.id, cantidadEjecutada: 2 }] });
    const vivo = await obtenerEstimacionSemanalEnVivo(admin, PROYECTO, semana41);
    assert.ok(!vivo.capas.OPERATIVO.some((f) => f.conceptoId === c.id));
    await assert.rejects(cerrarSemana(admin, PROYECTO, SEMANA), /por aprobar/);

    // El Supervisor no aprueba; tampoco se rechaza solo el avance.
    await assert.rejects(cambiarEstatusAprobacionAvance(supervisor, c.id, SEMANA, "APROBADO"), SinPermisoError);
    await assert.rejects(cambiarEstatusAprobacionAvance(admin, c.id, SEMANA, "RECHAZADO"), /recházalo como concepto/);
    // Con avance pendiente, «Aprobar concepto» manda a aprobarlo desde el avance.
    await assert.rejects(aprobarConceptoNuevo(admin, c.id), /desde su avance/);

    await cambiarEstatusAprobacionAvance(admin, c.id, SEMANA, "APROBADO");
    const aprobado = await db.concepto.findUniqueOrThrow({ where: { id: c.id } });
    assert.equal(aprobado.aprobacion, "APROBADO");
    assert.equal(aprobado.resueltoPorId, admin.id);
    const desglose = await calcularDesgloseContrato(PROYECTO, "ADMINISTRACION", porcentajes, "operativo");
    assert.equal(Math.round(desglose.total), 1150 + 1150, "ahora cuenta: 5 × 200 + 15 %");
    const vivo2 = await obtenerEstimacionSemanalEnVivo(admin, PROYECTO, semana41);
    assert.equal(vivo2.capas.OPERATIVO.find((f) => f.conceptoId === c.id)!.cantidadEstaSemana, 2);
  });

  test("rechazar con motivo: concepto cancelado y su avance rechazado, con historia", async () => {
    const c = await nuevo();
    await guardarAvanceSemanal(supervisor, PROYECTO, { semanaId: SEMANA, filas: [{ conceptoId: c.id, cantidadEjecutada: 1 }] });
    await assert.rejects(rechazarConceptoNuevo(supervisor, c.id, "No va"), SinPermisoError);
    await assert.rejects(rechazarConceptoNuevo(admin, c.id, ""), /motivo/);
    await rechazarConceptoNuevo(admin, c.id, "Ya está incluido en el muro");
    const r = await db.concepto.findUniqueOrThrow({ where: { id: c.id } });
    assert.equal(r.aprobacion, "RECHAZADO");
    assert.equal(r.estatus, "CANCELADO");
    assert.equal(r.motivoRechazo, "Ya está incluido en el muro");
    assert.equal((await db.avanceConcepto.findFirstOrThrow({ where: { conceptoId: c.id } })).estatusAprobacion, "RECHAZADO");
    assert.ok(!(await conceptosDe(supervisor)).some((x) => x.id === c.id));
    assert.ok(await db.registroAuditoria.findFirst({ where: { entidad: "Concepto", entidadId: c.id, accion: "RECHAZAR" } }));
  });

  test("sin avance: «Aprobar concepto»; el Supervisor corrige o retira solo lo suyo y solo mientras está pendiente", async () => {
    const c = await nuevo();
    // Corrige lo suyo.
    await editarConceptoEstructural(supervisor, c.id, { descripcion: "Resane corregido", unidad: "M2", cantidadContratada: 6, precioUnitarioContratista: 200 });
    assert.equal((await db.concepto.findUniqueOrThrow({ where: { id: c.id } })).descripcion, "Resane corregido");
    // No toca lo de otros ni lo aprobado.
    await assert.rejects(editarConceptoEstructural(supervisor2, c.id, { descripcion: "x", unidad: "M2", cantidadContratada: 1 }), SinPermisoError);
    await assert.rejects(editarConceptoEstructural(supervisor, NORMAL, { descripcion: "x", unidad: "M2", cantidadContratada: 1 }), SinPermisoError);
    await assert.rejects(retirarConceptoNuevo(supervisor2, c.id), SinPermisoError);

    // Sin avance también impide cerrar la semana.
    await assert.rejects(cerrarSemana(admin, PROYECTO, SEMANA), /por aprobar en esta obra/);
    await aprobarConceptoNuevo(admin, c.id);
    assert.equal((await db.concepto.findUniqueOrThrow({ where: { id: c.id } })).aprobacion, "APROBADO");
    await assert.rejects(editarConceptoEstructural(supervisor, c.id, { descripcion: "y", unidad: "M2", cantidadContratada: 1 }), SinPermisoError);
    await assert.rejects(retirarConceptoNuevo(supervisor, c.id), /ya no está por aprobar/);

    const otro = await nuevo("Otro resane");
    await retirarConceptoNuevo(supervisor, otro.id);
    const retirado = await db.concepto.findUniqueOrThrow({ where: { id: otro.id } });
    assert.equal(retirado.estatus, "CANCELADO");
    assert.equal(retirado.motivoRechazo, "Retirado por quien lo agregó");
  });

  test("la bitácora que ve el Supervisor no trae campos privados", async () => {
    const c = await nuevo();
    await db.concepto.update({ where: { id: c.id }, data: { precioUnitarioContratistaPrivado: 999, porcentajeAdministracion: 12 } });
    await editarConceptoEstructural(admin, c.id, { descripcion: "Resane con privado", unidad: "M2", cantidadContratada: 5, precioUnitarioContratista: 200 });
    const det = await obtenerConceptoDetalle(supervisor, c.id);
    const texto = JSON.stringify(det);
    // Se busca el campo, no el número: «999» puede salir por casualidad en
    // una fecha (milisegundos).
    assert.ok(!/"precioUnitarioContratistaPrivado":\s*"?\d/.test(texto), "ni el P.U. privado");
    assert.ok(!/"porcentajeAdministracion":\s*"?12/.test(texto), "ni el %");
    assert.equal(det.bitacoraPrivado.length, 0);
    await assert.rejects(obtenerConceptoDetalle(supervisor, NORMAL), SinPermisoError);
  });

  test("partida nueva: aprobar un concepto suyo la aprueba; rechazarla rechaza lo pendiente; nunca en una solo privada", async () => {
    const partida = await crearPartidaSupervisor(supervisor, PROYECTO, { nombre: "HERRERÍA NUEVA" });
    assert.equal(partida.aprobacion, "PENDIENTE");
    const c = await crearConceptoSupervisor(supervisor, partida.id, { descripcion: "Barandal", unidad: "ML", cantidadContratada: 3, precioUnitarioContratista: 500 });
    await aprobarConceptoNuevo(admin, c.id);
    assert.equal((await db.partida.findUniqueOrThrow({ where: { id: partida.id } })).aprobacion, "APROBADO");

    const p2 = await crearPartidaSupervisor(supervisor, PROYECTO, { nombre: "JARDINERÍA" });
    const c2 = await crearConceptoSupervisor(supervisor, p2.id, { descripcion: "Pasto", unidad: "M2", cantidadContratada: 20, precioUnitarioContratista: 80 });
    await rechazarPartidaNueva(admin, p2.id, "Fuera del alcance");
    assert.equal((await db.partida.findUniqueOrThrow({ where: { id: p2.id } })).estatus, "CANCELADA");
    assert.equal((await db.concepto.findUniqueOrThrow({ where: { id: c2.id } })).aprobacion, "RECHAZADO");

    const privada = await db.partida.create({ data: { proyectoId: PROYECTO, nombre: "MOBILIARIO", soloPrivado: true } });
    await assert.rejects(crearConceptoSupervisor(supervisor, privada.id, { descripcion: "x", unidad: "PZA", cantidadContratada: 1 }), /partida/i);
    await assert.rejects(crearConceptoSupervisor(admin, partidaId, { descripcion: "x", unidad: "PZA", cantidadContratada: 1 }), SinPermisoError);
  });

  test("bitácora de un concepto que nació de una propuesta: quién la propuso y quién la aprobó", async () => {
    const propuesta = await proponerConcepto(supervisor, PROYECTO, { partidaId }, { descripcion: "Salida de contacto", unidad: "SDA", cantidadContratada: 4, precioUnitarioContratista: 300 });
    const { id } = await aprobarPropuesta(admin, PROYECTO, propuesta.id);
    const c = await db.concepto.findUniqueOrThrow({ where: { id } });
    assert.equal(c.creadoPorId, supervisor.id, "queda quién lo propuso");
    assert.equal(c.resueltoPorId, admin.id);
    const det = await obtenerConceptoDetalle(admin, id);
    const acciones = det.bitacoraOperativo.map((b) => `${b.usuario?.nombre}:${b.accion}`);
    assert.ok(acciones.includes("Supervisor Prueba:PROPONER"), acciones.join(", "));
    assert.ok(acciones.includes("Admin Prueba:APROBAR_PROPUESTA"), acciones.join(", "));
    assert.ok(!acciones.some((a) => a.endsWith(":CREAR")), "ya no dice que el que aprobó lo creó");
  });
});

// Contratista del concepto nuevo (diciembre 2026): el Supervisor lo elige al
// agregar el concepto (opcional, de los contratistas de la obra); queda
// propuesto mientras está por aprobar, se asigna al aprobar y se quita al
// rechazar. La lista debajo de «Sin contratista» lo cambia o lo asigna.
describe("Contratista del concepto nuevo", () => {
  const asignacionDe = (conceptoId: string) => db.contratoConcepto.findUnique({ where: { conceptoId } });
  const contratoYesero = () => crearContratoContratista(admin, PROYECTO, { nombreNuevoContratista: "Yesero ficticio", descripcion: "Prueba" });
  const nuevoCon = (contratoContratistaId: string | null, precio: number | null = 200) =>
    crearConceptoSupervisor(
      supervisor,
      partidaId,
      { descripcion: "Resane extra", unidad: "M2", cantidadContratada: 5, precioUnitarioContratista: precio },
      { contratoContratistaId }
    );

  test("lo propone el Supervisor; no cuenta hasta aprobar y al aprobar queda asignado con el P.U. vigente", async () => {
    const k = await contratoYesero();
    assert.deepEqual((await contratosDeLaObra(supervisor, PROYECTO)).map((o) => o.etiqueta), ["Yesero ficticio"]);
    const c = await nuevoCon(k.id);
    assert.equal(c.contratoPropuestoId, k.id);
    assert.equal(await asignacionDe(c.id), null, "por aprobar no se asigna");
    const enAvance = (await conceptosDe(admin)).find((x) => x.id === c.id)!;
    assert.equal(enAvance.contratoPropuesto?.beneficiarioProyecto.beneficiario.nombre, "Yesero ficticio", "Admin ve de qué contratista es");
    assert.equal(enAvance.nombreContratista, null);

    // Admin corrige el P.U. antes de aprobar: se asigna con el corregido.
    await db.concepto.update({ where: { id: c.id }, data: { precioUnitarioContratista: 250 } });
    await aprobarConceptoNuevo(admin, c.id);
    const asignacion = await asignacionDe(c.id);
    assert.ok(asignacion);
    assert.equal(asignacion.contratoContratistaId, k.id);
    assert.deepEqual([Number(asignacion.cantidad), Number(asignacion.precioUnitarioContratista)], [5, 250]);
    const aprobado = await db.concepto.findUniqueOrThrow({ where: { id: c.id } });
    assert.deepEqual([aprobado.aprobacion, aprobado.contratoPropuestoId], ["APROBADO", null]);
    assert.equal((await conceptosDe(admin)).find((x) => x.id === c.id)!.nombreContratista, "Yesero ficticio");
    const bitacora = await db.registroAuditoria.count({ where: { entidad: "ContratoConcepto", entidadId: asignacion.id, accion: "CREAR" } });
    assert.equal(bitacora, 1);
  });

  test("aprobar concepto y avance en un paso también lo asigna", async () => {
    const k = await contratoYesero();
    const c = await nuevoCon(k.id);
    await guardarAvanceSemanal(supervisor, PROYECTO, { semanaId: SEMANA, filas: [{ conceptoId: c.id, cantidadEjecutada: 2 }] });
    await cambiarEstatusAprobacionAvance(admin, c.id, SEMANA, "APROBADO");
    assert.equal((await asignacionDe(c.id))?.contratoContratistaId, k.id);
  });

  test("rechazar quita el concepto y la asignación propuesta, con historia", async () => {
    const k = await contratoYesero();
    const c = await nuevoCon(k.id);
    await rechazarConceptoNuevo(admin, c.id, "No se ejecutará");
    const r = await db.concepto.findUniqueOrThrow({ where: { id: c.id } });
    assert.deepEqual([r.aprobacion, r.estatus, r.contratoPropuestoId], ["RECHAZADO", "CANCELADO", null]);
    assert.equal(await asignacionDe(c.id), null);
    assert.ok(!(await conceptosDe(admin)).some((x) => x.id === c.id), "ya no aparece en Avance de obra");
    const audit = await db.registroAuditoria.findFirstOrThrow({ where: { entidad: "Concepto", entidadId: c.id, accion: "RECHAZAR" } });
    assert.equal((audit.valorAnterior as { contratoPropuestoId: string }).contratoPropuestoId, k.id);
  });

  test("es opcional; no se propone sin P.U., de otra obra ni en MATERIALES", async () => {
    const k = await contratoYesero();
    const sin = await nuevoCon(null);
    assert.equal(sin.contratoPropuestoId, null);
    await assert.rejects(nuevoCon(k.id, null), /P\.U\./);
    await assert.rejects(nuevoCon("contrato-que-no-existe"), /no tiene contrato en esta obra/);
    const materiales = await db.partida.create({ data: { proyectoId: PROYECTO, nombre: "OTROS // MATERIALES" } });
    await assert.rejects(
      crearConceptoSupervisor(supervisor, materiales.id, { descripcion: "Cemento", unidad: "BTO", cantidadContratada: 5, precioUnitarioContratista: 200 }, { contratoContratistaId: k.id }),
      /materiales/
    );
  });

  test("lista debajo de «Sin contratista»: propone o quita en uno por aprobar, asigna de inmediato en uno aprobado", async () => {
    const k = await contratoYesero();
    const c = await nuevoCon(null);
    await elegirContratistaConcepto(supervisor2, c.id, k.id);
    assert.equal((await db.concepto.findUniqueOrThrow({ where: { id: c.id } })).contratoPropuestoId, k.id);
    assert.equal(await asignacionDe(c.id), null);
    await elegirContratistaConcepto(admin, c.id, null);
    assert.equal((await db.concepto.findUniqueOrThrow({ where: { id: c.id } })).contratoPropuestoId, null);

    await elegirContratistaConcepto(supervisor, NORMAL, k.id);
    assert.equal((await asignacionDe(NORMAL))?.contratoContratistaId, k.id, "el aprobado queda asignado");
    await assert.rejects(elegirContratistaConcepto(admin, NORMAL, k.id), /ya está asignado/);
  });
});
