// Usuario «Solo Personal de obra» (diciembre 2026), contra PostgreSQL REAL.
// Caso real: una persona que solo lleva Personal de obra de MISSISSIPPI, con
// expediente completo y confirmación de bajas, y nada más. Datos ficticios.
import "./apoyo/sesion-simulada"; // primero: registra next/headers simulado
import { registerHooks } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/server/db";
import { EMPRESA, PROYECTO, SEMANA, admin as adminBase, baseLimpiaConDatos, supervisor as supervisorBase } from "./apoyo/base";
import { usuarioDePrueba } from "../helpers/usuarios";
import type { UsuarioSesion } from "@/lib/server/session";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "next/cache") return { url: new URL("./apoyo/next-cache-simulado.mjs", import.meta.url).href, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

const MODULOS = ["inicio", "reporte_general", "control_de_obra", "gastos", "personal_obra"];
const OBRA_B = "proyecto-int-b";
const solo: UsuarioSesion = { ...usuarioDePrueba({ rol: "SUPERVISOR", empresaId: EMPRESA, modulos: MODULOS }), id: supervisorBase.id, soloPersonalObra: true };
const supervisorNormal: UsuarioSesion = { ...usuarioDePrueba({ rol: "SUPERVISOR", empresaId: EMPRESA, modulos: MODULOS }), id: supervisorBase.id };
const admin: UsuarioSesion = { ...usuarioDePrueba({ rol: "ADMINISTRADOR", empresaId: EMPRESA, modulos: MODULOS }), id: adminBase.id };

let p: typeof import("@/lib/server/personal-obra");
let permisos: typeof import("@/lib/server/permisos");
let proyectos: typeof import("@/lib/server/control-de-obra/proyectos");
let gastos: typeof import("@/lib/server/control-de-obra/gastos");
let accesos: typeof import("@/lib/server/control-de-obra/accesos-obra");

after(() => db.$disconnect());
before(async () => {
  p = await import("@/lib/server/personal-obra");
  permisos = await import("@/lib/server/permisos");
  proyectos = await import("@/lib/server/control-de-obra/proyectos");
  gastos = await import("@/lib/server/control-de-obra/gastos");
  accesos = await import("@/lib/server/control-de-obra/accesos-obra");
});
beforeEach(async () => {
  await baseLimpiaConDatos();
  await db.proyecto.create({ data: { id: OBRA_B, empresaId: EMPRESA, nombre: "Obra B" } });
  const m = await db.modulo.create({ data: { id: "modulo_personal_obra", clave: "personal_obra", nombre: "Personal de obra" } });
  await db.empresaModulo.create({ data: { empresaId: EMPRESA, moduloId: m.id, habilitado: true } });
});

const hoy = () => new Date().toISOString().slice(0, 10);
const asignacionActiva = (trabajadorId: string, proyectoId: string) =>
  db.asignacionTrabajadorObra.findFirstOrThrow({ where: { trabajadorId, proyectoId, activa: true }, select: { id: true } });

describe("Usuario Solo Personal de obra", () => {
  test("solo existe el módulo Personal de obra; Proyectos y Gastos no, también en el servidor", async () => {
    assert.equal(permisos.empresaTieneModulo(solo, "personal_obra"), true);
    for (const m of ["inicio", "reporte_general", "control_de_obra", "gastos"]) assert.equal(permisos.empresaTieneModulo(solo, m), false, m);
    assert.equal(permisos.empresaTieneModulo(supervisorNormal, "gastos"), true, "un Supervisor normal no cambia");
    // Aunque tenga MISSISSIPPI asignada (PROYECTO), fuera de Personal de obra no la ve.
    await assert.rejects(proyectos.obtenerProyecto({ ...solo }, PROYECTO));
    assert.equal((await proyectos.listarProyectos({ ...solo })).length, 0);
    await assert.rejects(
      gastos.crearGasto({ ...solo }, PROYECTO, SEMANA, { fecha: "2026-10-06", descripcion: "x", categoria: "MATERIAL", monto: 1, metodoPago: "EFECTIVO", quienPagoModo: "EMPRESA" }),
      (e: Error) => e.name === "SinPermisoError"
    );
  });

  test("en Personal de obra: registra con NSS/CURP en su obra, ve el expediente y confirma la baja; otra obra no existe", async () => {
    const t = await p.crearTrabajador(solo, { nombre: "Trabajadora Ficticia", puesto: "Ayudante", nss: "12345678901", curp: "GODE561210HDFBCD09", proyectoId: PROYECTO });
    const exp = await p.obtenerExpediente(solo, t.id);
    assert.deepEqual([exp.nss, exp.curp], ["12345678901", "GODE561210HDFBCD09"]);
    await assert.rejects(p.crearTrabajador(solo, { nombre: "Otro", proyectoId: OBRA_B }), /obra activa a la que tengas acceso/);

    await p.retirarDeObra(solo, (await asignacionActiva(t.id, PROYECTO)).id, "Terminó");
    const [baja] = await p.listarBajasPendientes(solo);
    await p.confirmarBajaImss(solo, baja.id, hoy());
    assert.equal((await db.bajaImss.findUniqueOrThrow({ where: { id: baja.id } })).estatus, "CONFIRMADA");

    // Baja de un trabajador de otra obra: no existe para ella.
    const ajeno = await p.crearTrabajador(admin, { nombre: "De otra obra", nss: "12345678902", curp: "GODE561211HDFBCD09", proyectoId: OBRA_B });
    await p.retirarDeObra(admin, (await asignacionActiva(ajeno.id, OBRA_B)).id, "x");
    const bajaAjena = (await p.listarBajasPendientes(admin)).find((b) => b.trabajadorId === ajeno.id)!;
    await assert.rejects(p.confirmarBajaImss(solo, bajaAjena.id, hoy()), /no existe|encontr/i);
    await assert.rejects(p.obtenerExpediente(solo, ajeno.id), /no existe o no pertenece/);
  });

  test("un Supervisor normal sigue sin NSS/CURP ni confirmar bajas", async () => {
    assert.equal(permisos.puedeVerDatosReservadosPersonal(supervisorNormal), false);
    assert.equal(permisos.puedeConfirmarBajaImss(supervisorNormal), false);
    assert.equal(permisos.puedeVerDatosReservadosPersonal(solo), true);
  });

  test("Administración la activa en Accesos de supervisores, con bitácora", async () => {
    await accesos.guardarAccesosSupervisor(admin, { supervisorId: supervisorBase.id, obraIds: [PROYECTO], soloPersonalObra: true });
    assert.equal((await db.usuario.findUniqueOrThrow({ where: { id: supervisorBase.id } })).soloPersonalObra, true);
    const log = await db.registroAuditoria.findFirstOrThrow({ where: { entidad: "Usuario", entidadId: supervisorBase.id } });
    assert.deepEqual([log.valorAnterior, log.valorNuevo], [{ soloPersonalObra: false }, { soloPersonalObra: true }]);
    const { supervisores } = await accesos.obtenerAccesosSupervisores(admin);
    assert.equal(supervisores.find((s) => s.id === supervisorBase.id)!.soloPersonalObra, true);
    await assert.rejects(accesos.guardarAccesosSupervisor(solo, { supervisorId: supervisorBase.id, obraIds: [], soloPersonalObra: false }));
  });
});
