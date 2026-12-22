// Fondo por cliente (diciembre 2026), contra PostgreSQL REAL. Datos ficticios.
import "./apoyo/sesion-simulada"; // primero: registra next/headers simulado
import { registerHooks } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/server/db";
import { EMPRESA, PROYECTO, SEMANA, admin as adminBase, baseLimpiaConDatos } from "./apoyo/base";
import { usuarioDePrueba } from "../helpers/usuarios";
import type { UsuarioSesion } from "@/lib/server/session";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "next/cache") return { url: new URL("./apoyo/next-cache-simulado.mjs", import.meta.url).href, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

const admin: UsuarioSesion = { ...usuarioDePrueba({ rol: "ADMINISTRADOR", empresaId: EMPRESA, modulos: ["catalogos"] }), id: adminBase.id };
const supervisor: UsuarioSesion = { ...usuarioDePrueba({ rol: "SUPERVISOR", empresaId: EMPRESA, modulos: ["catalogos"] }) };

let fc: typeof import("@/lib/server/fondo-cliente");
let fin: typeof import("@/lib/server/control-de-obra/financiero-cliente");
let ec: typeof import("@/lib/server/estado-cuenta-cliente");

after(() => db.$disconnect());
before(async () => {
  fc = await import("@/lib/server/fondo-cliente");
  fin = await import("@/lib/server/control-de-obra/financiero-cliente");
  ec = await import("@/lib/server/estado-cuenta-cliente");
});

const S2 = "semana-fc-2";
let ARTURO: string;

async function estimacionEmitida(proyectoId: string, semanaId: string, privado: number, operativo: number) {
  const e = await db.estimacionCliente.create({
    data: {
      empresaId: EMPRESA,
      proyectoId,
      semanaId,
      generadoPorId: admin.id,
      capas: {
        create: [
          { capa: "PRIVADO", estatus: "EMITIDA", numero: 1, total: privado, generadoPorId: admin.id, emitidoPorId: admin.id, emitidoEn: new Date("2026-03-04T18:00:00Z") },
          { capa: "OPERATIVO", estatus: "EMITIDA", numero: 1, total: operativo, generadoPorId: admin.id, emitidoPorId: admin.id, emitidoEn: new Date("2026-03-04T18:00:00Z") },
        ],
      },
    },
    include: { capas: true },
  });
  return e.capas.find((c) => c.capa === "PRIVADO")!.id;
}

const aplicadoA = async (capaId: string) =>
  Number((await db.movimientoFinancieroCliente.aggregate({ where: { estimacionClienteCapaId: capaId, estatus: "VIGENTE" }, _sum: { monto: true } }))._sum.monto ?? 0);

beforeEach(async () => {
  await baseLimpiaConDatos();
  await db.semana.create({ data: { id: S2, empresaId: EMPRESA, numero: 2, anio: 2027, fechaInicio: new Date(Date.UTC(2027, 0, 11)), fechaFin: new Date(Date.UTC(2027, 0, 17)) } });
  ARTURO = (await db.clienteObra.create({ data: { empresaId: EMPRESA, nombre: "Sr Arturo" } })).id;
  const miguel = await db.clienteObra.create({ data: { empresaId: EMPRESA, nombre: "Miguel Pérez" } });
  await db.proyecto.createMany({
    data: [
      { id: "villas", empresaId: EMPRESA, nombre: "Villas (ficticia)", clienteObraId: ARTURO },
      { id: "estanzuela", empresaId: EMPRESA, nombre: "Estanzuela (ficticia)", clienteObraId: ARTURO },
      { id: "mezquital", empresaId: EMPRESA, nombre: "Mezquital (ficticia)", clienteObraId: miguel.id },
    ],
  });
  await db.estimacionExterna.createMany({
    data: [
      { empresaId: EMPRESA, proyectoId: "villas", semanaId: SEMANA, capa: "PRIVADO", numero: 1, importe: 4000, iva: 0, importeNeto: 4000, origen: "prueba" },
      { empresaId: EMPRESA, proyectoId: "estanzuela", semanaId: SEMANA, capa: "PRIVADO", numero: 1, importe: 1000, iva: 0, importeNeto: 1000, origen: "prueba" },
    ],
  });
  // Fondo anterior a ARQENTO dado «a Villas»: hoy solo cubre las importadas de Villas.
  await fin.registrarAportacionFondo(admin, "villas", { monto: 10000, fecha: "2026-02-03", modalidadHistorica: "FONDO_TOTAL_HISTORICO" });
  await fin.registrarAportacionFondo(admin, "mezquital", { monto: 7777, fecha: "2026-02-03" });
});

describe("Fondo por cliente", () => {
  test("sin activarlo, cada obra tiene su fondo como siempre", async () => {
    await estimacionEmitida("estanzuela", SEMANA, 3000, 2500);
    const v = await fc.obtenerFondoCliente(admin, ARTURO);
    assert.equal(v.activo, false);
    assert.deepEqual(v.pendientes, []);
    const cc = await fin.obtenerControlContractual(admin, "estanzuela", "privado");
    assert.equal(cc.financiero!.fondo, null, "Estanzuela no tiene fondo propio");
    assert.equal(cc.financiero!.fondoCliente, null);
  });

  test("al activarlo paga con su fondo lo importado y lo emitido de todas sus obras, con la fecha de emisión", async () => {
    const capa = await estimacionEmitida("estanzuela", SEMANA, 3000, 2500);
    const r = await fc.configurarFondoCliente(admin, ARTURO, { activo: true, obraFondoId: "villas" });
    assert.deepEqual(r, { aplicado: 4000, estimaciones: 2 }); // importada de Estanzuela 1,000 + Privada 3,000
    assert.equal(await aplicadoA(capa), 3000);
    const mov = await db.movimientoFinancieroCliente.findFirstOrThrow({ where: { estimacionClienteCapaId: capa } });
    assert.equal(mov.proyectoId, "estanzuela");
    assert.equal(mov.fecha.toISOString(), "2026-03-04T18:00:00.000Z");
    const ext = await db.movimientoFinancieroCliente.findFirstOrThrow({ where: { estimacionExterna: { proyectoId: "estanzuela" } } });
    assert.equal([ext.proyectoId, Number(ext.monto)].join(), "estanzuela,1000");

    const v = await fc.obtenerFondoCliente(admin, ARTURO);
    assert.deepEqual([v.activo, v.obraFondo?.id, v.fondo?.disponible, v.pendientes.length], [true, "villas", 2000, 0]);
    const cc = await fin.obtenerControlContractual(admin, "estanzuela", "privado");
    assert.equal(cc.financiero!.fondoCliente, "Sr Arturo");
    assert.equal(cc.financiero!.fondo!.disponible, 2000);
    assert.equal(cc.financiero!.pendienteFinancieroReal, 0);
    // El estado de cuenta no cambia por aplicar: ya contaba todo lo emitido.
    const e = await ec.obtenerEstadoCuentaCliente(admin, ARTURO);
    assert.equal(e.totales.saldo, 2000);
    // Otro cliente no se toca.
    assert.equal((await fin.obtenerControlContractual(admin, "mezquital", "privado")).financiero!.fondo!.disponible, 7777);
  });

  test("si no alcanza paga lo que alcance; un abono desde su ficha paga el resto", async () => {
    await estimacionEmitida("estanzuela", SEMANA, 3000, 2500);
    await fc.configurarFondoCliente(admin, ARTURO, { activo: true, obraFondoId: "villas" });
    const capa = await estimacionEmitida("estanzuela", S2, 2500, 2000);
    assert.deepEqual(await fc.pagarPendientesFondoCliente(admin, ARTURO), { aplicado: 2000, estimaciones: 1 });
    let v = await fc.obtenerFondoCliente(admin, ARTURO);
    assert.deepEqual(v.pendientes.map((p) => [p.obra, p.saldo]), [["Estanzuela (ficticia)", 500]]);
    assert.equal(v.fondo!.disponible, 0);

    const r = await fc.registrarAbonoCliente(admin, ARTURO, { monto: 1000, fecha: "2026-12-04", referencia: "Transferencia" });
    assert.deepEqual([r.aplicado, r.estimaciones], [500, 1]);
    const abono = await db.movimientoFinancieroCliente.findUniqueOrThrow({ where: { id: r.movimientoId } });
    assert.deepEqual([abono.proyectoId, abono.tipo, abono.modalidadHistorica], ["villas", "APORTACION_FONDO", null]);
    assert.equal(await aplicadoA(capa), 2500);
    v = await fc.obtenerFondoCliente(admin, ARTURO);
    assert.deepEqual([v.pendientes.length, v.fondo!.disponible], [0, 500]);
    // Repetir no aplica dos veces.
    assert.deepEqual(await fc.pagarPendientesFondoCliente(admin, ARTURO), { aplicado: 0, estimaciones: 0 });
  });

  test("con fondo compartido, una aportación ya usada en otra obra no se puede cancelar", async () => {
    await estimacionEmitida("estanzuela", SEMANA, 3000, 2500);
    const abono = await fin.registrarAportacionFondo(admin, "villas", { monto: 1500, fecha: "2026-12-01" });
    await fc.configurarFondoCliente(admin, ARTURO, { activo: true, obraFondoId: "villas" });
    await estimacionEmitida("estanzuela", S2, 3400, 3000); // consume 2,000 + 1,400 del abono
    await fc.pagarPendientesFondoCliente(admin, ARTURO);
    await assert.rejects(fin.cancelarMovimientoFinancieroCliente(admin, abono.id, { motivo: "prueba" }), /aplicaciones/);
  });

  test("desactivarlo no borra lo ya pagado; permisos y validaciones", async () => {
    const capa = await estimacionEmitida("estanzuela", SEMANA, 3000, 2500);
    await fc.configurarFondoCliente(admin, ARTURO, { activo: true, obraFondoId: "villas" });
    await fc.configurarFondoCliente(admin, ARTURO, { activo: false });
    assert.equal(await aplicadoA(capa), 3000);
    assert.equal((await fc.obtenerFondoCliente(admin, ARTURO)).activo, false);
    await assert.rejects(fc.configurarFondoCliente(admin, ARTURO, { activo: true }), /obra donde se registran/);
    await assert.rejects(fc.configurarFondoCliente(admin, ARTURO, { activo: true, obraFondoId: "mezquital" }), /no es de este cliente/);
    await assert.rejects(fc.registrarAbonoCliente(admin, ARTURO, { monto: 1, fecha: "2026-12-01" }), /Activa primero/);
    await assert.rejects(fc.configurarFondoCliente(supervisor, ARTURO, { activo: true, obraFondoId: "villas" }));
    const auditoria = await db.registroAuditoria.count({ where: { entidad: "ClienteObra", entidadId: ARTURO, accion: "EDITAR" } });
    assert.equal(auditoria, 2);
  });

  test("al emitir, la estimación se paga sola con el fondo del cliente aunque no se marque la casilla", async () => {
    const { cerrarSemana } = await import("@/lib/server/control-de-obra/cierre-semana");
    const { emitirEstimacion } = await import("@/lib/server/control-de-obra/estimacion-cliente");
    const { guardarAvanceSemanal, cambiarEstatusAprobacionAvance } = await import("@/lib/server/control-de-obra/avance");
    const { asignarConcepto, crearContratoContratista } = await import("@/lib/server/control-de-obra/estructura-contractual");
    const S42 = "semana-fc-42";
    await db.proyecto.update({ where: { id: PROYECTO }, data: { clienteObraId: ARTURO, esquemaContractual: "ADMINISTRACION", porcentajeAdministracionDefault: 12, porcentajeAdministracionPrivadoDefault: 12 } });
    await db.semana.create({ data: { id: S42, empresaId: EMPRESA, numero: 42, anio: 2026, fechaInicio: new Date(Date.UTC(2026, 9, 12)), fechaFin: new Date(Date.UTC(2026, 9, 17)) } });
    const partida = await db.partida.create({ data: { proyectoId: PROYECTO, nombre: "Aditiva" } });
    const C = (await db.concepto.create({ data: { partidaId: partida.id, descripcion: "Velador", unidad: "SEMANA", cantidadContratada: 10, precioUnitarioContratista: 1000 } })).id;
    await fc.configurarFondoCliente(admin, ARTURO, { activo: true, obraFondoId: "villas" });
    await fc.registrarAbonoCliente(admin, ARTURO, { monto: 5000, fecha: "2026-10-01" }); // fondo normal: lo usa también General
    const k = await crearContratoContratista(admin, PROYECTO, { nombreNuevoContratista: "Velador", descripcion: "x" });
    await asignarConcepto(admin, k.id, { conceptoId: C });
    await guardarAvanceSemanal(admin, PROYECTO, { semanaId: S42, filas: [{ conceptoId: C, cantidadEjecutada: 1 }] });
    await cambiarEstatusAprobacionAvance(admin, C, S42, "APROBADO");
    await cerrarSemana(admin, PROYECTO, S42);
    const capa = await db.estimacionClienteCapa.findFirstOrThrow({ where: { capa: "OPERATIVO", estimacionCliente: { proyectoId: PROYECTO } } });
    await emitirEstimacion(admin, capa.id, false);
    const emitida = await db.estimacionClienteCapa.findUniqueOrThrow({ where: { id: capa.id } });
    assert.ok(Number(emitida.total) > 0);
    assert.equal((await aplicadoA(capa.id)).toFixed(2), Number(emitida.total).toFixed(2));
  });

  test("una obra sin cliente sigue igual (PROYECTO de la base)", async () => {
    const capa = await estimacionEmitida(PROYECTO, SEMANA, 1000, 900);
    await fin.registrarAportacionFondo(admin, PROYECTO, { monto: 600, fecha: "2026-12-01" });
    assert.deepEqual(await fin.aplicarFondoAEstimacion(admin, capa), { aplicado: 600 });
  });
});
