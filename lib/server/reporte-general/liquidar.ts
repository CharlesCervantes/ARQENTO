import "server-only";
import * as z from "zod";
import { db } from "@/lib/server/db";
import { Prisma } from "@/lib/generated/prisma/client";
import { registrarAuditoriaTx } from "@/lib/server/auditoria";
import { puedeLiquidarPagos } from "@/lib/server/permisos";
import type { UsuarioSesion } from "@/lib/server/session";
import { SinPermisoError, ValidacionError } from "@/lib/server/control-de-obra/proyectos";
import { RegistroNoEncontradoError } from "@/lib/server/control-de-obra/estructura-contractual";
import { motivosDeRevision } from "@/lib/control-de-obra/reposicion-estado";
import { obtenerOCrearSemanaTx } from "@/lib/server/semanas";
import {
  aCentavos,
  compararPago,
  deCentavos,
  leerMontoPagado,
  resolverLiquidacion,
  type DecisionPagoMenor,
} from "@/lib/reporte-general/liquidacion";

type Cliente = Prisma.TransactionClient;

const DatosLiquidacionSchema = z.object({
  fechaPago: z.coerce.date(),
  metodoPago: z.enum(["EFECTIVO", "TRANSFERENCIA", "TARJETA_DEBITO", "TARJETA_CREDITO"]),
  referenciaPago: z.string().trim().optional().nullable(),
  notasPago: z.string().trim().optional().nullable(),
});

type DatosLiquidacion = z.infer<typeof DatosLiquidacionSchema>;

// Monto real (diciembre 2026). Ausente = se pagó exactamente el saldo
// pendiente (así liquida una reposición cuyo último abono deja el saldo en 0).
// pendienteMostrado: el saldo que vio el usuario al capturar; si cambió antes
// de guardar, no se registra nada.
export type MontoLiquidacion = {
  montoPagado: number;
  decision: DecisionPagoMenor | null;
  pendienteMostrado: number | null;
};

const MontoSchema = z.object({
  montoPagado: z.unknown(),
  decision: z.enum(["LIQUIDAR_CON_MONTO", "PASAR_SALDO"]).optional().nullable(),
  pendienteMostrado: z.coerce.number().optional().nullable(),
});

function leerMonto(crudo: unknown): MontoLiquidacion {
  const datos = MontoSchema.parse(crudo ?? {});
  const leido = leerMontoPagado(datos.montoPagado);
  if ("error" in leido) throw new ValidacionError(leido.error);
  return {
    montoPagado: leido.monto,
    decision: datos.decision ?? null,
    pendienteMostrado: datos.pendienteMostrado ?? null,
  };
}

// R2 — abono final de una reposición al liquidarla. Orden de bloqueo único
// en todo el ciclo de reposiciones: primero el MovimientoSemanal (ya lo tomó
// el llamador), después la ReposicionGastos. Se relee todo con el bloqueo
// tomado. El abono final y el movimiento LIQUIDADO son dos representaciones
// de la MISMA obligación — nunca dos pagos (ver reposicion-estado.ts; C7:
// Tesorería debe usar una sola fuente de pagos por reposición).
async function saldoReposicionTx(tx: Cliente, ctx: { empresaId: string }, movimientoId: string, montoMovimiento: number) {
  const ref = await tx.reposicionGastos.findFirst({
    where: { movimientoSemanalId: movimientoId, empresaId: ctx.empresaId },
    select: { id: true },
  });
  // Movimiento de reposición sin ReposicionGastos ligada (dato histórico):
  // se liquida como siempre, sin abono.
  if (!ref) return null;

  await tx.$queryRaw`SELECT id FROM reposiciones_gastos WHERE id = ${ref.id} FOR UPDATE`;
  const reposicion = await tx.reposicionGastos.findUniqueOrThrow({
    where: { id: ref.id },
    include: { gastos: { select: { monto: true } }, abonos: { select: { monto: true } } },
  });
  const total = reposicion.gastos.reduce((t, g) => t + Number(g.monto), 0);
  const abonado = reposicion.abonos.reduce((t, a) => t + Number(a.monto), 0);

  // Una inconsistencia histórica (clase B) nunca se corrige sola ni se agrava
  // con un pago nuevo: se bloquea la liquidación hasta revisarla.
  const motivos = motivosDeRevision({
    total,
    abonado,
    cerrada: reposicion.cerrada,
    estatusPago: "PENDIENTE_PAGO",
    montoMovimiento,
  });
  if (motivos.length > 0) {
    throw new ValidacionError(
      "Esta reposición tiene inconsistencias entre sus abonos, su cierre o su importe y requiere revisión antes de liquidarla. No se registró ningún pago."
    );
  }
  return { id: reposicion.id, abonado: deCentavos(aCentavos(abonado)), saldo: deCentavos(aCentavos(total) - aCentavos(abonado)) };
}

async function registrarAbonoFinalReposicionTx(
  tx: Cliente,
  ctx: { empresaId: string; usuarioId: string },
  movimientoId: string,
  reposicionId: string,
  saldo: number,
  datos: DatosLiquidacion
) {
  if (saldo <= 0) return;
  const abono = await tx.abonoReposicion.create({
    data: {
      reposicionGastosId: reposicionId,
      monto: saldo,
      fecha: datos.fechaPago,
      metodoPago: datos.metodoPago,
      referencia: datos.referenciaPago || null,
      notas: datos.notasPago || null,
      registradoPorId: ctx.usuarioId,
    },
  });
  await registrarAuditoriaTx(tx, {
    empresaId: ctx.empresaId,
    usuarioId: ctx.usuarioId,
    entidad: "AbonoReposicion",
    entidadId: abono.id,
    accion: "CREAR",
    valorNuevo: {
      reposicionGastosId: reposicionId,
      monto: saldo,
      fecha: datos.fechaPago.toISOString(),
      origen: "LIQUIDACION_REPORTE_GENERAL",
      movimientoSemanalId: movimientoId,
    },
  });
}

// Semana a la que pasa un saldo (decisión del 30-nov-2026): la siguiente a la
// fecha del pago y, como mínimo, la siguiente a la del movimiento original.
// Así un movimiento atrasado que se paga hoy deja su saldo en la próxima
// semana de pagos, no en una semana ya pasada. La fecha de pago es un día de
// calendario (YYYY-MM-DD): se toma su día, sin convertir zona horaria, para
// que un pago del lunes no caiga en la semana anterior. Una semana marcada
// como cerrada (Semana.estado = CERRADA) no recibe saldos: se usa la primera
// semana abierta después.
async function semanaParaSaldoTx(tx: Cliente, empresaId: string, semanaMovimientoId: string, fechaPago: Date) {
  const semana = await tx.semana.findUniqueOrThrow({ where: { id: semanaMovimientoId } });
  const despuesDelMovimiento = new Date(semana.fechaInicio);
  despuesDelMovimiento.setDate(despuesDelMovimiento.getDate() + 7);
  const diaDePago = new Date(fechaPago.getUTCFullYear(), fechaPago.getUTCMonth(), fechaPago.getUTCDate());
  const despuesDelPago = new Date(diaDePago);
  despuesDelPago.setDate(despuesDelPago.getDate() + 7);
  const referencia = despuesDelPago > despuesDelMovimiento ? despuesDelPago : despuesDelMovimiento;
  for (let i = 0; i < 52; i++) {
    const candidata = await obtenerOCrearSemanaTx(tx, empresaId, referencia);
    if (candidata.estado !== "CERRADA") return candidata;
    referencia.setDate(referencia.getDate() + 7);
  }
  throw new ValidacionError("No hay una semana abierta para trasladar el saldo. No se registró ningún pago.");
}

// Núcleo reutilizable — asume que el llamador YA tomó el bloqueo de fila del
// movimiento dentro de SU PROPIA transacción (ver liquidarMovimiento, o
// registrarAbonoReposicion en reposiciones.ts, que lo llama cuando el último
// abono deja el saldo en $0 — reposiciones parciales, septiembre 2026).
// Nunca desliquida — un movimiento LIQUIDADO queda bloqueado en esta etapa.
// El pago, la decisión y el traslado del saldo se registran juntos, en la
// transacción del llamador.
export async function liquidarMovimientoTx(
  tx: Cliente,
  ctx: { empresaId: string; usuarioId: string },
  movimientoId: string,
  datos: DatosLiquidacion,
  monto: MontoLiquidacion | null = null
) {
  const movimiento = await tx.movimientoSemanal.findFirst({
    where: { id: movimientoId, beneficiarioProyecto: { proyecto: { empresaId: ctx.empresaId } } },
  });
  if (!movimiento) throw new RegistroNoEncontradoError("El movimiento");

  // Idempotente: doble clic/reintento sobre uno ya liquidado no falla ni
  // vuelve a escribir — regresa el estado actual tal cual (tampoco vuelve a
  // trasladar un saldo).
  if (movimiento.estatusPago === "LIQUIDADO") return movimiento;

  if (movimiento.estatusAprobacion !== "APROBADO") {
    throw new ValidacionError("Solo se puede liquidar un movimiento aprobado.");
  }
  if (movimiento.estatusPago !== "PENDIENTE_PAGO") {
    throw new ValidacionError("Solo se puede liquidar un movimiento pendiente de pago.");
  }
  const importe = deCentavos(aCentavos(Number(movimiento.montoEntreSemana) + Number(movimiento.montoFinSemana)));
  if (importe <= 0) {
    throw new ValidacionError("Este movimiento no tiene importe qué liquidar.");
  }

  // R2 (octubre 2026) — una reposición se paga SIEMPRE con abonos: el saldo
  // pendiente es lo que falta abonar, nunca el total original otra vez.
  const reposicion = movimiento.origen === "REPOSICION_GASTOS" ? await saldoReposicionTx(tx, ctx, movimientoId, importe) : null;
  const pendiente = reposicion ? reposicion.saldo : importe;

  if (monto?.pendienteMostrado != null && aCentavos(monto.pendienteMostrado) !== aCentavos(pendiente)) {
    throw new ValidacionError(
      "El saldo pendiente de este movimiento cambió mientras capturabas el pago. Cierra y vuelve a abrir Liquidar. No se registró ningún pago."
    );
  }
  const montoPagado = monto?.montoPagado ?? pendiente;
  if (reposicion && compararPago(pendiente, montoPagado) === "MENOR") {
    throw new ValidacionError(
      "Para pagar una parte de una reposición registra un abono en Gastos → Reposiciones; el saldo queda pendiente ahí. No se registró ningún pago."
    );
  }
  const resuelto = resolverLiquidacion(pendiente, montoPagado, monto?.decision ?? null);
  if ("requiereDecision" in resuelto) {
    throw new ValidacionError(
      "El monto pagado es menor al pendiente. Elige «Liquidar con este monto» o «Pasar saldo a la siguiente semana». No se registró ningún pago."
    );
  }

  if (reposicion) await registrarAbonoFinalReposicionTx(tx, ctx, movimientoId, reposicion.id, pendiente, datos);

  // Lo que realmente salió por este movimiento: en una reposición, lo abonado
  // antes más este pago.
  const montoPagadoTotal = deCentavos(aCentavos(montoPagado) + aCentavos(reposicion?.abonado ?? 0));

  let saldoTrasladadoA: { movimientoId: string; semanaId: string; numero: number; anio: number } | null = null;
  if (resuelto.resultado === "MENOR_TRASLADADO" && resuelto.saldoTrasladado) {
    const semana = await semanaParaSaldoTx(tx, ctx.empresaId, movimiento.semanaId, datos.fechaPago);
    const saldo = await tx.movimientoSemanal.create({
      data: {
        beneficiarioProyectoId: movimiento.beneficiarioProyectoId,
        semanaId: semana.id,
        contratoContratistaId: movimiento.contratoContratistaId,
        origen: "SALDO_TRASLADADO",
        montoFinSemana: resuelto.saldoTrasladado,
        estatusAprobacion: "APROBADO",
        estatusPago: "PENDIENTE_PAGO",
        enviadoPorId: ctx.usuarioId,
        aprobadoPorId: ctx.usuarioId,
        movimientoOrigenSaldoId: movimiento.id,
      },
    });
    saldoTrasladadoA = { movimientoId: saldo.id, semanaId: semana.id, numero: semana.numero, anio: semana.anio };
    await registrarAuditoriaTx(tx, {
      empresaId: ctx.empresaId,
      usuarioId: ctx.usuarioId,
      entidad: "MovimientoSemanal",
      entidadId: saldo.id,
      accion: "CREAR",
      valorNuevo: {
        origen: "SALDO_TRASLADADO",
        monto: resuelto.saldoTrasladado,
        semana: `${semana.numero}/${semana.anio}`,
        movimientoOrigenSaldoId: movimientoId,
      },
    });
  }

  const actualizado = await tx.movimientoSemanal.update({
    where: { id: movimientoId },
    data: {
      estatusPago: "LIQUIDADO",
      fechaPago: datos.fechaPago,
      metodoPago: datos.metodoPago,
      referenciaPago: datos.referenciaPago || null,
      notasPago: datos.notasPago || null,
      liquidadoPorId: ctx.usuarioId,
      liquidadoEn: new Date(),
      montoPagado: montoPagadoTotal,
      resultadoLiquidacion: resuelto.resultado,
      saldoTrasladado: resuelto.saldoTrasladado,
    },
  });

  // Cierra la Reposición que este movimiento paga, en el mismo instante de
  // liquidar — no de forma perezosa. Deja el índice único parcial libre de
  // inmediato para una complementaria futura (colapso de doble aprobación
  // Gastos→Reposiciones, agosto 2026).
  if (movimiento.origen === "REPOSICION_GASTOS") {
    await tx.reposicionGastos.updateMany({
      where: { movimientoSemanalId: movimientoId },
      data: { cerrada: true },
    });
  }

  await registrarAuditoriaTx(tx, {
    empresaId: ctx.empresaId,
    usuarioId: ctx.usuarioId,
    entidad: "MovimientoSemanal",
    entidadId: movimientoId,
    accion: "CONFIRMAR",
    valorAnterior: { estatusPago: "PENDIENTE_PAGO" },
    valorNuevo: {
      estatusPago: "LIQUIDADO",
      monto: importe,
      saldoPendienteAlPagar: pendiente,
      montoPagado: montoPagadoTotal,
      diferencia: deCentavos(aCentavos(montoPagado) - aCentavos(pendiente)),
      resultadoLiquidacion: resuelto.resultado,
      saldoTrasladado: resuelto.saldoTrasladado,
      saldoTrasladadoA,
      metodoPago: datos.metodoPago,
      referenciaPago: datos.referenciaPago ?? null,
      fechaPago: datos.fechaPago,
    },
  });

  return actualizado;
}

// Marca un MovimientoSemanal PENDIENTE_PAGO como LIQUIDADO, guardando la
// evidencia mínima del pago y el monto real en la misma transacción. Mismo
// patrón que aprobarReposicion/autorizarOrdenCompra: bloqueo de fila +
// transacción + auditoría.
export async function liquidarMovimiento(
  usuario: UsuarioSesion,
  movimientoId: string,
  datosCrudos: unknown,
  montoCrudo?: unknown
) {
  if (!puedeLiquidarPagos(usuario)) throw new SinPermisoError();
  if (!usuario.empresa) throw new SinPermisoError();
  const empresaId = usuario.empresa.id;
  const datos = DatosLiquidacionSchema.parse(datosCrudos);
  // Desde el modal de Reporte General el monto pagado es obligatorio; sin él
  // (llamadas internas anteriores a este cambio) se paga el saldo exacto.
  const monto = montoCrudo === undefined ? null : leerMonto(montoCrudo);

  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM movimientos_semanales WHERE id = ${movimientoId} FOR UPDATE`;
    return liquidarMovimientoTx(tx, { empresaId, usuarioId: usuario.id }, movimientoId, datos, monto);
  });
}

// ---------------------------------------------------------------------------
// Cancelar liquidación (diciembre 2026): regresa un pago LIQUIDADO a
// PENDIENTE_PAGO para volver a liquidarlo (por ejemplo, con otra cantidad).
// El pago no se borra ni cambia su importe; la liquidación anterior queda
// completa en la bitácora con el motivo.
// - Si al liquidar se trasladó un saldo a otra semana y ese saldo sigue
//   pendiente, se cancela junto; si ya se pagó, no se puede.
// - No aplica a reposiciones (sus abonos se corrigen en Gastos →
//   Reposiciones) ni a pagos cubiertos por un préstamo entre obras.
// - Un recibo ya generado no se toca: al volver a generarlo, el anterior queda
//   reemplazado (SUPERSEDIDO).
// ---------------------------------------------------------------------------

const MotivoCancelacionSchema = z
  .string({ error: "Escribe el motivo." })
  .trim()
  .min(3, "Escribe el motivo (al menos 3 letras).")
  .max(500, "El motivo es demasiado largo.");

export async function cancelarLiquidacionTx(
  tx: Cliente,
  ctx: { empresaId: string; usuarioId: string },
  movimientoId: string,
  motivo: string
) {
  await tx.$queryRaw`SELECT id FROM movimientos_semanales WHERE id = ${movimientoId} FOR UPDATE`;
  const movimiento = await tx.movimientoSemanal.findFirst({
    where: { id: movimientoId, beneficiarioProyecto: { proyecto: { empresaId: ctx.empresaId } } },
    include: {
      saldosTrasladados: { select: { id: true, estatusPago: true, estatusAprobacion: true, montoFinSemana: true, montoEntreSemana: true } },
    },
  });
  if (!movimiento) throw new RegistroNoEncontradoError("El movimiento");
  if (movimiento.estatusPago !== "LIQUIDADO") throw new ValidacionError("Este pago no está liquidado.");
  if (movimiento.origen === "REPOSICION_GASTOS") {
    throw new ValidacionError("Una reposición se corrige desde Gastos → Reposiciones (sus abonos). No se cambió nada.");
  }
  const prestamos = await tx.prestamoPagoReporte.count({ where: { movimientoSemanalId: movimientoId } });
  if (prestamos > 0) {
    throw new ValidacionError("Este pago está cubierto por un préstamo entre obras. Corrígelo primero en Préstamos entre obras. No se cambió nada.");
  }
  const saldosVivos = movimiento.saldosTrasladados.filter((s) => s.estatusAprobacion !== "CANCELADO" && s.estatusAprobacion !== "RECHAZADO");
  if (saldosVivos.some((s) => s.estatusPago !== "PENDIENTE_PAGO")) {
    throw new ValidacionError("El saldo que se pasó a otra semana ya se pagó. Cancela primero esa liquidación. No se cambió nada.");
  }

  for (const s of saldosVivos) {
    await tx.movimientoSemanal.update({ where: { id: s.id }, data: { estatusAprobacion: "CANCELADO" } });
    await registrarAuditoriaTx(tx, {
      empresaId: ctx.empresaId,
      usuarioId: ctx.usuarioId,
      entidad: "MovimientoSemanal",
      entidadId: s.id,
      accion: "CAMBIAR_ESTATUS",
      valorAnterior: { estatusAprobacion: s.estatusAprobacion, estatusPago: s.estatusPago },
      valorNuevo: { estatusAprobacion: "CANCELADO", motivo: `Se canceló la liquidación de la que salió este saldo: ${motivo}`, movimientoOrigenSaldoId: movimientoId },
    });
  }

  const anterior = {
    estatusPago: movimiento.estatusPago,
    fechaPago: movimiento.fechaPago,
    metodoPago: movimiento.metodoPago,
    referenciaPago: movimiento.referenciaPago,
    notasPago: movimiento.notasPago,
    liquidadoPorId: movimiento.liquidadoPorId,
    liquidadoEn: movimiento.liquidadoEn,
    montoPagado: movimiento.montoPagado === null ? null : Number(movimiento.montoPagado),
    resultadoLiquidacion: movimiento.resultadoLiquidacion,
    saldoTrasladado: movimiento.saldoTrasladado === null ? null : Number(movimiento.saldoTrasladado),
    saldosCancelados: saldosVivos.map((s) => s.id),
  };
  const actualizado = await tx.movimientoSemanal.update({
    where: { id: movimientoId },
    data: {
      estatusPago: "PENDIENTE_PAGO",
      fechaPago: null,
      metodoPago: null,
      referenciaPago: null,
      notasPago: null,
      liquidadoPorId: null,
      liquidadoEn: null,
      montoPagado: null,
      resultadoLiquidacion: null,
      saldoTrasladado: null,
    },
  });
  await registrarAuditoriaTx(tx, {
    empresaId: ctx.empresaId,
    usuarioId: ctx.usuarioId,
    entidad: "MovimientoSemanal",
    entidadId: movimientoId,
    accion: "CAMBIAR_ESTATUS",
    valorAnterior: anterior,
    valorNuevo: { estatusPago: "PENDIENTE_PAGO", motivo: `Liquidación cancelada: ${motivo}` },
  });
  return actualizado;
}

export async function cancelarLiquidacion(usuario: UsuarioSesion, movimientoId: string, motivoCrudo: unknown) {
  if (!puedeLiquidarPagos(usuario)) throw new SinPermisoError();
  if (!usuario.empresa) throw new SinPermisoError();
  const empresaId = usuario.empresa.id;
  const leido = MotivoCancelacionSchema.safeParse(motivoCrudo);
  if (!leido.success) throw new ValidacionError(leido.error.issues[0]?.message ?? "Escribe el motivo.");
  return db.$transaction((tx) => cancelarLiquidacionTx(tx, { empresaId, usuarioId: usuario.id }, movimientoId, leido.data));
}
