import "server-only";
import { z } from "zod";
import { db } from "@/lib/server/db";
import type { Prisma } from "@/lib/generated/prisma/client";
import { registrarAuditoriaTx } from "@/lib/server/auditoria";
import { puedeVerPrestamos } from "@/lib/server/permisos";
import type { UsuarioSesion } from "@/lib/server/session";
import { SinPermisoError, ValidacionError } from "@/lib/server/control-de-obra/proyectos";
import { agruparAsignaciones, estadoPrestamos, posiciones, saldosPorPar, sugerirPagos } from "@/lib/prestamos/saldos";
import { saldosPorGrupo } from "@/lib/prestamos/por-cliente";

// ---------------------------------------------------------------------------
// Préstamos entre obras (diciembre 2026). Una parte es una obra de ARQENTO
// (su PartePrestamo se crea al usarla por primera vez) u otra parte con nombre
// (Sergio, Sr. Arturo, Rosas VA…). Saldos en lib/prestamos/saldos.ts; reglas
// en docs/negocio/10-prestamos-entre-obras.md.
// ---------------------------------------------------------------------------

type Tx = Prisma.TransactionClient;

function requerirAcceso(usuario: UsuarioSesion): string {
  if (!puedeVerPrestamos(usuario) || !usuario.empresaId) throw new SinPermisoError();
  return usuario.empresaId;
}

const fechaIso = (d: Date) => d.toISOString().slice(0, 10);
const redondear = (n: number) => Math.round(n * 100) / 100;

// Partes --------------------------------------------------------------------

export type OpcionParte = {
  /** «obra:<proyectoId>» o «parte:<id>»: así una obra no necesita parte creada para elegirse. */
  valor: string;
  nombre: string;
  tipo: "OBRA" | "PERSONA" | "CLIENTE" | "OBRA_EXTERNA";
};

export const TIPO_PARTE_LABEL: Record<OpcionParte["tipo"], string> = {
  OBRA: "Obra",
  PERSONA: "Persona",
  CLIENTE: "Cliente",
  OBRA_EXTERNA: "Obra fuera de ARQENTO",
};

async function opcionesPartes(empresaId: string): Promise<OpcionParte[]> {
  const [obras, externas] = await Promise.all([
    db.proyecto.findMany({
      where: { empresaId, tipo: { not: "OFICINA" }, estatus: { in: ["ACTIVO", "PAUSADO"] } },
      select: { id: true, nombre: true },
      orderBy: { nombre: "asc" },
    }),
    db.partePrestamo.findMany({
      where: { empresaId, proyectoId: null, activo: true },
      select: { id: true, nombre: true, tipo: true },
      orderBy: { nombre: "asc" },
    }),
  ]);
  return [
    ...obras.map((o) => ({ valor: `obra:${o.id}`, nombre: o.nombre, tipo: "OBRA" as const })),
    ...externas.map((p) => ({ valor: `parte:${p.id}`, nombre: p.nombre ?? "", tipo: p.tipo })),
  ];
}

/** Id de PartePrestamo para un valor «obra:…» / «parte:…», creando la de la obra si aún no existe. */
async function resolverParte(tx: Tx, empresaId: string, valor: string): Promise<string> {
  const [clase, id] = valor.split(":");
  if (clase === "parte" && id) {
    const parte = await tx.partePrestamo.findFirst({ where: { id, empresaId }, select: { id: true } });
    if (!parte) throw new ValidacionError("La parte elegida no existe.");
    return parte.id;
  }
  if (clase === "obra" && id) {
    const obra = await tx.proyecto.findFirst({ where: { id, empresaId, tipo: { not: "OFICINA" } }, select: { id: true } });
    if (!obra) throw new ValidacionError("La obra elegida no existe.");
    const parte = await tx.partePrestamo.upsert({
      where: { proyectoId: obra.id },
      create: { empresaId, tipo: "OBRA", proyectoId: obra.id },
      update: {},
      select: { id: true },
    });
    return parte.id;
  }
  throw new ValidacionError("Elige quién presta y quién recibe.");
}

const nombreParte = (p: { nombre: string | null; proyecto: { nombre: string } | null }) => p.proyecto?.nombre ?? p.nombre ?? "—";
const SELECT_PARTE = { id: true, tipo: true, nombre: true, proyectoId: true, proyecto: { select: { nombre: true } } } as const;

const ParteSchema = z.object({
  nombre: z.string().trim().min(2, "Escribe el nombre.").max(80, "Máximo 80 caracteres."),
  tipo: z.enum(["PERSONA", "CLIENTE", "OBRA_EXTERNA"], { message: "Elige el tipo." }),
});

export async function crearPartePrestamo(usuario: UsuarioSesion, datosCrudos: unknown) {
  const empresaId = requerirAcceso(usuario);
  const datos = ParteSchema.parse(datosCrudos);
  const obraMismoNombre = await db.proyecto.findFirst({
    where: { empresaId, nombre: { equals: datos.nombre, mode: "insensitive" } },
    select: { id: true },
  });
  if (obraMismoNombre) throw new ValidacionError("Ya hay una obra con ese nombre; elígela de la lista.");
  return db.$transaction(async (tx) => {
    const existente = await tx.partePrestamo.findFirst({
      where: { empresaId, nombre: { equals: datos.nombre, mode: "insensitive" } },
      select: { id: true },
    });
    if (existente) throw new ValidacionError("Ya existe una parte con ese nombre.");
    const parte = await tx.partePrestamo.create({ data: { empresaId, ...datos }, select: { id: true } });
    await registrarAuditoriaTx(tx, { empresaId, usuarioId: usuario.id, entidad: "PartePrestamo", entidadId: parte.id, accion: "CREAR", valorNuevo: datos });
    return parte;
  });
}

// Panel ---------------------------------------------------------------------

export type FilaMovimientoPrestamo = {
  id: string;
  tipo: "PRESTAMO" | "LIQUIDACION";
  origen: "MANUAL" | "REPORTE_GENERAL" | "SALDO_INICIAL" | "GASTO";
  fecha: string;
  monto: number;
  concepto: string;
  acreedor: string;
  deudor: string;
  acreedorId: string;
  deudorId: string;
  formaLiquidacion: string | null;
  semana: number | null;
  pagos: number;
  /** PRESTAMO vigente: lo pagado y lo que falta (ver estadoPrestamos). */
  pagado: number | null;
  pendiente: number | null;
  /** LIQUIDACION ligada a un préstamo: el concepto de ese préstamo. */
  abonaA: string | null;
  estatus: "VIGENTE" | "CANCELADO";
  motivoCancelacion: string | null;
  registradoPor: string;
};

export async function obtenerPanelPrestamos(usuario: UsuarioSesion) {
  const empresaId = requerirAcceso(usuario);
  const [movimientos, partes, opciones] = await Promise.all([
    db.movimientoPrestamo.findMany({
      where: { empresaId },
      select: {
        id: true,
        tipo: true,
        origen: true,
        fecha: true,
        monto: true,
        concepto: true,
        acreedorId: true,
        deudorId: true,
        formaLiquidacion: true,
        semana: { select: { numero: true } },
        estatus: true,
        motivoCancelacion: true,
        registradoPor: { select: { nombre: true } },
        prestamoLiquidadoId: true,
        createdAt: true,
        _count: { select: { pagos: true } },
      },
      orderBy: [{ fecha: "desc" }, { createdAt: "desc" }],
    }),
    db.partePrestamo.findMany({
      where: { empresaId },
      select: { ...SELECT_PARTE, clienteObra: { select: { id: true, nombre: true, razonSocial: true } }, proyecto: { select: { nombre: true, clienteObra: { select: { id: true, nombre: true, razonSocial: true } } } } },
    }),
    opcionesPartes(empresaId),
  ]);
  const parte = new Map(partes.map((p) => [p.id, p]));
  const nombre = (id: string) => (parte.get(id) ? nombreParte(parte.get(id)!) : "—");
  const valor = (id: string) => {
    const p = parte.get(id);
    return p?.proyectoId ? `obra:${p.proyectoId}` : `parte:${id}`;
  };
  const vigentes = movimientos.filter((m) => m.estatus === "VIGENTE").map((m) => ({ ...m, monto: Number(m.monto) }));
  const pares = saldosPorPar(vigentes);
  const estado = estadoPrestamos(vigentes.map((m) => ({ ...m, fecha: fechaIso(m.fecha), orden: m.createdAt.getTime() })));
  const conceptoDe = new Map(movimientos.map((m) => [m.id, m.concepto]));
  const pos = posiciones(pares);
  const tipoDe = (id: string) => parte.get(id)?.tipo ?? "OBRA";

  // Vista Por cliente (diciembre 2026): cada parte cae en el grupo de su
  // cliente (por su obra o por la parte cliente ligada); sin cliente, sola.
  const grupoInfo = new Map<string, { nombre: string; razonSocial: string | null; esCliente: boolean; tipo: string }>();
  const grupoDeParte: Record<string, string> = {};
  for (const p of partes) {
    const cliente = p.proyecto?.clienteObra ?? p.clienteObra;
    const gid = cliente ? `cliente:${cliente.id}` : `parte:${p.id}`;
    grupoDeParte[p.id] = gid;
    if (!grupoInfo.has(gid)) {
      grupoInfo.set(gid, cliente ? { nombre: cliente.nombre, razonSocial: cliente.razonSocial, esCliente: true, tipo: "CLIENTE" } : { nombre: nombreParte(p), razonSocial: null, esCliente: false, tipo: p.tipo });
    }
  }
  const grupoDe = (id: string) => grupoDeParte[id] ?? `parte:${id}`;
  const porGrupo = saldosPorGrupo(vigentes, grupoDe);
  const nombreGrupo = (gid: string) => grupoInfo.get(gid)?.nombre ?? "—";
  // Grupos con algo pendiente, con otros o entre sus propias partes.
  const gruposActivos = new Set<string>([...porGrupo.posiciones.keys()]);
  for (const x of pares) {
    gruposActivos.add(grupoDe(x.deudorId));
    gruposActivos.add(grupoDe(x.acreedorId));
  }

  return {
    opciones,
    grupoDeParte,
    grupos: [...gruposActivos]
      .map((gid) => ({
        grupoId: gid,
        nombre: nombreGrupo(gid),
        razonSocial: grupoInfo.get(gid)?.razonSocial ?? null,
        esCliente: grupoInfo.get(gid)?.esCliente ?? false,
        tipo: grupoInfo.get(gid)?.tipo ?? "OBRA",
        saldo: porGrupo.posiciones.get(gid) ?? 0,
        partes: partes.filter((p) => grupoDe(p.id) === gid).map((p) => p.id),
      }))
      .sort((a, b) => b.saldo - a.saldo || a.nombre.localeCompare(b.nombre)),
    paresGrupo: porGrupo.pares.map((x) => ({ ...x, deudor: nombreGrupo(x.deudorId), acreedor: nombreGrupo(x.acreedorId) })),
    posiciones: [...pos]
      .map(([id, saldo]) => ({ parteId: id, nombre: nombre(id), tipo: tipoDe(id), saldo }))
      .sort((a, b) => b.saldo - a.saldo),
    pares: pares.map((x) => ({
      ...x,
      deudor: nombre(x.deudorId),
      acreedor: nombre(x.acreedorId),
      deudorValor: valor(x.deudorId),
      acreedorValor: valor(x.acreedorId),
    })),
    sugerencia: sugerirPagos(pos).map((x) => ({ ...x, deudor: nombre(x.deudorId), acreedor: nombre(x.acreedorId) })),
    movimientos: movimientos.map(
      (m): FilaMovimientoPrestamo => ({
        id: m.id,
        tipo: m.tipo,
        origen: m.origen,
        fecha: fechaIso(m.fecha),
        monto: Number(m.monto),
        concepto: m.concepto,
        acreedor: nombre(m.acreedorId),
        deudor: nombre(m.deudorId),
        acreedorId: m.acreedorId,
        deudorId: m.deudorId,
        formaLiquidacion: m.formaLiquidacion,
        semana: m.semana?.numero ?? null,
        pagos: m._count.pagos,
        pagado: estado.get(m.id)?.pagado ?? null,
        pendiente: estado.get(m.id)?.pendiente ?? null,
        abonaA: m.prestamoLiquidadoId ? (conceptoDe.get(m.prestamoLiquidadoId) ?? null) : null,
        estatus: m.estatus,
        motivoCancelacion: m.motivoCancelacion,
        registradoPor: m.registradoPor.nombre,
      })
    ),
    partesExternas: partes
      .filter((p) => !p.proyectoId)
      .map((p) => ({ id: p.id, nombre: p.nombre ?? "", tipo: p.tipo }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre)),
  };
}

export type PanelPrestamos = Awaited<ReturnType<typeof obtenerPanelPrestamos>>;

// Captura manual y liquidación ---------------------------------------------

const monto = z.coerce
  .number({ message: "Monto inválido." })
  .refine((n) => Number.isFinite(n) && n > 0, "El monto debe ser mayor a cero.")
  .refine((n) => Math.round(n * 100) === Math.round(n * 1000) / 10, "Máximo dos decimales.");
const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida.");

const PrestamoSchema = z.object({
  presta: z.string().min(1, "Elige quién presta."),
  recibe: z.string().min(1, "Elige quién recibe."),
  fecha,
  monto,
  concepto: z.string().trim().min(2, "Escribe el concepto.").max(300, "Máximo 300 caracteres."),
});

const LiquidacionSchema = z.object({
  paga: z.string().default(""),
  recibe: z.string().default(""),
  fecha,
  monto,
  forma: z.enum(["TRANSFERENCIA", "EFECTIVO", "COMPENSACION"], { message: "Elige cómo se pagó." }),
  // Opcional: el préstamo al que abona. Si viene, quién paga y quién recibe salen de él.
  prestamoId: z
    .string()
    .trim()
    .nullish()
    .transform((v) => v || null),
  nota: z
    .string()
    .trim()
    .max(300)
    .nullish()
    .transform((v) => v || null),
});

async function crearMovimientoTx(
  tx: Tx,
  usuario: UsuarioSesion,
  empresaId: string,
  datos: {
    tipo: "PRESTAMO" | "LIQUIDACION";
    origen: "MANUAL" | "REPORTE_GENERAL" | "SALDO_INICIAL";
    acreedorId: string;
    deudorId: string;
    fecha: string;
    monto: number;
    concepto: string;
    formaLiquidacion?: "TRANSFERENCIA" | "EFECTIVO" | "COMPENSACION";
    semanaId?: string;
    pagos?: { movimientoSemanalId: string; monto: number }[];
    prestamoLiquidadoId?: string;
  }
) {
  if (datos.acreedorId === datos.deudorId) throw new ValidacionError("Quien presta y quien recibe deben ser distintos.");
  const mov = await tx.movimientoPrestamo.create({
    data: {
      empresaId,
      tipo: datos.tipo,
      origen: datos.origen,
      fecha: new Date(`${datos.fecha}T00:00:00Z`),
      monto: datos.monto,
      concepto: datos.concepto,
      acreedorId: datos.acreedorId,
      deudorId: datos.deudorId,
      formaLiquidacion: datos.formaLiquidacion ?? null,
      semanaId: datos.semanaId ?? null,
      prestamoLiquidadoId: datos.prestamoLiquidadoId ?? null,
      registradoPorId: usuario.id,
      pagos: datos.pagos?.length ? { create: datos.pagos } : undefined,
    },
    select: { id: true },
  });
  await registrarAuditoriaTx(tx, {
    empresaId,
    usuarioId: usuario.id,
    entidad: "MovimientoPrestamo",
    entidadId: mov.id,
    accion: "CREAR",
    valorNuevo: { ...datos, pagos: datos.pagos?.length ?? 0 },
  });
  return mov;
}

export async function registrarPrestamo(usuario: UsuarioSesion, datosCrudos: unknown) {
  const empresaId = requerirAcceso(usuario);
  const d = PrestamoSchema.parse(datosCrudos);
  return db.$transaction(async (tx) =>
    crearMovimientoTx(tx, usuario, empresaId, {
      tipo: "PRESTAMO",
      origen: "MANUAL",
      acreedorId: await resolverParte(tx, empresaId, d.presta),
      deudorId: await resolverParte(tx, empresaId, d.recibe),
      fecha: d.fecha,
      monto: d.monto,
      concepto: d.concepto,
    })
  );
}

export async function registrarLiquidacion(usuario: UsuarioSesion, datosCrudos: unknown) {
  const empresaId = requerirAcceso(usuario);
  const d = LiquidacionSchema.parse(datosCrudos);
  const FORMA = { TRANSFERENCIA: "Transferencia", EFECTIVO: "Efectivo", COMPENSACION: "Compensación" };
  const concepto = d.nota ? `Liquidación (${FORMA[d.forma]}) · ${d.nota}` : `Liquidación (${FORMA[d.forma]})`;
  return db.$transaction(async (tx) => {
    if (!d.prestamoId) {
      if (!d.paga) throw new ValidacionError("Elige quién paga.");
      if (!d.recibe) throw new ValidacionError("Elige quién recibe.");
      return crearMovimientoTx(tx, usuario, empresaId, {
        tipo: "LIQUIDACION",
        origen: "MANUAL",
        deudorId: await resolverParte(tx, empresaId, d.paga),
        acreedorId: await resolverParte(tx, empresaId, d.recibe),
        fecha: d.fecha,
        monto: d.monto,
        concepto,
        formaLiquidacion: d.forma,
      });
    }
    // Abono a un préstamo: no más de lo que le falta.
    const prestamo = await tx.movimientoPrestamo.findFirst({
      where: { id: d.prestamoId, empresaId, tipo: "PRESTAMO", estatus: "VIGENTE" },
      select: { id: true, acreedorId: true, deudorId: true },
    });
    if (!prestamo) throw new ValidacionError("El préstamo no existe o está cancelado.");
    const pendiente = (await pendienteDelPrestamoTx(tx, empresaId, prestamo)) ?? 0;
    if (pendiente <= 0) throw new ValidacionError("Ese préstamo ya está liquidado.");
    if (Math.round(d.monto * 100) > Math.round(pendiente * 100)) {
      throw new ValidacionError(`A ese préstamo solo le faltan ${pendiente.toLocaleString("es-MX", { minimumFractionDigits: 2 })}.`);
    }
    return crearMovimientoTx(tx, usuario, empresaId, {
      tipo: "LIQUIDACION",
      origen: "MANUAL",
      deudorId: prestamo.deudorId,
      acreedorId: prestamo.acreedorId,
      fecha: d.fecha,
      monto: d.monto,
      concepto,
      formaLiquidacion: d.forma,
      prestamoLiquidadoId: prestamo.id,
    });
  });
}

/** Lo que le falta a un préstamo, con los movimientos vigentes de su par. */
async function pendienteDelPrestamoTx(tx: Tx, empresaId: string, prestamo: { id: string; acreedorId: string; deudorId: string }) {
  const delPar = await tx.movimientoPrestamo.findMany({
    where: {
      empresaId,
      estatus: "VIGENTE",
      OR: [
        { acreedorId: prestamo.acreedorId, deudorId: prestamo.deudorId },
        { acreedorId: prestamo.deudorId, deudorId: prestamo.acreedorId },
      ],
    },
    select: { id: true, tipo: true, acreedorId: true, deudorId: true, monto: true, fecha: true, createdAt: true, prestamoLiquidadoId: true },
  });
  const estado = estadoPrestamos(delPar.map((m) => ({ ...m, monto: Number(m.monto), fecha: fechaIso(m.fecha), orden: m.createdAt.getTime() })));
  return estado.get(prestamo.id)?.pendiente;
}

export async function cancelarMovimientoPrestamo(usuario: UsuarioSesion, movimientoId: string, motivoCrudo: unknown) {
  const empresaId = requerirAcceso(usuario);
  const motivo = z.string().trim().min(3, "Escribe el motivo de la cancelación.").max(300).parse(motivoCrudo);
  return db.$transaction(async (tx) => {
    const mov = await tx.movimientoPrestamo.findFirst({
      where: { id: movimientoId, empresaId },
      select: {
        id: true,
        estatus: true,
        gastoObra: { select: { estatus: true, descripcion: true, proyecto: { select: { nombre: true } } } },
        _count: { select: { liquidaciones: { where: { estatus: "VIGENTE" } } } },
      },
    });
    if (!mov) throw new ValidacionError("El movimiento no existe.");
    if (mov.estatus === "CANCELADO") throw new ValidacionError("El movimiento ya está cancelado.");
    // Préstamo de un gasto pagado por otra obra: se quita cancelando el gasto,
    // para que gasto y préstamo nunca digan cosas distintas.
    if (mov.gastoObra && mov.gastoObra.estatus === "APROBADO") {
      throw new ValidacionError(
        `Este préstamo viene del gasto «${mov.gastoObra.descripcion}» de ${mov.gastoObra.proyecto.nombre}. Para quitarlo, cancela ese gasto.`
      );
    }
    if (mov._count.liquidaciones > 0) throw new ValidacionError("Este préstamo tiene liquidaciones: cancélalas primero.");
    await cancelarTx(tx, usuario, empresaId, mov.id, motivo);
  });
}

async function cancelarTx(tx: Tx, usuario: UsuarioSesion, empresaId: string, id: string, motivo: string) {
  await tx.movimientoPrestamo.update({
    where: { id },
    data: { estatus: "CANCELADO", motivoCancelacion: motivo, canceladoPorId: usuario.id, canceladoEn: new Date() },
  });
  await registrarAuditoriaTx(tx, {
    empresaId,
    usuarioId: usuario.id,
    entidad: "MovimientoPrestamo",
    entidadId: id,
    accion: "CAMBIAR_ESTATUS",
    valorAnterior: { estatus: "VIGENTE" },
    valorNuevo: { estatus: "CANCELADO", motivoCancelacion: motivo },
  });
}

// Gasto pagado por otra obra (diciembre 2026) --------------------------------
// Al aprobar un gasto cuya obraPrestamistaId (o partePrestamistaId, una
// persona) está llena se registra el préstamo de quien pagó a la obra del gasto, por el monto del gasto, ligado a él
// (gastoObraId, origen GASTO). Al cancelar el gasto se cancela el préstamo.

async function parteDeObraTx(tx: Tx, empresaId: string, proyectoId: string): Promise<string> {
  const parte = await tx.partePrestamo.upsert({
    where: { proyectoId },
    create: { empresaId, tipo: "OBRA", proyectoId },
    update: {},
    select: { id: true },
  });
  return parte.id;
}

export async function crearPrestamoDeGastoTx(
  tx: Tx,
  ctx: { empresaId: string; usuarioId: string },
  gasto: { id: string; proyectoId: string; obraPrestamistaId: string | null; partePrestamistaId: string | null; semanaId: string; fecha: Date; monto: unknown; descripcion: string }
) {
  const existente = await tx.movimientoPrestamo.findUnique({ where: { gastoObraId: gasto.id }, select: { id: true } });
  if (existente) return existente;
  const datos = {
    tipo: "PRESTAMO" as const,
    origen: "GASTO" as const,
    // Quien pagó: otra obra o una persona/parte de Préstamos (Javi, Sergio…).
    acreedorId: gasto.partePrestamistaId ?? (await parteDeObraTx(tx, ctx.empresaId, gasto.obraPrestamistaId!)),
    deudorId: await parteDeObraTx(tx, ctx.empresaId, gasto.proyectoId),
    fecha: new Date(`${fechaIso(gasto.fecha)}T00:00:00Z`),
    monto: Number(gasto.monto),
    concepto: `Gasto: ${gasto.descripcion}`.slice(0, 300),
    semanaId: gasto.semanaId,
  };
  if (datos.acreedorId === datos.deudorId) throw new ValidacionError("La obra que pagó debe ser distinta a la obra del gasto.");
  const mov = await tx.movimientoPrestamo.create({
    data: { empresaId: ctx.empresaId, ...datos, gastoObraId: gasto.id, registradoPorId: ctx.usuarioId },
    select: { id: true },
  });
  await registrarAuditoriaTx(tx, {
    empresaId: ctx.empresaId,
    usuarioId: ctx.usuarioId,
    entidad: "MovimientoPrestamo",
    entidadId: mov.id,
    accion: "CREAR",
    valorNuevo: { ...datos, gastoObraId: gasto.id },
  });
  return mov;
}

export async function cancelarPrestamoDeGastoTx(tx: Tx, ctx: { empresaId: string; usuarioId: string }, gastoId: string, motivo: string) {
  const mov = await tx.movimientoPrestamo.findUnique({
    where: { gastoObraId: gastoId },
    select: { id: true, estatus: true, _count: { select: { liquidaciones: { where: { estatus: "VIGENTE" } } } } },
  });
  if (!mov || mov.estatus === "CANCELADO") return null;
  if (mov._count.liquidaciones > 0) {
    throw new ValidacionError("El préstamo de este gasto ya tiene liquidaciones en Préstamos entre obras. Cancélalas primero. No se canceló el gasto.");
  }
  const motivoPrestamo = `Se canceló el gasto: ${motivo}`.slice(0, 300);
  await tx.movimientoPrestamo.update({
    where: { id: mov.id },
    data: { estatus: "CANCELADO", motivoCancelacion: motivoPrestamo, canceladoPorId: ctx.usuarioId, canceladoEn: new Date() },
  });
  await registrarAuditoriaTx(tx, {
    empresaId: ctx.empresaId,
    usuarioId: ctx.usuarioId,
    entidad: "MovimientoPrestamo",
    entidadId: mov.id,
    accion: "CAMBIAR_ESTATUS",
    valorAnterior: { estatus: "VIGENTE" },
    valorNuevo: { estatus: "CANCELADO", motivoCancelacion: motivoPrestamo, gastoObraId: gastoId },
  });
  return mov.id;
}

// Reporte General: préstamos de una obra en una semana ----------------------

const ORIGEN_PAGO: Record<string, string> = {
  CORTE_CONTRATISTA: "Contratista",
  REPOSICION_GASTOS: "Reposición de gastos",
  ORDEN_COMPRA: "Orden de compra",
  MANUAL: "Pago",
  ADMINISTRACION_INTERNA: "Administración interna",
  SALDO_TRASLADADO: "Saldo trasladado",
  NOMINA: "Nómina",
};

export type PagoParaPrestamo = {
  movimientoSemanalId: string;
  nombre: string;
  concepto: string;
  pagado: number;
  asignaciones: { valorParte: string; monto: number }[];
};

/** Pagos ya hechos (liquidados o con fondo puente) de la obra en la semana, con lo ya asignado. */
export async function obtenerPagosParaPrestamo(usuario: UsuarioSesion, proyectoId: string, semanaId: string) {
  const empresaId = requerirAcceso(usuario);
  const obra = await db.proyecto.findFirst({ where: { id: proyectoId, empresaId, tipo: { not: "OFICINA" } }, select: { id: true, nombre: true } });
  const semana = await db.semana.findFirst({ where: { id: semanaId, empresaId }, select: { id: true, numero: true } });
  if (!obra || !semana) throw new ValidacionError("La obra o la semana no existen.");
  const [movimientos, partes, opciones, parteObra] = await Promise.all([
    db.movimientoSemanal.findMany({
      where: {
        semanaId,
        estatusAprobacion: "APROBADO",
        estatusPago: { in: ["LIQUIDADO", "PAGADO_PUENTE"] },
        beneficiarioProyecto: { proyectoId, proyecto: { empresaId } },
      },
      select: {
        id: true,
        origen: true,
        montoEntreSemana: true,
        montoFinSemana: true,
        montoPagado: true,
        beneficiarioProyecto: { select: { concepto: true, puesto: true, beneficiario: { select: { nombre: true } } } },
        prestamos: { where: { movimientoPrestamo: { estatus: "VIGENTE" } }, select: { monto: true, movimientoPrestamo: { select: { acreedorId: true } } } },
      },
      orderBy: [{ origen: "asc" }, { createdAt: "asc" }],
    }),
    db.partePrestamo.findMany({ where: { empresaId }, select: SELECT_PARTE }),
    opcionesPartes(empresaId),
    db.partePrestamo.findUnique({ where: { proyectoId }, select: { id: true } }),
  ]);
  const valor = new Map(partes.map((p) => [p.id, p.proyectoId ? `obra:${p.proyectoId}` : `parte:${p.id}`]));
  // Préstamos de esta obra en la semana capturados a mano (p. ej. la carga
  // inicial): se muestran para no registrarlos dos veces.
  const manuales = parteObra
    ? await db.movimientoPrestamo.findMany({
        where: { empresaId, deudorId: parteObra.id, semanaId, origen: { not: "REPORTE_GENERAL" }, tipo: "PRESTAMO", estatus: "VIGENTE" },
        select: { concepto: true, monto: true, acreedor: { select: SELECT_PARTE } },
      })
    : [];
  return {
    obra,
    semana,
    opciones: opciones.filter((o) => o.valor !== `obra:${proyectoId}`),
    pagos: movimientos.map(
      (m): PagoParaPrestamo => ({
        movimientoSemanalId: m.id,
        nombre: m.beneficiarioProyecto.beneficiario.nombre,
        concepto: [ORIGEN_PAGO[m.origen] ?? m.origen, m.beneficiarioProyecto.concepto?.trim() || m.beneficiarioProyecto.puesto?.trim()].filter(Boolean).join(" · "),
        pagado: redondear(m.montoPagado === null ? Number(m.montoEntreSemana) + Number(m.montoFinSemana) : Number(m.montoPagado)),
        asignaciones: m.prestamos.map((x) => ({ valorParte: valor.get(x.movimientoPrestamo.acreedorId) ?? "", monto: Number(x.monto) })),
      })
    ),
    manuales: manuales.map((x) => ({ concepto: x.concepto, monto: Number(x.monto), acreedor: nombreParte(x.acreedor) })),
  };
}

export type DatosPrestamoObraSemana = Awaited<ReturnType<typeof obtenerPagosParaPrestamo>>;

const AsignacionesSchema = z
  .array(
    z.object({
      movimientoSemanalId: z.string().min(1),
      valorParte: z.string().min(1),
      monto: z.coerce.number(),
    })
  )
  .max(500);

/**
 * Guarda con dinero de quién se pagó cada pago de la obra en la semana: un
 * préstamo por quien puso el dinero, ligado a sus pagos. Reemplaza lo que
 * había (los préstamos anteriores de esta obra y semana desde el Reporte
 * General se cancelan con motivo, nunca se borran). Sin cambios, no hace nada.
 */
export async function guardarPrestamosObraSemana(usuario: UsuarioSesion, proyectoId: string, semanaId: string, asignacionesCrudas: unknown) {
  const empresaId = requerirAcceso(usuario);
  const asignaciones = AsignacionesSchema.parse(asignacionesCrudas);
  if (asignaciones.some((a) => a.valorParte === `obra:${proyectoId}`)) {
    throw new ValidacionError("Una obra no se presta a sí misma: deja «Su propio dinero».");
  }
  return db.$transaction(async (tx) => {
    const datos = await obtenerPagosParaPrestamoTx(tx, empresaId, proyectoId, semanaId);
    const pagado = new Map(datos.pagos.map((p) => [p.id, p.pagado]));
    const deudorId = await resolverParte(tx, empresaId, `obra:${proyectoId}`);
    const conIds = [];
    for (const a of asignaciones) conIds.push({ movimientoSemanalId: a.movimientoSemanalId, acreedorId: await resolverParte(tx, empresaId, a.valorParte), monto: redondear(a.monto) });
    let grupos;
    try {
      grupos = agruparAsignaciones(conIds, pagado);
    } catch (e) {
      throw new ValidacionError((e as Error).message);
    }
    const anteriores = await tx.movimientoPrestamo.findMany({
      where: { empresaId, deudorId, semanaId, origen: "REPORTE_GENERAL", estatus: "VIGENTE" },
      select: { id: true, acreedorId: true, pagos: { select: { movimientoSemanalId: true, monto: true } } },
    });
    const firma = (gs: { acreedorId: string; pagos: { movimientoSemanalId: string; monto: unknown }[] }[]) =>
      gs
        .flatMap((g) => g.pagos.map((p) => `${g.acreedorId}|${p.movimientoSemanalId}|${Math.round(Number(p.monto) * 100)}`))
        .sort()
        .join(",");
    if (firma(anteriores) === firma(grupos)) return { cambios: false, prestamos: grupos.length };
    // Liquidaciones ligadas a los préstamos que se reemplazan: pasan al préstamo
    // nuevo del mismo acreedor. Si ya no hay o no alcanza, no se guarda.
    const abonos = await tx.movimientoPrestamo.findMany({
      where: { empresaId, estatus: "VIGENTE", prestamoLiquidadoId: { in: anteriores.map((a) => a.id) } },
      select: { id: true, monto: true, prestamoLiquidadoId: true },
    });
    const acreedorDe = new Map(anteriores.map((a) => [a.id, a.acreedorId]));
    const abonado = new Map<string, number>();
    for (const x of abonos) {
      const acreedor = acreedorDe.get(x.prestamoLiquidadoId!)!;
      abonado.set(acreedor, (abonado.get(acreedor) ?? 0) + Math.round(Number(x.monto) * 100));
    }
    for (const [acreedor, c] of abonado) {
      const g = grupos.find((x) => x.acreedorId === acreedor);
      if (!g || Math.round(g.monto * 100) < c) {
        throw new ValidacionError("Un préstamo de esta obra ya tiene liquidaciones por más de lo que quedaría: cancélalas primero en Préstamos entre obras.");
      }
    }
    for (const a of anteriores) await cancelarTx(tx, usuario, empresaId, a.id, "Reemplazado al editar los préstamos de la obra en el Reporte General.");
    for (const g of grupos) {
      const nuevo = await crearMovimientoTx(tx, usuario, empresaId, {
        tipo: "PRESTAMO",
        origen: "REPORTE_GENERAL",
        acreedorId: g.acreedorId,
        deudorId,
        fecha: datos.fechaFin,
        monto: g.monto,
        concepto: `Pagos Reporte General S${datos.numero} (${g.pagos.length} pago${g.pagos.length === 1 ? "" : "s"})`,
        semanaId,
        pagos: g.pagos,
      });
      for (const x of abonos.filter((a) => acreedorDe.get(a.prestamoLiquidadoId!) === g.acreedorId)) {
        await tx.movimientoPrestamo.update({ where: { id: x.id }, data: { prestamoLiquidadoId: nuevo.id } });
        await registrarAuditoriaTx(tx, {
          empresaId,
          usuarioId: usuario.id,
          entidad: "MovimientoPrestamo",
          entidadId: x.id,
          accion: "EDITAR",
          valorAnterior: { prestamoLiquidadoId: x.prestamoLiquidadoId },
          valorNuevo: { prestamoLiquidadoId: nuevo.id, motivo: "El préstamo se reemplazó desde el Reporte General." },
        });
      }
    }
    return { cambios: true, prestamos: grupos.length };
  });
}

async function obtenerPagosParaPrestamoTx(tx: Tx, empresaId: string, proyectoId: string, semanaId: string) {
  const semana = await tx.semana.findFirst({ where: { id: semanaId, empresaId }, select: { numero: true, fechaFin: true } });
  const obra = await tx.proyecto.findFirst({ where: { id: proyectoId, empresaId, tipo: { not: "OFICINA" } }, select: { id: true } });
  if (!semana || !obra) throw new ValidacionError("La obra o la semana no existen.");
  const pagos = await tx.movimientoSemanal.findMany({
    where: {
      semanaId,
      estatusAprobacion: "APROBADO",
      estatusPago: { in: ["LIQUIDADO", "PAGADO_PUENTE"] },
      beneficiarioProyecto: { proyectoId, proyecto: { empresaId } },
    },
    select: { id: true, montoEntreSemana: true, montoFinSemana: true, montoPagado: true },
  });
  // La fecha del préstamo es la del fin de semana, sin pasar de hoy.
  const hoy = new Date().toISOString().slice(0, 10);
  const fin = fechaIso(semana.fechaFin);
  return {
    numero: semana.numero,
    fechaFin: fin < hoy ? fin : hoy,
    pagos: pagos.map((p) => ({
      id: p.id,
      pagado: redondear(p.montoPagado === null ? Number(p.montoEntreSemana) + Number(p.montoFinSemana) : Number(p.montoPagado)),
    })),
  };
}

/** Resumen por obra de los préstamos de la semana (para la tarjeta del Reporte General). */
export async function resumenPrestamosSemana(usuario: UsuarioSesion, semanaId: string): Promise<Record<string, string>> {
  if (!puedeVerPrestamos(usuario) || !usuario.empresaId) return {};
  const movs = await db.movimientoPrestamo.findMany({
    where: { empresaId: usuario.empresaId, semanaId, tipo: "PRESTAMO", estatus: "VIGENTE", deudor: { proyectoId: { not: null } } },
    select: { monto: true, deudor: { select: { proyectoId: true } }, acreedor: { select: SELECT_PARTE }, _count: { select: { pagos: true } } },
  });
  const porObra = new Map<string, { pagos: number; partes: Map<string, number> }>();
  for (const m of movs) {
    const id = m.deudor.proyectoId!;
    const r = porObra.get(id) ?? { pagos: 0, partes: new Map() };
    r.pagos += m._count.pagos;
    const n = nombreParte(m.acreedor);
    r.partes.set(n, (r.partes.get(n) ?? 0) + Number(m.monto));
    porObra.set(id, r);
  }
  const fmt = (n: number) => `$${n.toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return Object.fromEntries(
    [...porObra].map(([id, r]) => [
      id,
      `${r.pagos > 0 ? `${r.pagos} pago${r.pagos === 1 ? "" : "s"} con préstamo · ` : "Préstamos: "}${[...r.partes].map(([n, v]) => `${n} ${fmt(v)}`).join(" · ")}`,
    ])
  );
}
