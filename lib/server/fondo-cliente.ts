import "server-only";
import * as z from "zod";
import { db } from "@/lib/server/db";
import { registrarAuditoriaTx } from "@/lib/server/auditoria";
import {
  puedeAdministrarCatalogos,
  puedeRegistrarMovimientoFinancieroCliente,
  puedeVerInformacionPrivada,
} from "@/lib/server/permisos";
import type { UsuarioSesion } from "@/lib/server/session";
import { SinPermisoError, ValidacionError } from "@/lib/server/control-de-obra/proyectos";
import { capaRealDeEstimacion, saldoDisponible } from "@/lib/control-de-obra/cobro-estimacion";
import { situacionFondo } from "@/lib/control-de-obra/fondo-cliente";
import { aMovimientoFondo, SELECT_MOVIMIENTO_FONDO } from "@/lib/server/control-de-obra/fondo-historico";
import { pagarPendientesConFondoTx, registrarAportacionFondo } from "@/lib/server/control-de-obra/financiero-cliente";

// ---------------------------------------------------------------------------
// Fondo por cliente (diciembre 2026). Decisiones de Charles (21-dic):
// - Un cliente puede tener UN solo fondo para todas sus obras (Sr Arturo): lo
//   que deposita paga las estimaciones de cualquiera de ellas.
// - Al emitir, la estimación se paga sola con su fondo (estimacion-cliente.ts).
// - Si no alcanza, se paga lo que alcance y el resto queda por cobrar.
// - Al activarlo, las estimaciones emitidas con saldo se pagan con el fondo.
// - Los abonos se capturan en la ficha del cliente y se registran en la obra
//   del fondo (obraFondoId); el cálculo los suma con los de todas sus obras.
// ---------------------------------------------------------------------------

const c2 = (n: number) => Math.round((n + Math.sign(n) * 1e-9) * 100) / 100;

function requerirVista(usuario: UsuarioSesion): string {
  if (!usuario.empresa || !puedeAdministrarCatalogos(usuario) || !puedeVerInformacionPrivada(usuario)) throw new SinPermisoError();
  return usuario.empresa.id;
}

function requerirGestion(usuario: UsuarioSesion): string {
  const empresaId = requerirVista(usuario);
  if (!puedeRegistrarMovimientoFinancieroCliente(usuario)) throw new SinPermisoError();
  return empresaId;
}

export type FondoClienteVista = {
  activo: boolean;
  obraFondo: { id: string; nombre: string } | null;
  obras: { id: string; nombre: string }[];
  // Fondo de todas sus obras (lo que ve Privado). null si nunca ha aportado.
  fondo: { aportado: number; aplicado: number; disponible: number } | null;
  // Estimaciones emitidas que todavía tienen saldo (solo con fondo activo).
  pendientes: { obra: string; numero: number | null; capa: "OPERATIVO" | "PRIVADO"; saldo: number }[];
  puedeGestionar: boolean;
};

async function clienteConObras(empresaId: string, clienteId: string) {
  const cliente = await db.clienteObra.findFirst({
    where: { id: clienteId, empresaId },
    select: {
      id: true,
      nombre: true,
      fondoCompartido: true,
      obraFondo: { select: { id: true, nombre: true } },
      obras: { select: { id: true, nombre: true }, orderBy: { nombre: "asc" } },
    },
  });
  if (!cliente) throw new ValidacionError("El cliente no existe.");
  return cliente;
}

export async function obtenerFondoCliente(usuario: UsuarioSesion, clienteId: string): Promise<FondoClienteVista> {
  const empresaId = requerirVista(usuario);
  const cliente = await clienteConObras(empresaId, clienteId);
  const obraIds = cliente.obras.map((o) => o.id);
  const nombreObra = new Map(cliente.obras.map((o) => [o.id, o.nombre]));

  const movimientos = await db.movimientoFinancieroCliente.findMany({
    where: { empresaId, proyectoId: { in: obraIds }, estatus: "VIGENTE" },
    select: SELECT_MOVIMIENTO_FONDO,
  });
  const s = situacionFondo(movimientos.map(aMovimientoFondo));

  const pendientes: FondoClienteVista["pendientes"] = [];
  if (cliente.fondoCompartido && obraIds.length) {
    const estimaciones = await db.estimacionCliente.findMany({
      where: { empresaId, proyectoId: { in: obraIds }, capas: { some: { estatus: "EMITIDA" } } },
      select: {
        proyectoId: true,
        semana: { select: { fechaInicio: true } },
        capas: {
          select: {
            capa: true,
            estatus: true,
            numero: true,
            total: true,
            movimientosFinancieros: { where: { estatus: "VIGENTE" }, select: { id: true, tipo: true, monto: true, fecha: true, createdAt: true } },
          },
        },
      },
      orderBy: { semana: { fechaInicio: "asc" } },
    });
    for (const e of estimaciones) {
      const real = capaRealDeEstimacion(e.capas);
      const capa = e.capas.find((c) => c.capa === real && c.estatus === "EMITIDA");
      if (!capa) continue;
      const saldo = saldoDisponible(Number(capa.total), e.capas.flatMap((c) => c.movimientosFinancieros));
      if (saldo > 0.005) pendientes.push({ obra: nombreObra.get(e.proyectoId) ?? "—", numero: capa.numero, capa: real, saldo });
    }
  }

  return {
    activo: cliente.fondoCompartido,
    obraFondo: cliente.obraFondo,
    obras: cliente.obras,
    fondo: s.privado.aportado > 0 ? { aportado: s.privado.aportado, aplicado: s.privado.aplicado, disponible: s.privado.disponible } : null,
    pendientes,
    puedeGestionar: puedeRegistrarMovimientoFinancieroCliente(usuario),
  };
}

// Obras primero (en orden de id) y después el cliente: mismo orden de locks
// que emitir/aplicar fondo (obra → cliente), así nunca se cruzan.
async function bloquearTodoTx(tx: Parameters<Parameters<typeof db.$transaction>[0]>[0], clienteId: string, obraIds: string[]) {
  for (const id of [...obraIds].sort()) await tx.$queryRaw`SELECT id FROM proyectos WHERE id = ${id} FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM clientes_obra WHERE id = ${clienteId} FOR UPDATE`;
}

const ConfiguracionSchema = z.object({
  activo: z.boolean(),
  obraFondoId: z.string().trim().nullish().transform((v) => v || null),
});

/** Activa o desactiva el fondo por cliente. Al activarlo paga con el fondo las estimaciones emitidas con saldo. */
export async function configurarFondoCliente(usuario: UsuarioSesion, clienteId: string, datosCrudos: unknown) {
  const empresaId = requerirGestion(usuario);
  const datos = ConfiguracionSchema.parse(datosCrudos);
  const cliente = await clienteConObras(empresaId, clienteId);
  const obraIds = cliente.obras.map((o) => o.id);
  if (datos.activo) {
    if (!datos.obraFondoId) throw new ValidacionError("Elige la obra donde se registran sus abonos.");
    if (!obraIds.includes(datos.obraFondoId)) throw new ValidacionError("Esa obra no es de este cliente.");
  }

  return db.$transaction(
    async (tx) => {
      await bloquearTodoTx(tx, clienteId, obraIds);
      const obraFondoId = datos.activo ? datos.obraFondoId : cliente.obraFondo?.id ?? null;
      await tx.clienteObra.update({ where: { id: clienteId }, data: { fondoCompartido: datos.activo, obraFondoId } });
      await registrarAuditoriaTx(tx, {
        empresaId,
        usuarioId: usuario.id,
        entidad: "ClienteObra",
        entidadId: clienteId,
        accion: "EDITAR",
        valorAnterior: { fondoCompartido: cliente.fondoCompartido, obraFondoId: cliente.obraFondo?.id ?? null },
        valorNuevo: { fondoCompartido: datos.activo, obraFondoId },
      });
      // Al activarlo: primero el fondo anterior a ARQENTO sobre las
      // estimaciones importadas de todas sus obras, después las emitidas.
      return datos.activo ? pagarPendientesTx(tx, { empresaId, usuarioId: usuario.id }, obraIds) : { aplicado: 0, estimaciones: 0 };
    },
    { timeout: 60000 }
  );
}

async function pagarPendientesTx(
  tx: Parameters<Parameters<typeof db.$transaction>[0]>[0],
  ctx: { empresaId: string; usuarioId: string },
  obraIds: string[]
) {
  const { aplicarFondoHistoricoTx } = await import("@/lib/server/control-de-obra/fondo-historico");
  const historico = obraIds.length ? await aplicarFondoHistoricoTx(tx, { ...ctx, proyectoId: obraIds[0] }) : { aplicado: 0, estimaciones: 0 };
  const nuevas = await pagarPendientesConFondoTx(tx, ctx, obraIds);
  return { aplicado: c2(historico.aplicado + nuevas.aplicado), estimaciones: historico.estimaciones + nuevas.estimaciones };
}

/** «Pagar pendientes con su fondo»: repetible, solo cubre lo que falta y hasta donde alcance. */
export async function pagarPendientesFondoCliente(usuario: UsuarioSesion, clienteId: string) {
  const empresaId = requerirGestion(usuario);
  const cliente = await clienteConObras(empresaId, clienteId);
  if (!cliente.fondoCompartido) throw new ValidacionError("Este cliente no tiene fondo para todas sus obras.");
  const obraIds = cliente.obras.map((o) => o.id);
  return db.$transaction(
    async (tx) => {
      await bloquearTodoTx(tx, clienteId, obraIds);
      return pagarPendientesTx(tx, { empresaId, usuarioId: usuario.id }, obraIds);
    },
    { timeout: 60000 }
  );
}

/** Abono del cliente desde su ficha: se registra en la obra del fondo y paga lo pendiente. */
export async function registrarAbonoCliente(usuario: UsuarioSesion, clienteId: string, datosCrudos: unknown) {
  const empresaId = requerirGestion(usuario);
  const cliente = await clienteConObras(empresaId, clienteId);
  if (!cliente.fondoCompartido || !cliente.obraFondo) throw new ValidacionError("Activa primero el fondo para todas sus obras.");
  // Solo abono normal: el fondo anterior a ARQENTO se captura en la obra.
  const datos = { ...(datosCrudos as object), modalidadHistorica: "NORMAL" };
  const movimiento = await registrarAportacionFondo(usuario, cliente.obraFondo.id, datos);
  const pagado = await pagarPendientesFondoCliente(usuario, clienteId);
  return { movimientoId: movimiento.id, ...pagado };
}
