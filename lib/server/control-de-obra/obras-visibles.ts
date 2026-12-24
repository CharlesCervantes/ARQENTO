import "server-only";
import type { Prisma } from "@/lib/generated/prisma/client";
import type { UsuarioSesion } from "@/lib/server/session";
import { esSoloPersonalObra } from "@/lib/server/permisos";

// Alcance por obra del Supervisor (noviembre 2026). Único punto que decide qué
// obras ve: toda lectura o escritura por obra, o por id de algo de la obra,
// pasa por aquí. Los demás roles no tienen este límite.

/** Solo el Supervisor está limitado a sus obras asignadas. */
export function limitadoASusObras(usuario: UsuarioSesion): boolean {
  return usuario.rol === "SUPERVISOR";
}

/**
 * Filtro de Proyecto. Gastos de Empresa (OFICINA) no es una obra asignable.
 * Un usuario Solo Personal de obra no ve ninguna obra fuera de ese módulo
 * (diciembre 2026): así Proyectos, Gastos, avance, órdenes y requisiciones no
 * existen para él también en el servidor, aunque llegue por un enlace directo.
 */
export function filtroObrasVisibles(usuario: UsuarioSesion): Prisma.ProyectoWhereInput {
  if (!limitadoASusObras(usuario)) return {};
  if (esSoloPersonalObra(usuario)) return { id: { in: [] } };
  return filtroObrasAsignadas(usuario);
}

/** Obras asignadas al Supervisor (accesos_obra). Base de Personal de obra. */
export function filtroObrasAsignadas(usuario: UsuarioSesion): Prisma.ProyectoWhereInput {
  if (!limitadoASusObras(usuario)) return {};
  return { tipo: { not: "OFICINA" }, accesosObra: { some: { usuarioId: usuario.id } } };
}

/**
 * Filtro de GastoObra: los de sus obras y, de cualquier otra obra o de Gastos
 * de Empresa, solo los que él mismo capturó (diciembre 2026: el Supervisor
 * registra gastos de obras que no tiene asignadas; ve y corrige solo los
 * suyos, nada más de esa obra).
 */
export function filtroGastosVisibles(usuario: UsuarioSesion): Prisma.GastoObraWhereInput {
  if (!limitadoASusObras(usuario)) return {};
  return {
    AND: [
      { OR: [{ proyecto: filtroObrasVisibles(usuario) }, { capturadoPorId: usuario.id }] },
      {
        OR: [
          { tratamientoCliente: { not: "COBRABLE_SOLO_PRIVADO" } },
          { capturadoPorId: usuario.id },
          { pagador: { usuarioId: usuario.id } },
        ],
      },
    ],
  };
}

// Lo «Cobrable solo en Privado» no existe para el Supervisor: ni el gasto, ni
// su orden de compra, requisición o reposición. Conserva lo que él mismo
// capturó, solicitó o pagó, para no ocultarle lo que se le debe.

export function filtroOrdenesVisibles(usuario: UsuarioSesion): Prisma.OrdenCompraWhereInput {
  if (!limitadoASusObras(usuario)) return {};
  return {
    proyecto: filtroObrasVisibles(usuario),
    AND: [
      {
        OR: [
          {
            tratamientoCliente: { not: "COBRABLE_SOLO_PRIVADO" },
            gastosGenerados: { none: { tratamientoCliente: "COBRABLE_SOLO_PRIVADO" } },
          },
          { creadoPorId: usuario.id },
        ],
      },
    ],
  };
}

export function filtroRequisicionesVisibles(usuario: UsuarioSesion): Prisma.RequisicionWhereInput {
  if (!limitadoASusObras(usuario)) return {};
  return {
    proyecto: filtroObrasVisibles(usuario),
    AND: [{ OR: [{ ordenCompra: { is: null } }, { ordenCompra: { is: filtroOrdenesVisibles(usuario) } }, { solicitantePorId: usuario.id }] }],
  };
}

export function filtroReposicionesVisibles(usuario: UsuarioSesion): Prisma.ReposicionGastosWhereInput {
  if (!limitadoASusObras(usuario)) return {};
  return {
    OR: [
      {
        proyecto: filtroObrasVisibles(usuario),
        OR: [{ gastos: { none: { tratamientoCliente: "COBRABLE_SOLO_PRIVADO", capturadoPorId: { not: usuario.id } } } }, { beneficiario: { usuarioId: usuario.id } }],
      },
      // Lo que se le debe a él, aunque la obra no la tenga asignada.
      { beneficiario: { usuarioId: usuario.id } },
    ],
  };
}

/**
 * Obras donde puede registrar un gasto (diciembre 2026): el Supervisor, todas
 * las obras activas de la empresa (una pausada o cerrada ya no recibe gastos), aunque no las tenga asignadas
 * (hace gastos de otras obras que se cobran en ellas). Solo para registrar:
 * no le da acceso a ver nada más de esas obras.
 */
export function filtroObrasParaRegistrarGasto(usuario: UsuarioSesion): Prisma.ProyectoWhereInput {
  if (!limitadoASusObras(usuario)) return {};
  return { tipo: { not: "OFICINA" }, estatus: "ACTIVO" };
}
