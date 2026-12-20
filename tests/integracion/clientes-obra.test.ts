// Clientes de obra y Préstamos por cliente (diciembre 2026), contra PostgreSQL REAL. Datos ficticios.
import "./apoyo/sesion-simulada"; // primero: registra next/headers simulado
import { registerHooks } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/server/db";
import { EMPRESA, EMPRESA_AJENA, PROYECTO, admin as adminBase, adminAjeno, baseLimpiaConDatos, supervisor as supervisorBase } from "./apoyo/base";
import { usuarioDePrueba } from "../helpers/usuarios";
import type { UsuarioSesion } from "@/lib/server/session";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "next/cache") return { url: new URL("./apoyo/next-cache-simulado.mjs", import.meta.url).href, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

const MODULOS = ["control_prestamos", "catalogos"];
const admin: UsuarioSesion = { ...usuarioDePrueba({ rol: "ADMINISTRADOR", empresaId: EMPRESA, modulos: MODULOS }), id: adminBase.id };
const supervisor: UsuarioSesion = { ...usuarioDePrueba({ rol: "SUPERVISOR", empresaId: EMPRESA, modulos: MODULOS }), id: supervisorBase.id };

let c: typeof import("@/lib/server/clientes-obra");
let pr: typeof import("@/lib/server/control-de-obra/proyectos");
let p: typeof import("@/lib/server/prestamos");

after(() => db.$disconnect());
before(async () => {
  c = await import("@/lib/server/clientes-obra");
  pr = await import("@/lib/server/control-de-obra/proyectos");
  p = await import("@/lib/server/prestamos");
});
beforeEach(() => baseLimpiaConDatos());

const datosProyecto = (extra: Record<string, unknown> = {}) => ({
  nombre: "Obra nueva",
  tipo: "FORMAL",
  esquemaContractual: "ADMINISTRACION",
  porcentajeAdministracionDefault: "20",
  ...extra,
});

describe("Catálogo de clientes de obra", () => {
  test("alta, nombre repetido (sin importar mayúsculas), edición que sigue en sus obras, desactivar con bitácora", async () => {
    const arturo = await c.crearClienteObra(admin, { nombre: "Sr Arturo" });
    await assert.rejects(c.crearClienteObra(admin, { nombre: "sr arturo" }), /Ya existe/);
    await db.proyecto.update({ where: { id: PROYECTO }, data: { clienteObraId: arturo.id, cliente: "Sr Arturo" } });

    await c.editarClienteObra(admin, arturo.id, { nombre: "Arturo G.", razonSocial: "Desarrollos (ficticia)" });
    assert.equal((await db.proyecto.findUniqueOrThrow({ where: { id: PROYECTO } })).cliente, "Arturo G.", "la copia del nombre sigue al cliente");

    await c.cambiarActivoClienteObra(admin, arturo.id, false);
    const lista = await c.listarClientesObra(admin);
    assert.deepEqual(lista.map((x) => [x.nombre, x.razonSocial, x.activo, x.obras.map((o) => o.id)]), [["Arturo G.", "Desarrollos (ficticia)", false, [PROYECTO]]]);
    assert.equal(await db.registroAuditoria.count({ where: { entidad: "ClienteObra", entidadId: arturo.id } }), 3);

    // Inactivo: no sale para obras nuevas, pero sí para la obra que ya lo tiene.
    assert.deepEqual(await c.opcionesClientesObra(admin), []);
    assert.equal((await c.opcionesClientesObra(admin, arturo.id)).length, 1);
  });

  test("solo Administrador o Director, y cada empresa ve solo los suyos", async () => {
    await c.crearClienteObra(admin, { nombre: "Cliente A" });
    await assert.rejects(c.crearClienteObra(supervisor, { nombre: "Cliente B" }), (e: Error) => e.name === "SinPermisoError");
    const ajeno = await c.crearClienteObra(adminAjeno, { nombre: "Cliente A" });
    assert.equal(ajeno.empresaId, EMPRESA_AJENA);
    assert.deepEqual((await c.listarClientesObra(admin)).map((x) => x.nombre), ["Cliente A"]);
    await assert.rejects(c.editarClienteObra(admin, ajeno.id, { nombre: "Robado" }), /no existe/);
  });
});

describe("La obra elige su cliente", () => {
  test("crear con cliente nuevo, reutilizar por nombre, cambiar y quitar", async () => {
    const obra = await pr.crearProyecto(admin, datosProyecto({ clienteNuevoNombre: "Miguel Pérez", clienteNuevoRazonSocial: "Láminas (ficticia)" }));
    const miguel = await db.clienteObra.findFirstOrThrow({ where: { empresaId: EMPRESA } });
    assert.equal(miguel.razonSocial, "Láminas (ficticia)");
    let leida = await db.proyecto.findUniqueOrThrow({ where: { id: obra.id } });
    assert.equal(leida.clienteObraId, miguel.id);
    assert.equal(leida.cliente, "Miguel Pérez");

    // Mismo nombre otra vez: no duplica.
    const otra = await pr.crearProyecto(admin, datosProyecto({ nombre: "Otra", clienteNuevoNombre: "miguel pérez" }));
    assert.equal((await db.proyecto.findUniqueOrThrow({ where: { id: otra.id } })).clienteObraId, miguel.id);
    assert.equal(await db.clienteObra.count(), 1);

    // El texto libre ya no se acepta: lo pone el servidor.
    await pr.editarProyecto(admin, obra.id, datosProyecto({ cliente: "Texto libre", clienteObraId: "" }));
    leida = await db.proyecto.findUniqueOrThrow({ where: { id: obra.id } });
    assert.equal(leida.clienteObraId, null);
    assert.equal(leida.cliente, null);

    // Sin el campo, la edición no lo toca.
    await pr.editarProyecto(admin, otra.id, datosProyecto({ nombre: "Otra", notas: "x" }));
    assert.equal((await db.proyecto.findUniqueOrThrow({ where: { id: otra.id } })).clienteObraId, miguel.id);

    const ajeno = await c.crearClienteObra(adminAjeno, { nombre: "Ajeno" });
    await assert.rejects(pr.editarProyecto(admin, obra.id, datosProyecto({ clienteObraId: ajeno.id })), /no existe/);
  });
});

describe("Préstamos por cliente", () => {
  test("agrupa obras por cliente, suma la parte cliente ligada y separa lo interno", async () => {
    const arturo = await c.crearClienteObra(admin, { nombre: "Sr Arturo" });
    const miguel = await c.crearClienteObra(admin, { nombre: "Miguel Pérez" });
    await db.proyecto.createMany({
      data: [
        { id: "villas", empresaId: EMPRESA, nombre: "Villas (ficticia)", clienteObraId: arturo.id },
        { id: "estanzuela", empresaId: EMPRESA, nombre: "Estanzuela (ficticia)", clienteObraId: arturo.id },
        { id: "mezquital", empresaId: EMPRESA, nombre: "Mezquital (ficticia)", clienteObraId: miguel.id },
      ],
    });
    const parteArturo = await p.crearPartePrestamo(admin, { nombre: "Sr. Arturo", tipo: "CLIENTE" });
    await db.partePrestamo.update({ where: { id: parteArturo.id }, data: { clienteObraId: arturo.id } });
    const sergio = await p.crearPartePrestamo(admin, { nombre: "Sergio", tipo: "PERSONA" });

    const prestamo = (presta: string, recibe: string, monto: number) =>
      p.registrarPrestamo(admin, { presta, recibe, fecha: "2026-12-07", monto, concepto: "Prueba" });
    await prestamo("obra:mezquital", "obra:villas", 1000);
    await prestamo("obra:mezquital", "obra:estanzuela", 500);
    await prestamo("obra:villas", "obra:estanzuela", 700); // interno de Sr Arturo
    await prestamo(`parte:${sergio.id}`, `parte:${parteArturo.id}`, 50);
    await prestamo(`obra:${PROYECTO}`, "obra:mezquital", 80); // obra sin cliente

    const panel = await p.obtenerPanelPrestamos(admin);
    const grupo = (nombre: string) => panel.grupos.find((g) => g.nombre === nombre)!;
    assert.equal(grupo("Sr Arturo").saldo, -1550);
    assert.equal(grupo("Miguel Pérez").saldo, 1420);
    assert.equal(grupo("Sergio").saldo, 50);
    assert.equal(grupo("Obra Prueba").saldo, 80);
    assert.equal(grupo("Obra Prueba").esCliente, false);
    assert.equal(grupo("Sr Arturo").partes.length, 3, "sus dos obras y su parte cliente");
    assert.deepEqual(
      panel.paresGrupo.map((x) => [x.deudor, x.acreedor, x.saldo]),
      [
        ["Sr Arturo", "Miguel Pérez", 1500],
        ["Miguel Pérez", "Obra Prueba", 80],
        ["Sr Arturo", "Sergio", 50],
      ]
    );
    // Lo interno sigue en la vista por obra, para liquidarse obra por obra.
    assert.ok(panel.pares.some((x) => x.deudor === "Estanzuela (ficticia)" && x.acreedor === "Villas (ficticia)" && x.saldo === 700));
  });
});
