// ---------------------------------------------------------------------------
// Utilidades por obra (diciembre 2026) — fórmulas puras, sin BD. Base
// efectivo, para saber cuánto puede cobrar el dueño de cada obra:
//
//   utilidad real = cobrado al cliente (sin IVA) + saldo inicial cobrado
//                 − pagado en la obra − saldo inicial pagado
//   disponible    = max(utilidad real, 0) − retiros vigentes
//   proyectada    = utilidad real + por cobrar (sin IVA) − por pagar
//
// Cobrado: cobro real de cada estimación emitida (pagos directos y fondo
// aplicado, de ambas capas; un depósito al fondo cuenta solo al aplicarse),
// sin IVA en la proporción IVA/total de la capa real (Privado emitida si
// existe, si no Operativo). Pagado: pagos del Reporte General liquidados o
// cubiertos con fondo puente, por lo realmente pagado, más los gastos que la
// empresa pagó directo. Ver docs/negocio/09-utilidades.md.
// ---------------------------------------------------------------------------

export type CategoriaEgreso = "MANO_OBRA" | "GASTOS" | "ADMINISTRACION" | "NOMINA" | "OTROS";
export const CATEGORIAS_EGRESO: CategoriaEgreso[] = ["MANO_OBRA", "GASTOS", "ADMINISTRACION", "NOMINA", "OTROS"];
export const NOMBRE_CATEGORIA: Record<CategoriaEgreso, string> = {
  MANO_OBRA: "Mano de obra (cortes)",
  GASTOS: "Gastos de obra",
  ADMINISTRACION: "Administración interna",
  NOMINA: "Nómina",
  OTROS: "Otros pagos",
};

export const redondear = (n: number) => Math.round(n * 100) / 100;

export type EstimacionUtilidad = {
  total: number; // total de la capa real (con IVA)
  iva: number; // IVA de la capa real
  cobrado: number; // cobro real vigente (con IVA)
};

/** Parte sin IVA de un monto cobrado sobre una capa con ese total e IVA. */
export function sinIva(monto: number, total: number, iva: number): number {
  if (total <= 0 || iva <= 0) return monto;
  return monto * ((total - iva) / total);
}

export type ResultadoCobro = {
  cobrado: number; // con IVA
  cobradoSinIva: number;
  ivaCobrado: number;
  porCobrar: number; // con IVA
  porCobrarSinIva: number;
};

export function cobroDeEstimacion(e: EstimacionUtilidad): ResultadoCobro {
  const porCobrar = Math.max(e.total - e.cobrado, 0);
  const cobradoSinIva = sinIva(e.cobrado, e.total, e.iva);
  return {
    cobrado: redondear(e.cobrado),
    cobradoSinIva: redondear(cobradoSinIva),
    ivaCobrado: redondear(e.cobrado - cobradoSinIva),
    porCobrar: redondear(porCobrar),
    porCobrarSinIva: redondear(sinIva(porCobrar, e.total, e.iva)),
  };
}

// Pagos de la obra ---------------------------------------------------------

export type MovimientoPagoUtilidad = {
  id: string;
  origen: string;
  movimientoOrigenSaldoId: string | null;
  estatusPago: string;
  importe: number; // montoEntreSemana + montoFinSemana
  montoPagado: number | null;
};

const CATEGORIA_POR_ORIGEN: Record<string, CategoriaEgreso> = {
  CORTE_CONTRATISTA: "MANO_OBRA",
  REPOSICION_GASTOS: "GASTOS",
  ORDEN_COMPRA: "GASTOS",
  ADMINISTRACION_INTERNA: "ADMINISTRACION",
  NOMINA: "NOMINA",
};

/** Categoría de un movimiento; un saldo trasladado toma la de su original. */
export function categoriaMovimiento(m: MovimientoPagoUtilidad, porId: Map<string, MovimientoPagoUtilidad>): CategoriaEgreso {
  let actual: MovimientoPagoUtilidad | undefined = m;
  for (let i = 0; i < 1000 && actual?.origen === "SALDO_TRASLADADO" && actual.movimientoOrigenSaldoId; i++) {
    actual = porId.get(actual.movimientoOrigenSaldoId);
  }
  return (actual && CATEGORIA_POR_ORIGEN[actual.origen]) ?? "OTROS";
}

export type EstadoPagoUtilidad = "PAGADO" | "PENDIENTE" | "NO_CUENTA";

/**
 * Liquidado o con fondo puente: el dinero ya salió (cuenta lo pagado, que
 * puede ser más o menos que el importe). Pendiente: por pagar. Sin
 * movimiento: no cuenta.
 */
export function estadoPago(m: MovimientoPagoUtilidad): { estado: EstadoPagoUtilidad; monto: number } {
  if (m.estatusPago === "LIQUIDADO" || m.estatusPago === "PAGADO_PUENTE") {
    return { estado: "PAGADO", monto: m.montoPagado ?? m.importe };
  }
  if (m.estatusPago === "PENDIENTE_PAGO") return { estado: "PENDIENTE", monto: m.importe };
  return { estado: "NO_CUENTA", monto: 0 };
}

// Resumen de una obra ------------------------------------------------------

export type PorCategoria = Record<CategoriaEgreso, number>;
export const categoriasEnCero = (): PorCategoria => ({ MANO_OBRA: 0, GASTOS: 0, ADMINISTRACION: 0, NOMINA: 0, OTROS: 0 });

export type EntradaResumen = {
  cobros: ResultadoCobro[];
  pagado: PorCategoria;
  porPagar: number;
  retirado: number;
  saldoInicial: { cobradoSinIva: number; pagado: number } | null;
};

export type ResumenUtilidad = {
  cobrado: number; // con IVA, solo ARQENTO
  ivaCobrado: number;
  cobradoSinIva: number; // ARQENTO
  saldoInicialCobrado: number;
  ingresoNeto: number; // cobradoSinIva + saldo inicial cobrado
  pagado: PorCategoria;
  pagadoArqento: number;
  saldoInicialPagado: number;
  egresos: number; // pagadoArqento + saldo inicial pagado
  utilidadReal: number;
  margen: number | null; // utilidad / ingreso neto
  retirado: number;
  disponible: number;
  porCobrar: number; // sin IVA
  porPagar: number;
  proyectada: number;
};

export function resumenUtilidad(e: EntradaResumen): ResumenUtilidad {
  const suma = (xs: number[]) => redondear(xs.reduce((t, x) => t + x, 0));
  const cobradoSinIva = suma(e.cobros.map((c) => c.cobradoSinIva));
  const saldoInicialCobrado = redondear(e.saldoInicial?.cobradoSinIva ?? 0);
  const saldoInicialPagado = redondear(e.saldoInicial?.pagado ?? 0);
  const ingresoNeto = redondear(cobradoSinIva + saldoInicialCobrado);
  const pagadoArqento = suma(Object.values(e.pagado));
  const egresos = redondear(pagadoArqento + saldoInicialPagado);
  const utilidadReal = redondear(ingresoNeto - egresos);
  const porCobrar = suma(e.cobros.map((c) => c.porCobrarSinIva));
  const pagado = Object.fromEntries(Object.entries(e.pagado).map(([k, v]) => [k, redondear(v)])) as PorCategoria;
  return {
    cobrado: suma(e.cobros.map((c) => c.cobrado)),
    ivaCobrado: suma(e.cobros.map((c) => c.ivaCobrado)),
    cobradoSinIva,
    saldoInicialCobrado,
    ingresoNeto,
    pagado,
    pagadoArqento,
    saldoInicialPagado,
    egresos,
    utilidadReal,
    margen: ingresoNeto > 0 ? utilidadReal / ingresoNeto : null,
    retirado: redondear(e.retirado),
    // Una obra en negativo no tiene nada que retirar (y no resta a las demás);
    // un retiro de más sí deja el disponible en negativo.
    disponible: redondear(Math.max(utilidadReal, 0) - e.retirado),
    porCobrar,
    porPagar: redondear(e.porPagar),
    proyectada: redondear(utilidadReal + porCobrar - e.porPagar),
  };
}

/** Totales de varias obras (las de histórico incompleto no se suman). */
export function sumarResumenes(rs: ResumenUtilidad[]) {
  const suma = (f: (r: ResumenUtilidad) => number) => redondear(rs.reduce((t, r) => t + f(r), 0));
  const ingresoNeto = suma((r) => r.ingresoNeto);
  const utilidadReal = suma((r) => r.utilidadReal);
  return {
    ingresoNeto,
    egresos: suma((r) => r.egresos),
    utilidadReal,
    margen: ingresoNeto > 0 ? utilidadReal / ingresoNeto : null,
    retirado: suma((r) => r.retirado),
    disponible: suma((r) => r.disponible),
    porCobrar: suma((r) => r.porCobrar),
    porPagar: suma((r) => r.porPagar),
    proyectada: suma((r) => r.proyectada),
  };
}
