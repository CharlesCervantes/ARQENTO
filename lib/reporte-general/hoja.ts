import type { ReporteObra } from "@/lib/server/reporte-general/queries";
import { filasPago, importeFila, type FilaPago } from "@/lib/reporte-general/grupos";

// Hoja del Reporte General (rediseño tipo Excel, diciembre 2026). Dos semanas
// lado a lado, obra por obra: personas que cobraron, gastos, préstamos, total
// de la semana, cobro al cliente y utilidad. Solo presentación y aritmética
// sobre lo que ya traen obtenerReporteSemana y los «extras» de cada semana
// (gastos sin reposición, préstamos y estimaciones del cliente). Reglas en
// docs/negocio/03-reporte-general.md.

export type EstadoCobro = "COBRADA" | "CUBIERTA_FONDO" | "PARCIAL" | "POR_COBRAR";

export type CeldaEstimacion = {
  numero: number | null;
  estatus: "BORRADOR" | "EMITIDA";
  // Importe sin IVA (lo que cuenta para la utilidad). Solo tiene sentido
  // emitida: en borrador el snapshot todavía no existe.
  importe: number;
  cobro: EstadoCobro | null;
};

// Gasto que no pasa por el Reporte General como pago a una persona: lo pagó
// la empresa directo o lo pagó otra obra / persona (préstamo).
export type GastoDirecto = {
  id: string;
  descripcion: string;
  monto: number;
  aprobado: boolean;
  soloPrivado: boolean;
  // Quién lo prestó; null = lo pagó la empresa.
  prestamista: string | null;
};

export type MovimientoPrestamoObra = {
  id: string;
  tipo: "PRESTAMO" | "LIQUIDACION";
  // deudor: esta obra debe / paga. acreedor: esta obra prestó / recibe.
  rol: "deudor" | "acreedor";
  monto: number;
  contraparte: string;
  concepto: string;
};

export type ExtrasObraSemana = {
  gastos: GastoDirecto[];
  prestamos: MovimientoPrestamoObra[];
  general: CeldaEstimacion | null;
  privada: CeldaEstimacion | null;
};

export const extrasVacios = (): ExtrasObraSemana => ({ gastos: [], prestamos: [], general: null, privada: null });

export type Par<T> = [T, T];

export type FilaHoja<T> = {
  clave: string;
  nombre: string;
  detalle: string | null;
  celdas: Par<T[]>;
  // Suma de lo que cuenta (aprobado y de la propia semana) por columna.
  importes: Par<number>;
};

export type CeldaGasto = { tipo: "pago"; fila: FilaPago } | { tipo: "directo"; gasto: GastoDirecto };

export type HojaObra = {
  proyecto: ReporteObra["proyecto"];
  personas: FilaHoja<FilaPago>[];
  gastos: FilaHoja<CeldaGasto>[];
  prestamos: FilaHoja<MovimientoPrestamoObra>[];
  totalPersonas: Par<number>;
  totalGastos: Par<number>;
  // Personas + gastos: lo que salió de la obra cada semana. Los préstamos no
  // suman: solo dicen quién puso el dinero de un pago o gasto que ya está
  // arriba (sumarlos lo contaría dos veces).
  total: Par<number>;
  // El mismo total sin los gastos «solo privado» (contra la estimación General).
  totalGeneral: Par<number>;
  general: Par<CeldaEstimacion | null>;
  privada: Par<CeldaEstimacion | null>;
  utilidadGeneral: Par<number | null>;
  utilidadPrivada: Par<number | null>;
  // Lo que falta por pagar de las filas que se ven (aprobadas, pendientes de
  // pago; lo arrastrado sin repetir). Lo pagado con puente ya no es pendiente.
  pendiente: number;
  pagosPendientes: number;
  conMovimiento: boolean;
};

const r2 = (n: number) => Math.round(n * 100) / 100;
const suma = (xs: number[]) => r2(xs.reduce((t, x) => t + x, 0));

// Cuenta en el total: aprobado y de su propia semana (los arrastrados de
// semanas anteriores ya contaron en la suya), igual que totalSemana.
export const cuentaPago = (f: FilaPago) => f.deSemana === null && f.estatusAprobacion === "APROBADO";

// Una fila sin importe y sin pago hecho no se lista (mismo criterio que
// conMovimiento en grupos.ts).
const visiblePago = (f: FilaPago) =>
  importeFila(f) !== 0 || f.estatusPago === "LIQUIDADO" || f.estatusPago === "PAGADO_PUENTE";

const esGastoPago = (f: FilaPago) => f.seccion === "proveedores" || f.reposicion !== null;

const ETIQUETA_PRESTAMO: Record<string, string> = {
  "PRESTAMO:deudor": "Recibió préstamo de",
  "PRESTAMO:acreedor": "Prestó a",
  "LIQUIDACION:deudor": "Abonó a su deuda con",
  "LIQUIDACION:acreedor": "Le abonaron",
};

function detallePago(f: FilaPago): string | null {
  if (f.reposicion !== null) return "reposición de gastos";
  if (f.seccion === "proveedores") return f.giro ?? "proveedor";
  if (f.seccion === "administracion") {
    if (f.origen === "ADMINISTRACION_INTERNA") return "administración interna";
    return f.puesto ?? "administración";
  }
  if (f.origen && f.origen !== "CORTE_CONTRATISTA") return null;
  return "corte";
}

class Acumulador<T> {
  private filas = new Map<string, FilaHoja<T>>();
  agregar(clave: string, nombre: string, detalle: string | null, i: 0 | 1, valor: T, importe: number) {
    let fila = this.filas.get(clave);
    if (!fila) {
      fila = { clave, nombre, detalle, celdas: [[], []], importes: [0, 0] };
      this.filas.set(clave, fila);
    }
    fila.celdas[i].push(valor);
    fila.importes[i] = r2(fila.importes[i] + importe);
  }
  lista() {
    return [...this.filas.values()];
  }
}

/**
 * Arma la hoja de cada obra. `reportes[i]` y `extras[i]` son las dos semanas
 * visibles (0 = la de la izquierda, 1 = la de la derecha). `privado` decide si
 * se ven la Estimación Privada, los gastos «solo privado» y su utilidad.
 */
export function armarHoja(
  reportes: Par<ReporteObra[]>,
  extras: Par<Map<string, ExtrasObraSemana>>,
  privado: boolean
): HojaObra[] {
  const porId: Par<Map<string, ReporteObra>> = [
    new Map(reportes[0].map((o) => [o.proyecto.id, o])),
    new Map(reportes[1].map((o) => [o.proyecto.id, o])),
  ];
  // Lo arrastrado a la semana derecha que ya se ve en su propia columna
  // (la izquierda) no se repite.
  const movimientosIzquierda = new Set(
    reportes[0].flatMap((o) => filasPago(o).flatMap((f) => (f.movimientoId ? [f.movimientoId] : [])))
  );

  const proyectos = new Map<string, ReporteObra["proyecto"]>();
  for (const o of [...reportes[0], ...reportes[1]]) if (!proyectos.has(o.proyecto.id)) proyectos.set(o.proyecto.id, o.proyecto);

  return [...proyectos.values()].map((proyecto) => {
    const personas = new Acumulador<FilaPago>();
    const gastos = new Acumulador<CeldaGasto>();
    const prestamos = new Acumulador<MovimientoPrestamoObra>();
    const soloPrivadoPorSemana: Par<number> = [0, 0];
    const general: Par<CeldaEstimacion | null> = [null, null];
    const privada: Par<CeldaEstimacion | null> = [null, null];
    let pendiente = 0;
    let pagosPendientes = 0;

    for (const i of [0, 1] as const) {
      const obra = porId[i].get(proyecto.id);
      if (obra) {
        for (const f of filasPago(obra)) {
          if (!visiblePago(f)) continue;
          if (f.deSemana !== null && f.movimientoId && movimientosIzquierda.has(f.movimientoId)) continue;
          if (f.estatusPago === "PENDIENTE_PAGO" && f.estatusAprobacion === "APROBADO" && !f.administracionInterna?.enRevision) {
            pagosPendientes++;
            pendiente += f.pago.saldoPendiente;
          }
          const importe = cuentaPago(f) ? importeFila(f) : 0;
          // Los arrastrados van en su propia fila, marcada con su semana.
          const clave = `${f.seccion}:${f.id}:${f.origen ?? ""}:${f.deSemana ? "anterior" : ""}`;
          const detalle = f.deSemana ? `pendiente de ${f.deSemana}` : detallePago(f);
          if (esGastoPago(f)) gastos.agregar(clave, f.nombre, detalle, i, { tipo: "pago", fila: f }, importe);
          else personas.agregar(clave, f.nombre, detalle, i, f, importe);
        }
      }
      const ex = extras[i].get(proyecto.id);
      if (!ex) continue;
      for (const g of ex.gastos) {
        if (g.soloPrivado && !privado) continue;
        const importe = g.aprobado ? g.monto : 0;
        if (g.soloPrivado) soloPrivadoPorSemana[i] = r2(soloPrivadoPorSemana[i] + importe);
        const clave = g.prestamista ? `directo:prestamo:${g.prestamista}` : "directo:empresa";
        const nombre = g.prestamista ? `Pagó ${g.prestamista}` : "Pagó la empresa";
        gastos.agregar(clave, nombre, g.prestamista ? "préstamo" : "pago directo", i, { tipo: "directo", gasto: g }, importe);
      }
      for (const m of ex.prestamos) {
        const tipoRol = `${m.tipo}:${m.rol}`;
        prestamos.agregar(tipoRol, ETIQUETA_PRESTAMO[tipoRol], null, i, m, m.monto);
      }
      general[i] = ex.general;
      privada[i] = privado ? ex.privada : null;
    }

    const filasPersonas = personas.lista();
    const filasGastos = gastos.lista();
    const filasPrestamos = prestamos.lista().sort((a, b) => a.clave.localeCompare(b.clave));
    const totalPor = (filas: FilaHoja<unknown>[], i: 0 | 1) => suma(filas.map((f) => f.importes[i]));
    const totalPersonas: Par<number> = [totalPor(filasPersonas, 0), totalPor(filasPersonas, 1)];
    const totalGastos: Par<number> = [totalPor(filasGastos, 0), totalPor(filasGastos, 1)];
    const total: Par<number> = [r2(totalPersonas[0] + totalGastos[0]), r2(totalPersonas[1] + totalGastos[1])];
    const totalGeneral: Par<number> = [r2(total[0] - soloPrivadoPorSemana[0]), r2(total[1] - soloPrivadoPorSemana[1])];
    const utilidad = (celda: CeldaEstimacion | null, salidas: number) =>
      celda && celda.estatus === "EMITIDA" ? r2(celda.importe - salidas) : null;

    return {
      proyecto,
      personas: filasPersonas,
      gastos: filasGastos,
      prestamos: filasPrestamos,
      totalPersonas,
      totalGastos,
      total,
      totalGeneral,
      general,
      privada,
      utilidadGeneral: [utilidad(general[0], totalGeneral[0]), utilidad(general[1], totalGeneral[1])],
      utilidadPrivada: [utilidad(privada[0], total[0]), utilidad(privada[1], total[1])],
      pendiente: r2(pendiente),
      pagosPendientes,
      conMovimiento:
        filasPersonas.length + filasGastos.length + filasPrestamos.length > 0 ||
        general.some(Boolean) ||
        privada.some(Boolean),
    };
  });
}

/** Utilidad de las dos semanas para el resumen de la obra: la Privada si se ve y existe; si no, la General. */
export function utilidadResumen(h: HojaObra): number | null {
  const conPrivada = h.utilidadPrivada.some((u) => u !== null);
  const valores = (conPrivada ? h.utilidadPrivada : h.utilidadGeneral).filter((u): u is number => u !== null);
  return valores.length === 0 ? null : suma(valores);
}

export const sumaPar = (p: Par<number | null>): number | null =>
  p[0] === null && p[1] === null ? null : r2((p[0] ?? 0) + (p[1] ?? 0));

/** Estado de cobro de una capa emitida a partir de lo aplicado/pagado. */
export function estadoCobro(total: number, pagado: number, aplicadoFondo: number): EstadoCobro {
  const cubierto = pagado + aplicadoFondo;
  if (total > 0 && cubierto + 0.005 >= total) return aplicadoFondo > 0 ? "CUBIERTA_FONDO" : "COBRADA";
  if (cubierto > 0) return "PARCIAL";
  return "POR_COBRAR";
}
