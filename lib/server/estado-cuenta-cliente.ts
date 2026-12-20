import "server-only";
import { db } from "@/lib/server/db";
import { puedeAdministrarCatalogos, puedeVerInformacionPrivada, puedeVerPrestamos } from "@/lib/server/permisos";
import type { UsuarioSesion } from "@/lib/server/session";
import { SinPermisoError, ValidacionError } from "@/lib/server/control-de-obra/proyectos";
import { estadoPrestamos, saldosPorPar } from "@/lib/prestamos/saldos";

// Estado de cuenta del cliente (diciembre 2026). El fondo de un cliente se usa
// en TODAS sus obras (Sr Arturo: lo dio «a Villas», pero paga Estanzuela,
// Ladera, Vistancias…). Decisión de Charles:
// - Lo que ha puesto = aportaciones de fondo (de cualquiera de sus obras,
//   incluido el fondo anterior a ARQENTO) + pagos directos de estimaciones.
// - Lo cobrado = estimaciones PRIVADAS emitidas de todas sus obras, incluidas
//   las de antes de ARQENTO.
// - Otros cargos = lo que otros pagaron por él en persona (su parte «cliente»
//   en Préstamos), lo que siga pendiente; lo que él puso por otros, a favor.
// - Saldo = puesto − cobrado − otros cargos.
// Solo para Director y Administrador con Vista privada. Lo interno (cuánto de
// su dinero está prestado a obras de otros clientes) solo con Préstamos, y
// nunca va en el PDF para el cliente.

const c2 = (n: number) => Math.round((n + Math.sign(n) * 1e-9) * 100) / 100;
const fechaIso = (d: Date) => d.toISOString().slice(0, 10);

export type EstadoCuentaCliente = {
  cliente: { id: string; nombre: string; razonSocial: string | null };
  generadoEn: string;
  aportaciones: { fecha: string; obra: string; monto: number; nota: string | null; anteriorAArqento: boolean }[];
  pagosDirectos: { fecha: string; obra: string; monto: number; referencia: string | null }[];
  obras: { id: string; nombre: string; estimaciones: number; cobrado: number }[];
  otrosCargos: { fecha: string; concepto: string; monto: number }[];
  totales: { aportado: number; pagosDirectos: number; puesto: number; cobrado: number; otrosCargos: number; saldo: number };
  // Solo Director/Administrador con Préstamos; nunca en el PDF.
  interno: {
    pares: { obra: string; contraparte: string; saldo: number; sentido: "LE_DEBEN" | "DEBE" }[];
    netoPrestado: number;
    enCaja: number;
  } | null;
};

export async function obtenerEstadoCuentaCliente(usuario: UsuarioSesion, clienteId: string): Promise<EstadoCuentaCliente> {
  if (!usuario.empresa || !puedeAdministrarCatalogos(usuario) || !puedeVerInformacionPrivada(usuario)) throw new SinPermisoError();
  const empresaId = usuario.empresa.id;
  const cliente = await db.clienteObra.findFirst({
    where: { id: clienteId, empresaId },
    select: { id: true, nombre: true, razonSocial: true, obras: { select: { id: true, nombre: true }, orderBy: { nombre: "asc" } }, partePrestamo: { select: { id: true } } },
  });
  if (!cliente) throw new ValidacionError("El cliente no existe.");
  const obraIds = cliente.obras.map((o) => o.id);
  const nombreObra = new Map(cliente.obras.map((o) => [o.id, o.nombre]));

  const [movimientos, capas, externas] = await Promise.all([
    db.movimientoFinancieroCliente.findMany({
      where: { empresaId, proyectoId: { in: obraIds }, estatus: "VIGENTE", tipo: { in: ["APORTACION_FONDO", "PAGO_ESTIMACION"] } },
      select: { tipo: true, monto: true, fecha: true, proyectoId: true, notas: true, referencia: true, modalidadHistorica: true },
      orderBy: { fecha: "asc" },
    }),
    db.estimacionClienteCapa.groupBy({
      by: ["estimacionClienteId"],
      where: { capa: "PRIVADO", estatus: "EMITIDA", estimacionCliente: { empresaId, proyectoId: { in: obraIds } } },
      _sum: { total: true },
    }),
    db.estimacionExterna.groupBy({
      by: ["proyectoId"],
      where: { empresaId, proyectoId: { in: obraIds }, capa: "PRIVADO" },
      _sum: { importeNeto: true },
      _count: { _all: true },
    }),
  ]);
  // groupBy no cruza relaciones: el proyecto de cada estimación aparte.
  const estimaciones = capas.length
    ? await db.estimacionCliente.findMany({ where: { id: { in: capas.map((c) => c.estimacionClienteId) } }, select: { id: true, proyectoId: true } })
    : [];
  const proyectoDeEstimacion = new Map(estimaciones.map((e) => [e.id, e.proyectoId]));

  const cobradoPorObra = new Map<string, { n: number; monto: number }>();
  const sumar = (id: string, n: number, monto: number) => {
    const x = cobradoPorObra.get(id) ?? { n: 0, monto: 0 };
    cobradoPorObra.set(id, { n: x.n + n, monto: x.monto + monto });
  };
  for (const c of capas) sumar(proyectoDeEstimacion.get(c.estimacionClienteId)!, 1, Number(c._sum.total ?? 0));
  for (const e of externas) sumar(e.proyectoId, e._count._all, Number(e._sum.importeNeto ?? 0));

  const aportaciones = movimientos
    .filter((m) => m.tipo === "APORTACION_FONDO")
    .map((m) => ({ fecha: fechaIso(m.fecha), obra: nombreObra.get(m.proyectoId) ?? "—", monto: Number(m.monto), nota: m.notas, anteriorAArqento: Boolean(m.modalidadHistorica) }));
  const pagosDirectos = movimientos
    .filter((m) => m.tipo === "PAGO_ESTIMACION")
    .map((m) => ({ fecha: fechaIso(m.fecha), obra: nombreObra.get(m.proyectoId) ?? "—", monto: Number(m.monto), referencia: m.referencia }));
  const obras = cliente.obras
    .map((o) => ({ id: o.id, nombre: o.nombre, estimaciones: cobradoPorObra.get(o.id)?.n ?? 0, cobrado: c2(cobradoPorObra.get(o.id)?.monto ?? 0) }))
    .filter((o) => o.estimaciones > 0)
    .sort((a, b) => b.cobrado - a.cobrado);

  // Préstamos: su parte «cliente» (otros cargos) y, para lo interno, sus obras.
  const partesObras = await db.partePrestamo.findMany({ where: { empresaId, proyectoId: { in: obraIds } }, select: { id: true, proyectoId: true } });
  const parteCliente = cliente.partePrestamo?.id ?? null;
  const propias = new Set(partesObras.map((p) => p.id));
  const obraDeParte = new Map(partesObras.map((p) => [p.id, nombreObra.get(p.proyectoId!) ?? "—"]));
  const idsRelevantes = [...propias, ...(parteCliente ? [parteCliente] : [])];
  const movPrestamo = idsRelevantes.length
    ? await db.movimientoPrestamo.findMany({
        where: { empresaId, estatus: "VIGENTE", OR: [{ acreedorId: { in: idsRelevantes } }, { deudorId: { in: idsRelevantes } }] },
        select: { id: true, tipo: true, acreedorId: true, deudorId: true, monto: true, fecha: true, concepto: true, createdAt: true, prestamoLiquidadoId: true },
      })
    : [];
  const vigentes = movPrestamo.map((m) => ({ ...m, monto: Number(m.monto), fecha: fechaIso(m.fecha), orden: m.createdAt.getTime() }));

  const otrosCargos: EstadoCuentaCliente["otrosCargos"] = [];
  if (parteCliente) {
    // Solo los pares de su parte cliente: lo pendiente de cada préstamo.
    const suyos = vigentes.filter((m) => m.acreedorId === parteCliente || m.deudorId === parteCliente);
    const estado = estadoPrestamos(suyos);
    for (const m of suyos) {
      if (m.tipo !== "PRESTAMO") continue;
      const pendiente = estado.get(m.id)?.pendiente ?? 0;
      if (Math.abs(pendiente) < 0.005) continue;
      // Él debe: cargo. Él puso por otros: a su favor (negativo).
      otrosCargos.push({ fecha: m.fecha, concepto: m.concepto, monto: m.deudorId === parteCliente ? pendiente : -pendiente });
    }
    otrosCargos.sort((a, b) => a.fecha.localeCompare(b.fecha));
  }

  const aportado = c2(aportaciones.reduce((t, x) => t + x.monto, 0));
  const pagos = c2(pagosDirectos.reduce((t, x) => t + x.monto, 0));
  const cobrado = c2(obras.reduce((t, x) => t + x.cobrado, 0));
  const cargos = c2(otrosCargos.reduce((t, x) => t + x.monto, 0));
  const saldo = c2(aportado + pagos - cobrado - cargos);

  let interno: EstadoCuentaCliente["interno"] = null;
  if (puedeVerPrestamos(usuario)) {
    // Pares de sus obras con partes que no son suyas (ni su parte cliente,
    // que ya va en otros cargos). Lo interno entre sus obras no mueve su caja.
    const nombres = await db.partePrestamo.findMany({
      where: { id: { in: [...new Set(vigentes.flatMap((m) => [m.acreedorId, m.deudorId]))] } },
      select: { id: true, nombre: true, proyecto: { select: { nombre: true } } },
    });
    const nombreParte = new Map(nombres.map((p) => [p.id, p.proyecto?.nombre ?? p.nombre ?? "—"]));
    const ajenos = vigentes.filter((m) => {
      const a = propias.has(m.acreedorId);
      const d = propias.has(m.deudorId);
      return a !== d && m.acreedorId !== parteCliente && m.deudorId !== parteCliente;
    });
    const pares = saldosPorPar(ajenos).map((p) => {
      const leDeben = propias.has(p.acreedorId);
      return {
        obra: obraDeParte.get(leDeben ? p.acreedorId : p.deudorId) ?? "—",
        contraparte: nombreParte.get(leDeben ? p.deudorId : p.acreedorId) ?? "—",
        saldo: p.saldo,
        sentido: (leDeben ? "LE_DEBEN" : "DEBE") as "LE_DEBEN" | "DEBE",
      };
    });
    const netoPrestado = c2(pares.reduce((t, p) => t + (p.sentido === "LE_DEBEN" ? p.saldo : -p.saldo), 0));
    interno = { pares, netoPrestado, enCaja: c2(saldo - netoPrestado) };
  }

  return {
    cliente: { id: cliente.id, nombre: cliente.nombre, razonSocial: cliente.razonSocial },
    generadoEn: new Date().toISOString(),
    aportaciones,
    pagosDirectos,
    obras,
    otrosCargos,
    totales: { aportado, pagosDirectos: pagos, puesto: c2(aportado + pagos), cobrado, otrosCargos: cargos, saldo },
    interno,
  };
}
