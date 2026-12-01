// Piloto de actualización automática de Avance de obra (diciembre 2026): la
// ruta GET de versión, con sesiones reales, contra PostgreSQL real. Datos
// ficticios.
import { cerrarSesionSimulada, iniciarSesionSimulada } from "./apoyo/sesion-simulada"; // primero: registra next/headers simulado
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/server/db";
import { EMPRESA_AJENA, PROYECTO, PROYECTO_AJENO, SEMANA, SEMANA_AJENA, admin, adminAjeno, baseLimpiaConDatos, supervisor } from "./apoyo/base";

type Handler = (request: Request, ctx: { params: Promise<{ id: string }> }) => Promise<Response>;
let GET: Handler;
let av: typeof import("@/lib/server/control-de-obra/avance");
let ec: typeof import("@/lib/server/control-de-obra/estructura-contractual");
let cs: typeof import("@/lib/server/control-de-obra/cierre-semana");

const X = "concepto-vx";

after(() => db.$disconnect());
before(async () => {
  ({ GET } = (await import("@/app/api/control-de-obra/proyectos/[id]/avance/version/route")) as unknown as { GET: Handler });
  av = await import("@/lib/server/control-de-obra/avance");
  ec = await import("@/lib/server/control-de-obra/estructura-contractual");
  cs = await import("@/lib/server/control-de-obra/cierre-semana");
});
beforeEach(async () => {
  await baseLimpiaConDatos();
  const partida = await db.partida.create({ data: { proyectoId: PROYECTO, nombre: "Albañilería" } });
  await db.concepto.create({ data: { id: X, partidaId: partida.id, descripcion: "Muro", unidad: "M2", cantidadContratada: 100, precioUnitarioContratista: 100 } });
  const k = await ec.crearContratoContratista(admin, PROYECTO, { nombreNuevoContratista: "Contratista ficticio", descripcion: "x" });
  await ec.asignarConcepto(admin, k.id, { conceptoId: X });
});

async function pedir(usuarioId: string | null, proyectoId = PROYECTO, semanaId = SEMANA) {
  if (usuarioId) await iniciarSesionSimulada(usuarioId);
  else cerrarSesionSimulada();
  const r = await GET(new Request(`http://localhost/api/control-de-obra/proyectos/${proyectoId}/avance/version?semanaId=${semanaId}`), {
    params: Promise.resolve({ id: proyectoId }),
  });
  return { status: r.status, cuerpo: (await r.json()) as { version?: string; error?: string }, cache: r.headers.get("cache-control") };
}
const version = async (quien = admin.id) => (await pedir(quien)).cuerpo.version!;

describe("Versión de Avance de obra", () => {
  test("sin cambios no se mueve; cambia con capturar, aprobar, cerrar, reabrir y con la estructura", async () => {
    const r = await pedir(admin.id);
    assert.equal(r.status, 200);
    assert.equal(r.cache, "no-store");
    assert.deepEqual(Object.keys(r.cuerpo), ["version"], "solo la huella, sin importes");
    const v0 = r.cuerpo.version!;
    assert.equal(await version(), v0, "repetir no cambia nada");
    assert.equal(await version(supervisor.id), v0, "misma huella para el Supervisor de la obra");

    await av.guardarAvanceSemanal(admin, PROYECTO, { semanaId: SEMANA, filas: [{ conceptoId: X, cantidadEjecutada: 5, version: "" }] });
    const v1 = await version();
    assert.notEqual(v1, v0, "captura");

    await av.cambiarEstatusAprobacionAvance(admin, X, SEMANA, "APROBADO");
    const v2 = await version();
    assert.notEqual(v2, v1, "aprobación");

    await cs.cerrarSemana(admin, PROYECTO, SEMANA);
    const v3 = await version();
    assert.notEqual(v3, v2, "cierre de semana");

    await cs.reabrirSemana(admin, PROYECTO, SEMANA, "Corrección de prueba");
    const v4 = await version();
    assert.notEqual(v4, v3, "reapertura");

    const partida = await db.partida.findFirstOrThrow({ where: { proyectoId: PROYECTO, nombre: "Albañilería" } });
    await db.concepto.create({ data: { partidaId: partida.id, descripcion: "Firme", unidad: "M2", cantidadContratada: 10 } });
    assert.notEqual(await version(), v4, "concepto nuevo");
  });

  test("aprobar avance de una semana ANTERIOR mueve la versión de la semana abierta (cambia su Anterior/Acumulado)", async () => {
    const anterior = await db.semana.create({ data: { empresaId: (await db.semana.findUniqueOrThrow({ where: { id: SEMANA } })).empresaId, numero: 40, anio: 2026, fechaInicio: new Date(Date.UTC(2026, 8, 28)), fechaFin: new Date(Date.UTC(2026, 9, 3)) } });
    await av.guardarAvanceSemanal(admin, PROYECTO, { semanaId: anterior.id, filas: [{ conceptoId: X, cantidadEjecutada: 4, version: "" }] });
    const v0 = await version();
    const [antes] = await av.obtenerAvanceSemanal(admin, PROYECTO, { id: SEMANA, fechaInicio: new Date(Date.UTC(2026, 9, 5)) });
    await av.cambiarEstatusAprobacionAvance(admin, X, anterior.id, "APROBADO");
    const [despues] = await av.obtenerAvanceSemanal(admin, PROYECTO, { id: SEMANA, fechaInicio: new Date(Date.UTC(2026, 9, 5)) });
    assert.deepEqual([antes.conceptos[0].anterior, despues.conceptos[0].anterior], [0, 4], "la semana abierta sí cambia");
    assert.notEqual(await version(), v0, "y su versión también, para que la pantalla se actualice");
  });

  test("un cambio en otra obra no mueve la versión de esta", async () => {
    const v0 = await version();
    const otra = await db.proyecto.create({ data: { empresaId: (await db.proyecto.findUniqueOrThrow({ where: { id: PROYECTO } })).empresaId, nombre: "Otra obra" } });
    const p = await db.partida.create({ data: { proyectoId: otra.id, nombre: "P" } });
    const c = await db.concepto.create({ data: { partidaId: p.id, descripcion: "C", unidad: "M2", cantidadContratada: 10 } });
    await av.guardarAvanceSemanal(admin, otra.id, { semanaId: SEMANA, filas: [{ conceptoId: c.id, cantidadEjecutada: 1, version: "" }] });
    assert.equal(await version(), v0);
  });

  test("permisos: sin sesión, Supervisor sin la obra, otra empresa y semana ajena", async () => {
    assert.equal((await pedir(null)).status, 401);
    await db.accesoObra.deleteMany({ where: { usuarioId: supervisor.id } });
    assert.equal((await pedir(supervisor.id)).status, 404);
    assert.equal((await pedir(adminAjeno.id)).status, 404);
    assert.equal((await pedir(admin.id, PROYECTO_AJENO, SEMANA_AJENA)).status, 404);
    assert.equal((await pedir(admin.id, PROYECTO, SEMANA_AJENA)).status, 404, "semana de otra empresa");
    assert.ok(EMPRESA_AJENA);
  });
});
