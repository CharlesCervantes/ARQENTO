import type { EsquemaContractual } from "@/lib/generated/prisma/enums";

// Presentación de la estimación privada (Cliente Priv. y su PDF). Solo
// reordena cifras ya calculadas o congeladas; nunca recalcula totales.

export function etiquetaCargo(esquema: EsquemaContractual | null): "Administración" | "Utilidad" {
  return esquema === "ADMINISTRACION" ? "Administración" : "Utilidad";
}

// "18" → " (18%)"; sin tasa → "".
export function sufijoTasa(porcentaje: number | null): string {
  return porcentaje === null ? "" : ` (${porcentaje.toLocaleString("es-MX", { maximumFractionDigits: 2 })}%)`;
}

export type TasaTrabajos = { porcentaje: number; base: number; monto: number };

// Trabajos de la semana agrupados por la tasa que se les aplicó. Un solo
// elemento = tasa única; varios = se muestra el desglose, nunca una tasa.
export function tasasDeTrabajos(
  filas: {
    precioUnitarioBase: number;
    cantidadEstaSemana: number;
    porcentajeAplicado: number | null;
    // Importe base de la capa; puede estar fijado y no ser P.U. × cantidad.
    importeEstaSemanaBase?: number;
  }[]
): TasaTrabajos[] {
  const porTasa = new Map<number, number>();
  for (const f of filas) {
    const tasa = f.porcentajeAplicado ?? 0;
    porTasa.set(tasa, (porTasa.get(tasa) ?? 0) + (f.importeEstaSemanaBase ?? f.precioUnitarioBase * f.cantidadEstaSemana));
  }
  return [...porTasa.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([porcentaje, base]) => ({ porcentaje, base, monto: base * (porcentaje / 100) }));
}

// Importes de una fila congelada llevados a la base (sin administración, sin
// IVA): P.U. base × cantidad, la misma fórmula con la que se emitió el
// subtotal de trabajos.
export function importesBase(f: {
  precioUnitarioBase: number;
  cantidadContratada: number;
  cantidadEstaSemana: number;
  cantidadAcumulada: number;
  cantidadPorEjercer: number;
}) {
  return {
    importeContratado: f.precioUnitarioBase * f.cantidadContratada,
    importeEstaSemana: f.precioUnitarioBase * f.cantidadEstaSemana,
    importeAcumulado: f.precioUnitarioBase * f.cantidadAcumulada,
    importePorEjercer: f.precioUnitarioBase * f.cantidadPorEjercer,
  };
}

// Importe base de una fila EMITIDA: P.U. base × cantidad salvo que el importe
// congelado venga de un importe fijado (cantidad estimada por capa).
export function baseDeImporteCongelado(p: {
  calculado: number;
  importe: number;
  precioUnitarioBase: number;
  precioUnitario: number;
  porcentajeAplicado: number | null;
}): number {
  const base =
    p.porcentajeAplicado !== null
      ? p.importe / (1 + p.porcentajeAplicado / 100)
      : p.precioUnitario > 0
        ? (p.importe * p.precioUnitarioBase) / p.precioUnitario
        : p.importe;
  return Math.abs(base - p.calculado) < 0.05 ? p.calculado : base;
}

const centavos = (n: number) => Math.round(n * 100) / 100;

// Columnas Importe / Adm. / Total de un renglón del PDF privado. Total es el
// importe emitido con cargo; el cargo es la diferencia en centavos, para que
// Importe + Adm. = Total siempre cuadre a la vista.
export function desgloseRenglonPrivado(f: { importeEstaSemana: number; importeEstaSemanaBase: number }) {
  const total = centavos(f.importeEstaSemana);
  const importe = centavos(f.importeEstaSemanaBase);
  return { importe, cargo: centavos(total - importe), total };
}

// Columnas Importe / Adm. / Total de las líneas de Gastos de obra /
// Materiales del PDF (diciembre 2026). La administración de gastos ya está
// emitida como un solo monto: se reparte en proporción al importe de cada
// línea y el último renglón absorbe los centavos, para que la suma de la
// columna Adm. sea exactamente la administración emitida.
export function desgloseGastos(importes: number[], administracionGastos: number) {
  const subtotal = importes.reduce((t, i) => t + i, 0);
  let restante = centavos(administracionGastos);
  return importes.map((i, n) => {
    const importe = centavos(i);
    const cargo = n === importes.length - 1 ? restante : subtotal === 0 ? 0 : centavos((administracionGastos * i) / subtotal);
    restante = centavos(restante - cargo);
    return { importe, cargo, total: centavos(importe + cargo) };
  });
}

// Tasa común de una lista de porcentajes, o null si no hay una sola (en ese
// caso el PDF muestra el % en cada renglón en vez del encabezado).
export function tasaComun(porcentajes: (number | null)[]): number | null {
  if (new Set(porcentajes).size !== 1) return null;
  return porcentajes[0];
}

export type LineaResumen = { etiqueta: string; monto: number };

// Renglones del resumen del PDF (Cliente y Cliente Priv., diciembre 2026):
// solo «Estimación con administración» (trabajos + su cargo) y «Gastos con
// administración» (gastos + su cargo); el IVA solo si la estimación lo lleva.
// Cada renglón concilia con la columna Total de su tabla.
export function resumenPdfEstimacion(e: {
  esquemaContractual: EsquemaContractual | null;
  subtotalTrabajos: number;
  administracionTrabajos: number;
  gastosCobrables: number;
  administracionGastos: number;
  porcentajeAdministracionGastos: number | null;
  aplicaIVA: boolean;
  porcentajeIVA: number | null;
  montoIVA: number;
  total: number;
}): LineaResumen[] {
  const cargo = etiquetaCargo(e.esquemaContractual).toLowerCase();
  const lineas: LineaResumen[] = [
    { etiqueta: `Estimación con ${cargo}`, monto: centavos(e.subtotalTrabajos + e.administracionTrabajos) },
    { etiqueta: `Gastos con ${cargo}`, monto: centavos(e.gastosCobrables + e.administracionGastos) },
  ];
  if (e.aplicaIVA) lineas.push({ etiqueta: `IVA${sufijoTasa(e.porcentajeIVA)}`, monto: e.montoIVA });
  return lineas;
}
