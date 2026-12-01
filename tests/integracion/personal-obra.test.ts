// Personal de obra (diciembre 2026), contra PostgreSQL REAL: plantilla por
// obra, retiro con baja IMSS pendiente, confirmación, reasignación, retiro
// con dos obras, alcance por Empresa/obra/rol y acceso a los archivos de la
// INE y el contrato por la ruta autenticada. Datos ficticios.
import "./apoyo/sesion-simulada"; // primero: registra next/headers simulado
import { registerHooks } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/server/db";
import { cerrarSesionSimulada, iniciarSesionSimulada } from "./apoyo/sesion-simulada";
import { EMPRESA, EMPRESA_AJENA, PROYECTO, admin as adminBase, adminAjeno as adminAjenoBase, baseLimpiaConDatos, supervisor as supervisorBase } from "./apoyo/base";
import { usuarioDePrueba } from "../helpers/usuarios";
import type { UsuarioSesion } from "@/lib/server/session";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "next/cache") return { url: new URL("./apoyo/next-cache-simulado.mjs", import.meta.url).href, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

const MODULO = "personal_obra";
const OBRA_B = "proyecto-int-b"; // misma Empresa, el Supervisor NO tiene acceso
const conModulo = (u: UsuarioSesion, rol = u.rol): UsuarioSesion => ({ ...usuarioDePrueba({ rol, empresaId: u.empresaId!, modulos: [MODULO] }), id: u.id });
const admin = conModulo(adminBase);
const supervisor = conModulo(supervisorBase);
const adminAjeno = conModulo(adminAjenoBase);
const director: UsuarioSesion = { ...usuarioDePrueba({ rol: "DIRECTOR", empresaId: EMPRESA, modulos: [MODULO] }), id: "usuario-director" };
const adminSinModulo: UsuarioSesion = { ...usuarioDePrueba({ rol: "ADMINISTRADOR", empresaId: EMPRESA }), id: adminBase.id };

type Handler = (request: Request, ctx: { params: Promise<{ id: string; tipo: string }> }) => Promise<Response>;
let GET: Handler;
let p: typeof import("@/lib/server/personal-obra");

after(() => db.$disconnect());
before(async () => {
  ({ GET } = (await import("@/app/api/personal-obra/[id]/archivo/[tipo]/route")) as unknown as { GET: Handler });
  p = await import("@/lib/server/personal-obra");
});
beforeEach(async () => {
  await baseLimpiaConDatos();
  await db.usuario.create({ data: { id: director.id, nombre: "Director Prueba", email: "director@prueba.invalid", passwordHash: "sin-acceso", rol: "DIRECTOR", empresaId: EMPRESA } });
  await db.proyecto.create({ data: { id: OBRA_B, empresaId: EMPRESA, nombre: "Obra B" } });
  // Para la ruta (sesión real): el módulo habilitado por Empresa en la BD.
  const m = await db.modulo.create({ data: { id: "modulo_personal_obra", clave: MODULO, nombre: "Personal de obra" } });
  await db.empresaModulo.createMany({ data: [{ empresaId: EMPRESA, moduloId: m.id, habilitado: true }, { empresaId: EMPRESA_AJENA, moduloId: m.id, habilitado: true }] });
});

// CURP ficticia con formato válido; `n` (0–9) la hace única.
const curp = (n: number) => `GODE5612${10 + n}HDFBCD09`;
const nss = (n: number) => `1234567890${n}`;
// El NSS y la CURP solo los captura Administrador o Director.
const alta = (quien: UsuarioSesion, n: number, proyectoId = PROYECTO) =>
  p.crearTrabajador(quien, {
    nombre: `Trabajador ${n} Ficticio`,
    puesto: "Albañil",
    telefono: "8112345678",
    ...(quien.rol === "SUPERVISOR" ? {} : { nss: nss(n), curp: curp(n) }),
    proyectoId,
  });
const hoy = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Monterrey" }).format(new Date());
const manana = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Monterrey" }).format(new Date(Date.now() + 86_400_000));
const asignacionActiva = (trabajadorId: string, proyectoId: string) =>
  db.asignacionTrabajadorObra.findFirstOrThrow({ where: { trabajadorId, proyectoId, activa: true }, select: { id: true } });

describe("Obra de 10 trabajadores", () => {
  test("retirar a uno deja 9 activos y 1 baja pendiente; confirmar la saca de pendientes y queda en el historial", async () => {
    const ids: string[] = [];
    for (let n = 0; n < 10; n++) ids.push((await alta(supervisor, n)).id);
    assert.equal((await p.listarPersonalDeObra(supervisor, PROYECTO)).activos.length, 10);

    const retirado = ids[3];
    const r = await p.retirarDeObra(supervisor, (await asignacionActiva(retirado, PROYECTO)).id, "Terminó su frente");
    assert.deepEqual(r, { bajaPendiente: true, obrasActivasRestantes: 0 });

    // De inmediato: 9 activos en la obra y 1 baja pendiente.
    const obra = await p.listarPersonalDeObra(admin, PROYECTO);
    assert.equal(obra.activos.length, 9);
    assert.ok(!obra.activos.some((a) => a.id === retirado));
    const dir = await p.listarTrabajadores(admin, { estatus: "activos", obraId: PROYECTO });
    assert.equal(dir.trabajadores.length, 9);
    assert.equal(dir.conteo["baja-pendiente"], 1);
    const pendientes = await p.listarBajasPendientes(admin);
    assert.equal(pendientes.length, 1);
    assert.equal(pendientes[0].trabajadorId, retirado);
    assert.equal(pendientes[0].obra, "Obra Prueba");

    // El Supervisor sigue viéndolo (salió de su obra) pero no puede confirmar.
    assert.equal((await p.listarBajasPendientes(supervisor)).length, 1);
    await assert.rejects(p.confirmarBajaImss(supervisor, pendientes[0].id, hoy()), /Solo Administrador o Director/);
    // Fecha efectiva futura: no.
    await assert.rejects(p.confirmarBajaImss(admin, pendientes[0].id, manana()), /posterior a hoy/);

    await p.confirmarBajaImss(director, pendientes[0].id, hoy());
    assert.equal((await p.listarBajasPendientes(admin)).length, 0);
    const confirmados = await p.listarTrabajadores(admin, { estatus: "baja-confirmada", obraId: PROYECTO });
    assert.deepEqual(confirmados.trabajadores.map((t) => t.id), [retirado]);
    assert.equal((await p.listarTrabajadores(admin, { estatus: "activos", obraId: PROYECTO })).trabajadores.length, 9);

    // Historial: el expediente y la asignación se conservan; quién confirmó.
    const exp = await p.obtenerExpediente(admin, retirado);
    assert.equal(exp.estatus, "BAJA_CONFIRMADA");
    assert.equal(exp.bajasImss.length, 1);
    assert.equal(exp.bajasImss[0].estatus, "CONFIRMADA");
    assert.equal(exp.bajasImss[0].confirmadaPor?.nombre, "Director Prueba");
    assert.equal(exp.bajasImss[0].fechaEfectiva?.toISOString().slice(0, 10), hoy());
    assert.equal(exp.asignaciones.length, 1);
    assert.equal(exp.asignaciones[0].activa, false);
    assert.equal(exp.asignaciones[0].motivoRetiro, "Terminó su frente");
    assert.equal(exp.nombre, "Trabajador 3 Ficticio");
    assert.equal((await p.listarPersonalDeObra(admin, PROYECTO)).retiros[0].baja?.estatus, "CONFIRMADA");

    // Trazabilidad y no repetir.
    const auditoria = await db.registroAuditoria.findMany({ where: { entidadId: pendientes[0].id }, select: { accion: true, usuarioId: true } });
    assert.deepEqual(auditoria, [{ accion: "CONFIRMAR", usuarioId: director.id }]);
    await assert.rejects(p.confirmarBajaImss(admin, pendientes[0].id, hoy()), /ya fue confirmada/);
  });
});

describe("Trabajador con dos obras activas", () => {
  test("retirarlo de una lo deja activo en la otra, sin baja; al retirarlo de la última nace la baja", async () => {
    const { id } = await alta(admin, 1);
    await p.asignarTrabajador(admin, id, OBRA_B);
    assert.equal((await p.obtenerExpediente(admin, id)).asignaciones.filter((a) => a.activa).length, 2);
    // Aparece en ambas obras con el MISMO expediente (un solo registro).
    const [enA, enB] = await Promise.all([p.listarPersonalDeObra(admin, PROYECTO), p.listarPersonalDeObra(admin, OBRA_B)]);
    assert.deepEqual(enA.activos.map((a) => a.id), [id]);
    assert.deepEqual(enB.activos.map((a) => a.id), [id]);
    assert.equal(enA.activos[0].obrasActivas, 2);
    assert.equal(await db.trabajador.count(), 1);
    const enDirectorio = (await p.listarTrabajadores(admin, { estatus: "activos" })).trabajadores;
    assert.equal(enDirectorio.length, 1);
    assert.deepEqual(enDirectorio[0].obras.map((o) => o.nombre).sort(), ["Obra B", "Obra Prueba"]);

    const r1 = await p.retirarDeObra(admin, (await asignacionActiva(id, PROYECTO)).id);
    assert.deepEqual(r1, { bajaPendiente: false, obrasActivasRestantes: 1 });
    assert.equal((await p.listarPersonalDeObra(admin, PROYECTO)).activos.length, 0);
    assert.equal((await p.listarPersonalDeObra(admin, OBRA_B)).activos.length, 1);
    assert.equal(await db.bajaImss.count(), 0);
    assert.equal((await p.obtenerExpediente(admin, id)).estatus, "ACTIVO");
    // Ahora está activo solo en una obra que no es del Supervisor: ya no lo ve.
    await assert.rejects(p.obtenerExpediente(supervisor, id), /no existe o no pertenece/);

    const r2 = await p.retirarDeObra(admin, (await asignacionActiva(id, OBRA_B)).id);
    assert.deepEqual(r2, { bajaPendiente: true, obrasActivasRestantes: 0 });
    assert.equal((await p.obtenerExpediente(admin, id)).estatus, "BAJA_PENDIENTE");
  });

  test("dos retiros simultáneos de sus dos últimas obras generan exactamente una baja pendiente", async () => {
    const { id } = await alta(admin, 2);
    await p.asignarTrabajador(admin, id, OBRA_B);
    const [a, b] = await Promise.all([asignacionActiva(id, PROYECTO), asignacionActiva(id, OBRA_B)]);
    const resultados = await Promise.allSettled([p.retirarDeObra(admin, a.id), p.retirarDeObra(director, b.id)]);
    assert.ok(resultados.every((x) => x.status === "fulfilled"));
    assert.equal(await db.bajaImss.count({ where: { trabajadorId: id, estatus: "PENDIENTE" } }), 1);
  });

  test("reasignar con baja pendiente la cancela y queda en el historial", async () => {
    const { id } = await alta(supervisor, 4);
    await p.retirarDeObra(supervisor, (await asignacionActiva(id, PROYECTO)).id);
    await p.asignarTrabajador(supervisor, id, PROYECTO);
    const exp = await p.obtenerExpediente(supervisor, id);
    assert.equal(exp.estatus, "ACTIVO");
    assert.equal(exp.bajasImss.length, 1);
    assert.equal(exp.bajasImss[0].estatus, "CANCELADA");
    assert.equal(exp.bajasImss[0].canceladaPor?.nombre, "Supervisor Prueba");
    assert.match(exp.bajasImss[0].motivoCancelacion ?? "", /reasignación a Obra Prueba/);
    assert.equal(exp.asignaciones.length, 2);
    assert.equal((await p.listarBajasPendientes(admin)).length, 0);
  });
});

describe("Alcance y validaciones", () => {
  test("el Supervisor solo registra, asigna y retira en sus obras; Empresa ajena y sin módulo no ven nada", async () => {
    await assert.rejects(alta(supervisor, 1, OBRA_B), /obra activa a la que tengas acceso/);
    const { id } = await alta(admin, 1, OBRA_B);
    await assert.rejects(p.obtenerExpediente(supervisor, id), /no existe o no pertenece/);
    await assert.rejects(p.asignarTrabajador(supervisor, id, PROYECTO), /no existe o no pertenece/);
    await assert.rejects(p.retirarDeObra(supervisor, (await asignacionActiva(id, OBRA_B)).id), /no existe o no pertenece/);
    assert.equal((await p.listarTrabajadores(supervisor, { estatus: "todos" })).trabajadores.length, 0);
    await assert.rejects(p.obtenerExpediente(adminAjeno, id), /no existe o no pertenece/);
    await assert.rejects(p.listarTrabajadores(adminSinModulo, { estatus: "todos" }), /No tienes acceso/);
    await assert.rejects(p.listarTrabajadores(usuarioDePrueba({ rol: "MASTER", modulos: [MODULO] }), { estatus: "todos" }), /No tienes acceso/);
  });

  test("CURP y NSS: formato y un solo expediente por Empresa; búsqueda por nombre, NSS y CURP", async () => {
    await assert.rejects(p.crearTrabajador(admin, { nombre: "Uno Ficticio", curp: "XXXX", proyectoId: PROYECTO }), /CURP no tiene un formato válido/);
    await assert.rejects(p.crearTrabajador(admin, { nombre: "Uno Ficticio", nss: "123", proyectoId: PROYECTO }), /11 dígitos/);
    await alta(admin, 5);
    await assert.rejects(p.crearTrabajador(admin, { nombre: "Otro Ficticio", curp: curp(5).toLowerCase(), proyectoId: PROYECTO }), /Ya existe un trabajador con esa CURP/);
    await assert.rejects(p.crearTrabajador(admin, { nombre: "Otro Ficticio", nss: `${nss(5).slice(0, 4)}-${nss(5).slice(4)}`, proyectoId: PROYECTO }), /Ya existe un trabajador con ese NSS/);
    // Otra Empresa puede tener a la misma persona (expediente propio).
    await p.crearTrabajador(adminAjeno, { nombre: "Trabajador 5 Ficticio", curp: curp(5), proyectoId: "proyecto-int-ajeno" });
    for (const q of ["trabajador 5", nss(5), curp(5).slice(0, 10)]) {
      const r = await p.listarTrabajadores(admin, { estatus: "todos", q });
      assert.equal(r.trabajadores.length, 1, q);
    }
    // El Supervisor busca dentro de lo que puede ver: no encuentra al de otra obra por su NSS.
    await alta(admin, 9, OBRA_B);
    assert.equal((await p.listarTrabajadores(supervisor, { estatus: "todos", q: nss(9) })).trabajadores.length, 0);
    assert.equal((await p.listarTrabajadores(admin, { estatus: "todos", q: nss(9) })).trabajadores.length, 1);
  });

  test("fecha de ingreso a la empresa: se guarda como fecha de calendario y se valida", async () => {
    const { id } = await p.crearTrabajador(admin, { nombre: "Con Ingreso Ficticio", fechaIngreso: "1998-03-15", proyectoId: PROYECTO });
    assert.equal((await p.obtenerExpediente(admin, id)).fechaIngreso, "1998-03-15");
    await p.editarTrabajador(supervisor, id, { nombre: "Con Ingreso Ficticio", fechaIngreso: "2026-02-28" });
    assert.equal((await p.obtenerExpediente(supervisor, id)).fechaIngreso, "2026-02-28");
    await assert.rejects(p.editarTrabajador(admin, id, { nombre: "Con Ingreso Ficticio", fechaIngreso: "2026-02-30" }), /fecha de ingreso no es válida/);
    await p.editarTrabajador(admin, id, { nombre: "Con Ingreso Ficticio", fechaIngreso: null });
    assert.equal((await p.obtenerExpediente(admin, id)).fechaIngreso, null);
  });

  test("el Supervisor ve plantilla, foto y estatus de sus obras; NSS, CURP y documentos solo Administrador y Director", async () => {
    const { id } = await alta(admin, 3);
    const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
    const PDF = new TextEncoder().encode("%PDF-1.4 ficticio");
    await p.guardarDocumentos(admin, id, { "ine-frente": { bytes: PNG, nombre: "ine.png" }, foto: { bytes: PNG, nombre: "f.png" } });
    await p.guardarDocumentos(admin, id, { contrato: { bytes: PDF, nombre: "contrato-ficticio.pdf" } });

    // Plantilla, foto y estatus: sí.
    const plantilla = await p.listarPersonalDeObra(supervisor, PROYECTO);
    assert.deepEqual(plantilla.activos.map((a) => [a.id, a.tieneFoto]), [[id, true]]);
    const [enDirectorio] = (await p.listarTrabajadores(supervisor, { estatus: "todos", q: "trabajador 3" })).trabajadores;
    assert.equal(enDirectorio.estatus, "ACTIVO");
    assert.equal(enDirectorio.tieneFoto, true);

    // NSS, CURP y documentos: no salen del servidor, ni sus nombres.
    const exp = await p.obtenerExpediente(supervisor, id);
    assert.equal(exp.datosReservados, false);
    assert.equal(exp.nss, null);
    assert.equal(exp.curp, null);
    assert.equal(exp.contratoNombre, null);
    assert.equal(exp.ineFrenteNombre, null);
    assert.deepEqual(exp.documentos, { foto: true, "ine-frente": false, "ine-reverso": false, csf: false, "comprobante-domicilio": false, contrato: false });
    assert.ok(!JSON.stringify(exp).includes(nss(3)) && !JSON.stringify(exp).includes(curp(3)));
    // Tampoco se le puede buscar por ellos (revelaría el dato).
    assert.equal((await p.listarTrabajadores(supervisor, { estatus: "todos", q: nss(3) })).trabajadores.length, 0);
    assert.equal((await p.listarTrabajadores(supervisor, { estatus: "todos", q: curp(3).slice(0, 10) })).trabajadores.length, 0);

    // Ni capturarlos ni cargar documentos; editar lo demás no borra lo reservado.
    await assert.rejects(p.editarTrabajador(supervisor, id, { nombre: "Trabajador 3 Ficticio", nss: nss(4) }), /solo los capturan Administración o Dirección/);
    await assert.rejects(p.crearTrabajador(supervisor, { nombre: "Nuevo Ficticio", curp: curp(4), proyectoId: PROYECTO }), /solo los capturan Administración o Dirección/);
    await assert.rejects(p.guardarDocumentos(supervisor, id, { contrato: { bytes: PDF, nombre: "c.pdf" } }), /solo los cargan Administración o Dirección/);
    await p.editarTrabajador(supervisor, id, { nombre: "Trabajador 3 Ficticio", puesto: "Fierrero" });
    const enBd = await db.trabajador.findUniqueOrThrow({ where: { id }, select: { puesto: true, nss: true, curp: true } });
    assert.deepEqual(enBd, { puesto: "Fierrero", nss: nss(3), curp: curp(3) });
    // La bitácora de su edición no copia el NSS ni la CURP.
    const ultima = await db.registroAuditoria.findFirstOrThrow({ where: { entidadId: id, usuarioId: supervisor.id }, orderBy: { createdAt: "desc" }, select: { valorAnterior: true, valorNuevo: true } });
    assert.ok(!JSON.stringify(ultima).includes(nss(3)));

    // Administrador y Director: todo.
    for (const quien of [admin, director]) {
      const e = await p.obtenerExpediente(quien, id);
      assert.equal(e.datosReservados, true);
      assert.equal(e.nss, nss(3));
      assert.equal(e.curp, curp(3));
      assert.equal(e.contratoNombre, "contrato-ficticio.pdf");
      assert.equal(e.documentos.contrato, true);
      assert.equal((await p.listarTrabajadores(quien, { estatus: "todos", q: nss(3) })).trabajadores.length, 1);
    }
  });
});

describe("Documentos del expediente", () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
  const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 4, 5, 6]);
  const PDF = new TextEncoder().encode("%PDF-1.4 contrato ficticio");

  async function pedir(usuarioId: string | null, trabajadorId: string, tipo: string) {
    if (usuarioId) await iniciarSesionSimulada(usuarioId);
    else cerrarSesionSimulada();
    try {
      const r = await GET(new Request(`http://localhost/api/personal-obra/${trabajadorId}/archivo/${tipo}`), { params: Promise.resolve({ id: trabajadorId, tipo }) });
      return r.status;
    } catch (error) {
      // El almacenamiento simulado no firma URLs: llegar aquí significa que
      // pasó todas las verificaciones de acceso.
      if (/URL firmada/.test(String((error as Error).message))) return "autorizado";
      throw error;
    }
  }

  test("la INE completa y la foto recortada se guardan por separado; formato y tamaño se validan", async () => {
    const { id } = await alta(admin, 6);
    await p.guardarDocumentos(director, id, { "ine-frente": { bytes: PNG, nombre: "ine.png" }, foto: { bytes: JPG, nombre: "foto.jpg" } });
    await p.guardarDocumentos(admin, id, { contrato: { bytes: PDF, nombre: "contrato.pdf" } });
    await p.guardarDocumentos(admin, id, { csf: { bytes: PDF, nombre: "csf.pdf" } });
    await p.guardarDocumentos(admin, id, { "comprobante-domicilio": { bytes: JPG, nombre: "recibo-luz.jpg" } });
    const t = await db.trabajador.findUniqueOrThrow({ where: { id } });
    assert.ok(t.ineFrenteRef && t.fotoRef && t.contratoRef && t.csfRef && t.comprobanteDomicilioRef);
    assert.equal(t.csfNombre, "csf.pdf");
    assert.equal(t.comprobanteDomicilioNombre, "recibo-luz.jpg");
    assert.notEqual(t.ineFrenteRef, t.fotoRef);
    assert.match(t.ineFrenteRef, new RegExp(`^personal-obra/${EMPRESA}/${id}/ine-frente-[0-9a-f]+\\.png$`));
    assert.match(t.fotoRef, /\/foto-[0-9a-f]+\.jpg$/);
    assert.equal(t.contratoNombre, "contrato.pdf");
    const exp = await p.obtenerExpediente(admin, id);
    assert.deepEqual(exp.documentos, { foto: true, "ine-frente": true, "ine-reverso": false, csf: true, "comprobante-domicilio": true, contrato: true });
    for (const ref of ["fotoRef", "ineFrenteRef", "ineReversoRef", "csfRef", "comprobanteDomicilioRef", "contratoRef"]) assert.ok(!(ref in exp), ref);
    // Reemplazar un documento borra el anterior del almacenamiento y deja el nuevo.
    await p.guardarDocumentos(admin, id, { csf: { bytes: PDF, nombre: "csf-2026.pdf" } });
    const t2 = await db.trabajador.findUniqueOrThrow({ where: { id } });
    assert.notEqual(t2.csfRef, t.csfRef);
    assert.equal(t2.csfNombre, "csf-2026.pdf");

    await assert.rejects(p.guardarDocumentos(admin, id, { "ine-frente": { bytes: PDF, nombre: "ine.pdf" } }), /imagen JPG o PNG/);
    await assert.rejects(p.guardarDocumentos(admin, id, { contrato: { bytes: new TextEncoder().encode("hola"), nombre: "x.txt" } }), /JPG o PNG, o un PDF/);
    const grande = new Uint8Array(4 * 1024 * 1024 + 1);
    grande.set(PDF);
    await assert.rejects(p.guardarDocumentos(admin, id, { contrato: { bytes: grande, nombre: "grande.pdf" } }), /más de 4 MB/);
    await assert.rejects(p.guardarDocumentos(adminAjeno, id, { contrato: { bytes: PDF, nombre: "c.pdf" } }), /no existe o no pertenece/);
  });

  test("por URL directa: la foto para quien ve al trabajador; INE, CSF, comprobante y contrato solo Administrador y Director", async () => {
    const enSuObra = (await alta(admin, 7)).id;
    const enOtraObra = (await alta(admin, 8, OBRA_B)).id;
    for (const id of [enSuObra, enOtraObra]) {
      await p.guardarDocumentos(admin, id, { "ine-frente": { bytes: PNG, nombre: "ine.png" }, foto: { bytes: JPG, nombre: "f.jpg" } });
      await p.guardarDocumentos(admin, id, { "ine-reverso": { bytes: JPG, nombre: "r.jpg" } });
      await p.guardarDocumentos(admin, id, { contrato: { bytes: PDF, nombre: "c.pdf" } });
      await p.guardarDocumentos(admin, id, { csf: { bytes: PDF, nombre: "csf.pdf" } });
      await p.guardarDocumentos(admin, id, { "comprobante-domicilio": { bytes: PDF, nombre: "dom.pdf" } });
    }
    for (const tipo of ["ine-frente", "ine-reverso", "csf", "comprobante-domicilio", "contrato", "foto"]) {
      assert.equal(await pedir(null, enSuObra, tipo), 401, `sin sesión ${tipo}`);
      assert.equal(await pedir(adminAjeno.id, enSuObra, tipo), 404, `Empresa ajena ${tipo}`);
      assert.equal(await pedir(supervisor.id, enOtraObra, tipo), 404, `Supervisor fuera de su obra ${tipo}`);
      // En su obra el Supervisor abre la foto; el resto es reservado (como si no existiera).
      assert.equal(await pedir(supervisor.id, enSuObra, tipo), tipo === "foto" ? "autorizado" : 404, `Supervisor en su obra ${tipo}`);
      assert.equal(await pedir(director.id, enOtraObra, tipo), "autorizado", `Director ${tipo}`);
      assert.equal(await pedir(admin.id, enOtraObra, tipo), "autorizado", `Administrador ${tipo}`);
    }
    assert.equal(await pedir(admin.id, enSuObra, "otro"), 404);
    // Sin el módulo para la Empresa: 403, aunque sea Administrador.
    await db.empresaModulo.updateMany({ where: { empresaId: EMPRESA }, data: { habilitado: false } });
    assert.equal(await pedir(admin.id, enSuObra, "contrato"), 403);
  });
});
