// Piloto de actualización automática en Gastos de la obra (diciembre 2026),
// contra PostgreSQL REAL, con sesiones reales: ruta de versión (cambios,
// corte, permisos), gastos recurrentes (atajo + dos cargas simultáneas) y
// edición simultánea de un gasto pendiente (acción real del formulario).
// Datos ficticios. Semana 41 de 2026 = 5 a 10 de octubre.
import "./apoyo/sesion-simulada"; // primero: registra next/headers simulado
import { registerHooks } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/server/db";
import { cerrarSesionSimulada, iniciarSesionSimulada } from "./apoyo/sesion-simulada";
import { BENEFICIARIO, EMPRESA, PROYECTO, PROYECTO_AJENO, SEMANA, SEMANA_AJENA, admin, adminAjeno, baseLimpiaConDatos, supervisor } from "./apoyo/base";

// revalidatePath solo funciona dentro de una petición de Next: aquí no hace nada.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "next/cache") return { url: new URL("./apoyo/next-cache-simulado.mjs", import.meta.url).href, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

type Handler = (request: Request, ctx: { params: Promise<{ id: string }> }) => Promise<Response>;
let GET: Handler;
let g: typeof import("@/lib/server/control-de-obra/gastos");
let rec: typeof import("@/lib/server/control-de-obra/gastos-recurrentes");
let corte: typeof import("@/lib/server/configuracion/corte-gastos");
let editarGastoAction: typeof import("@/app/(proyecto)/control-de-obra/[id]/actions").editarGastoAction;

after(() => db.$disconnect());
before(async () => {
  ({ GET } = (await import("@/app/api/control-de-obra/proyectos/[id]/gastos/version/route")) as unknown as { GET: Handler });
  g = await import("@/lib/server/control-de-obra/gastos");
  rec = await import("@/lib/server/control-de-obra/gastos-recurrentes");
  corte = await import("@/lib/server/configuracion/corte-gastos");
  ({ editarGastoAction } = await import("@/app/(proyecto)/control-de-obra/[id]/actions"));
});
beforeEach(async () => {
  await baseLimpiaConDatos();
  // El Supervisor registra lo que él pagó: necesita su beneficiario vinculado.
  await db.beneficiario.update({ where: { id: BENEFICIARIO }, data: { usuarioId: supervisor.id } });
});

// Instante en Monterrey (UTC−6) → Date.
const mty = (dia: number, hora: number, minuto = 0) => new Date(Date.UTC(2026, 9, dia, hora + 6, minuto));
const datosGasto = (extra: Record<string, unknown> = {}) => ({
  fecha: "2026-10-07", descripcion: "Cemento", categoria: "MATERIAL", monto: 100, metodoPago: "EFECTIVO", quienPagoModo: "EMPRESA", ...extra,
});
// Antes del corte (si lo hubiera): martes 6 de octubre, 9:00.
const nuevoGasto = (extra: Record<string, unknown> = {}, quien = admin) =>
  g.crearGasto(quien, PROYECTO, SEMANA, datosGasto(extra), { ahora: mty(6, 9) });

async function version(usuarioId: string | null, proyectoId = PROYECTO, semanaId = SEMANA) {
  if (usuarioId) await iniciarSesionSimulada(usuarioId);
  else cerrarSesionSimulada();
  const r = await GET(new Request(`http://localhost/api/control-de-obra/proyectos/${proyectoId}/gastos/version?semanaId=${semanaId}`), {
    params: Promise.resolve({ id: proyectoId }),
  });
  const cuerpo = (await r.json()) as { version?: string };
  return { status: r.status, cuerpo, v: cuerpo.version, cache: r.headers.get("cache-control") };
}

describe("Versión del listado de Gastos", () => {
  test("no se mueve sin cambios; cambia con registrar, editar, aprobar, rechazar y cancelar", async () => {
    const r = await version(admin.id);
    assert.deepEqual([r.status, r.cache, Object.keys(r.cuerpo)], [200, "no-store", ["version"]], "solo la huella, sin importes");
    const v0 = r.v;
    assert.equal((await version(admin.id)).v, v0);

    const a = await nuevoGasto();
    const v1 = (await version(admin.id)).v;
    assert.notEqual(v1, v0, "registro");

    await g.editarGasto(admin, a.id, datosGasto({ descripcion: "Cemento gris" }));
    const v2 = (await version(admin.id)).v;
    assert.notEqual(v2, v1, "edición");

    await g.aprobarGasto(admin, a.id);
    const v3 = (await version(admin.id)).v;
    assert.notEqual(v3, v2, "aprobación (y su reposición)");

    const b = await nuevoGasto({ descripcion: "Arena" });
    const v4 = (await version(admin.id)).v;
    await g.rechazarGasto(admin, b.id, "No corresponde");
    assert.notEqual((await version(admin.id)).v, v4, "rechazo");

    const v5 = (await version(admin.id)).v;
    await g.cancelarGastoAprobado(admin, a.id, "Duplicado");
    assert.notEqual((await version(admin.id)).v, v5, "cancelación");
  });

  test("corte: un gasto que pasa a la semana siguiente no mueve la semana vista, sí la siguiente", async () => {
    await corte.guardarCorteGastos(admin, { configurado: true, dia: 4, hora: "16:00" });
    const v41 = (await version(admin.id)).v;
    const creado = await g.crearGasto(admin, PROYECTO, SEMANA, datosGasto(), { ahora: mty(8, 17) }); // jueves 17:00: después del corte
    const s42 = await db.semana.findUniqueOrThrow({ where: { id: creado.semanaId } });
    assert.equal(s42.numero, 42);
    assert.equal((await version(admin.id)).v, v41, "la semana 41 no cambia");
    const v42 = (await version(admin.id, PROYECTO, s42.id)).v;
    await g.editarGasto(admin, creado.id, datosGasto({ descripcion: "Cemento (semana 42)" }));
    assert.notEqual((await version(admin.id, PROYECTO, s42.id)).v, v42, "la semana 42 sí");
  });

  test("lo que el usuario no ve no mueve su versión: gasto «solo Privado» y categoría sensible", async () => {
    const vSup = (await version(supervisor.id)).v;
    const vAdm = (await version(admin.id)).v;
    await nuevoGasto({ descripcion: "Gasto solo Privado", tratamientoCliente: "COBRABLE_SOLO_PRIVADO" });
    await db.gastoObra.create({
      data: {
        empresaId: EMPRESA, proyectoId: PROYECTO, semanaId: SEMANA, fecha: new Date(Date.UTC(2026, 9, 6)), descripcion: "Nómina (sensible)",
        categoria: "NOMINA", monto: 5000, metodoPago: "TRANSFERENCIA", capturadoPorId: admin.id, estatus: "PENDIENTE_REVISION",
      },
    });
    assert.equal((await version(supervisor.id)).v, vSup, "el Supervisor no ve ninguno de los dos");
    assert.notEqual((await version(admin.id)).v, vAdm, "Administración sí");
    await nuevoGasto({ descripcion: "Gasto visible", quienPagoModo: "YO" }, supervisor);
    assert.notEqual((await version(supervisor.id)).v, vSup, "uno que sí ve, sí la mueve");
  });

  test("permisos: sin sesión, Supervisor sin la obra, otra empresa y semana ajena", async () => {
    assert.equal((await version(null)).status, 401);
    assert.equal((await version(adminAjeno.id)).status, 404);
    assert.equal((await version(admin.id, PROYECTO_AJENO, SEMANA_AJENA)).status, 404);
    assert.equal((await version(admin.id, PROYECTO, SEMANA_AJENA)).status, 404, "semana de otra empresa");
    await db.accesoObra.deleteMany({ where: { usuarioId: supervisor.id } });
    assert.equal((await version(supervisor.id)).status, 404);
  });
});

describe("Gastos recurrentes: atajo sin transacciones", () => {
  async function plantillas() {
    const base = { empresaId: EMPRESA, proyectoId: PROYECTO, categoria: "MATERIAL", creadoPorId: admin.id, fechaInicio: new Date(Date.UTC(2026, 8, 7)) };
    await db.gastoRecurrente.createMany({
      data: [
        { ...base, id: "rec-semanal", descripcion: "Renta de andamio", frecuencia: "SEMANAL", montoFijo: 500 },
        { ...base, id: "rec-quincenal", descripcion: "Limpieza", frecuencia: "QUINCENAL", montoFijo: 300 },
        { ...base, id: "rec-mensual", descripcion: "Vigilancia", frecuencia: "MENSUAL" },
      ],
    });
  }
  const ocurrencias = (recurrenteId: string) => db.gastoObra.count({ where: { recurrenteId } });

  test("dos cargas simultáneas generan una sola ocurrencia por plantilla; las siguientes no abren transacciones", async () => {
    await plantillas();
    const [r1, r2] = await Promise.all([
      rec.asegurarGastosRecurrentesGenerados(EMPRESA, SEMANA),
      rec.asegurarGastosRecurrentesGenerados(EMPRESA, SEMANA),
    ]);
    assert.equal(await ocurrencias("rec-semanal"), 1);
    assert.equal(await ocurrencias("rec-mensual"), 1);
    // Quincenal: inicia el 7-sep; la semana 41 (5-oct) es 4 semanas después → toca.
    assert.equal(await ocurrencias("rec-quincenal"), 1);
    assert.equal(r1.generados + r2.generados, 3, "entre las dos cargas, exactamente 3");

    const r3 = await rec.asegurarGastosRecurrentesGenerados(EMPRESA, SEMANA);
    assert.deepEqual(r3, { plantillas: 3, revisadasConBloqueo: 0, generados: 0 }, "ya existen: ninguna transacción");

    // Semana 42 del mismo mes: la semanal sí falta (con bloqueo); la mensual ya
    // existe este mes y la quincenal no toca.
    const s42 = await db.semana.create({ data: { empresaId: EMPRESA, numero: 42, anio: 2026, fechaInicio: new Date(Date.UTC(2026, 9, 12)), fechaFin: new Date(Date.UTC(2026, 9, 17)) } });
    const r4 = await rec.asegurarGastosRecurrentesGenerados(EMPRESA, s42.id);
    assert.deepEqual(r4, { plantillas: 3, revisadasConBloqueo: 1, generados: 1 });
    assert.deepEqual([await ocurrencias("rec-semanal"), await ocurrencias("rec-mensual"), await ocurrencias("rec-quincenal")], [2, 1, 1]);
    assert.deepEqual(await rec.asegurarGastosRecurrentesGenerados(EMPRESA, s42.id), { plantillas: 3, revisadasConBloqueo: 0, generados: 0 });
  });

  test("mensual con dos cargas simultáneas en semanas DISTINTAS del mismo mes: una sola ocurrencia", async () => {
    await plantillas();
    await db.gastoRecurrente.updateMany({ where: { id: { not: "rec-mensual" } }, data: { activo: false } });
    const s42 = await db.semana.create({ data: { empresaId: EMPRESA, numero: 42, anio: 2026, fechaInicio: new Date(Date.UTC(2026, 9, 12)), fechaFin: new Date(Date.UTC(2026, 9, 17)) } });
    await Promise.all([rec.asegurarGastosRecurrentesGenerados(EMPRESA, SEMANA), rec.asegurarGastosRecurrentesGenerados(EMPRESA, s42.id)]);
    assert.equal(await ocurrencias("rec-mensual"), 1);
  });
});

describe("Edición simultánea de un gasto pendiente (dos sesiones, acción real)", () => {
  // FormData como lo arma el formulario al editar.
  function formulario(descripcion: string, monto: number, version: string) {
    const fd = new FormData();
    fd.set("fecha", "2026-10-07");
    fd.set("categoria", "MATERIAL");
    fd.set("monto", String(monto));
    fd.set("metodoPago", "EFECTIVO");
    fd.set("quienPagoModo", "EMPRESA");
    fd.set("tratamientoCliente", "NO_COBRABLE");
    fd.set("detalle", JSON.stringify([{ descripcion, unidad: "PZA", cantidad: "1", precioUnitario: String(monto) }]));
    fd.set("version", version);
    return fd;
  }
  async function editarComo(quien: { id: string }, gastoId: string, descripcion: string, monto: number, version: string) {
    await iniciarSesionSimulada(quien.id);
    return editarGastoAction(PROYECTO, gastoId, undefined, formulario(descripcion, monto, version));
  }
  const leer = (id: string) => db.gastoObra.findUniqueOrThrow({ where: { id } });
  const vistaDe = async (quien: typeof admin, id: string) => (await g.obtenerGastos(quien, PROYECTO, SEMANA)).find((x) => x.id === id)!.version;

  test("si otra sesión lo editó antes: aviso, nada guardado; ya revisado, sí se guarda", async () => {
    const gasto = await nuevoGasto({ quienPagoModo: "YO" }, supervisor);
    const vSup = await vistaDe(supervisor, gasto.id);
    const vAdm = await vistaDe(admin, gasto.id);
    const r1 = await editarComo(admin, gasto.id, "Cemento (Admin)", 120, vAdm);
    assert.equal(r1?.error, undefined);
    const r2 = await editarComo(supervisor, gasto.id, "Cemento (Supervisor)", 150, vSup);
    assert.equal(r2?.conflicto?.tipo, "EDITADO");
    assert.deepEqual([r2?.conflicto?.quien, r2?.conflicto?.descripcion, r2?.conflicto?.monto, r2?.conflicto?.editable], ["Admin Prueba", "Cemento (Admin)", 120, true]);
    assert.deepEqual([(await leer(gasto.id)).descripcion, Number((await leer(gasto.id)).monto)], ["Cemento (Admin)", 120], "no se guardó nada del segundo");
    const r3 = await editarComo(supervisor, gasto.id, "Cemento (Supervisor)", 150, r2!.conflicto!.version);
    assert.equal(r3?.error, undefined);
    assert.equal((await leer(gasto.id)).descripcion, "Cemento (Supervisor)");
  });

  test("si lo aprobaron o rechazaron antes: aviso con quién y motivo; ya no se puede editar", async () => {
    const a = await nuevoGasto({ quienPagoModo: "YO" }, supervisor);
    const va = await vistaDe(supervisor, a.id);
    await g.aprobarGasto(admin, a.id);
    const ra = await editarComo(supervisor, a.id, "Cambio tardío", 999, va);
    assert.deepEqual([ra?.conflicto?.tipo, ra?.conflicto?.quien, ra?.conflicto?.editable], ["APROBADO", "Admin Prueba", false]);
    assert.equal(Number((await leer(a.id)).monto), 100);

    const b = await nuevoGasto({ descripcion: "Arena", quienPagoModo: "YO" }, supervisor);
    const vb = await vistaDe(supervisor, b.id);
    await g.rechazarGasto(admin, b.id, "Sin comprobante");
    const rb = await editarComo(supervisor, b.id, "Arena fina", 80, vb);
    assert.deepEqual([rb?.conflicto?.tipo, rb?.conflicto?.motivoRechazo, rb?.conflicto?.editable], ["RECHAZADO", "Sin comprobante", false]);
  });

  test("dos ediciones simultáneas con la misma versión: exactamente una gana", async () => {
    const gasto = await nuevoGasto();
    const v = await vistaDe(admin, gasto.id);
    const datos = (d: string) => ({ ...datosGasto({ descripcion: d }), version: v });
    const resultados = await Promise.allSettled([g.editarGasto(admin, gasto.id, datos("Uno")), g.editarGasto(admin, gasto.id, datos("Dos"))]);
    assert.equal(resultados.filter((r) => r.status === "fulfilled").length, 1);
    const rechazado = resultados.find((r) => r.status === "rejected") as PromiseRejectedResult;
    assert.equal((rechazado.reason as Error).name, "ConflictoGastoError");
  });

  test("sin permiso para editar no recibe el detalle del conflicto", async () => {
    const gasto = await nuevoGasto(); // capturado por Administración
    const v = await vistaDe(admin, gasto.id);
    await g.editarGasto(admin, gasto.id, datosGasto({ descripcion: "Editado", version: v }));
    const r = await editarComo(supervisor, gasto.id, "Intento", 1, v);
    assert.equal(r?.conflicto, undefined);
    assert.match(r?.error ?? "", /permiso/i);
  });
});
