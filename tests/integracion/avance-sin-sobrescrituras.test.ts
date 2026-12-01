// Protección contra sobrescrituras en Avance de obra (diciembre 2026), con
// DOS SESIONES reales (fila Sesion + cookie) y la acción real del formulario
// (guardarAvanceAction), contra PostgreSQL real. El FormData se arma como lo
// arma la pantalla: solo los conceptos modificados, cada uno con la versión
// que el usuario vio al empezar a editarlo. Datos ficticios.
import "./apoyo/sesion-simulada"; // primero: registra next/headers simulado
import { registerHooks } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";

// revalidatePath solo funciona dentro de una petición de Next: aquí no hace nada.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "next/cache") {
      return { url: new URL("./apoyo/next-cache-simulado.mjs", import.meta.url).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

import { db } from "@/lib/server/db";
import { iniciarSesionSimulada } from "./apoyo/sesion-simulada";
import { EMPRESA, PROYECTO, SEMANA, admin, baseLimpiaConDatos, supervisor } from "./apoyo/base";

// Se cargan después de registrar los sustitutos de next/headers y next/cache.
let guardarAvanceAction: typeof import("@/app/(proyecto)/control-de-obra/[id]/actions").guardarAvanceAction;
let av: typeof import("@/lib/server/control-de-obra/avance");
let ec: typeof import("@/lib/server/control-de-obra/estructura-contractual");
let cerrarSemana: typeof import("@/lib/server/control-de-obra/cierre-semana").cerrarSemana;

const X = "concepto-x";
const Y = "concepto-y";
const semana = { id: SEMANA, fechaInicio: new Date(Date.UTC(2026, 9, 5)) };

after(() => db.$disconnect());
before(async () => {
  ({ guardarAvanceAction } = await import("@/app/(proyecto)/control-de-obra/[id]/actions"));
  av = await import("@/lib/server/control-de-obra/avance");
  ec = await import("@/lib/server/control-de-obra/estructura-contractual");
  ({ cerrarSemana } = await import("@/lib/server/control-de-obra/cierre-semana"));
});
beforeEach(async () => {
  await baseLimpiaConDatos();
  const partida = await db.partida.create({ data: { proyectoId: PROYECTO, nombre: "Albañilería" } });
  await db.concepto.createMany({
    data: [
      { id: X, partidaId: partida.id, descripcion: "Muro de block", unidad: "M2", cantidadContratada: 100, precioUnitarioContratista: 100 },
      { id: Y, partidaId: partida.id, descripcion: "Firme de concreto", unidad: "M2", cantidadContratada: 100, precioUnitarioContratista: 100 },
    ],
  });
  const k = await ec.crearContratoContratista(admin, PROYECTO, { nombreNuevoContratista: "Contratista ficticio", descripcion: "x" });
  await ec.asignarConcepto(admin, k.id, { conceptoId: X });
  await ec.asignarConcepto(admin, k.id, { conceptoId: Y });
});

// Lo que ve cada persona al abrir la pantalla: versión de cada concepto.
async function abrirPantalla(usuario = admin) {
  const [partida] = await av.obtenerAvanceSemanal(usuario, PROYECTO, semana);
  return Object.fromEntries(partida.conceptos.map((c) => [c.id, c.versionAvance]));
}

// Guardar desde la pantalla como `quien`: solo los conceptos modificados.
async function guardarComo(quien: { id: string }, cambios: { conceptoId: string; cantidad: string; version: string }[]) {
  await iniciarSesionSimulada(quien.id);
  const fd = new FormData();
  for (const c of cambios) {
    fd.set(`cantidad_${c.conceptoId}`, c.cantidad);
    fd.set(`monto_${c.conceptoId}`, "");
    fd.set(`version_${c.conceptoId}`, c.version);
  }
  return guardarAvanceAction(PROYECTO, SEMANA, undefined, fd);
}

const cantidad = async (conceptoId: string) => {
  const a = await db.avanceConcepto.findUnique({ where: { conceptoId_semanaId: { conceptoId, semanaId: SEMANA } } });
  return a ? Number(a.cantidadEjecutada) : null;
};

describe("Dos sesiones en la misma partida", () => {
  test("conceptos distintos: se conservan ambos cambios", async () => {
    const vistaAdmin = await abrirPantalla();
    const vistaSup = await abrirPantalla();
    const r1 = await guardarComo(admin, [{ conceptoId: X, cantidad: "5", version: vistaAdmin[X] }]);
    const r2 = await guardarComo(supervisor, [{ conceptoId: Y, cantidad: "7", version: vistaSup[Y] }]);
    assert.equal(r1?.error, undefined);
    assert.equal(r2?.error, undefined);
    assert.deepEqual([await cantidad(X), await cantidad(Y)], [5, 7], "el segundo guardado no regresa X a su valor viejo");
  });

  test("mismo concepto: se rechaza el segundo guardado de la partida, sin escribir nada, y regresa lo guardado", async () => {
    const vistaAdmin = await abrirPantalla();
    const vistaSup = await abrirPantalla();
    await guardarComo(admin, [{ conceptoId: X, cantidad: "5", version: vistaAdmin[X] }]);

    // El Supervisor tenía X e Y modificados en la misma partida.
    const r = await guardarComo(supervisor, [
      { conceptoId: X, cantidad: "8", version: vistaSup[X] },
      { conceptoId: Y, cantidad: "3", version: vistaSup[Y] },
    ]);
    assert.match(r?.error ?? "", /mientras lo editabas/);
    assert.equal(r?.conflictos?.length, 1);
    const c = r!.conflictos![0];
    assert.deepEqual([c.conceptoId, c.cantidadGuardada, c.estatusAprobacion, c.guardadoPor], [X, 5, "PENDIENTE", "Admin Prueba"]);
    assert.deepEqual([await cantidad(X), await cantidad(Y)], [5, null], "no se guardó nada de la partida");
    const auditorias = await db.registroAuditoria.count({ where: { entidad: "AvanceConcepto", usuarioId: supervisor.id } });
    assert.equal(auditorias, 0);

    // Ya revisado (la pantalla toma la versión vigente), volver a guardar sí procede.
    const r2 = await guardarComo(supervisor, [
      { conceptoId: X, cantidad: "8", version: c.version },
      { conceptoId: Y, cantidad: "3", version: vistaSup[Y] },
    ]);
    assert.equal(r2?.error, undefined);
    assert.deepEqual([await cantidad(X), await cantidad(Y)], [8, 3]);
  });

  test("editar un avance existente: misma regla; un cambio explícito a cero se guarda", async () => {
    await guardarComo(admin, [{ conceptoId: X, cantidad: "4", version: "" }]);
    const vistaAdmin = await abrirPantalla();
    const vistaSup = await abrirPantalla();
    const r1 = await guardarComo(admin, [{ conceptoId: X, cantidad: "0", version: vistaAdmin[X] }]);
    assert.equal(r1?.error, undefined);
    assert.equal(await cantidad(X), 0, "cambio explícito a cero");
    const r2 = await guardarComo(supervisor, [{ conceptoId: X, cantidad: "6", version: vistaSup[X] }]);
    assert.equal(r2?.conflictos?.[0]?.cantidadGuardada, 0);
    assert.equal(await cantidad(X), 0);
  });

  test("si lo guardado ya es lo que el usuario quiere, no hay conflicto", async () => {
    const vistaSup = await abrirPantalla();
    await guardarComo(admin, [{ conceptoId: X, cantidad: "5", version: "" }]);
    const r = await guardarComo(supervisor, [{ conceptoId: X, cantidad: "5", version: vistaSup[X] }]);
    assert.deepEqual([r?.error, r?.guardados], [undefined, 0]);
  });

  test("una aprobación cambia la versión: editar con la vista anterior es conflicto", async () => {
    await guardarComo(supervisor, [{ conceptoId: X, cantidad: "5", version: "" }]);
    const vistaSup = await abrirPantalla();
    await av.cambiarEstatusAprobacionAvance(admin, X, SEMANA, "APROBADO");
    const r = await guardarComo(supervisor, [{ conceptoId: X, cantidad: "6", version: vistaSup[X] }]);
    assert.deepEqual([r?.conflictos?.[0]?.estatusAprobacion, r?.conflictos?.[0]?.guardadoPor], ["APROBADO", "Admin Prueba"]);
    const a = await db.avanceConcepto.findFirstOrThrow({ where: { conceptoId: X } });
    assert.deepEqual([Number(a.cantidadEjecutada), a.estatusAprobacion], [5, "APROBADO"], "lo aprobado no se pisa");
  });

  test("dos guardados simultáneos del mismo concepto: exactamente uno gana (verificación atómica)", async () => {
    for (const base of ["", null]) {
      await baseLimpiaConDatos().catch(() => undefined);
      if (base === null) {
        // Segunda vuelta: el avance ya existe (los dos editan una fila existente).
        const p = await db.partida.create({ data: { proyectoId: PROYECTO, nombre: "P" } });
        await db.concepto.create({ data: { id: X, partidaId: p.id, descripcion: "Muro de block", unidad: "M2", cantidadContratada: 100, precioUnitarioContratista: 100 } });
        await av.guardarAvanceSemanal(admin, PROYECTO, { semanaId: SEMANA, filas: [{ conceptoId: X, cantidadEjecutada: 1 }] });
      } else {
        const p = await db.partida.create({ data: { proyectoId: PROYECTO, nombre: "P" } });
        await db.concepto.create({ data: { id: X, partidaId: p.id, descripcion: "Muro de block", unidad: "M2", cantidadContratada: 100, precioUnitarioContratista: 100 } });
      }
      const vista = await abrirPantalla();
      const resultados = await Promise.allSettled([
        av.guardarAvanceSemanal(admin, PROYECTO, { semanaId: SEMANA, filas: [{ conceptoId: X, cantidadEjecutada: 10, version: vista[X] }] }),
        av.guardarAvanceSemanal(supervisor, PROYECTO, { semanaId: SEMANA, filas: [{ conceptoId: X, cantidadEjecutada: 20, version: vista[X] }] }),
      ]);
      const ok = resultados.filter((r) => r.status === "fulfilled");
      const rechazados = resultados.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
      assert.equal(ok.length, 1, `uno gana (${base === "" ? "nuevo" : "existente"})`);
      assert.equal(rechazados.length, 1);
      assert.equal((rechazados[0].reason as Error).name, "ConflictoAvanceError");
      assert.ok([10, 20].includes((await cantidad(X))!));
    }
  });
});

describe("Permisos y semanas cerradas se conservan", () => {
  test("semana cerrada: no se guarda", async () => {
    await guardarComo(admin, [{ conceptoId: X, cantidad: "5", version: "" }]);
    await av.cambiarEstatusAprobacionAvance(admin, X, SEMANA, "APROBADO");
    await guardarComo(admin, [{ conceptoId: Y, cantidad: "2", version: "" }]);
    await av.cambiarEstatusAprobacionAvance(admin, Y, SEMANA, "APROBADO");
    await cerrarSemana(admin, PROYECTO, SEMANA);
    const vista = await abrirPantalla();
    const r = await guardarComo(admin, [{ conceptoId: X, cantidad: "9", version: vista[X] }]);
    assert.match(r?.error ?? "", /cerrada/);
    assert.equal(await cantidad(X), 5);
  });

  test("Supervisor sin acceso a la obra, u otra empresa: no se guarda", async () => {
    await db.accesoObra.deleteMany({ where: { usuarioId: supervisor.id } });
    const r = await guardarComo(supervisor, [{ conceptoId: X, cantidad: "5", version: "" }]);
    assert.ok(r?.error);
    assert.equal(await cantidad(X), null);
    await db.empresa.findUniqueOrThrow({ where: { id: EMPRESA } });
  });
});
