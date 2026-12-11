import "server-only";
import * as z from "zod";
import { db } from "@/lib/server/db";
import type { Prisma } from "@/lib/generated/prisma/client";
import { registrarAuditoriaTx } from "@/lib/server/auditoria";
import { puedeAsignarConceptos, puedeProponerContrato, puedeResolverPropuestas, puedeVerContratoGeneralPrivado } from "@/lib/server/permisos";
import type { UsuarioSesion } from "@/lib/server/session";
import { ordenDePartida } from "@/lib/control-de-obra/partida-aditivas";
import { SinPermisoError, ValidacionError, obtenerProyecto } from "./proyectos";
import { DatosConceptoSchema, DatosPartidaSchema, RegistroNoEncontradoError, asignarConcepto, normalizarCostosParaCreacion } from "./estructura-contractual";
import { esPartidaMateriales } from "@/lib/control-de-obra/partida-materiales";
import { filtroObrasVisibles } from "./obras-visibles";

// ---------------------------------------------------------------------------
// Partidas y conceptos nuevos del Supervisor (diciembre 2026). El Supervisor
// los agrega desde Avance de obra: existen de inmediato (con los mismos datos
// que tenía la propuesta: descripción, unidad, cantidad, P.U.) y les puede
// capturar avance, pero quedan PENDIENTES hasta que Admin/Director:
//   - aprueba el concepto junto con su avance en un paso (al aprobar el
//     avance; o, sin avance, con «Aprobar concepto»), y puede corregir los
//     datos antes; o
//   - lo rechaza con motivo: el concepto queda CANCELADO y su avance
//     RECHAZADO, con la historia completa.
// Mientras está pendiente no cuenta en el contrato, contratistas ni
// estimaciones, y la semana no se puede cerrar. El Supervisor corrige o
// retira lo suyo mientras siga pendiente.
// ---------------------------------------------------------------------------

type Tx = Prisma.TransactionClient;

function requerirSupervisor(usuario: UsuarioSesion): string {
  if (!puedeProponerContrato(usuario) || !usuario.empresa) throw new SinPermisoError();
  return usuario.empresa.id;
}

function requerirResolutor(usuario: UsuarioSesion): string {
  if (!puedeResolverPropuestas(usuario) || !usuario.empresa) throw new SinPermisoError();
  return usuario.empresa.id;
}

const MotivoSchema = z.string().trim().min(3, "Indica el motivo del rechazo.");

export async function crearPartidaSupervisor(usuario: UsuarioSesion, proyectoId: string, datosCrudos: unknown) {
  const empresaId = requerirSupervisor(usuario);
  await obtenerProyecto(usuario, proyectoId);
  const datos = DatosPartidaSchema.parse(datosCrudos);
  return db.$transaction(async (tx) => {
    const partida = await tx.partida.create({
      data: { ...datos, orden: ordenDePartida(datos.nombre, datos.orden), proyectoId, aprobacion: "PENDIENTE", creadoPorId: usuario.id },
    });
    await registrarAuditoriaTx(tx, { empresaId, usuarioId: usuario.id, entidad: "Partida", entidadId: partida.id, accion: "CREAR", valorNuevo: partida });
    return partida;
  });
}

// ---------------------------------------------------------------------------
// Contratista del concepto nuevo (diciembre 2026). El Supervisor puede elegir,
// opcionalmente, a uno de los contratistas con contrato en la obra. Mientras
// el concepto está por aprobar solo queda propuesto (Concepto.
// contratoPropuestoId): no cuenta en el contrato del contratista. Al aprobarse
// se vuelve la asignación real (ContratoConcepto, con la cantidad y el P.U.
// vigentes al aprobar); al rechazarse se quita.
// ---------------------------------------------------------------------------

export type OpcionContrato = { id: string; etiqueta: string; soloPrivado: boolean };

/**
 * Contratos de la obra para elegir contratista (contratistas activos en ella).
 * Los solo privados solo se incluyen si se piden (Avance de obra Priv., con
 * permiso privado); Avance de obra general nunca los muestra.
 */
export async function contratosDeLaObra(
  usuario: UsuarioSesion,
  proyectoId: string,
  { incluirSoloPrivado = false }: { incluirSoloPrivado?: boolean } = {}
): Promise<OpcionContrato[]> {
  await obtenerProyecto(usuario, proyectoId);
  const conPrivados = incluirSoloPrivado && puedeVerContratoGeneralPrivado(usuario);
  const contratos = await db.contratoContratista.findMany({
    where: { beneficiarioProyecto: { proyectoId, activo: true }, ...(conPrivados ? {} : { soloPrivado: false }) },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      numeroContrato: true,
      descripcion: true,
      soloPrivado: true,
      beneficiarioProyecto: { select: { beneficiarioId: true, beneficiario: { select: { nombre: true } } } },
    },
  });
  const porContratista = new Map<string, number>();
  for (const c of contratos) porContratista.set(c.beneficiarioProyecto.beneficiarioId, (porContratista.get(c.beneficiarioProyecto.beneficiarioId) ?? 0) + 1);
  return contratos
    .map((c) => {
      const nombre = c.beneficiarioProyecto.beneficiario.nombre;
      // Con más de un contrato del mismo contratista en la obra, se distingue cuál.
      const varios = (porContratista.get(c.beneficiarioProyecto.beneficiarioId) ?? 0) > 1;
      const etiqueta = varios ? `${nombre} · ${c.numeroContrato ?? c.descripcion ?? "contrato"}` : nombre;
      return { id: c.id, etiqueta: c.soloPrivado ? `${etiqueta} (solo privado)` : etiqueta, soloPrivado: c.soloPrivado };
    })
    .sort((a, b) => a.etiqueta.localeCompare(b.etiqueta, "es"));
}

// El contrato es de la misma obra y el concepto se puede asignar (mismas
// reglas que asignarConcepto: con P.U. y fuera de MATERIALES).
async function validarContratoPropuesto(
  cliente: Pick<Tx, "contratoContratista">,
  proyectoId: string,
  contratoId: string,
  concepto: { descripcion: string; precioUnitarioContratista: unknown; partidaNombre: string }
) {
  const contrato = await cliente.contratoContratista.findFirst({
    where: { id: contratoId, beneficiarioProyecto: { proyectoId, activo: true } },
    select: { id: true, soloPrivado: true },
  });
  // Un contrato solo privado no existe para el concepto nuevo del Supervisor
  // (siempre es del contrato general).
  if (!contrato || contrato.soloPrivado) throw new ValidacionError("Ese contratista no tiene contrato en esta obra.");
  if (esPartidaMateriales(concepto.partidaNombre)) {
    throw new ValidacionError(`La partida ${concepto.partidaNombre} es de materiales y gastos; sus conceptos no se asignan a contratistas.`);
  }
  if (concepto.precioUnitarioContratista == null) {
    throw new ValidacionError(`Para asignar contratista a "${concepto.descripcion}", primero captura su P.U.`);
  }
}

const ContratoOpcionalSchema = z
  .string()
  .trim()
  .nullish()
  .transform((v) => (v ? v : null));

export async function crearConceptoSupervisor(
  usuario: UsuarioSesion,
  partidaId: string,
  datosCrudos: unknown,
  { contratoContratistaId }: { contratoContratistaId?: unknown } = {}
) {
  const empresaId = requerirSupervisor(usuario);
  // Una partida de una obra suya, activa y nunca solo privada.
  const partida = await db.partida.findFirst({
    where: { id: partidaId, estatus: "ACTIVA", soloPrivado: false, proyecto: { AND: [{ empresaId }, filtroObrasVisibles(usuario)] } },
    include: { proyecto: { select: { id: true, esquemaContractual: true } } },
  });
  if (!partida) throw new RegistroNoEncontradoError("La partida");
  await obtenerProyecto(usuario, partida.proyecto.id);
  const datos = normalizarCostosParaCreacion(DatosConceptoSchema.parse(datosCrudos), partida.proyecto.esquemaContractual);
  const contratoPropuestoId = ContratoOpcionalSchema.parse(contratoContratistaId);
  if (contratoPropuestoId) {
    await validarContratoPropuesto(db, partida.proyecto.id, contratoPropuestoId, {
      descripcion: datos.descripcion,
      precioUnitarioContratista: datos.precioUnitarioContratista ?? null,
      partidaNombre: partida.nombre,
    });
  }
  return db.$transaction(async (tx) => {
    const concepto = await tx.concepto.create({ data: { ...datos, partidaId, aprobacion: "PENDIENTE", creadoPorId: usuario.id, contratoPropuestoId } });
    await registrarAuditoriaTx(tx, { empresaId, usuarioId: usuario.id, entidad: "Concepto", entidadId: concepto.id, accion: "CREAR", valorNuevo: concepto });
    return concepto;
  });
}

// Concepto pendiente que el usuario puede ver (empresa y obra).
async function conceptoPendiente(usuario: UsuarioSesion, empresaId: string, conceptoId: string) {
  const concepto = await db.concepto.findFirst({
    where: { id: conceptoId, aprobacion: "PENDIENTE", partida: { proyecto: { AND: [{ empresaId }, filtroObrasVisibles(usuario)] } } },
    select: { id: true, creadoPorId: true, partida: { select: { id: true, proyectoId: true } } },
  });
  if (!concepto) throw new ValidacionError("Ese concepto ya no está por aprobar. Actualiza la página.");
  return concepto;
}

/**
 * Aprueba un concepto pendiente (y su partida, si también lo está) dentro de
 * una transacción. Lo usa «Aprobar concepto» y la aprobación de su avance,
 * para que concepto y avance se aprueben en un solo paso.
 */
export async function aprobarConceptoPendienteTx(tx: Tx, usuario: UsuarioSesion, empresaId: string, conceptoId: string) {
  await tx.$queryRaw`SELECT id FROM conceptos WHERE id = ${conceptoId} FOR UPDATE`;
  const c = await tx.concepto.findUniqueOrThrow({ where: { id: conceptoId }, include: { partida: true } });
  if (c.aprobacion !== "PENDIENTE") return;
  // El contratista propuesto se revalida con los datos vigentes (pudieron
  // corregirse antes de aprobar).
  if (c.contratoPropuestoId) {
    await validarContratoPropuesto(tx, c.partida.proyectoId, c.contratoPropuestoId, {
      descripcion: c.descripcion,
      precioUnitarioContratista: c.precioUnitarioContratista,
      partidaNombre: c.partida.nombre,
    });
  }
  const ahora = new Date();
  const aprobado = await tx.concepto.update({
    where: { id: c.id },
    data: { aprobacion: "APROBADO", resueltoPorId: usuario.id, resueltoEn: ahora, contratoPropuestoId: null },
  });
  await registrarAuditoriaTx(tx, {
    empresaId, usuarioId: usuario.id, entidad: "Concepto", entidadId: c.id, accion: "CONFIRMAR",
    valorAnterior: { aprobacion: "PENDIENTE" }, valorNuevo: { aprobacion: aprobado.aprobacion },
  });
  if (c.contratoPropuestoId && c.precioUnitarioContratista !== null) {
    // Igual que asignarConcepto: cantidad y P.U. del concepto, congelados al asignar.
    const asignacion = await tx.contratoConcepto.create({
      data: { contratoContratistaId: c.contratoPropuestoId, conceptoId: c.id, cantidad: c.cantidadContratada, precioUnitarioContratista: c.precioUnitarioContratista },
    });
    await registrarAuditoriaTx(tx, {
      empresaId, usuarioId: usuario.id, entidad: "ContratoConcepto", entidadId: asignacion.id, accion: "CREAR",
      valorNuevo: { ...asignacion, motivo: "Contratista propuesto al agregar el concepto; se asignó al aprobarlo" },
    });
  }
  if (c.partida.aprobacion === "PENDIENTE") {
    await tx.partida.update({ where: { id: c.partida.id }, data: { aprobacion: "APROBADO", resueltoPorId: usuario.id, resueltoEn: ahora } });
    await registrarAuditoriaTx(tx, {
      empresaId, usuarioId: usuario.id, entidad: "Partida", entidadId: c.partida.id, accion: "CONFIRMAR",
      valorAnterior: { aprobacion: "PENDIENTE" }, valorNuevo: { aprobacion: "APROBADO", motivo: "Se aprobó un concepto suyo" },
    });
  }
}

/** «Aprobar concepto»: el concepto no tiene avance pendiente que aprobar. */
export async function aprobarConceptoNuevo(usuario: UsuarioSesion, conceptoId: string) {
  const empresaId = requerirResolutor(usuario);
  const c = await conceptoPendiente(usuario, empresaId, conceptoId);
  const conAvance = await db.avanceConcepto.count({ where: { conceptoId: c.id, estatusAprobacion: "PENDIENTE", cantidadEjecutada: { gt: 0 } } });
  if (conAvance > 0) throw new ValidacionError("Este concepto nuevo tiene avance por aprobar: apruébalo desde su avance y se aprueban juntos.");
  await db.$transaction((tx) => aprobarConceptoPendienteTx(tx, usuario, empresaId, c.id));
}

async function cancelarConceptoTx(tx: Tx, usuario: UsuarioSesion, empresaId: string, conceptoId: string, motivo: string) {
  await tx.$queryRaw`SELECT id FROM conceptos WHERE id = ${conceptoId} FOR UPDATE`;
  const c = await tx.concepto.findUniqueOrThrow({ where: { id: conceptoId } });
  if (c.aprobacion !== "PENDIENTE") throw new ValidacionError("Ese concepto ya no está por aprobar. Actualiza la página.");
  const ahora = new Date();
  await tx.concepto.update({
    where: { id: c.id },
    data: { aprobacion: "RECHAZADO", estatus: "CANCELADO", motivoRechazo: motivo, resueltoPorId: usuario.id, resueltoEn: ahora, contratoPropuestoId: null },
  });
  const avances = await tx.avanceConcepto.findMany({ where: { conceptoId: c.id, estatusAprobacion: "PENDIENTE" }, select: { id: true } });
  for (const a of avances) {
    await tx.avanceConcepto.update({ where: { id: a.id }, data: { estatusAprobacion: "RECHAZADO", aprobadoPorId: usuario.id, fechaAprobacion: ahora } });
    await registrarAuditoriaTx(tx, {
      empresaId, usuarioId: usuario.id, entidad: "AvanceConcepto", entidadId: a.id, accion: "RECHAZAR",
      valorAnterior: { estatusAprobacion: "PENDIENTE" }, valorNuevo: { estatusAprobacion: "RECHAZADO", motivo },
    });
  }
  await registrarAuditoriaTx(tx, {
    empresaId, usuarioId: usuario.id, entidad: "Concepto", entidadId: c.id, accion: "RECHAZAR",
    valorAnterior: { aprobacion: "PENDIENTE", estatus: c.estatus, contratoPropuestoId: c.contratoPropuestoId },
    valorNuevo: { aprobacion: "RECHAZADO", estatus: "CANCELADO", contratoPropuestoId: null, motivo },
  });
}

/** Rechazo con motivo: el concepto queda cancelado y su avance rechazado. */
export async function rechazarConceptoNuevo(usuario: UsuarioSesion, conceptoId: string, motivoCrudo: unknown) {
  const empresaId = requerirResolutor(usuario);
  const motivo = MotivoSchema.parse(motivoCrudo);
  const c = await conceptoPendiente(usuario, empresaId, conceptoId);
  await db.$transaction((tx) => cancelarConceptoTx(tx, usuario, empresaId, c.id, motivo));
}

/** El Supervisor retira lo suyo mientras siga pendiente. */
export async function retirarConceptoNuevo(usuario: UsuarioSesion, conceptoId: string) {
  const empresaId = requerirSupervisor(usuario);
  const c = await conceptoPendiente(usuario, empresaId, conceptoId);
  if (c.creadoPorId !== usuario.id) throw new SinPermisoError();
  await db.$transaction((tx) => cancelarConceptoTx(tx, usuario, empresaId, c.id, "Retirado por quien lo agregó"));
}

/**
 * Lista debajo de «Sin contratista» en Avance de obra (Admin, Director y
 * Supervisor): un concepto aprobado se asigna de inmediato (asignarConcepto);
 * uno por aprobar solo cambia su contratista propuesto (null lo quita).
 */
export async function elegirContratistaConcepto(usuario: UsuarioSesion, conceptoId: string, contratoCrudo: unknown) {
  if (!puedeAsignarConceptos(usuario) || !usuario.empresa) throw new SinPermisoError();
  const empresaId = usuario.empresa.id;
  const contratoId = ContratoOpcionalSchema.parse(contratoCrudo);
  const concepto = await db.concepto.findFirst({
    where: {
      id: conceptoId,
      estatus: "ACTIVO",
      partida: { proyecto: { AND: [{ empresaId }, filtroObrasVisibles(usuario)] } },
      ...(puedeVerContratoGeneralPrivado(usuario) ? {} : { soloPrivado: false }),
    },
    select: { id: true, aprobacion: true, descripcion: true, precioUnitarioContratista: true, partida: { select: { nombre: true, proyectoId: true } } },
  });
  if (!concepto) throw new RegistroNoEncontradoError("El concepto");

  if (concepto.aprobacion === "APROBADO") {
    if (!contratoId) throw new ValidacionError("Elige un contratista.");
    await asignarConcepto(usuario, contratoId, { conceptoId: concepto.id });
    return;
  }
  if (concepto.aprobacion !== "PENDIENTE") throw new ValidacionError("Ese concepto ya no está por aprobar. Actualiza la página.");
  if (contratoId) {
    await validarContratoPropuesto(db, concepto.partida.proyectoId, contratoId, {
      descripcion: concepto.descripcion,
      precioUnitarioContratista: concepto.precioUnitarioContratista,
      partidaNombre: concepto.partida.nombre,
    });
  }
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM conceptos WHERE id = ${concepto.id} FOR UPDATE`;
    const vigente = await tx.concepto.findUniqueOrThrow({ where: { id: concepto.id }, select: { aprobacion: true, contratoPropuestoId: true } });
    if (vigente.aprobacion !== "PENDIENTE") throw new ValidacionError("Ese concepto ya no está por aprobar. Actualiza la página.");
    if (vigente.contratoPropuestoId === contratoId) return;
    await tx.concepto.update({ where: { id: concepto.id }, data: { contratoPropuestoId: contratoId } });
    await registrarAuditoriaTx(tx, {
      empresaId, usuarioId: usuario.id, entidad: "Concepto", entidadId: concepto.id, accion: "EDITAR",
      valorAnterior: { contratoPropuestoId: vigente.contratoPropuestoId },
      valorNuevo: { contratoPropuestoId: contratoId, motivo: "Contratista propuesto del concepto por aprobar" },
    });
  });
}

async function partidaPendiente(usuario: UsuarioSesion, empresaId: string, partidaId: string) {
  const partida = await db.partida.findFirst({
    where: { id: partidaId, aprobacion: "PENDIENTE", proyecto: { AND: [{ empresaId }, filtroObrasVisibles(usuario)] } },
    select: { id: true, creadoPorId: true },
  });
  if (!partida) throw new ValidacionError("Esa partida ya no está por aprobar. Actualiza la página.");
  return partida;
}

export async function aprobarPartidaNueva(usuario: UsuarioSesion, partidaId: string) {
  const empresaId = requerirResolutor(usuario);
  const p = await partidaPendiente(usuario, empresaId, partidaId);
  await db.$transaction(async (tx) => {
    await tx.partida.update({ where: { id: p.id }, data: { aprobacion: "APROBADO", resueltoPorId: usuario.id, resueltoEn: new Date() } });
    await registrarAuditoriaTx(tx, {
      empresaId, usuarioId: usuario.id, entidad: "Partida", entidadId: p.id, accion: "CONFIRMAR",
      valorAnterior: { aprobacion: "PENDIENTE" }, valorNuevo: { aprobacion: "APROBADO" },
    });
  });
}

// Rechazar o retirar una partida rechaza también sus conceptos pendientes.
async function cancelarPartidaTx(tx: Tx, usuario: UsuarioSesion, empresaId: string, partidaId: string, motivo: string) {
  const pendientes = await tx.concepto.findMany({ where: { partidaId, aprobacion: "PENDIENTE" }, select: { id: true } });
  for (const c of pendientes) await cancelarConceptoTx(tx, usuario, empresaId, c.id, motivo);
  const aprobados = await tx.concepto.count({ where: { partidaId, aprobacion: "APROBADO", estatus: "ACTIVO" } });
  if (aprobados > 0) throw new ValidacionError("La partida ya tiene conceptos aprobados; no se puede rechazar completa.");
  await tx.partida.update({
    where: { id: partidaId },
    data: { aprobacion: "RECHAZADO", estatus: "CANCELADA", motivoRechazo: motivo, resueltoPorId: usuario.id, resueltoEn: new Date() },
  });
  await registrarAuditoriaTx(tx, {
    empresaId, usuarioId: usuario.id, entidad: "Partida", entidadId: partidaId, accion: "RECHAZAR",
    valorAnterior: { aprobacion: "PENDIENTE" }, valorNuevo: { aprobacion: "RECHAZADO", estatus: "CANCELADA", motivo },
  });
}

export async function rechazarPartidaNueva(usuario: UsuarioSesion, partidaId: string, motivoCrudo: unknown) {
  const empresaId = requerirResolutor(usuario);
  const motivo = MotivoSchema.parse(motivoCrudo);
  const p = await partidaPendiente(usuario, empresaId, partidaId);
  await db.$transaction((tx) => cancelarPartidaTx(tx, usuario, empresaId, p.id, motivo));
}

export async function retirarPartidaNueva(usuario: UsuarioSesion, partidaId: string) {
  const empresaId = requerirSupervisor(usuario);
  const p = await partidaPendiente(usuario, empresaId, partidaId);
  if (p.creadoPorId !== usuario.id) throw new SinPermisoError();
  await db.$transaction((tx) => cancelarPartidaTx(tx, usuario, empresaId, p.id, "Retirada por quien la agregó"));
}

/** Aviso del menú y bloqueo del cierre: algo nuevo por aprobar en la obra. */
export async function contarContratoPorAprobar(cliente: Pick<Tx, "concepto" | "partida">, proyectoId: string): Promise<number> {
  const [conceptos, partidas] = await Promise.all([
    cliente.concepto.count({ where: { aprobacion: "PENDIENTE", partida: { proyectoId } } }),
    cliente.partida.count({ where: { aprobacion: "PENDIENTE", proyectoId } }),
  ]);
  return conceptos + partidas;
}
