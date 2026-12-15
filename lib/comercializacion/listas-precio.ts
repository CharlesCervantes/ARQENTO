// Listas de precio de venta (dic-2026) — docs/negocio/comercializacion.md §6.
// Tres listas por Empresa con nombre libre («Precio A», «Casa», «Edificio»…).
// La lista 1 es el precio de venta de siempre (obligatorio); 2 y 3 son
// opcionales: sin precio = pendiente, y ese producto no se puede cotizar en
// esa lista. Módulo sin dependencias de servidor: lo usan formulario y servicio.

import { aCentavos, deCentavos, normalizarImporte } from "./importes";

export type PosicionLista = 1 | 2 | 3;
export const POSICIONES_LISTA: readonly PosicionLista[] = [1, 2, 3];
export const NOMBRE_LISTA_PREDETERMINADO: Record<PosicionLista, string> = { 1: "Precio A", 2: "Precio B", 3: "Precio C" };
export const MAX_NOMBRE_LISTA = 40;

export type ListaPrecio = { posicion: PosicionLista; nombre: string };

export function esPosicionLista(v: unknown): v is PosicionLista {
  return v === 1 || v === 2 || v === 3;
}

/** Las tres listas, con el nombre guardado o el predeterminado. */
export function completarListas(guardadas: { posicion: number; nombre: string }[]): ListaPrecio[] {
  return POSICIONES_LISTA.map((posicion) => ({
    posicion,
    nombre: guardadas.find((g) => g.posicion === posicion)?.nombre ?? NOMBRE_LISTA_PREDETERMINADO[posicion],
  }));
}

export function nombreLista(listas: ListaPrecio[], posicion: number): string {
  return listas.find((l) => l.posicion === posicion)?.nombre ?? NOMBRE_LISTA_PREDETERMINADO[esPosicionLista(posicion) ? posicion : 1];
}

/** Precio del producto en la lista (canónico "1234.50") o null si está pendiente. */
export function precioEnLista(
  p: { precioVenta: string; precioLista2: string | null; precioLista3: string | null },
  posicion: PosicionLista
): string | null {
  return posicion === 1 ? p.precioVenta : posicion === 2 ? p.precioLista2 : p.precioLista3;
}

/**
 * Ayuda de captura: precio a partir de otro con un porcentaje (+10 = 10 %
 * arriba, -5 = 5 % abajo), redondeado half-up al centavo. Devuelve null si
 * la entrada no es válida o el resultado no es mayor que 0. El resultado se
 * guarda como precio fijo; el porcentaje no se guarda.
 */
export function precioConPorcentaje(base: unknown, porcentaje: unknown): string | null {
  const precio = normalizarImporte(base, { permitirCero: false });
  const texto = typeof porcentaje === "number" ? String(porcentaje) : typeof porcentaje === "string" ? porcentaje.trim().replace(/%$/, "").trim() : "";
  const m = /^([+-]?)(\d{1,3})(?:\.(\d{1,2}))?$/.exec(texto);
  if (!precio || !m) return null;
  // Porcentaje en centésimas (10.5 % → 1050) para trabajar solo con enteros.
  const pct = BigInt(m[2]) * BigInt(100) + BigInt((m[3] ?? "").padEnd(2, "0"));
  const signo = m[1] === "-" ? BigInt(-1) : BigInt(1);
  const factor = BigInt(10000) + signo * pct; // sobre 10000
  if (factor <= BigInt(0)) return null;
  const exacto = aCentavos(precio) * factor; // centavos × 10000
  const centavos = (exacto + BigInt(5000)) / BigInt(10000);
  return centavos > BigInt(0) ? deCentavos(centavos) : null;
}
