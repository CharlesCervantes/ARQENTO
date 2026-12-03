// Administración interna por obra y monto real al liquidar (diciembre 2026),
// contra PostgreSQL REAL. Cifras y personas ficticias; los porcentajes de
// Villas (28.5 % y 6.5 %) son los datos de prueba del requerimiento.
import { after, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/server/db";
import { crearProyecto, editarProyecto } from "@/lib/server/control-de-obra/proyectos";
import {
  obtenerAdministracionInterna,
  resolverCoincidenciaAdministracionInterna,
  sincronizarAdministracionInternaSemanaTx,
} from "@/lib/server/reporte-general/administracion-interna";
import { liquidarMovimiento } from "@/lib/server/reporte-general/liquidar";
import { obtenerReporteSemana } from "@/lib/server/reporte-general/queries";
import { obtenerResumenFinancieroContratistas } from "@/lib/server/control-de-obra/recibos";
import { cerrarSemana, reabrirSemana } from "@/lib/server/control-de-obra/cierre-semana";
import { emitirEstimacion } from "@/lib/server/control-de-obra/estimacion-cliente";
import { guardarAvanceSemanal, cambiarEstatusAprobacionAvance } from "@/lib/server/control-de-obra/avance";
import { asignarConcepto, crearContratoContratista } from "@/lib/server/control-de-obra/estructura-contractual";
import { puedeGestionarAdministracionInterna } from "@/lib/server/permisos";
import { usuarioDePrueba } from "../helpers/usuarios";
import { BENEFICIARIO, EMPRESA, PROYECTO, SEMANA, admin, baseLimpiaConDatos, supervisor } from "./apoyo/base";

const ANDRES = BENEFICIARIO;
const CHARLES = "benef-charles";
const S42 = "semana-ai-42";
const S43 = "semana-ai-43";
const C = "concepto-ai";
// Semana 41 (SEMANA) empieza el lunes 5-oct-2026.
const DESDE_41 = "2026-10-05";
const DESDE_42 = "2026-10-12";
const director = { ...usuarioDePrueba({ rol: "DIRECTOR", empresaId: EMPRESA }), id: "usuario-director-ai" };
const sup = { ...usuarioDePrueba({ rol: "SUPERVISOR", empresaId: EMPRESA }), id: supervisor.id };

after(() => db.$disconnect());
beforeEach(async () => {
  await baseLimpiaConDatos();
  await db.usuario.create({ data: { id: director.id, nombre: "Director Prueba", email: "director-ai@prueba.invalid", passwordHash: "sin-acceso", rol: "DIRECTOR", empresaId: EMPRESA } });
  await db.beneficiario.create({ data: { id: CHARLES, empresaId: EMPRESA, tipo: "ADMINISTRACION", nombre: "Charles (ficticio)" } });
  await db.proyecto.update({
    where: { id: PROYECTO },
    data: { esquemaContractual: "ADMINISTRACION", porcentajeAdministracionDefault: 20 },
  });
  await db.semana.createMany({
    data: [
      { id: S42, empresaId: EMPRESA, numero: 42, anio: 2026, fechaInicio: new Date(Date.UTC(2026, 9, 12)), fechaFin: new Date(Date.UTC(2026, 9, 17)) },
      { id: S43, empresaId: EMPRESA, numero: 43, anio: 2026, fechaInicio: new Date(Date.UTC(2026, 9, 19)), fechaFin: new Date(Date.UTC(2026, 9, 24)) },
    ],
  });
  const partida = await db.partida.create({ data: { proyectoId: PROYECTO, nombre: "Obra civil" } });
  await db.concepto.create({ data: { id: C, partidaId: partida.id, descripcion: "M2 de construcción", unidad: "M2", cantidadContratada: 5000, precioUnitarioContratista: 100 } });
  const k = await crearContratoContratista(admin, PROYECTO, { nombreNuevoContratista: "Contratista ficticio", descripcion: "Prueba" });
  await asignarConcepto(admin, k.id, { conceptoId: C });
});

const config = (semanaDesde: string, participantes: [string, string][]) =>
  JSON.stringify({ semanaDesde, participantes: participantes.map(([beneficiarioId, porcentaje]) => ({ beneficiarioId, porcentaje })) });

const datosProyecto = (extra: Record<string, unknown> = {}) => ({
  nombre: "Obra Prueba",
  tipo: "FORMAL",
  esquemaContractual: "ADMINISTRACION",
  porcentajeAdministracionDefault: "20",
  ...extra,
});

const configurar = (participantes: [string, string][], semanaDesde = DESDE_41, usuario = admin) =>
  editarProyecto(usuario, PROYECTO, datosProyecto(), false, config(semanaDesde, participantes));

// Estimación General de la semana: 500 M2 × $100 = $50,000 + 20 % = $10,000 de administración.
async function emitirGeneral(semanaId: string, cantidad = 500) {
  await guardarAvanceSemanal(admin, PROYECTO, { semanaId, filas: [{ conceptoId: C, cantidadEjecutada: cantidad }] });
  await cambiarEstatusAprobacionAvance(admin, C, semanaId, "APROBADO");
  await cerrarSemana(admin, PROYECTO, semanaId);
  const capas = await db.estimacionClienteCapa.findMany({ where: { estimacionCliente: { proyectoId: PROYECTO, semanaId } } });
  const general = capas.find((c) => c.capa === "OPERATIVO")!;
  await emitirEstimacion(admin, general.id, false);
  return { general: await db.estimacionClienteCapa.findUniqueOrThrow({ where: { id: general.id } }), privado: capas.find((c) => c.capa === "PRIVADO")! };
}

const pagosAI = (semanaId?: string) =>
  db.movimientoSemanal.findMany({
    where: { origen: "ADMINISTRACION_INTERNA", ...(semanaId && { semanaId }) },
    include: { beneficiarioProyecto: { select: { beneficiarioId: true } } },
    orderBy: { montoFinSemana: "desc" },
  });
const importe = (m: { montoEntreSemana: unknown; montoFinSemana: unknown }) => Number(m.montoEntreSemana) + Number(m.montoFinSemana);
const obra = async (semanaId: string) => (await obtenerReporteSemana(EMPRESA, semanaId)).find((o) => o.proyecto.id === PROYECTO)!;
const liquidar = (id: string, montoPagado: string, pendienteMostrado: string, extra: Record<string, unknown> = {}, fechaPago = "2026-10-09") =>
  liquidarMovimiento(admin, id, { fechaPago, metodoPago: "TRANSFERENCIA" }, { montoPagado, pendienteMostrado, ...extra });
const sincronizar = (semanaId: string) =>
  db.$transaction((tx) => sincronizarAdministracionInternaSemanaTx(tx, { empresaId: EMPRESA, usuarioId: admin.id }, PROYECTO, semanaId));

describe("Formulario de proyecto", () => {
  test("crear y editar aceptan el mismo conjunto de campos; una obra se guarda sin reparto", async () => {
    const campos = {
      ...datosProyecto({ nombre: "Obra nueva", cliente: "Cliente ficticio", ubicacion: "Ciudad", numeroContrato: "C-1" }),
      descripcion: "Descripción",
      notas: "Notas al crear",
      fechaInicio: "2026-10-05",
      supervisorUsuarioId: sup.id,
      porcentajeAdministracionPrivadoDefault: "18",
    };
    const creado = await crearProyecto(admin, campos, config(DESDE_41, []));
    const leido = await db.proyecto.findUniqueOrThrow({ where: { id: creado.id } });
    assert.equal(leido.notas, "Notas al crear");
    assert.equal(leido.supervisorUsuarioId, sup.id);
    assert.equal(Number(leido.porcentajeAdministracionDefault), 20);
    assert.ok(await db.accesoObra.findFirst({ where: { proyectoId: creado.id, usuarioId: sup.id } }), "el supervisor responsable ve la obra");
    assert.equal(await db.administracionInternaVersion.count({ where: { proyectoId: creado.id } }), 0, "sin reparto no crea configuración");

    await editarProyecto(admin, creado.id, { ...campos, notas: "Notas editadas" }, false, config(DESDE_41, []));
    assert.equal((await db.proyecto.findUniqueOrThrow({ where: { id: creado.id } })).notas, "Notas editadas");
    assert.equal(await db.administracionInternaVersion.count({ where: { proyectoId: creado.id } }), 0);
  });

  test("crear con reparto; editar sin cambios no crea otra versión; la imagen de portada se conserva", async () => {
    await db.proyecto.update({ where: { id: PROYECTO }, data: { imagenRef: "proyectos/x/portada.jpg", imagenNombre: "portada.jpg" } });
    await configurar([[ANDRES, "28.5"], [CHARLES, "6.5"]]);
    await configurar([[CHARLES, "6.5"], [ANDRES, "28.50"]]);
    assert.equal(await db.administracionInternaVersion.count(), 1);
    const p = await db.proyecto.findUniqueOrThrow({ where: { id: PROYECTO } });
    assert.equal(p.imagenRef, "proyectos/x/portada.jpg", "editar no toca la imagen existente");
    const leida = await obtenerAdministracionInterna(admin, PROYECTO);
    assert.equal(leida.historial.length, 1);
    assert.deepEqual(leida.historial[0].participantes.map((x) => [x.nombre, x.porcentaje]), [["Andrés (ficticio)", 28.5], ["Charles (ficticio)", 6.5]]);
  });

  test("validaciones en servidor: > 0, sin duplicados, suma ≤ 100 %, solo Administración activa de la empresa", async () => {
    await assert.rejects(configurar([[ANDRES, "0"]]), /mayor a 0/);
    await assert.rejects(configurar([[ANDRES, "10"], [ANDRES, "5"]]), /más de una vez/);
    await assert.rejects(configurar([[ANDRES, "60"], [CHARLES, "40.01"]]), /superar el 100/);
    const contratista = await db.beneficiario.create({ data: { empresaId: EMPRESA, tipo: "CONTRATISTA", nombre: "Contratista X" } });
    await assert.rejects(configurar([[contratista.id, "5"]]), /beneficiario activo de Administración/);
    await db.beneficiario.update({ where: { id: CHARLES }, data: { activo: false } });
    await assert.rejects(configurar([[CHARLES, "5"]]), /beneficiario activo de Administración/);
    assert.equal(await db.administracionInternaVersion.count(), 0);
    // Un error en la configuración no guarda tampoco el resto del proyecto.
    await assert.rejects(editarProyecto(admin, PROYECTO, datosProyecto({ nombre: "Cambio" }), false, config(DESDE_41, [[ANDRES, "0"]])));
    assert.equal((await db.proyecto.findUniqueOrThrow({ where: { id: PROYECTO } })).nombre, "Obra Prueba");
    await configurar([[ANDRES, "100"]]);
    assert.equal(await db.administracionInternaVersion.count(), 1);
  });

  test("permisos: Administrador y Director gestionan; Supervisor y Master no", async () => {
    assert.equal(puedeGestionarAdministracionInterna(admin), true);
    assert.equal(puedeGestionarAdministracionInterna(director), true);
    assert.equal(puedeGestionarAdministracionInterna(sup), false);
    assert.equal(puedeGestionarAdministracionInterna(usuarioDePrueba({ rol: "MASTER" })), false);
    await assert.rejects(obtenerAdministracionInterna(sup, PROYECTO), /permiso/);
    await assert.rejects(configurar([[ANDRES, "10"]], DESDE_41, sup), /permiso/);
    await configurar([[ANDRES, "10"]], DESDE_41, director);
    assert.equal((await db.administracionInternaVersion.findFirstOrThrow()).creadoPorId, director.id);
  });
});

describe("Pagos de administración interna", () => {
  test("Villas: emitir la General genera $2,850 y $650 pendientes; el 65 % no genera pago; se suma una sola vez", async () => {
    await configurar([[ANDRES, "28.5"], [CHARLES, "6.5"]]);
    assert.equal((await pagosAI()).length, 0, "configurar sin estimación emitida no crea pagos");

    // Cerrar la semana (diciembre 2026) ya manda la administración al Reporte
    // General, con la General en borrador como base preliminar.
    await guardarAvanceSemanal(admin, PROYECTO, { semanaId: SEMANA, filas: [{ conceptoId: C, cantidadEjecutada: 500 }] });
    await cambiarEstatusAprobacionAvance(admin, C, SEMANA, "APROBADO");
    await cerrarSemana(admin, PROYECTO, SEMANA);
    const preliminares = await pagosAI(SEMANA);
    assert.deepEqual(preliminares.map((m) => [m.beneficiarioProyecto.beneficiarioId, importe(m), m.estatusPago]), [
      [ANDRES, 2850, "PENDIENTE_PAGO"],
      [CHARLES, 650, "PENDIENTE_PAGO"],
    ]);
    assert.equal((preliminares[0].estimacionesOrigen as { tipo: string }[])[0].tipo, "PRELIMINAR");
    const enReporte = (await obra(SEMANA)).administracion.find((f) => f.origen === "ADMINISTRACION_INTERNA")!;
    assert.equal(enReporte.administracionInterna!.estimaciones[0].preliminar, true);

    const capas = await db.estimacionClienteCapa.findMany({ where: { estimacionCliente: { proyectoId: PROYECTO, semanaId: SEMANA } } });
    await emitirEstimacion(admin, capas.find((c) => c.capa === "OPERATIVO")!.id, false);
    const general = await db.estimacionClienteCapa.findFirstOrThrow({ where: { capa: "OPERATIVO", estatus: "EMITIDA" } });
    assert.equal(Number(general.montoAdministracionTrabajos) + Number(general.montoAdministracionGastos), 10000);

    const pagos = await pagosAI(SEMANA);
    assert.deepEqual(pagos.map((m) => [m.beneficiarioProyecto.beneficiarioId, importe(m), m.estatusAprobacion, m.estatusPago]), [
      [ANDRES, 2850, "APROBADO", "PENDIENTE_PAGO"],
      [CHARLES, 650, "APROBADO", "PENDIENTE_PAGO"],
    ]);
    assert.deepEqual([Number(pagos[0].baseAdministracion), Number(pagos[0].porcentajeAdministracionInterna)], [10000, 28.5]);
    assert.deepEqual(pagos[0].estimacionesOrigen, [{ id: general.id, tipo: "ARQENTO", numero: general.numero, administracion: 10000 }]);

    // Emitir Privado no genera nada más; repetir la generación tampoco.
    await emitirEstimacion(admin, capas.find((c) => c.capa === "PRIVADO")!.id, false);
    assert.deepEqual(await sincronizar(SEMANA), { base: 10000, creados: 0, actualizados: 0, cancelados: 0, conDiferencia: 0, enRevision: 0, importadasSinBase: 0 });
    assert.equal((await pagosAI()).length, 2);

    const o = await obra(SEMANA);
    const filas = o.administracion.filter((f) => f.origen === "ADMINISTRACION_INTERNA");
    assert.equal(filas.length, 2);
    assert.equal(filas.find((f) => f.nombre.startsWith("Andrés"))!.administracionInterna!.porcentaje, 28.5);
    const contratistas = o.contratistas.reduce((t, f) => t + f.montoFinSemana, 0);
    assert.equal(o.totalSemana, contratistas + 3500, "la administración interna se suma una sola vez");
    assert.equal(o.pendienteSemana, contratistas + 3500);
  });

  test("la configuración guardada después de emitir genera los pagos de las semanas ya emitidas desde su vigencia", async () => {
    await emitirGeneral(SEMANA);
    await emitirGeneral(S42);
    assert.equal((await pagosAI()).length, 0);
    await configurar([[ANDRES, "28.5"]], DESDE_42);
    assert.deepEqual((await pagosAI()).map((m) => [m.semanaId, importe(m)]), [[S42, 2850]], "la semana 41 queda sin reparto");
  });

  test("cambio de porcentajes desde una semana posterior: conserva la anterior y protege lo liquidado", async () => {
    await configurar([[ANDRES, "28.5"], [CHARLES, "6.5"]]);
    await emitirGeneral(SEMANA);
    await emitirGeneral(S42);
    const [andres41] = (await pagosAI(SEMANA)).filter((m) => m.beneficiarioProyecto.beneficiarioId === ANDRES);
    await liquidar(andres41.id, "2850", "2850.00");

    // Desde la 42: Andrés 30 %, Charles sale del reparto.
    await configurar([[ANDRES, "30"]], DESDE_42);
    assert.equal(await db.administracionInternaVersion.count(), 2);
    const s41 = await pagosAI(SEMANA);
    assert.deepEqual(s41.map((m) => importe(m)), [2850, 650], "la semana 41 conserva su configuración");
    const s42 = await db.movimientoSemanal.findMany({ where: { origen: "ADMINISTRACION_INTERNA", semanaId: S42 }, include: { beneficiarioProyecto: true } });
    const a42 = s42.find((m) => m.beneficiarioProyecto.beneficiarioId === ANDRES)!;
    const c42 = s42.find((m) => m.beneficiarioProyecto.beneficiarioId === CHARLES)!;
    assert.deepEqual([importe(a42), a42.estatusAprobacion], [3000, "APROBADO"]);
    assert.deepEqual([c42.estatusAprobacion, importe(c42)], ["CANCELADO", 0], "se cancela, no se borra");
    assert.equal((await obra(S42)).administracion.filter((f) => f.origen === "ADMINISTRACION_INTERNA").length, 1);

    // Cambio que alcanza a la 41 ya liquidada: el importe no se toca, la diferencia queda visible.
    await configurar([[ANDRES, "20"], [CHARLES, "6.5"]], DESDE_41);
    const andres41Despues = await db.movimientoSemanal.findUniqueOrThrow({ where: { id: andres41.id } });
    assert.deepEqual([importe(andres41Despues), Number(andres41Despues.importeRecalculado), Number(andres41Despues.montoPagado)], [2850, 2000, 2850]);
    const fila = (await obra(SEMANA)).administracion.find((f) => f.movimientoId === andres41.id)!;
    assert.equal(fila.administracionInterna!.importeRecalculado, 2000);
    // La 42 sigue con su propia versión (desde la 42).
    assert.equal(importe(await db.movimientoSemanal.findUniqueOrThrow({ where: { id: a42.id } })), 3000);
  });

  test("semana sin estimación General o sin administración: no genera pagos", async () => {
    await configurar([[ANDRES, "28.5"]]);
    assert.deepEqual(await sincronizar(S43), { base: 0, creados: 0, actualizados: 0, cancelados: 0, conDiferencia: 0, enRevision: 0, importadasSinBase: 0 });
    await db.proyecto.update({ where: { id: PROYECTO }, data: { porcentajeAdministracionDefault: 0 } });
    const { general } = await emitirGeneral(SEMANA);
    assert.equal(Number(general.montoAdministracionTrabajos), 0);
    assert.equal((await pagosAI()).length, 0);
  });

  // Pago manual de la MISMA administración (misma persona, obra, semana e
  // importe), ya liquidado: se conserva íntegro y el automático queda en
  // revisión, fuera del pendiente y sin Liquidar.
  test("pago manual de la misma administración ya liquidado: el automático queda en revisión", async () => {
    const bp = await db.beneficiarioProyecto.create({ data: { beneficiarioId: ANDRES, proyectoId: PROYECTO, puesto: "Supervisión" } });
    const manual = await db.movimientoSemanal.create({
      data: {
        beneficiarioProyectoId: bp.id, semanaId: SEMANA, origen: "MANUAL", montoFinSemana: 2850, estatusAprobacion: "APROBADO",
        estatusPago: "LIQUIDADO", fechaPago: new Date(Date.UTC(2026, 9, 9)), enviadoPorId: admin.id,
      },
    });
    const manualAntes = JSON.stringify(manual);
    await configurar([[ANDRES, "28.5"]]);
    await emitirGeneral(SEMANA);
    const [generado] = await pagosAI(SEMANA);
    assert.equal(generado.beneficiarioProyectoId, bp.id, "usa la participación existente");
    assert.deepEqual(
      [importe(generado), generado.estatusAprobacion, generado.estatusPago, generado.posibleDuplicado, generado.pagoManualCoincidenteId],
      [2850, "PENDIENTE_VALIDACION", "SIN_MOVIMIENTO", true, manual.id]
    );
    assert.equal(JSON.stringify(await db.movimientoSemanal.findUniqueOrThrow({ where: { id: manual.id } })), manualAntes, "el pago manual no cambia");

    const o = await obra(SEMANA);
    const fila = o.administracion.find((f) => f.movimientoId === generado.id)!;
    assert.deepEqual([fila.administracionInterna!.enRevision, fila.administracionInterna!.pagoManual?.importe, fila.administracionInterna!.pagoManual?.estatusPago], [true, 2850, "LIQUIDADO"]);
    const contratistasPendiente = o.contratistas.reduce((t, x) => t + (x.estatusPago === "PENDIENTE_PAGO" ? x.montoFinSemana : 0), 0);
    assert.equal(o.pendienteSemana, contratistasPendiente, "en revisión no aumenta el pendiente");
    await assert.rejects(liquidar(generado.id, "2850", "2850.00"), /aprobado/);

    // Repetir no duplica ni lo saca de revisión.
    assert.equal((await sincronizar(SEMANA)).enRevision, 1);
    assert.equal((await pagosAI(SEMANA)).length, 1);

    // «Es el mismo pago»: se cancela el automático (no se borra) y no vuelve.
    await resolverCoincidenciaAdministracionInterna(admin, generado.id, "MISMO_PAGO");
    await sincronizar(SEMANA);
    const resuelto = await db.movimientoSemanal.findUniqueOrThrow({ where: { id: generado.id } });
    assert.deepEqual([resuelto.estatusAprobacion, resuelto.coincidenciaRevisada], ["CANCELADO", true]);
    assert.equal((await obra(SEMANA)).administracion.some((f) => f.movimientoId === generado.id), false);
    assert.equal(JSON.stringify(await db.movimientoSemanal.findUniqueOrThrow({ where: { id: manual.id } })), manualAntes);
  });

  test("«Son pagos distintos»: el automático pasa a Pendiente de pago y no se vuelve a marcar", async () => {
    const bp = await db.beneficiarioProyecto.create({ data: { beneficiarioId: ANDRES, proyectoId: PROYECTO } });
    await db.movimientoSemanal.create({
      data: { beneficiarioProyectoId: bp.id, semanaId: SEMANA, origen: "MANUAL", montoFinSemana: 2850, estatusAprobacion: "APROBADO", estatusPago: "PENDIENTE_PAGO", enviadoPorId: admin.id },
    });
    await configurar([[ANDRES, "28.5"]]);
    await emitirGeneral(SEMANA);
    const [generado] = await pagosAI(SEMANA);
    await assert.rejects(resolverCoincidenciaAdministracionInterna(sup, generado.id, "PAGOS_DISTINTOS"), /permiso/);
    await resolverCoincidenciaAdministracionInterna(admin, generado.id, "PAGOS_DISTINTOS");
    await sincronizar(SEMANA);
    const d = await db.movimientoSemanal.findUniqueOrThrow({ where: { id: generado.id } });
    assert.deepEqual([d.estatusAprobacion, d.estatusPago, d.posibleDuplicado], ["APROBADO", "PENDIENTE_PAGO", false]);
    await liquidar(generado.id, "2850", "2850.00");
  });

  // Mismo persona, obra y semana pero otro concepto (otro importe), y una
  // reposición: conviven con el reparto sin marcarlo.
  test("pago manual de otro concepto y reposición de la misma persona: conviven sin revisión", async () => {
    const bp = await db.beneficiarioProyecto.create({ data: { beneficiarioId: ANDRES, proyectoId: PROYECTO } });
    const otro = await db.movimientoSemanal.create({
      data: { beneficiarioProyectoId: bp.id, semanaId: SEMANA, origen: "MANUAL", montoFinSemana: 1200, estatusAprobacion: "APROBADO", estatusPago: "PENDIENTE_PAGO", enviadoPorId: admin.id },
    });
    await db.movimientoSemanal.create({
      data: { beneficiarioProyectoId: bp.id, semanaId: SEMANA, origen: "REPOSICION_GASTOS", montoFinSemana: 2850, estatusAprobacion: "APROBADO", estatusPago: "PENDIENTE_PAGO", enviadoPorId: admin.id },
    });
    await configurar([[ANDRES, "28.5"]]);
    await emitirGeneral(SEMANA);
    const [generado] = await pagosAI(SEMANA);
    assert.deepEqual([generado.estatusAprobacion, generado.estatusPago, generado.posibleDuplicado], ["APROBADO", "PENDIENTE_PAGO", false]);
    const o = await obra(SEMANA);
    const andres = o.administracion.filter((f) => f.nombre.startsWith("Andrés"));
    assert.equal(andres.length, 3, "manual, reposición y administración interna, cada uno en su fila");
    assert.ok(o.pendienteSemana >= 1200 + 2850 + 2850);
    assert.equal(importe(await db.movimientoSemanal.findUniqueOrThrow({ where: { id: otro.id } })), 1200);
  });

  // Estimación General importada (antes de ARQENTO): renglón Administración =
  // importe − Σ base de sus conceptos importados. Cifras de la Est. 42 de Villas.
  test("estimación General importada: base $21,237.30 → $6,052.63 y $1,380.42, folio 42", async () => {
    await db.estimacionExterna.create({ data: { empresaId: EMPRESA, proyectoId: PROYECTO, semanaId: SEMANA, capa: "OPERATIVO", numero: 42, importe: 162819.3, iva: 0, importeNeto: 162819.3, origen: "prueba" } });
    await db.estimadoCapaConcepto.create({ data: { empresaId: EMPRESA, proyectoId: PROYECTO, conceptoId: C, semanaId: SEMANA, capa: "OPERATIVO", cantidad: 1, importeBase: 141582, origen: "prueba", historicoImportado: true, registradoPorId: admin.id } });
    await configurar([[ANDRES, "28.5"], [CHARLES, "6.5"]]);
    const pagos = await pagosAI(SEMANA);
    assert.deepEqual(pagos.map((m) => [m.beneficiarioProyecto.beneficiarioId, importe(m), Number(m.baseAdministracion)]), [[ANDRES, 6052.63, 21237.3], [CHARLES, 1380.42, 21237.3]]);
    assert.deepEqual((pagos[0].estimacionesOrigen as { numero: number; tipo: string }[]).map((e) => [e.tipo, e.numero]), [["IMPORTADA", 42]]);
    await configurar([[CHARLES, "6.5"], [ANDRES, "28.5"]]);
    assert.equal((await pagosAI()).length, 2, "repetir el guardado no duplica");
    assert.deepEqual(await sincronizar(SEMANA), { base: 21237.3, creados: 0, actualizados: 0, cancelados: 0, conDiferencia: 0, enRevision: 0, importadasSinBase: 0 });
  });

  test("estimación importada sin base en algún concepto: no se adivina, no genera pago", async () => {
    await db.estimacionExterna.create({ data: { empresaId: EMPRESA, proyectoId: PROYECTO, semanaId: SEMANA, capa: "OPERATIVO", numero: 42, importe: 1000, iva: 0, importeNeto: 1000, origen: "prueba" } });
    await db.estimadoCapaConcepto.create({ data: { empresaId: EMPRESA, proyectoId: PROYECTO, conceptoId: C, semanaId: SEMANA, capa: "OPERATIVO", cantidad: 1, importeBase: null, origen: "prueba", historicoImportado: true, registradoPorId: admin.id } });
    await configurar([[ANDRES, "28.5"]]);
    assert.equal((await pagosAI()).length, 0);
    assert.equal((await sincronizar(SEMANA)).importadasSinBase, 1);
  });

  test("al cierre: reabrir y volver a cerrar recalcula la administración preliminar (sin pagos)", async () => {
    await configurar([[ANDRES, "28.5"], [CHARLES, "6.5"]]);
    await guardarAvanceSemanal(admin, PROYECTO, { semanaId: SEMANA, filas: [{ conceptoId: C, cantidadEjecutada: 500 }] });
    await cambiarEstatusAprobacionAvance(admin, C, SEMANA, "APROBADO");
    await cerrarSemana(admin, PROYECTO, SEMANA);
    assert.deepEqual((await pagosAI(SEMANA)).map(importe), [2850, 650]);
    await reabrirSemana(admin, PROYECTO, SEMANA, "Corregir avance");
    assert.deepEqual((await pagosAI(SEMANA)).map(importe), [2850, 650], "reabrir no cambia nada hasta volver a cerrar");
    await guardarAvanceSemanal(admin, PROYECTO, { semanaId: SEMANA, filas: [{ conceptoId: C, cantidadEjecutada: 400 }] });
    await cambiarEstatusAprobacionAvance(admin, C, SEMANA, "APROBADO");
    await cerrarSemana(admin, PROYECTO, SEMANA);
    // 400 × $100 = $40,000 + 20 % = $8,000 de administración.
    assert.deepEqual((await pagosAI(SEMANA)).map(importe), [2280, 520]);
  });

  test("al cierre: una obra sin reparto configurado no genera administración", async () => {
    await guardarAvanceSemanal(admin, PROYECTO, { semanaId: SEMANA, filas: [{ conceptoId: C, cantidadEjecutada: 500 }] });
    await cambiarEstatusAprobacionAvance(admin, C, SEMANA, "APROBADO");
    await cerrarSemana(admin, PROYECTO, SEMANA);
    assert.equal((await pagosAI()).length, 0);
  });

  test("configurar el reparto después de cerrar (arranque desde la semana 49) genera la administración preliminar", async () => {
    await guardarAvanceSemanal(admin, PROYECTO, { semanaId: SEMANA, filas: [{ conceptoId: C, cantidadEjecutada: 500 }] });
    await cambiarEstatusAprobacionAvance(admin, C, SEMANA, "APROBADO");
    await cerrarSemana(admin, PROYECTO, SEMANA);
    await configurar([[ANDRES, "28.5"]]);
    assert.deepEqual((await pagosAI(SEMANA)).map(importe), [2850]);
  });
});

describe("Liquidar con monto pagado", () => {
  async function pagoAndres() {
    await configurar([[ANDRES, "28.5"]]);
    await emitirGeneral(SEMANA);
    return (await pagosAI(SEMANA))[0];
  }

  test("exacto: liquida; el monto real queda registrado", async () => {
    const m = await pagoAndres();
    await liquidar(m.id, "2850.00", "2850.00");
    const d = await db.movimientoSemanal.findUniqueOrThrow({ where: { id: m.id } });
    assert.deepEqual([d.estatusPago, Number(d.montoPagado), d.resultadoLiquidacion, d.saldoTrasladado], ["LIQUIDADO", 2850, "EXACTO", null]);
  });

  test("mayor: liquida, conserva el importe original y deja visible la diferencia", async () => {
    const m = await pagoAndres();
    await liquidar(m.id, "2900", "2850.00");
    const d = await db.movimientoSemanal.findUniqueOrThrow({ where: { id: m.id } });
    assert.deepEqual([importe(d), Number(d.montoPagado), d.resultadoLiquidacion], [2850, 2900, "MAYOR"]);
    const o = await obra(SEMANA);
    const fila = o.administracion.find((f) => f.movimientoId === m.id)!;
    assert.deepEqual(
      [fila.pago.importeOriginal, fila.pago.montoPagado, fila.pago.diferencia, fila.pago.saldoPendiente],
      [2850, 2900, 50, 0]
    );
    assert.equal(fila.montoFinSemana, 2900, "los totales usan el dinero que realmente salió");
  });

  test("menor sin decisión: no guarda nada", async () => {
    const m = await pagoAndres();
    await assert.rejects(liquidar(m.id, "2000", "2850.00"), /Elige/);
    const d = await db.movimientoSemanal.findUniqueOrThrow({ where: { id: m.id } });
    assert.deepEqual([d.estatusPago, d.montoPagado], ["PENDIENTE_PAGO", null]);
  });

  test("menor + liquidar con este monto: cierra el saldo; la diferencia no cuenta como pagada", async () => {
    const m = await pagoAndres();
    await liquidar(m.id, "2000", "2850.00", { decision: "LIQUIDAR_CON_MONTO" });
    const d = await db.movimientoSemanal.findUniqueOrThrow({ where: { id: m.id } });
    assert.deepEqual([d.estatusPago, Number(d.montoPagado), d.resultadoLiquidacion, d.saldoTrasladado], ["LIQUIDADO", 2000, "MENOR_CERRADO", null]);
    assert.equal(await db.movimientoSemanal.count({ where: { origen: "SALDO_TRASLADADO" } }), 0);
    const fila = (await obra(SEMANA)).administracion.find((f) => f.movimientoId === m.id)!;
    assert.deepEqual([fila.pago.diferencia, fila.pago.saldoPendiente, fila.montoFinSemana], [-850, 0, 2000]);
  });

  test("menor + pasar saldo: la diferencia aparece una sola vez, en la semana siguiente, ligada al original", async () => {
    const m = await pagoAndres();
    await liquidar(m.id, "2000", "2850.00", { decision: "PASAR_SALDO" });
    // Reintento (doble clic): no paga ni traslada otra vez.
    await liquidar(m.id, "2000", "2850.00", { decision: "PASAR_SALDO" });
    const saldos = await db.movimientoSemanal.findMany({ where: { origen: "SALDO_TRASLADADO" } });
    assert.equal(saldos.length, 1);
    assert.deepEqual([saldos[0].semanaId, importe(saldos[0]), saldos[0].estatusPago, saldos[0].movimientoOrigenSaldoId], [S42, 850, "PENDIENTE_PAGO", m.id]);

    const o41 = await obra(SEMANA);
    const f41 = o41.administracion.find((f) => f.movimientoId === m.id)!;
    assert.deepEqual([f41.montoFinSemana, f41.pago.saldoTrasladado, f41.pago.trasladadoA], [2000, 850, "Semana 42 · 2026"]);
    assert.equal(o41.administracion.filter((f) => f.estatusPago === "PENDIENTE_PAGO" && f.origen === "ADMINISTRACION_INTERNA").length, 0);
    const o42 = await obra(S42);
    const f42 = o42.administracion.find((f) => f.origen === "SALDO_TRASLADADO")!;
    assert.deepEqual([f42.montoFinSemana, f42.pago.saldoDe], [850, { semana: "Semana 41 · 2026", importeOriginal: 2850 }]);
    assert.equal(o42.pendienteSemana, 850);

    // El saldo se liquida después como cualquier pago.
    await liquidar(f42.movimientoId!, "850", "850.00", {}, "2026-10-16");
    assert.equal((await db.movimientoSemanal.findUniqueOrThrow({ where: { id: f42.movimientoId! } })).estatusPago, "LIQUIDADO");
  });

  test("validaciones en servidor: monto positivo con dos decimales y saldo vigente", async () => {
    const m = await pagoAndres();
    await assert.rejects(liquidar(m.id, "10.001", "2850.00"), /dos decimales/);
    await assert.rejects(liquidar(m.id, "0", "2850.00"), /mayor a 0|positivo/);
    await assert.rejects(liquidar(m.id, "", "2850.00"), /Captura el monto/);
    await assert.rejects(liquidar(m.id, "2850", "2800.00"), /cambió/);
    await assert.rejects(
      liquidarMovimiento(sup, m.id, { fechaPago: "2026-10-09", metodoPago: "EFECTIVO" }, { montoPagado: "2850" }),
      /permiso/
    );
    assert.equal((await db.movimientoSemanal.findUniqueOrThrow({ where: { id: m.id } })).estatusPago, "PENDIENTE_PAGO");
  });

  test("corte de contratista: Pagado acumulado = dinero real; Acumulado aprobado y Saldo no cambian", async () => {
    await emitirGeneral(SEMANA);
    const corte = await db.movimientoSemanal.findFirstOrThrow({ where: { origen: "CORTE_CONTRATISTA", semanaId: SEMANA } });
    const total = importe(corte);
    const bp = corte.beneficiarioProyectoId;
    const filaCorte = async (semanaId: string) => (await obra(semanaId)).contratistas.find((f) => f.id === bp)!;
    const antes = await filaCorte(SEMANA);
    assert.deepEqual([antes.acumuladoAprobado, antes.pagadoAcumulado], [total, 0]);

    await liquidar(corte.id, String(total - 1000), total.toFixed(2), { decision: "PASAR_SALDO" });
    const saldo = await db.movimientoSemanal.findFirstOrThrow({ where: { origen: "SALDO_TRASLADADO" } });
    const tras = await filaCorte(SEMANA);
    assert.deepEqual([tras.acumuladoAprobado, tras.saldo, tras.pagadoAcumulado], [total, antes.saldo, total - 1000], "el saldo trasladado aún no cuenta como pagado");
    assert.equal((await obtenerResumenFinancieroContratistas(admin, PROYECTO)).get(bp)!.pagadoAcumulado, total - 1000);

    // El saldo se paga con $50 de más: cuenta lo que salió; el abono original, una sola vez.
    await liquidar(saldo.id, "1050", "1000.00", {}, "2026-10-16");
    const fin = await filaCorte(S42);
    assert.deepEqual([fin.acumuladoAprobado, fin.saldo, fin.pagadoAcumulado], [total, antes.saldo, total + 50]);
    assert.equal((await obtenerResumenFinancieroContratistas(admin, PROYECTO)).get(bp)!.pagadoAcumulado, total + 50);

    // Un corte liquidado antes de este cambio (sin monto registrado) cuenta por su importe.
    await db.movimientoSemanal.create({
      data: { beneficiarioProyectoId: bp, semanaId: S43, origen: "CORTE_CONTRATISTA", montoFinSemana: 700, estatusAprobacion: "APROBADO", estatusPago: "LIQUIDADO", enviadoPorId: admin.id },
    });
    const conHistorico = await filaCorte(S43);
    assert.deepEqual([conHistorico.acumuladoAprobado, conHistorico.pagadoAcumulado], [total + 700, total + 50 + 700]);
  });

  test("saldo: semana siguiente al pago (pago en lunes, sin corrimiento) y salta semanas cerradas", async () => {
    const m = await pagoAndres();
    await db.semana.update({ where: { id: S43 }, data: { estado: "CERRADA" } });
    // Pago el lunes 12-oct (semana 42) de un movimiento de la 41: la siguiente al pago es la 43, cerrada → 44.
    await liquidar(m.id, "2000", "2850.00", { decision: "PASAR_SALDO" }, "2026-10-12");
    const saldo = await db.movimientoSemanal.findFirstOrThrow({ where: { origen: "SALDO_TRASLADADO" }, include: { semana: true } });
    assert.deepEqual([saldo.semana.numero, saldo.semana.anio, importe(saldo)], [44, 2026, 850]);
  });
});
