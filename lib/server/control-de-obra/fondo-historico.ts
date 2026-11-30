import "server-only";
import { db } from "@/lib/server/db";
import { Prisma } from "@/lib/generated/prisma/client";
import { registrarAuditoriaTx } from "@/lib/server/auditoria";
import { puedeRegistrarMovimientoFinancieroCliente } from "@/lib/server/permisos";
import type { UsuarioSesion } from "@/lib/server/session";
import {
  aplicacionesHistoricasPendientes,
  centavos,
  disponibleParaHistorico,
  situacionFondo,
  type MovimientoFondo,
} from "@/lib/control-de-obra/fondo-cliente";
import { SinPermisoError, ValidacionError, obtenerProyecto } from "./proyectos";

// ---------------------------------------------------------------------------
// Fondo histórico — fondo del cliente recibido antes de ARQENTO (diciembre
// 2026). Se captura como APORTACION_FONDO con modalidadHistorica:
// - FONDO_TOTAL_HISTORICO: todo lo recibido. Se aplica UNA sola vez a las
//   estimaciones privadas importadas (EstimacionExterna, capa PRIVADO), en
//   orden de folio, con una APLICACION_ESTIMACION por estimación ligada a
//   estimacionExternaId. Lo que sobra queda disponible para la primera
//   estimación nueva de Privado.
// - SALDO_AL_CORTE: lo que quedaba después de la última estimación importada.
//   No se aplica al histórico (ya lo descontó la hoja de origen).
// Ambas son solo de Privado y no son ingreso nuevo. La EstimacionExterna no
// se modifica: folio, importe e historial quedan como se importaron.
// ---------------------------------------------------------------------------

type Cliente = Prisma.TransactionClient;

export const SELECT_MOVIMIENTO_FONDO = {
  id: true,
  tipo: true,
  monto: true,
  fecha: true,
  modalidadHistorica: true,
  estimacionExternaId: true,
  estimacionClienteCapa: { select: { capa: true } },
} satisfies Prisma.MovimientoFinancieroClienteSelect;

export type FilaMovimientoFondo = Prisma.MovimientoFinancieroClienteGetPayload<{ select: typeof SELECT_MOVIMIENTO_FONDO }>;

export function aMovimientoFondo(m: FilaMovimientoFondo): MovimientoFondo {
  return {
    tipo: m.tipo,
    monto: Number(m.monto),
    modalidadHistorica: m.modalidadHistorica,
    capaAplicacion: m.estimacionClienteCapa?.capa ?? null,
    estimacionExternaId: m.estimacionExternaId,
  };
}

/** Movimientos VIGENTES del proyecto (opcionalmente hasta un corte de documento). */
export function movimientosFondoTx(cliente: Cliente, proyectoId: string, opciones: { empresaId?: string; hasta?: Date } = {}) {
  return cliente.movimientoFinancieroCliente.findMany({
    where: {
      proyectoId,
      estatus: "VIGENTE",
      ...(opciones.empresaId && { empresaId: opciones.empresaId }),
      ...(opciones.hasta && { createdAt: { lte: opciones.hasta } }),
    },
    select: SELECT_MOVIMIENTO_FONDO,
  });
}

export async function situacionFondoTx(cliente: Cliente, proyectoId: string, opciones: { empresaId?: string; hasta?: Date } = {}) {
  return situacionFondo((await movimientosFondoTx(cliente, proyectoId, opciones)).map(aMovimientoFondo));
}

/**
 * Aplica el fondo total histórico a las estimaciones privadas importadas que
 * todavía no están cubiertas. Idempotente: lo ya aplicado no se vuelve a
 * descontar. Debe llamarse con el lock del proyecto tomado.
 */
export async function aplicarFondoHistoricoTx(
  tx: Cliente,
  ctx: { empresaId: string; proyectoId: string; usuarioId: string }
): Promise<{ aplicado: number; estimaciones: number }> {
  const movimientos = await movimientosFondoTx(tx, ctx.proyectoId, { empresaId: ctx.empresaId });
  const situacion = situacionFondo(movimientos.map(aMovimientoFondo));
  const disponible = disponibleParaHistorico(situacion);
  if (disponible <= 0) return { aplicado: 0, estimaciones: 0 };

  const aportacion = movimientos.find((m) => m.modalidadHistorica === "FONDO_TOTAL_HISTORICO")!;
  const externas = await tx.estimacionExterna.findMany({
    where: { proyectoId: ctx.proyectoId, empresaId: ctx.empresaId, capa: "PRIVADO" },
    select: { id: true, numero: true, importeNeto: true },
  });
  const aplicadoPorExterna = new Map<string, number>();
  for (const m of movimientos)
    if (m.estimacionExternaId) aplicadoPorExterna.set(m.estimacionExternaId, (aplicadoPorExterna.get(m.estimacionExternaId) ?? 0) + Number(m.monto));

  const pendientes = aplicacionesHistoricasPendientes(
    externas.map((e) => ({ id: e.id, numero: e.numero, importeNeto: Number(e.importeNeto), aplicado: aplicadoPorExterna.get(e.id) ?? 0 })),
    disponible
  );
  let aplicado = 0;
  for (const p of pendientes) {
    const movimiento = await tx.movimientoFinancieroCliente.create({
      data: {
        empresaId: ctx.empresaId,
        proyectoId: ctx.proyectoId,
        tipo: "APLICACION_ESTIMACION",
        monto: p.monto,
        fecha: aportacion.fecha,
        estimacionExternaId: p.estimacionExternaId,
        notas: `Fondo total histórico aplicado a la Est. ${p.numero} privada (emitida antes de ARQENTO).`,
        registradoPorId: ctx.usuarioId,
      },
    });
    await registrarAuditoriaTx(tx, {
      empresaId: ctx.empresaId,
      usuarioId: ctx.usuarioId,
      entidad: "MovimientoFinancieroCliente",
      entidadId: movimiento.id,
      accion: "CREAR",
      valorNuevo: { tipo: "APLICACION_ESTIMACION", monto: p.monto, estimacionExternaId: p.estimacionExternaId, numero: p.numero, fondoHistorico: true },
    });
    aplicado += p.monto;
  }
  return { aplicado: centavos(aplicado), estimaciones: pendientes.length };
}

/** "Aplicar al histórico": repetible sin duplicar (ver aplicarFondoHistoricoTx). */
export async function aplicarFondoHistorico(usuario: UsuarioSesion, proyectoId: string) {
  if (!puedeRegistrarMovimientoFinancieroCliente(usuario)) throw new SinPermisoError();
  if (!usuario.empresa) throw new SinPermisoError();
  const empresaId = usuario.empresa.id;
  await obtenerProyecto(usuario, proyectoId);
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM proyectos WHERE id = ${proyectoId} FOR UPDATE`;
    const situacion = await situacionFondoTx(tx, proyectoId, { empresaId });
    if (situacion.historico.modalidad !== "FONDO_TOTAL_HISTORICO") {
      throw new ValidacionError("Solo un fondo total histórico se aplica a las estimaciones importadas.");
    }
    return aplicarFondoHistoricoTx(tx, { empresaId, proyectoId, usuarioId: usuario.id });
  });
}

export type ResumenFondoHistorico = {
  modalidad: "FONDO_TOTAL_HISTORICO" | "SALDO_AL_CORTE";
  aportado: number;
  aplicadoHistorico: number;
  estimacionesCubiertas: number;
  estimacionesImportadas: number;
  importeImportado: number;
  // Lo que falta cubrir de las estimaciones importadas (solo fondo total).
  pendienteHistorico: number;
  disponible: number;
};

/** Resumen para Control contractual Privado; null si no hay fondo histórico. */
export async function resumenFondoHistoricoTx(cliente: Cliente, proyectoId: string, hasta?: Date): Promise<ResumenFondoHistorico | null> {
  const movimientos = await movimientosFondoTx(cliente, proyectoId, { hasta });
  const situacion = situacionFondo(movimientos.map(aMovimientoFondo));
  if (!situacion.historico.modalidad) return null;
  const externas = await cliente.estimacionExterna.findMany({
    where: { proyectoId, capa: "PRIVADO" },
    select: { id: true, importeNeto: true },
  });
  const aplicado = new Map<string, number>();
  for (const m of movimientos)
    if (m.estimacionExternaId) aplicado.set(m.estimacionExternaId, (aplicado.get(m.estimacionExternaId) ?? 0) + Number(m.monto));
  const importeImportado = externas.reduce((t, e) => t + centavos(Number(e.importeNeto)), 0);
  const cubiertas = externas.filter((e) => (aplicado.get(e.id) ?? 0) >= centavos(Number(e.importeNeto)) - 0.005).length;
  const r2 = centavos;
  return {
    modalidad: situacion.historico.modalidad,
    aportado: situacion.historico.aportado,
    aplicadoHistorico: situacion.historico.aplicadoHistorico,
    estimacionesCubiertas: cubiertas,
    estimacionesImportadas: externas.length,
    importeImportado: r2(importeImportado),
    pendienteHistorico: situacion.historico.modalidad === "FONDO_TOTAL_HISTORICO" ? r2(Math.max(0, importeImportado - situacion.historico.aplicadoHistorico)) : 0,
    disponible: situacion.privado.disponible,
  };
}
