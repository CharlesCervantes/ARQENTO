import "server-only";
import { db } from "@/lib/server/db";
import { Prisma } from "@/lib/generated/prisma/client";
import { registrarAuditoriaTx } from "@/lib/server/auditoria";
import { obtenerArchivo } from "@/lib/server/archivos";
import { puedeGestionarRecibos, puedeVerRecibosFinancieros } from "@/lib/server/permisos";
import type { UsuarioSesion } from "@/lib/server/session";
import { limitadoASusObras } from "@/lib/server/control-de-obra/obras-visibles";
import { RegistroNoEncontradoError } from "@/lib/server/control-de-obra/estructura-contractual";
import { SinPermisoError, ValidacionError } from "@/lib/server/control-de-obra/proyectos";

// Recibo de pagos de Personal / Administración (diciembre 2026). Un recibo por
// persona y semana con lo que REALMENTE se le pagó: el monto de cada
// liquidación (montoPagado), aunque se haya redondeado. Así coincide con el
// sobre que arma el pagador. Se puede generar con lo que ya esté liquidado:
// lo pendiente se lista aparte y no suma. Si después cambia una liquidación o
// se liquida otro pago, el recibo se marca «Desactualizado» y se regenera (el
// anterior queda SUPERSEDIDO, nunca se borra).

type Tx = Prisma.TransactionClient;
const DIA = 86_400_000;
const centavos = (n: number) => Math.round(n * 100) / 100;

export type EstadoLineaRecibo = "PAGADO" | "PUENTE" | "PENDIENTE";

export type LineaReciboPersonal = {
  movimientoId: string;
  obra: string;
  concepto: string;
  semana: string;
  importeOriginal: number;
  // Lo que se le dio (null mientras está pendiente).
  pagado: number | null;
  // pagado − importe original (null mientras está pendiente).
  diferencia: number | null;
  estado: EstadoLineaRecibo;
  fechaPago: string | null;
  nota: string | null;
};

export type EstadoReciboPersonal = { id: string; folio: string; total: number; desactualizado: boolean };

const ORIGEN: Record<string, string> = {
  ADMINISTRACION_INTERNA: "Administración interna",
  REPOSICION_GASTOS: "Reposición de gastos",
  CORTE_CONTRATISTA: "Corte de la semana",
  ORDEN_COMPRA: "Orden de compra",
  MANUAL: "Pago",
  SALDO_TRASLADADO: "Saldo trasladado",
  NOMINA: "Nómina",
};

function requerirGenerar(usuario: UsuarioSesion): string {
  // Los mismos roles que generan recibos de contratistas, salvo el
  // Supervisor: no ve los pagos de otras personas.
  if (!usuario.empresa || !puedeGestionarRecibos(usuario) || limitadoASusObras(usuario)) throw new SinPermisoError();
  return usuario.empresa.id;
}

function requerirVer(usuario: UsuarioSesion): string {
  if (!usuario.empresa || !puedeVerRecibosFinancieros(usuario) || limitadoASusObras(usuario)) throw new SinPermisoError();
  return usuario.empresa.id;
}

// La persona y sus alias (mismo criterio que Mi reporte). Solo Personal /
// Administración.
async function personaDe(cliente: Tx | typeof db, empresaId: string, beneficiarioId: string) {
  const b = await cliente.beneficiario.findFirst({
    where: { id: beneficiarioId, empresaId },
    select: { id: true, nombre: true, tipo: true, mismaPersonaQueId: true },
  });
  if (!b) throw new RegistroNoEncontradoError("La persona");
  const raizId = b.mismaPersonaQueId ?? b.id;
  const todos = await cliente.beneficiario.findMany({
    where: { empresaId, OR: [{ id: raizId }, { mismaPersonaQueId: raizId }] },
    select: { id: true, nombre: true, tipo: true },
  });
  const raiz = todos.find((x) => x.id === raizId) ?? b;
  if (!todos.some((x) => x.tipo === "ADMINISTRACION")) {
    throw new ValidacionError("Este recibo es solo para Personal / Administración.");
  }
  return { raizId, nombre: raiz.nombre, ids: [...new Set([b.id, ...todos.map((x) => x.id)])] };
}

const etiquetaSemana = (s: { numero: number; anio: number }) => `Semana ${s.numero}`;

// Pagos de la persona para el recibo de la semana: los de la semana, los de
// semanas anteriores que se pagaron en esta semana, y los de semanas
// anteriores que siguen pendientes (solo se listan).
export async function lineasReciboPersonal(
  cliente: Tx | typeof db,
  empresaId: string,
  beneficiarioIds: string[],
  semana: { id: string; fechaInicio: Date }
): Promise<LineaReciboPersonal[]> {
  const inicio = semana.fechaInicio;
  const fin = new Date(inicio.getTime() + 7 * DIA);
  const movimientos = await cliente.movimientoSemanal.findMany({
    where: {
      estatusAprobacion: "APROBADO",
      beneficiarioProyecto: { beneficiarioId: { in: beneficiarioIds }, proyecto: { empresaId } },
      OR: [
        { semanaId: semana.id },
        { semana: { fechaInicio: { lt: inicio } }, estatusPago: { in: ["LIQUIDADO", "PAGADO_PUENTE"] }, fechaPago: { gte: inicio, lt: fin } },
        { semana: { fechaInicio: { lt: inicio } }, estatusPago: "PENDIENTE_PAGO" },
      ],
    },
    select: {
      id: true,
      origen: true,
      montoEntreSemana: true,
      montoFinSemana: true,
      montoPagado: true,
      estatusPago: true,
      fechaPago: true,
      resultadoLiquidacion: true,
      saldoTrasladado: true,
      porcentajeAdministracionInterna: true,
      semana: { select: { numero: true, anio: true, fechaInicio: true } },
      beneficiarioProyecto: { select: { concepto: true, proyecto: { select: { nombre: true, tipo: true } } } },
    },
    orderBy: [{ semana: { fechaInicio: "asc" } }, { createdAt: "asc" }],
  });

  const lineas: LineaReciboPersonal[] = [];
  for (const m of movimientos) {
    const importe = centavos(Number(m.montoEntreSemana) + Number(m.montoFinSemana));
    const estado: EstadoLineaRecibo | null =
      m.estatusPago === "LIQUIDADO" ? "PAGADO" : m.estatusPago === "PAGADO_PUENTE" ? "PUENTE" : m.estatusPago === "PENDIENTE_PAGO" ? "PENDIENTE" : null;
    if (!estado || (importe === 0 && estado === "PENDIENTE")) continue;
    const pagado = estado === "PENDIENTE" ? null : centavos(m.montoPagado != null ? Number(m.montoPagado) : importe);
    let concepto = ORIGEN[m.origen] ?? "Pago";
    if (m.origen === "ADMINISTRACION_INTERNA" && m.porcentajeAdministracionInterna != null) {
      concepto += ` (${Number(m.porcentajeAdministracionInterna).toLocaleString("es-MX", { maximumFractionDigits: 4 })} %)`;
    } else if (m.origen === "MANUAL" && m.beneficiarioProyecto.concepto) {
      concepto = m.beneficiarioProyecto.concepto;
    }
    const nota =
      m.resultadoLiquidacion === "MENOR_TRASLADADO" && m.saldoTrasladado != null
        ? `Saldo de ${Number(m.saldoTrasladado).toLocaleString("es-MX", { style: "currency", currency: "MXN" })} pasó a la semana siguiente`
        : m.resultadoLiquidacion === "MENOR_CERRADO"
          ? "Se pagó menos y el saldo se cerró"
          : null;
    lineas.push({
      movimientoId: m.id,
      obra: m.beneficiarioProyecto.proyecto.tipo === "OFICINA" ? "Empresa" : m.beneficiarioProyecto.proyecto.nombre,
      concepto,
      semana: etiquetaSemana(m.semana),
      importeOriginal: importe,
      pagado,
      diferencia: pagado === null ? null : centavos(pagado - importe),
      estado,
      fechaPago: m.fechaPago?.toISOString() ?? null,
      nota,
    });
  }
  return lineas;
}

export const totalPagado = (lineas: LineaReciboPersonal[]) => centavos(lineas.reduce((t, l) => t + (l.pagado ?? 0), 0));

// Huella de lo que dice el recibo: si cambia cualquier pago (se liquida otro,
// se corrige un monto), el recibo ya no coincide.
const huella = (lineas: LineaReciboPersonal[]) =>
  lineas
    .map((l) => `${l.movimientoId}:${l.estado}:${l.pagado ?? "-"}:${l.importeOriginal}`)
    .sort()
    .join("|");

export async function generarReciboPersonal(usuario: UsuarioSesion, beneficiarioId: string, semanaId: string) {
  const empresaId = requerirGenerar(usuario);
  return db.$transaction(async (tx) => {
    const semana = await tx.semana.findFirst({ where: { id: semanaId, empresaId }, select: { id: true, numero: true, anio: true, fechaInicio: true, fechaFin: true } });
    if (!semana) throw new RegistroNoEncontradoError("La semana");
    const persona = await personaDe(tx, empresaId, beneficiarioId);
    const lineas = await lineasReciboPersonal(tx, empresaId, persona.ids, semana);
    const total = totalPagado(lineas);
    if (!lineas.some((l) => l.pagado !== null)) {
      throw new ValidacionError("Todavía no hay pagos liquidados para este recibo.");
    }

    const vigente = await tx.reciboPersonal.findFirst({
      where: { empresaId, beneficiarioId: persona.raizId, semanaId, estatus: "VIGENTE" },
    });
    if (vigente) await tx.reciboPersonal.update({ where: { id: vigente.id }, data: { estatus: "SUPERSEDIDO" } });

    // Misma serie de folios que los recibos de contratistas (contador
    // atómico: la fila de Empresa queda bloqueada hasta el final).
    const empresa = await tx.empresa.update({
      where: { id: empresaId },
      data: { ultimoFolioRecibo: { increment: 1 } },
      select: { ultimoFolioRecibo: true, nombre: true, razonSocial: true, reciboRazonSocial: true, logoRef: true },
    });
    const folio = `REC-${String(empresa.ultimoFolioRecibo).padStart(6, "0")}`;
    const configuracionSnapshot = {
      razonSocial: empresa.reciboRazonSocial ?? empresa.razonSocial ?? empresa.nombre,
      logoRef: empresa.logoRef,
      persona: persona.nombre,
      semana: { numero: semana.numero, anio: semana.anio, inicio: semana.fechaInicio.toISOString(), fin: semana.fechaFin.toISOString() },
      generadoPor: usuario.nombre,
      huella: huella(lineas),
    };
    const recibo = await tx.reciboPersonal.create({
      data: {
        empresaId,
        beneficiarioId: persona.raizId,
        semanaId,
        numeroFolio: empresa.ultimoFolioRecibo,
        folio,
        estatus: "VIGENTE",
        configuracionSnapshot,
        lineas: lineas as unknown as Prisma.InputJsonValue,
        total,
        generadoPorId: usuario.id,
      },
    });
    await registrarAuditoriaTx(tx, {
      empresaId,
      usuarioId: usuario.id,
      entidad: "ReciboPersonal",
      entidadId: recibo.id,
      accion: vigente ? "EDITAR" : "CREAR",
      valorAnterior: vigente ? { folio: vigente.folio, estatus: "VIGENTE", total: Number(vigente.total) } : null,
      valorNuevo: { folio, estatus: "VIGENTE", total, persona: persona.nombre, semana: semana.numero, pagos: lineas.length },
    });
    return { id: recibo.id, folio, total, esRegeneracion: Boolean(vigente) };
  });
}

// Recibo vigente de cada persona en la semana y si sigue coincidiendo con lo
// pagado. Clave: cualquiera de los beneficiarioId pedidos.
export async function estadoRecibosPersonal(
  usuario: UsuarioSesion,
  semanaId: string,
  beneficiarioIds: string[]
): Promise<Record<string, EstadoReciboPersonal>> {
  if (!usuario.empresa || beneficiarioIds.length === 0) return {};
  const empresaId = usuario.empresa.id;
  const semana = await db.semana.findFirst({ where: { id: semanaId, empresaId }, select: { id: true, fechaInicio: true } });
  if (!semana) return {};
  const resultado: Record<string, EstadoReciboPersonal> = {};
  for (const id of beneficiarioIds) {
    const persona = await personaDe(db, empresaId, id).catch(() => null);
    if (!persona) continue;
    const recibo = await db.reciboPersonal.findFirst({
      where: { empresaId, beneficiarioId: persona.raizId, semanaId, estatus: "VIGENTE" },
      select: { id: true, folio: true, total: true, configuracionSnapshot: true },
    });
    if (!recibo) continue;
    const actuales = await lineasReciboPersonal(db, empresaId, persona.ids, semana);
    const guardada = (recibo.configuracionSnapshot as { huella?: string } | null)?.huella ?? "";
    resultado[id] = { id: recibo.id, folio: recibo.folio, total: Number(recibo.total), desactualizado: guardada !== huella(actuales) };
  }
  return resultado;
}

export type DatosPdfReciboPersonal = {
  folio: string;
  generadoEn: string;
  generadoPor: string;
  razonSocial: string;
  logoBuffer: Buffer | null;
  persona: string;
  semana: { numero: number; anio: number; inicio: string; fin: string };
  lineas: LineaReciboPersonal[];
  total: number;
  vigente: boolean;
};

export async function obtenerDatosPdfReciboPersonal(usuario: UsuarioSesion, reciboId: string): Promise<DatosPdfReciboPersonal> {
  const empresaId = requerirVer(usuario);
  const r = await db.reciboPersonal.findFirst({ where: { id: reciboId, empresaId } });
  if (!r) throw new RegistroNoEncontradoError("El recibo");
  const c = r.configuracionSnapshot as {
    razonSocial: string;
    logoRef: string | null;
    persona: string;
    semana: { numero: number; anio: number; inicio: string; fin: string };
    generadoPor: string;
  };
  const logoBuffer = c.logoRef ? await obtenerArchivo(c.logoRef).catch(() => null) : null;
  return {
    folio: r.folio,
    generadoEn: r.createdAt.toISOString(),
    generadoPor: c.generadoPor,
    razonSocial: c.razonSocial,
    logoBuffer,
    persona: c.persona,
    semana: c.semana,
    lineas: r.lineas as unknown as LineaReciboPersonal[],
    total: Number(r.total),
    vigente: r.estatus === "VIGENTE",
  };
}
