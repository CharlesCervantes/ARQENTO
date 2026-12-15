import { after, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/server/db";
import { crearProductoComercial, editarProductoComercial, listarProductosParaVenta } from "@/lib/server/comercializacion/productos";
import { crearClienteComercial, crearObraComercial } from "@/lib/server/comercializacion/clientes";
import { actualizarCotizacionVenta, crearCotizacionVenta, obtenerCotizacionVenta } from "@/lib/server/comercializacion/cotizaciones";
import { duplicarCotizacionVenta, emitirCotizacionVenta } from "@/lib/server/comercializacion/emision";
import { guardarNombresListasPrecio, obtenerListasPrecio } from "@/lib/server/comercializacion/listas-precio";
import { SinPermisoComercialError } from "@/lib/server/comercializacion/acceso";
import { ValidacionError } from "@/lib/server/control-de-obra/proyectos";
import { hoyNegocio } from "@/lib/comercializacion/fechas";
import type { UsuarioSesion } from "@/lib/server/session";
import { usuarioDePrueba } from "../helpers/usuarios";
import { EMPRESA, admin as adminBase, baseLimpiaConDatos, supervisor } from "./apoyo/base";

// Listas de precio (dic-2026) contra PostgreSQL REAL: tres listas por Empresa
// con nombre libre, precio 1 obligatorio y 2/3 opcionales (pendiente), la
// cotización elige la lista (vendedor incluido) y el servidor pone el precio.
// Datos ficticios.

const M = "comercializacion";
const sesion = (id: string, rol: UsuarioSesion["rol"], vendedorComercial = false): UsuarioSesion => ({
  ...usuarioDePrueba({ rol, empresaId: EMPRESA, vendedorComercial, modulos: [M] }),
  id,
});
const admin = sesion(adminBase.id, "ADMINISTRADOR");
const vendedor = sesion(supervisor.id, "SUPERVISOR", true);

const HOY = hoyNegocio();
let BLOCK: string; // A 100.00 · B 110.00 · C 95.00
let VARILLA: string; // A 50.00 · B pendiente · C 47.50
let CLIENTE: string;
let OBRA: string;
let n = 0;
const clave = () => `clave-listas-${++n}-${Date.now()}`;
const datos = (extra: Record<string, unknown> = {}) => ({ clienteId: CLIENTE, descripcion: "Suministro ficticio", fecha: HOY, partidas: [{ productoId: BLOCK, cantidad: "10" }], ...extra });
const partidas = async (id: string) =>
  (await db.partidaCotizacionVenta.findMany({ where: { cotizacionId: id }, orderBy: { orden: "asc" } })).map((p) => [
    p.precioBase.toFixed(2),
    p.precioUnitario.toFixed(2),
    p.precioAjustadoPorId !== null,
  ]);
const desde = async (id: string, extra: Record<string, unknown> = {}, conPrecio = true) => {
  const c = await obtenerCotizacionVenta(admin, id);
  return {
    clienteId: c.clienteId,
    descripcion: c.descripcion,
    fecha: c.fecha,
    partidas: c.partidas.map((p) => ({ id: p.id, productoId: p.productoId, cantidad: p.cantidad, ...(conPrecio ? { precioUnitario: p.precioUnitario } : {}) })),
    ...extra,
  };
};

after(() => db.$disconnect());
beforeEach(async () => {
  await baseLimpiaConDatos();
  await db.usuario.update({ where: { id: supervisor.id }, data: { vendedorComercial: true } });
  BLOCK = (await crearProductoComercial(admin, { codigo: "BLOCK", descripcion: "Block ficticio", unidad: "pza", precioVenta: "100", precioLista2: "110", precioLista3: "95" })).id;
  VARILLA = (await crearProductoComercial(admin, { codigo: "VARILLA", descripcion: "Varilla ficticia", unidad: "pza", precioVenta: "50", precioLista2: "", precioLista3: "47.50" })).id;
  CLIENTE = (await crearClienteComercial(admin, { nombre: "Constructora Ficticia" })).id;
  OBRA = (await crearObraComercial(admin, { clienteId: CLIENTE, nombre: "Torre Ficticia" })).id;
});

describe("Catálogo con tres listas", () => {
  test("listas 2 y 3 opcionales (vacío = pendiente) y visibles para el vendedor; precio inválido se rechaza", async () => {
    const venta = (await listarProductosParaVenta(vendedor)).find((p) => p.id === VARILLA)!;
    assert.deepEqual([venta.precioVenta, venta.precioLista2, venta.precioLista3], ["50.00", null, "47.50"]);
    await assert.rejects(
      crearProductoComercial(admin, { codigo: "X", descripcion: "X", unidad: "pza", precioVenta: "10", precioLista2: "0" }),
      ValidacionError
    );
    // Editar un precio de lista queda en la bitácora con anterior y nuevo.
    await editarProductoComercial(admin, VARILLA, { codigo: "VARILLA", descripcion: "Varilla ficticia", unidad: "pza", precioVenta: "50", precioLista2: "52.25", precioLista3: "47.50" });
    const ultimo = await db.registroAuditoria.findFirstOrThrow({ where: { entidadId: VARILLA, accion: "EDITAR" } });
    assert.deepEqual(ultimo.valorAnterior, { precioLista2: null });
    assert.deepEqual(ultimo.valorNuevo, { precioLista2: "52.25" });
  });

  test("nombres libres: predeterminados, renombrar solo administración, sin repetidos", async () => {
    assert.deepEqual((await obtenerListasPrecio(vendedor)).map((l) => l.nombre), ["Precio A", "Precio B", "Precio C"]);
    await assert.rejects(guardarNombresListasPrecio(vendedor, { 1: "Casa", 2: "Edificio", 3: "Mayoreo" }), SinPermisoComercialError);
    await assert.rejects(guardarNombresListasPrecio(admin, { 1: "Casa", 2: "casa", 3: "Mayoreo" }), ValidacionError);
    assert.deepEqual(await guardarNombresListasPrecio(admin, { 1: "Casa", 2: "Edificio", 3: "Mayoreo" }), { cambios: 3 });
    assert.deepEqual((await obtenerListasPrecio(vendedor)).map((l) => l.nombre), ["Casa", "Edificio", "Mayoreo"]);
    assert.deepEqual(await guardarNombresListasPrecio(admin, { 1: "Casa", 2: "Edificio", 3: "Mayoreo" }), { cambios: 0 });
  });
});

describe("Cotización con lista de precio", () => {
  test("sin lista = lista 1; el vendedor elige la lista y el servidor pone el precio; guarda el nombre", async () => {
    const a = await crearCotizacionVenta(vendedor, datos(), clave());
    assert.deepEqual(await partidas(a.id), [["100.00", "100.00", false]]);
    await guardarNombresListasPrecio(admin, { 1: "Casa", 2: "Edificio", 3: "Mayoreo" });
    const c = await crearCotizacionVenta(vendedor, datos({ listaPrecio: 3 }), clave());
    assert.deepEqual(await partidas(c.id), [["95.00", "95.00", false]]);
    const detalle = await obtenerCotizacionVenta(vendedor, c.id);
    assert.equal(detalle.listaPrecio, 3);
    assert.equal(detalle.listaPrecioNombre, "Mayoreo");
    assert.equal(detalle.totales.subtotal, "950.00");
    // El vendedor sigue sin poder mandar precio.
    await assert.rejects(crearCotizacionVenta(vendedor, datos({ listaPrecio: 2, partidas: [{ productoId: BLOCK, cantidad: "1", precioUnitario: "1" }] }), clave()), SinPermisoComercialError);
    // Lista inexistente.
    await assert.rejects(crearCotizacionVenta(vendedor, datos({ listaPrecio: 4 }), clave()));
  });

  test("producto sin precio en la lista (pendiente) no se puede cotizar en esa lista", async () => {
    await assert.rejects(
      crearCotizacionVenta(vendedor, datos({ listaPrecio: 2, partidas: [{ productoId: VARILLA, cantidad: "1" }] }), clave()),
      (e: unknown) => e instanceof ValidacionError && /VARILLA.*no tiene precio en la lista «Precio B»/.test(e.message)
    );
  });

  test("cambiar de lista en el borrador vuelve a tomar precios; el ajuste de administración se conserva", async () => {
    const { id } = await crearCotizacionVenta(
      admin,
      datos({ partidas: [{ productoId: BLOCK, cantidad: "10" }, { productoId: VARILLA, cantidad: "2", precioUnitario: "49.00" }] }),
      clave()
    );
    assert.deepEqual(await partidas(id), [["100.00", "100.00", false], ["50.00", "49.00", true]]);

    // A la lista 3 (como lo envía el formulario: el precio ajustado se conserva).
    const v = (await obtenerCotizacionVenta(admin, id)).version;
    const formulario = await desde(id, { listaPrecio: 3 });
    formulario.partidas[0]!.precioUnitario = "95.00"; // el formulario ya muestra el de la nueva lista
    await actualizarCotizacionVenta(admin, id, v, formulario);
    assert.deepEqual(await partidas(id), [["95.00", "95.00", false], ["47.50", "49.00", true]]);
    const auditoria = await db.registroAuditoria.findFirstOrThrow({ where: { entidadId: id, accion: "EDITAR" }, orderBy: { createdAt: "desc" } });
    assert.equal((auditoria.valorNuevo as Record<string, unknown>).listaPrecio, "3");

    // A la lista 2: VARILLA no tiene precio → se rechaza y nada cambia.
    const v2 = (await obtenerCotizacionVenta(admin, id)).version;
    await assert.rejects(actualizarCotizacionVenta(admin, id, v2, await desde(id, { listaPrecio: 2 })), ValidacionError);
    assert.equal((await obtenerCotizacionVenta(admin, id)).listaPrecio, 3);
  });

  test("el vendedor cambia la lista de su borrador sin enviar precios", async () => {
    const { id } = await crearCotizacionVenta(vendedor, datos(), clave());
    const v = (await obtenerCotizacionVenta(vendedor, id)).version;
    await actualizarCotizacionVenta(vendedor, id, v, await desde(id, { listaPrecio: 2 }, false));
    assert.deepEqual(await partidas(id), [["110.00", "110.00", false]]);
  });

  test("cambiar el catálogo o el nombre de la lista no altera la cotización; duplicar conserva la lista", async () => {
    await guardarNombresListasPrecio(admin, { 1: "Casa", 2: "Edificio", 3: "Mayoreo" });
    const { id } = await crearCotizacionVenta(admin, datos({ listaPrecio: 2, obraId: OBRA, vigenciaHasta: HOY, condiciones: "Pago contra entrega" }), clave());
    await emitirCotizacionVenta(admin, id, (await obtenerCotizacionVenta(admin, id)).version);
    await editarProductoComercial(admin, BLOCK, { codigo: "BLOCK", descripcion: "Block ficticio", unidad: "pza", precioVenta: "100", precioLista2: "120", precioLista3: "95" });
    await guardarNombresListasPrecio(admin, { 1: "Casa", 2: "Obra grande", 3: "Mayoreo" });
    const original = await obtenerCotizacionVenta(admin, id);
    assert.equal(original.listaPrecioNombre, "Edificio");
    assert.deepEqual(await partidas(id), [["110.00", "110.00", false]]);

    const copia = await duplicarCotizacionVenta(admin, id, clave());
    const dup = await obtenerCotizacionVenta(admin, copia.id);
    assert.equal(dup.listaPrecio, 2);
    assert.equal(dup.listaPrecioNombre, "Obra grande");
  });
});
