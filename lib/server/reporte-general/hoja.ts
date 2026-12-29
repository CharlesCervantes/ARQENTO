import "server-only";
import { db } from "@/lib/server/db";
import type { UsuarioSesion } from "@/lib/server/session";
import { obtenerOCrearSemana, parametroAFecha } from "@/lib/server/semanas";
import { obtenerReporteSemana, type ReporteObra } from "@/lib/server/reporte-general/queries";
import { asegurarGastosRecurrentesGenerados } from "@/lib/server/control-de-obra/gastos-recurrentes";
import { obtenerResumenGastosEmpresaPorCategoria, type ResumenGastosEmpresa } from "@/lib/server/control-de-obra/gastos";
import { obtenerProyectoOficinaId } from "@/lib/server/control-de-obra/proyecto-oficina";
import { puedeCapturarGastos, puedeVerInformacionPrivada, puedeVerPrestamos } from "@/lib/server/permisos";
import {
  armarHoja,
  estadoCobro,
  extrasVacios,
  type CeldaEstimacion,
  type ExtrasObraSemana,
  type HojaObra,
  type Par,
} from "@/lib/reporte-general/hoja";

// Reporte General en dos semanas (diciembre 2026): carga las dos semanas
// visibles y lo que la hoja necesita además de obtenerReporteSemana. Solo lee.

export type SemanaHoja = {
  id: string;
  numero: number;
  anio: number;
  fechaInicio: Date;
  fechaFin: Date;
  esActual: boolean;
};

export type HojaReporte = {
  semanas: Par<SemanaHoja>;
  semanaActual: { id: string; numero: number; anio: number };
  obras: HojaObra[];
  gastosEmpresa: Par<ResumenGastosEmpresa> | null;
  privado: boolean;
  verPrestamos: boolean;
};

const DIA = 86_400_000;
const nombreParte = (p: { nombre: string | null; proyecto: { nombre: string } | null }) => p.proyecto?.nombre ?? p.nombre ?? "—";
const SELECT_PARTE = { nombre: true, proyectoId: true, proyecto: { select: { nombre: true } } } as const;

/** La semana de `fecha` va a la derecha y la anterior a la izquierda. */
export async function obtenerHojaReporte(usuario: UsuarioSesion, fecha: string | undefined, hoy = new Date()): Promise<HojaReporte> {
  const empresaId = usuario.empresa!.id;
  const derecha = await obtenerOCrearSemana(empresaId, parametroAFecha(fecha));
  const [izquierda, actual] = await Promise.all([
    obtenerOCrearSemana(empresaId, new Date(derecha.fechaInicio.getTime() - 7 * DIA)),
    obtenerOCrearSemana(empresaId, hoy),
  ]);
  const semanas = [izquierda, derecha] as const;
  // Perezoso e idempotente, igual que antes en el Reporte General.
  for (const s of semanas) await asegurarGastosRecurrentesGenerados(empresaId, s.id);

  const proyectoOficinaId = await obtenerProyectoOficinaId(empresaId);
  const verGastosEmpresa = proyectoOficinaId !== null && puedeCapturarGastos(usuario);
  const privado = puedeVerInformacionPrivada(usuario);
  const verPrestamos = puedeVerPrestamos(usuario);

  const [rep0, rep1, gastosEmpresa] = await Promise.all([
    obtenerReporteSemana(empresaId, izquierda.id, hoy),
    obtenerReporteSemana(empresaId, derecha.id, hoy),
    verGastosEmpresa
      ? Promise.all(semanas.map((s) => obtenerResumenGastosEmpresaPorCategoria(usuario, proyectoOficinaId!, s.id)))
      : Promise.resolve(null),
  ]);
  // Gastos de empresa (proyecto OFICINA) van en su propio bloque.
  const reportes: Par<ReporteObra[]> = [rep0.filter((o) => o.proyecto.tipo !== "OFICINA"), rep1.filter((o) => o.proyecto.tipo !== "OFICINA")];
  const proyectoIds = [...new Set([...reportes[0], ...reportes[1]].map((o) => o.proyecto.id))];
  const extras = await cargarExtras(empresaId, proyectoIds, semanas, verPrestamos);

  const esActual = (s: { fechaInicio: Date }) => hoy >= s.fechaInicio && hoy < new Date(s.fechaInicio.getTime() + 7 * DIA);
  const aHoja = (s: typeof izquierda): SemanaHoja => ({
    id: s.id,
    numero: s.numero,
    anio: s.anio,
    fechaInicio: s.fechaInicio,
    fechaFin: s.fechaFin,
    esActual: esActual(s),
  });

  return {
    semanas: [aHoja(izquierda), aHoja(derecha)],
    semanaActual: { id: actual.id, numero: actual.numero, anio: actual.anio },
    obras: armarHoja(reportes, extras, privado),
    gastosEmpresa: gastosEmpresa ? [gastosEmpresa[0], gastosEmpresa[1]] : null,
    privado,
    verPrestamos,
  };
}

type SemanaRango = { id: string; fechaInicio: Date; fechaFin: Date };

async function cargarExtras(
  empresaId: string,
  proyectoIds: string[],
  semanas: readonly [SemanaRango, SemanaRango],
  verPrestamos: boolean
): Promise<Par<Map<string, ExtrasObraSemana>>> {
  const mapas: Par<Map<string, ExtrasObraSemana>> = [new Map(), new Map()];
  const de = (i: 0 | 1, proyectoId: string) => {
    let ex = mapas[i].get(proyectoId);
    if (!ex) {
      ex = extrasVacios();
      mapas[i].set(proyectoId, ex);
    }
    return ex;
  };
  const indice = new Map(semanas.map((s, i) => [s.id, i as 0 | 1]));
  const semanaIds = semanas.map((s) => s.id);
  const desde = semanas[0].fechaInicio;
  const hasta = new Date(semanas[1].fechaInicio.getTime() + 7 * DIA);

  const [gastos, estimaciones, prestamos] = await Promise.all([
    // Gastos sin reposición a nadie ni orden de compra (esos ya pasan por el
    // Reporte General como pago a una persona o proveedor).
    db.gastoObra.findMany({
      where: {
        empresaId,
        proyectoId: { in: proyectoIds },
        semanaId: { in: semanaIds },
        estatus: { in: ["APROBADO", "PENDIENTE_REVISION"] },
        pagadorBeneficiarioId: null,
        ordenCompraId: null,
      },
      select: {
        id: true,
        proyectoId: true,
        semanaId: true,
        descripcion: true,
        monto: true,
        estatus: true,
        tratamientoCliente: true,
        obraPrestamista: { select: { nombre: true } },
        prestamo: { select: { acreedor: { select: SELECT_PARTE } } },
      },
      orderBy: { fecha: "asc" },
    }),
    db.estimacionCliente.findMany({
      where: { empresaId, proyectoId: { in: proyectoIds }, semanaId: { in: semanaIds } },
      select: {
        proyectoId: true,
        semanaId: true,
        capas: {
          select: {
            capa: true,
            estatus: true,
            numero: true,
            total: true,
            montoIVA: true,
            movimientosFinancieros: {
              where: { estatus: "VIGENTE", tipo: { in: ["PAGO_ESTIMACION", "APLICACION_ESTIMACION"] } },
              select: { tipo: true, monto: true },
            },
          },
        },
      },
    }),
    verPrestamos
      ? db.movimientoPrestamo.findMany({
          where: {
            empresaId,
            estatus: "VIGENTE",
            OR: [{ acreedor: { proyectoId: { in: proyectoIds } } }, { deudor: { proyectoId: { in: proyectoIds } } }],
            AND: [{ OR: [{ semanaId: { in: semanaIds } }, { semanaId: null, fecha: { gte: desde, lt: hasta } }] }],
          },
          select: {
            id: true,
            tipo: true,
            monto: true,
            concepto: true,
            fecha: true,
            semanaId: true,
            acreedor: { select: SELECT_PARTE },
            deudor: { select: SELECT_PARTE },
          },
          orderBy: { fecha: "asc" },
        })
      : Promise.resolve([]),
  ]);

  for (const g of gastos) {
    const i = indice.get(g.semanaId)!;
    const prestamista = g.prestamo ? nombreParte(g.prestamo.acreedor) : (g.obraPrestamista?.nombre ?? null);
    de(i, g.proyectoId).gastos.push({
      id: g.id,
      descripcion: g.descripcion,
      monto: Number(g.monto),
      aprobado: g.estatus === "APROBADO",
      soloPrivado: g.tratamientoCliente === "COBRABLE_SOLO_PRIVADO",
      prestamista,
    });
  }

  for (const e of estimaciones) {
    const i = indice.get(e.semanaId)!;
    const ex = de(i, e.proyectoId);
    for (const c of e.capas) {
      const total = Number(c.total);
      const pagado = c.movimientosFinancieros.filter((m) => m.tipo === "PAGO_ESTIMACION").reduce((t, m) => t + Number(m.monto), 0);
      const aplicado = c.movimientosFinancieros.filter((m) => m.tipo === "APLICACION_ESTIMACION").reduce((t, m) => t + Number(m.monto), 0);
      const celda: CeldaEstimacion = {
        numero: c.numero,
        estatus: c.estatus,
        importe: c.estatus === "EMITIDA" ? Math.round((total - Number(c.montoIVA)) * 100) / 100 : 0,
        cobro: c.estatus === "EMITIDA" ? estadoCobro(total, pagado, aplicado) : null,
      };
      if (c.capa === "PRIVADO") ex.privada = celda;
      else ex.general = celda;
    }
  }

  for (const m of prestamos) {
    const i =
      m.semanaId !== null && indice.has(m.semanaId)
        ? indice.get(m.semanaId)!
        : m.fecha < semanas[1].fechaInicio
          ? 0
          : 1;
    const base = { id: m.id, tipo: m.tipo, monto: Number(m.monto), concepto: m.concepto };
    if (m.deudor.proyectoId && proyectoIds.includes(m.deudor.proyectoId)) {
      de(i, m.deudor.proyectoId).prestamos.push({ ...base, rol: "deudor", contraparte: nombreParte(m.acreedor) });
    }
    if (m.acreedor.proyectoId && proyectoIds.includes(m.acreedor.proyectoId)) {
      de(i, m.acreedor.proyectoId).prestamos.push({ ...base, rol: "acreedor", contraparte: nombreParte(m.deudor) });
    }
  }
  return mapas;
}
