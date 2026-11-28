// Regresión: datos de la capa privada fuera de las páginas privadas
// (noviembre 2026, hallazgo de la validación de MEZQUITAL PA). Contra
// PostgreSQL REAL de pruebas y con los handlers reales de las rutas:
//   GET /api/control-de-obra/proyectos/[id]/estructura
//   GET /api/control-de-obra/proyectos/[id]   (y la respuesta de PATCH)
//   obtenerControlContractual / obtenerHistorialEstimacionesCliente
// Perfiles: Supervisor con acceso a la obra, Supervisor sin acceso,
// Administrador de otra empresa, Administrador con Vista privada apagada y
// Administrador autorizado (Vista privada + Empresa con Privado). Cifras ficticias.
import { cerrarSesionSimulada, iniciarSesionSimulada } from "./apoyo/sesion-simulada"; // primero: registra next/headers simulado
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/server/db";
import { usuarioDePrueba } from "../helpers/usuarios";
import { EMPRESA, PROYECTO, admin, adminAjeno, baseLimpiaConDatos, supervisor } from "./apoyo/base";

type Handler = (request: Request, ctx: { params: Promise<{ id: string }> }) => Promise<Response>;
let getProyecto: Handler;
let patchProyecto: Handler;
let getEstructura: Handler;
let getListado: () => Promise<Response>;
let postListado: (request: Request) => Promise<Response>;
let financiero: typeof import("@/lib/server/control-de-obra/financiero-cliente");
let SinPermisoError: typeof import("@/lib/server/control-de-obra/proyectos").SinPermisoError;
let ProyectoNoEncontradoError: typeof import("@/lib/server/control-de-obra/proyectos").ProyectoNoEncontradoError;

const SUPERVISOR_SIN_ACCESO = "usuario-supervisor-sin-acceso";
const ADMIN_SIN_VISTA = "usuario-admin-sin-vista";
const CONCEPTO = "concepto-permisos";
const CAMPOS_PRIVADOS_CONCEPTO = [
  "precioUnitarioContratistaPrivado", "cantidadContratadaPrivado", "descripcionPrivado", "unidadPrivado",
  "porcentajeUtilidad", "precioUnitarioIndirectos", "precioUnitarioHerramienta", "notas",
];
const CAMPOS_PRIVADOS_PROYECTO = ["porcentajeUtilidadDefault", "porcentajeAdministracionPrivadoDefault", "ultimoNumeroEstimacionPrivado"];

before(async () => {
  ({ GET: getProyecto, PATCH: patchProyecto } = (await import("@/app/api/control-de-obra/proyectos/[id]/route")) as unknown as { GET: Handler; PATCH: Handler });
  ({ GET: getEstructura } = (await import("@/app/api/control-de-obra/proyectos/[id]/estructura/route")) as unknown as { GET: Handler });
  ({ GET: getListado, POST: postListado } = (await import("@/app/api/control-de-obra/proyectos/route")) as unknown as { GET: () => Promise<Response>; POST: (r: Request) => Promise<Response> });
  financiero = await import("@/lib/server/control-de-obra/financiero-cliente");
  ({ SinPermisoError, ProyectoNoEncontradoError } = await import("@/lib/server/control-de-obra/proyectos"));
});
after(() => db.$disconnect());

beforeEach(async () => {
  cerrarSesionSimulada();
  await baseLimpiaConDatos();
  await db.empresa.update({ where: { id: EMPRESA }, data: { privadoHabilitado: true } });
  await db.usuario.createMany({
    data: [
      { id: SUPERVISOR_SIN_ACCESO, nombre: "Supervisor sin acceso", email: "sup2@prueba.invalid", passwordHash: "sin-acceso", rol: "SUPERVISOR", empresaId: EMPRESA },
      { id: ADMIN_SIN_VISTA, nombre: "Admin sin vista", email: "admin2@prueba.invalid", passwordHash: "sin-acceso", rol: "ADMINISTRADOR", empresaId: EMPRESA, vistaPrivadaActiva: false },
    ],
  });
  await db.proyecto.update({
    where: { id: PROYECTO },
    data: {
      esquemaContractual: "ADMINISTRACION", porcentajeAdministracionDefault: 12, porcentajeAdministracionPrivadoDefault: 15, porcentajeUtilidadDefault: 20,
      ultimoNumeroEstimacionOperativo: 5, ultimoNumeroEstimacionPrivado: 7, cliente: "Cliente ficticio", numeroContrato: "01-OC-PRUEBA",
    },
  });
  const partida = await db.partida.create({ data: { proyectoId: PROYECTO, nombre: "Albañilería" } });
  await db.concepto.create({
    data: {
      id: CONCEPTO, partidaId: partida.id, descripcion: "Muro de block", unidad: "m2", cantidadContratada: 10,
      precioUnitarioContratista: 300, porcentajeAdministracion: 12, notas: "Nota interna",
      precioUnitarioContratistaPrivado: 400, cantidadContratadaPrivado: 12, descripcionPrivado: "Muro de block (texto privado)", unidadPrivado: "m²",
      porcentajeUtilidad: 20, precioUnitarioIndirectos: 9, precioUnitarioHerramienta: 3,
    },
  });
});

async function llamar(handler: Handler, usuarioId: string | null, init?: RequestInit) {
  cerrarSesionSimulada();
  if (usuarioId) await iniciarSesionSimulada(usuarioId);
  const res = await handler(new Request(`http://prueba.invalid/api/control-de-obra/proyectos/${PROYECTO}`, init), { params: Promise.resolve({ id: PROYECTO }) });
  return { status: res.status, cuerpo: (await res.json()) as Record<string, unknown> };
}
const conceptoDe = (cuerpo: Record<string, unknown>) =>
  (cuerpo.partidas as { conceptos: Record<string, unknown>[] }[]).flatMap((p) => p.conceptos).find((c) => c.id === CONCEPTO)!;
const sinCampos = (obj: Record<string, unknown>, campos: string[]) => campos.filter((c) => c in obj);

describe("GET /api/control-de-obra/proyectos/[id]/estructura", () => {
  for (const [perfil, usuarioId] of [["Supervisor con acceso a la obra", supervisor.id], ["Administrador con Vista privada apagada", ADMIN_SIN_VISTA]] as const) {
    test(`${perfil}: estructura operativa, sin campos privados`, async () => {
      const { status, cuerpo } = await llamar(getEstructura, usuarioId);
      assert.equal(status, 200);
      const c = conceptoDe(cuerpo);
      assert.deepEqual(sinCampos(c, CAMPOS_PRIVADOS_CONCEPTO), []);
      assert.equal(c.descripcion, "Muro de block");
      assert.equal(c.unidad, "m2");
      assert.equal(Number(c.cantidadContratada), 10);
      assert.equal(Number(c.precioUnitarioContratista), 300);
      assert.equal(Number(c.porcentajeAdministracion), 12);
      assert.ok(Array.isArray(cuerpo.contratos));
      assert.doesNotMatch(JSON.stringify(cuerpo), /texto privado|"400"|Nota interna/);
    });
  }

  test("Administrador autorizado: estructura completa con los campos privados", async () => {
    const { status, cuerpo } = await llamar(getEstructura, admin.id);
    assert.equal(status, 200);
    const c = conceptoDe(cuerpo);
    assert.equal(Number(c.precioUnitarioContratistaPrivado), 400);
    assert.equal(Number(c.cantidadContratadaPrivado), 12);
    assert.equal(c.descripcionPrivado, "Muro de block (texto privado)");
    assert.equal(Number(c.porcentajeUtilidad), 20);
    assert.equal(Number(c.precioUnitarioContratista), 300);
  });

  test("sin acceso al proyecto: 404 sin datos (Supervisor sin acceso y Administrador de otra empresa)", async () => {
    for (const usuarioId of [SUPERVISOR_SIN_ACCESO, adminAjeno.id]) {
      const { status, cuerpo } = await llamar(getEstructura, usuarioId);
      assert.equal(status, 404, usuarioId);
      assert.equal(cuerpo.partidas, undefined);
    }
  });

  test("sin sesión: 401", async () => {
    assert.equal((await llamar(getEstructura, null)).status, 401);
  });
});

describe("GET /api/control-de-obra/proyectos/[id]", () => {
  for (const [perfil, usuarioId] of [["Supervisor con acceso a la obra", supervisor.id], ["Administrador con Vista privada apagada", ADMIN_SIN_VISTA]] as const) {
    test(`${perfil}: campos operativos, sin campos privados`, async () => {
      const { status, cuerpo } = await llamar(getProyecto, usuarioId);
      assert.equal(status, 200);
      const p = cuerpo.proyecto as Record<string, unknown>;
      assert.deepEqual(sinCampos(p, CAMPOS_PRIVADOS_PROYECTO), []);
      assert.equal(p.id, PROYECTO);
      assert.equal(p.nombre, "Obra Prueba");
      assert.equal(p.cliente, "Cliente ficticio");
      assert.equal(p.numeroContrato, "01-OC-PRUEBA");
      assert.equal(p.esquemaContractual, "ADMINISTRACION");
      assert.equal(Number(p.porcentajeAdministracionDefault), 12);
      assert.equal(p.ultimoNumeroEstimacionOperativo, 5);
      assert.equal(p.estatus, "ACTIVO");
    });
  }

  test("Administrador autorizado: incluye los campos privados", async () => {
    const { status, cuerpo } = await llamar(getProyecto, admin.id);
    assert.equal(status, 200);
    const p = cuerpo.proyecto as Record<string, unknown>;
    assert.equal(Number(p.porcentajeAdministracionPrivadoDefault), 15);
    assert.equal(Number(p.porcentajeUtilidadDefault), 20);
    assert.equal(p.ultimoNumeroEstimacionPrivado, 7);
    assert.equal(Number(p.porcentajeAdministracionDefault), 12);
  });

  test("sin acceso al proyecto: 404 (Supervisor sin acceso y Administrador de otra empresa); sin sesión: 401", async () => {
    for (const usuarioId of [SUPERVISOR_SIN_ACCESO, adminAjeno.id]) {
      const { status, cuerpo } = await llamar(getProyecto, usuarioId);
      assert.equal(status, 404, usuarioId);
      assert.equal(cuerpo.proyecto, undefined);
    }
    assert.equal((await llamar(getProyecto, null)).status, 401);
  });

  test("PATCH: la respuesta usa la misma proyección (Vista privada apagada no recibe campos privados)", async () => {
    const cuerpoPatch = { method: "PATCH", body: JSON.stringify({ nombre: "Obra Prueba editada", esquemaContractual: "ADMINISTRACION", porcentajeAdministracionDefault: 12 }), headers: { "content-type": "application/json" } };
    const sinVista = await llamar(patchProyecto, ADMIN_SIN_VISTA, cuerpoPatch);
    assert.equal(sinVista.status, 200);
    const p = sinVista.cuerpo.proyecto as Record<string, unknown>;
    assert.equal(p.nombre, "Obra Prueba editada");
    assert.deepEqual(sinCampos(p, CAMPOS_PRIVADOS_PROYECTO), []);
    const autorizado = await llamar(patchProyecto, admin.id, cuerpoPatch);
    assert.equal(Number((autorizado.cuerpo.proyecto as Record<string, unknown>).porcentajeAdministracionPrivadoDefault), 15);
  });
});

describe("GET y POST /api/control-de-obra/proyectos (listado)", () => {
  async function listado(usuarioId: string | null) {
    cerrarSesionSimulada();
    if (usuarioId) await iniciarSesionSimulada(usuarioId);
    const res = await getListado();
    const cuerpo = (await res.json()) as { proyectos?: Record<string, unknown>[] };
    return { status: res.status, proyectos: cuerpo.proyectos ?? [] };
  }

  for (const [perfil, usuarioId] of [["Supervisor con acceso a la obra", supervisor.id], ["Administrador con Vista privada apagada", ADMIN_SIN_VISTA]] as const) {
    test(`${perfil}: ve la obra sin campos privados`, async () => {
      const { status, proyectos } = await listado(usuarioId);
      assert.equal(status, 200);
      const p = proyectos.find((x) => x.id === PROYECTO);
      assert.ok(p, "la obra debe aparecer");
      for (const x of proyectos) assert.deepEqual(sinCampos(x, CAMPOS_PRIVADOS_PROYECTO), [], String(x.id));
      assert.equal(p.nombre, "Obra Prueba");
      assert.equal(p.esquemaContractual, "ADMINISTRACION");
      assert.equal(Number(p.porcentajeAdministracionDefault), 12);
      assert.equal(p.ultimoNumeroEstimacionOperativo, 5);
    });
  }

  test("Administrador autorizado: la obra con los campos privados", async () => {
    const { status, proyectos } = await listado(admin.id);
    assert.equal(status, 200);
    const p = proyectos.find((x) => x.id === PROYECTO)!;
    assert.equal(Number(p.porcentajeAdministracionPrivadoDefault), 15);
    assert.equal(Number(p.porcentajeUtilidadDefault), 20);
    assert.equal(p.ultimoNumeroEstimacionPrivado, 7);
  });

  test("sin acceso: el Supervisor sin acceso y el Administrador de otra empresa no ven la obra; sin sesión: 401", async () => {
    for (const usuarioId of [SUPERVISOR_SIN_ACCESO, adminAjeno.id]) {
      const { status, proyectos } = await listado(usuarioId);
      assert.equal(status, 200, usuarioId);
      assert.equal(proyectos.some((x) => x.id === PROYECTO), false, usuarioId);
    }
    assert.equal((await listado(null)).status, 401);
  });

  test("POST: la respuesta usa la misma proyección", async () => {
    const crear = async (usuarioId: string, nombre: string) => {
      cerrarSesionSimulada();
      await iniciarSesionSimulada(usuarioId);
      const res = await postListado(new Request("http://prueba.invalid/api/control-de-obra/proyectos", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ nombre, tipo: "FORMAL", esquemaContractual: "ADMINISTRACION", porcentajeAdministracionDefault: 10, porcentajeAdministracionPrivadoDefault: 13 }),
      }));
      return { status: res.status, proyecto: ((await res.json()) as { proyecto: Record<string, unknown> }).proyecto };
    };
    const sinVista = await crear(ADMIN_SIN_VISTA, "Obra nueva sin vista");
    assert.equal(sinVista.status, 201);
    assert.equal(sinVista.proyecto.nombre, "Obra nueva sin vista");
    assert.deepEqual(sinCampos(sinVista.proyecto, CAMPOS_PRIVADOS_PROYECTO), []);
    const autorizado = await crear(admin.id, "Obra nueva autorizada");
    assert.equal(autorizado.status, 201);
    assert.equal(Number(autorizado.proyecto.porcentajeAdministracionPrivadoDefault), 13);
  });
});

describe("Servicios de la capa privada", () => {
  const supervisorSesion = usuarioDePrueba({ rol: "SUPERVISOR", empresaId: EMPRESA });
  const adminSinVista = { ...usuarioDePrueba({ rol: "ADMINISTRADOR", empresaId: EMPRESA, vistaPrivadaActiva: false }), id: ADMIN_SIN_VISTA };
  const supervisorSinAcceso = { ...usuarioDePrueba({ rol: "SUPERVISOR", empresaId: EMPRESA }), id: SUPERVISOR_SIN_ACCESO };

  for (const nombre of ["obtenerControlContractual", "obtenerHistorialEstimacionesCliente"] as const) {
    test(`${nombre}: capa privada exige el permiso en el servicio`, async () => {
      const f = financiero[nombre] as (u: typeof admin, p: string, capa: "operativo" | "privado") => Promise<unknown>;
      for (const u of [supervisorSesion, adminSinVista]) await assert.rejects(f(u, PROYECTO, "privado"), SinPermisoError);
      // Supervisor sin acceso: la capa privada se rechaza por permiso; la operativa, por acceso a la obra.
      await assert.rejects(f(supervisorSinAcceso, PROYECTO, "privado"), SinPermisoError);
      await assert.rejects(f(supervisorSinAcceso, PROYECTO, "operativo"), ProyectoNoEncontradoError);
      // Administrador de otra empresa (con permiso privado en la suya): el proyecto no existe para él.
      for (const capa of ["privado", "operativo"] as const) await assert.rejects(f(adminAjeno, PROYECTO, capa), ProyectoNoEncontradoError);
      await f(admin, PROYECTO, "privado"); // autorizado
    });
  }

  test("capa operativa sin cambios: Supervisor con acceso y Administrador sin Vista privada", async () => {
    const sup = await financiero.obtenerControlContractual(supervisorSesion, PROYECTO, "operativo");
    assert.equal(sup.financiero, null); // el Supervisor nunca ve el bloque financiero
    assert.ok(Math.abs(sup.avanceContractual.montoContrato - 10 * 300 * 1.12) < 0.01, String(sup.avanceContractual.montoContrato));
    const adm = await financiero.obtenerControlContractual(adminSinVista, PROYECTO, "operativo");
    assert.notEqual(adm.financiero, null);
    assert.deepEqual(await financiero.obtenerHistorialEstimacionesCliente(supervisorSesion, PROYECTO, "operativo"), []);
  });

  test("capa privada autorizada: monto con P.U. y cantidad privados", async () => {
    const priv = await financiero.obtenerControlContractual(admin, PROYECTO, "privado");
    // 12 (cantidad privada) × 400 (P.U. privado) con el 12 % que el concepto fija como override.
    assert.ok(Math.abs(priv.avanceContractual.montoContrato - 12 * 400 * 1.12) < 0.01, String(priv.avanceContractual.montoContrato));
    assert.notEqual(priv.financiero, null);
  });
});
