import "server-only";
import { z } from "zod";
import { db } from "@/lib/server/db";
import { registrarAuditoriaTx } from "@/lib/server/auditoria";
import { puedeGestionarUtilidades, puedeVerUtilidades } from "@/lib/server/permisos";
import type { UsuarioSesion } from "@/lib/server/session";
import { ProyectoNoEncontradoError, SinPermisoError, ValidacionError } from "@/lib/server/control-de-obra/proyectos";
import { capaRealDeEstimacion } from "@/lib/control-de-obra/cobro-estimacion";
import {
  categoriaMovimiento,
  categoriasEnCero,
  cobroDeEstimacion,
  estadoPago,
  redondear,
  resumenUtilidad,
  type CategoriaEgreso,
  type MovimientoPagoUtilidad,
  type PorCategoria,
  type ResultadoCobro,
  type ResumenUtilidad,
} from "@/lib/utilidades/calculo";

// ---------------------------------------------------------------------------
// Utilidades por obra (diciembre 2026). Lee lo que ya existe —cobros del
// cliente, pagos del Reporte General y gastos pagados directo por la empresa—
// y solo escribe lo propio: retiros de utilidad y saldo inicial de obras
// migradas. Fórmulas en lib/utilidades/calculo.ts; reglas en
// docs/negocio/09-utilidades.md.
// ---------------------------------------------------------------------------

function requerirAcceso(usuario: UsuarioSesion): string {
  if (!puedeVerUtilidades(usuario) || !usuario.empresaId) throw new SinPermisoError();
  return usuario.empresaId;
}

const fechaIso = (d: Date) => d.toISOString().slice(0, 10);

type DatosObra = {
  estimaciones: FilaEstimacionUtilidad[];
  semanas: Map<string, FilaSemanaUtilidad>;
  pagado: PorCategoria;
  porPagar: number;
  retirado: number;
};

export type FilaEstimacionUtilidad = ResultadoCobro & {
  estimacionClienteId: string;
  capaRealId: string;
  capa: "OPERATIVO" | "PRIVADO";
  numero: number | null;
  semana: number;
  total: number;
  estado: "COBRADA" | "PARCIAL" | "POR_COBRAR";
};

export type FilaSemanaUtilidad = {
  semanaId: string;
  numero: number;
  anio: number;
  fechaInicio: string;
  pagado: PorCategoria;
  pendiente: PorCategoria;
};

/** Carga todo lo de las obras pedidas en pocas consultas (una por fuente). */
async function cargarDatos(empresaId: string, proyectoIds: string[]): Promise<Map<string, DatosObra>> {
  const datos = new Map<string, DatosObra>(
    proyectoIds.map((id) => [id, { estimaciones: [], semanas: new Map(), pagado: categoriasEnCero(), porPagar: 0, retirado: 0 }])
  );
  const [estimaciones, movimientos, gastosDirectos, retiros] = await Promise.all([
    db.estimacionCliente.findMany({
      where: { empresaId, proyectoId: { in: proyectoIds }, capas: { some: { estatus: "EMITIDA" } } },
      select: {
        id: true,
        proyectoId: true,
        semana: { select: { numero: true, fechaInicio: true } },
        capas: {
          select: {
            id: true,
            capa: true,
            estatus: true,
            numero: true,
            total: true,
            montoIVA: true,
            movimientosFinancieros: {
              where: { estatus: "VIGENTE", tipo: { in: ["PAGO_ESTIMACION", "APLICACION_ESTIMACION"] } },
              select: { monto: true },
            },
          },
        },
      },
      orderBy: { semana: { fechaInicio: "asc" } },
    }),
    db.movimientoSemanal.findMany({
      where: { estatusAprobacion: "APROBADO", beneficiarioProyecto: { proyectoId: { in: proyectoIds }, proyecto: { empresaId } } },
      select: {
        id: true,
        origen: true,
        movimientoOrigenSaldoId: true,
        estatusPago: true,
        montoEntreSemana: true,
        montoFinSemana: true,
        montoPagado: true,
        beneficiarioProyecto: { select: { proyectoId: true } },
        semana: { select: { id: true, numero: true, anio: true, fechaInicio: true } },
      },
    }),
    // Gastos que la empresa pagó directo (sin reposición a nadie ni orden de
    // compra, que ya pasan por el Reporte General).
    db.gastoObra.findMany({
      where: { proyectoId: { in: proyectoIds }, proyecto: { empresaId }, estatus: "APROBADO", pagadorBeneficiarioId: null, ordenCompraId: null },
      select: { proyectoId: true, monto: true, semana: { select: { id: true, numero: true, anio: true, fechaInicio: true } } },
    }),
    db.retiroUtilidad.groupBy({
      by: ["proyectoId"],
      where: { empresaId, proyectoId: { in: proyectoIds }, estatus: "VIGENTE" },
      _sum: { monto: true },
    }),
  ]);

  for (const e of estimaciones) {
    const d = datos.get(e.proyectoId)!;
    const capaReal = capaRealDeEstimacion(e.capas.map((c) => ({ capa: c.capa, estatus: c.estatus, total: c.total, movimientos: [] })));
    const real = e.capas.find((c) => c.capa === capaReal && c.estatus === "EMITIDA");
    if (!real) continue;
    const cobradoConIva = e.capas.reduce((t, c) => t + c.movimientosFinancieros.reduce((s, m) => s + Number(m.monto), 0), 0);
    const total = Number(real.total);
    const cobro = cobroDeEstimacion({ total, iva: Number(real.montoIVA), cobrado: cobradoConIva });
    d.estimaciones.push({
      ...cobro,
      estimacionClienteId: e.id,
      capaRealId: real.id,
      capa: real.capa,
      numero: real.numero,
      semana: e.semana.numero,
      total: redondear(total),
      estado: cobro.porCobrar <= 0 ? "COBRADA" : cobro.cobrado > 0 ? "PARCIAL" : "POR_COBRAR",
    });
  }

  const semanaDe = (d: DatosObra, s: { id: string; numero: number; anio: number; fechaInicio: Date }) => {
    let fila = d.semanas.get(s.id);
    if (!fila) {
      fila = { semanaId: s.id, numero: s.numero, anio: s.anio, fechaInicio: fechaIso(s.fechaInicio), pagado: categoriasEnCero(), pendiente: categoriasEnCero() };
      d.semanas.set(s.id, fila);
    }
    return fila;
  };

  const planos: MovimientoPagoUtilidad[] = movimientos.map((m) => ({
    id: m.id,
    origen: m.origen,
    movimientoOrigenSaldoId: m.movimientoOrigenSaldoId,
    estatusPago: m.estatusPago,
    importe: Number(m.montoEntreSemana) + Number(m.montoFinSemana),
    montoPagado: m.montoPagado === null ? null : Number(m.montoPagado),
  }));
  const porId = new Map(planos.map((m) => [m.id, m]));
  movimientos.forEach((m, i) => {
    const d = datos.get(m.beneficiarioProyecto.proyectoId)!;
    const { estado, monto } = estadoPago(planos[i]);
    if (estado === "NO_CUENTA" || monto === 0) return;
    const categoria: CategoriaEgreso = categoriaMovimiento(planos[i], porId);
    const fila = semanaDe(d, m.semana);
    if (estado === "PAGADO") {
      d.pagado[categoria] += monto;
      fila.pagado[categoria] += monto;
    } else {
      d.porPagar += monto;
      fila.pendiente[categoria] += monto;
    }
  });
  for (const g of gastosDirectos) {
    const d = datos.get(g.proyectoId)!;
    d.pagado.GASTOS += Number(g.monto);
    semanaDe(d, g.semana).pagado.GASTOS += Number(g.monto);
  }
  for (const r of retiros) datos.get(r.proyectoId)!.retirado = Number(r._sum.monto ?? 0);
  return datos;
}

/** Obras migradas de Excel: tienen estimaciones o semanas importadas. */
async function obrasMigradas(empresaId: string, proyectoIds: string[]): Promise<Set<string>> {
  const [externas, cierres] = await Promise.all([
    db.estimacionExterna.findMany({ where: { empresaId, proyectoId: { in: proyectoIds } }, select: { proyectoId: true }, distinct: ["proyectoId"] }),
    db.cierreSemanaProyecto.findMany({ where: { proyectoId: { in: proyectoIds }, historicoImportado: true }, select: { proyectoId: true }, distinct: ["proyectoId"] }),
  ]);
  return new Set([...externas, ...cierres].map((x) => x.proyectoId));
}

function resumenDe(d: DatosObra, saldo: { cobradoSinIva: unknown; pagado: unknown } | null): ResumenUtilidad {
  return resumenUtilidad({
    cobros: d.estimaciones,
    pagado: d.pagado,
    porPagar: d.porPagar,
    retirado: d.retirado,
    saldoInicial: saldo ? { cobradoSinIva: Number(saldo.cobradoSinIva), pagado: Number(saldo.pagado) } : null,
  });
}

// Lista ---------------------------------------------------------------------

export type FilaObraUtilidad = {
  proyectoId: string;
  nombre: string;
  estatus: string;
  migrada: boolean;
  tieneSaldoInicial: boolean;
  /** Migrada sin saldo inicial: sus números no son de toda la obra y no se suman. */
  historicoIncompleto: boolean;
  porCobrarEstimaciones: number;
  resumen: ResumenUtilidad;
};

export async function obtenerUtilidadesPorObra(usuario: UsuarioSesion, opciones: { incluirInactivas?: boolean } = {}) {
  const empresaId = requerirAcceso(usuario);
  const proyectos = await db.proyecto.findMany({
    where: { empresaId, tipo: { not: "OFICINA" }, ...(opciones.incluirInactivas ? {} : { estatus: "ACTIVO" }) },
    select: { id: true, nombre: true, estatus: true, saldoInicialUtilidad: { select: { cobradoSinIva: true, pagado: true } } },
    orderBy: { nombre: "asc" },
  });
  const ids = proyectos.map((p) => p.id);
  const [datos, migradas] = await Promise.all([cargarDatos(empresaId, ids), obrasMigradas(empresaId, ids)]);
  return proyectos.map((p): FilaObraUtilidad => {
    const d = datos.get(p.id)!;
    const migrada = migradas.has(p.id);
    return {
      proyectoId: p.id,
      nombre: p.nombre,
      estatus: p.estatus,
      migrada,
      tieneSaldoInicial: Boolean(p.saldoInicialUtilidad),
      historicoIncompleto: migrada && !p.saldoInicialUtilidad,
      porCobrarEstimaciones: d.estimaciones.filter((e) => e.estado !== "COBRADA").length,
      resumen: resumenDe(d, p.saldoInicialUtilidad),
    };
  });
}

// Detalle -------------------------------------------------------------------

export type FilaRetiroUtilidad = {
  id: string;
  fecha: string;
  monto: number;
  metodoPago: string;
  notas: string | null;
  estatus: "VIGENTE" | "CANCELADO";
  motivoCancelacion: string | null;
  registradoPor: string;
  canceladoPor: string | null;
};

export async function obtenerDetalleUtilidad(usuario: UsuarioSesion, proyectoId: string) {
  const empresaId = requerirAcceso(usuario);
  const proyecto = await db.proyecto.findFirst({
    where: { id: proyectoId, empresaId, tipo: { not: "OFICINA" } },
    select: {
      id: true,
      nombre: true,
      estatus: true,
      saldoInicialUtilidad: {
        select: { cobradoSinIva: true, pagado: true, fechaCorte: true, notas: true, updatedAt: true, actualizadoPor: { select: { nombre: true } } },
      },
    },
  });
  if (!proyecto) throw new ProyectoNoEncontradoError();
  const [datos, migradas, retiros, externas] = await Promise.all([
    cargarDatos(empresaId, [proyectoId]),
    obrasMigradas(empresaId, [proyectoId]),
    db.retiroUtilidad.findMany({
      where: { empresaId, proyectoId },
      select: {
        id: true,
        fecha: true,
        monto: true,
        metodoPago: true,
        notas: true,
        estatus: true,
        motivoCancelacion: true,
        registradoPor: { select: { nombre: true } },
        canceladoPor: { select: { nombre: true } },
      },
      orderBy: [{ fecha: "desc" }, { createdAt: "desc" }],
    }),
    // Referencia para capturar el saldo inicial: estimaciones importadas con
    // fecha de pago (sin IVA), por capa.
    db.estimacionExterna.groupBy({
      by: ["capa"],
      where: { empresaId, proyectoId, fechaPago: { not: null } },
      _sum: { importe: true },
      _count: true,
    }),
  ]);
  const d = datos.get(proyectoId)!;
  const saldo = proyecto.saldoInicialUtilidad;
  const migrada = migradas.has(proyectoId);
  const referenciaExterna = (capa: "PRIVADO" | "OPERATIVO") => {
    const fila = externas.find((x) => x.capa === capa);
    return fila ? { importe: redondear(Number(fila._sum.importe ?? 0)), estimaciones: fila._count } : null;
  };
  return {
    proyecto: { id: proyecto.id, nombre: proyecto.nombre, estatus: proyecto.estatus },
    migrada,
    historicoIncompleto: migrada && !saldo,
    resumen: resumenDe(d, saldo),
    estimaciones: d.estimaciones,
    semanas: [...d.semanas.values()]
      .sort((a, b) => a.fechaInicio.localeCompare(b.fechaInicio))
      .map((s) => ({
        ...s,
        pagado: Object.fromEntries(Object.entries(s.pagado).map(([k, v]) => [k, redondear(v)])) as PorCategoria,
        pendiente: Object.fromEntries(Object.entries(s.pendiente).map(([k, v]) => [k, redondear(v)])) as PorCategoria,
      })),
    retiros: retiros.map(
      (r): FilaRetiroUtilidad => ({
        id: r.id,
        fecha: fechaIso(r.fecha),
        monto: Number(r.monto),
        metodoPago: r.metodoPago,
        notas: r.notas,
        estatus: r.estatus,
        motivoCancelacion: r.motivoCancelacion,
        registradoPor: r.registradoPor.nombre,
        canceladoPor: r.canceladoPor?.nombre ?? null,
      })
    ),
    saldoInicial: saldo
      ? {
          cobradoSinIva: Number(saldo.cobradoSinIva),
          pagado: Number(saldo.pagado),
          fechaCorte: fechaIso(saldo.fechaCorte),
          notas: saldo.notas,
          actualizadoPor: saldo.actualizadoPor.nombre,
          actualizadoEn: saldo.updatedAt.toISOString(),
        }
      : null,
    referenciaSaldoInicial: referenciaExterna("PRIVADO") ?? referenciaExterna("OPERATIVO"),
  };
}

export type DetalleUtilidad = Awaited<ReturnType<typeof obtenerDetalleUtilidad>>;

// Escrituras ----------------------------------------------------------------

const montoPositivo = z.coerce
  .number({ message: "Monto inválido." })
  .refine((n) => Number.isFinite(n) && n > 0, "El monto debe ser mayor a cero.")
  .refine((n) => Math.round(n * 100) === Math.round(n * 1000) / 10, "Máximo dos decimales.");
const montoNoNegativo = z.coerce
  .number({ message: "Monto inválido." })
  .refine((n) => Number.isFinite(n) && n >= 0, "El monto no puede ser negativo.")
  .refine((n) => Math.round(n * 100) === Math.round(n * 1000) / 10, "Máximo dos decimales.");
const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida.");
const notas = z
  .string()
  .trim()
  .max(500, "Máximo 500 caracteres.")
  .nullish()
  .transform((v) => v || null);

const RetiroSchema = z.object({
  monto: montoPositivo,
  fecha,
  metodoPago: z.enum(["EFECTIVO", "TRANSFERENCIA", "TARJETA_DEBITO", "TARJETA_CREDITO"], { message: "Forma de pago inválida." }),
  notas,
});

async function obraDeEmpresa(empresaId: string, proyectoId: string) {
  const p = await db.proyecto.findFirst({ where: { id: proyectoId, empresaId, tipo: { not: "OFICINA" } }, select: { id: true } });
  if (!p) throw new ProyectoNoEncontradoError();
}

export async function registrarRetiroUtilidad(usuario: UsuarioSesion, proyectoId: string, datosCrudos: unknown) {
  if (!puedeGestionarUtilidades(usuario) || !usuario.empresaId) throw new SinPermisoError();
  const empresaId = usuario.empresaId;
  const datos = RetiroSchema.parse(datosCrudos);
  await obraDeEmpresa(empresaId, proyectoId);
  return db.$transaction(async (tx) => {
    const retiro = await tx.retiroUtilidad.create({
      data: {
        empresaId,
        proyectoId,
        fecha: new Date(`${datos.fecha}T00:00:00Z`),
        monto: datos.monto,
        metodoPago: datos.metodoPago,
        notas: datos.notas,
        registradoPorId: usuario.id,
      },
      select: { id: true },
    });
    await registrarAuditoriaTx(tx, {
      empresaId,
      usuarioId: usuario.id,
      entidad: "RetiroUtilidad",
      entidadId: retiro.id,
      accion: "CREAR",
      valorNuevo: { proyectoId, ...datos },
    });
    return retiro;
  });
}

export async function cancelarRetiroUtilidad(usuario: UsuarioSesion, retiroId: string, motivoCrudo: unknown) {
  if (!puedeGestionarUtilidades(usuario) || !usuario.empresaId) throw new SinPermisoError();
  const empresaId = usuario.empresaId;
  const motivo = z.string().trim().min(3, "Escribe el motivo de la cancelación.").max(300).parse(motivoCrudo);
  return db.$transaction(async (tx) => {
    const retiro = await tx.retiroUtilidad.findFirst({ where: { id: retiroId, empresaId }, select: { id: true, estatus: true } });
    if (!retiro) throw new ValidacionError("El retiro no existe.");
    if (retiro.estatus === "CANCELADO") throw new ValidacionError("El retiro ya está cancelado.");
    await tx.retiroUtilidad.update({
      where: { id: retiro.id },
      data: { estatus: "CANCELADO", motivoCancelacion: motivo, canceladoPorId: usuario.id, canceladoEn: new Date() },
    });
    await registrarAuditoriaTx(tx, {
      empresaId,
      usuarioId: usuario.id,
      entidad: "RetiroUtilidad",
      entidadId: retiro.id,
      accion: "CAMBIAR_ESTATUS",
      valorAnterior: { estatus: "VIGENTE" },
      valorNuevo: { estatus: "CANCELADO", motivoCancelacion: motivo },
    });
  });
}

const SaldoInicialSchema = z.object({ cobradoSinIva: montoNoNegativo, pagado: montoNoNegativo, fechaCorte: fecha, notas });

export async function guardarSaldoInicialUtilidad(usuario: UsuarioSesion, proyectoId: string, datosCrudos: unknown) {
  if (!puedeGestionarUtilidades(usuario) || !usuario.empresaId) throw new SinPermisoError();
  const empresaId = usuario.empresaId;
  const datos = SaldoInicialSchema.parse(datosCrudos);
  await obraDeEmpresa(empresaId, proyectoId);
  return db.$transaction(async (tx) => {
    const anterior = await tx.saldoInicialUtilidad.findUnique({
      where: { proyectoId },
      select: { id: true, cobradoSinIva: true, pagado: true, fechaCorte: true, notas: true },
    });
    const data = {
      cobradoSinIva: datos.cobradoSinIva,
      pagado: datos.pagado,
      fechaCorte: new Date(`${datos.fechaCorte}T00:00:00Z`),
      notas: datos.notas,
      actualizadoPorId: usuario.id,
    };
    const guardado = await tx.saldoInicialUtilidad.upsert({
      where: { proyectoId },
      create: { empresaId, proyectoId, ...data },
      update: data,
      select: { id: true },
    });
    await registrarAuditoriaTx(tx, {
      empresaId,
      usuarioId: usuario.id,
      entidad: "SaldoInicialUtilidad",
      entidadId: guardado.id,
      accion: anterior ? "EDITAR" : "CREAR",
      valorAnterior: anterior
        ? { cobradoSinIva: Number(anterior.cobradoSinIva), pagado: Number(anterior.pagado), fechaCorte: fechaIso(anterior.fechaCorte), notas: anterior.notas }
        : undefined,
      valorNuevo: { proyectoId, ...datos },
    });
  });
}
