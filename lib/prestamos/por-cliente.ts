// ---------------------------------------------------------------------------
// Préstamos por cliente (diciembre 2026) — fórmula pura sin BD.
//
// Cada parte pertenece a un grupo: el cliente de su obra (o la parte cliente
// ligada a él) o, si no tiene cliente, ella misma. Entre grupos se compensa
// igual que entre partes. Los préstamos entre obras del mismo cliente son
// «internos»: no cuentan contra otros clientes y se siguen liquidando obra por
// obra.
// ---------------------------------------------------------------------------

import { posiciones, saldosPorPar, type MovimientoSaldo, type SaldoPar } from "./saldos";

export function saldosPorGrupo(movimientos: MovimientoSaldo[], grupoDe: (parteId: string) => string) {
  const entreGrupos = movimientos
    .filter((m) => grupoDe(m.acreedorId) !== grupoDe(m.deudorId))
    .map((m) => ({ ...m, acreedorId: grupoDe(m.acreedorId), deudorId: grupoDe(m.deudorId) }));
  const pares = saldosPorPar(entreGrupos);
  return { pares, posiciones: posiciones(pares) };
}

/** Pares de partes (ya compensados) cuyos dos lados son del mismo grupo. */
export function paresInternos(pares: SaldoPar[], grupoDe: (parteId: string) => string) {
  return pares.filter((p) => grupoDe(p.deudorId) === grupoDe(p.acreedorId));
}
