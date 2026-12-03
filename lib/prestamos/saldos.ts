// ---------------------------------------------------------------------------
// Préstamos entre obras (diciembre 2026) — saldos, fórmulas puras sin BD.
//
// Deuda deudor → acreedor = Σ PRESTAMO − Σ LIQUIDACION (vigentes). Entre dos
// partes se compensa: solo queda el neto, en un sentido. La posición de cada
// parte es lo que le deben menos lo que debe.
// ---------------------------------------------------------------------------

export type MovimientoSaldo = {
  tipo: "PRESTAMO" | "LIQUIDACION";
  acreedorId: string;
  deudorId: string;
  monto: number;
};

export type SaldoPar = {
  deudorId: string;
  acreedorId: string;
  saldo: number; // > 0
  movimientos: number;
};

const centavos = (n: number) => Math.round(n * 100);

/** Saldos netos entre cada par de partes (solo los que no están en cero), de mayor a menor. */
export function saldosPorPar(movimientos: MovimientoSaldo[]): SaldoPar[] {
  // Clave por par ordenado (a < b); valor positivo = b le debe a a.
  const pares = new Map<string, { a: string; b: string; neto: number; movimientos: number }>();
  for (const m of movimientos) {
    const [a, b] = m.acreedorId < m.deudorId ? [m.acreedorId, m.deudorId] : [m.deudorId, m.acreedorId];
    const clave = `${a}|${b}`;
    const par = pares.get(clave) ?? { a, b, neto: 0, movimientos: 0 };
    // Deuda del deudor hacia el acreedor: un préstamo la sube, una liquidación la baja.
    const deuda = (m.tipo === "PRESTAMO" ? 1 : -1) * centavos(m.monto);
    par.neto += m.acreedorId === a ? deuda : -deuda;
    par.movimientos += 1;
    pares.set(clave, par);
  }
  return [...pares.values()]
    .filter((p) => p.neto !== 0)
    .map((p) => ({
      deudorId: p.neto > 0 ? p.b : p.a,
      acreedorId: p.neto > 0 ? p.a : p.b,
      saldo: Math.abs(p.neto) / 100,
      movimientos: p.movimientos,
    }))
    .sort((x, y) => y.saldo - x.saldo);
}

/** Posición de cada parte: positivo = le deben; negativo = debe. Solo las que no están en cero. */
export function posiciones(pares: SaldoPar[]): Map<string, number> {
  const c = new Map<string, number>();
  for (const p of pares) {
    c.set(p.acreedorId, (c.get(p.acreedorId) ?? 0) + centavos(p.saldo));
    c.set(p.deudorId, (c.get(p.deudorId) ?? 0) - centavos(p.saldo));
  }
  return new Map([...c].filter(([, v]) => v !== 0).map(([k, v]) => [k, v / 100]));
}

export type PagoSugerido = { deudorId: string; acreedorId: string; monto: number };

/**
 * Pagos para quedar todos a mano (informativo): el que más debe le paga al
 * que más le deben, hasta que todos quedan en cero. Con n partes, a lo más
 * n − 1 pagos.
 */
export function sugerirPagos(pos: Map<string, number>): PagoSugerido[] {
  const deben = [...pos].filter(([, v]) => v < 0).map(([id, v]) => ({ id, c: -centavos(v) }));
  const lesDeben = [...pos].filter(([, v]) => v > 0).map(([id, v]) => ({ id, c: centavos(v) }));
  const orden = (x: { id: string; c: number }, y: { id: string; c: number }) => y.c - x.c || (x.id < y.id ? -1 : 1);
  deben.sort(orden);
  lesDeben.sort(orden);
  const pagos: PagoSugerido[] = [];
  let i = 0;
  let j = 0;
  while (i < deben.length && j < lesDeben.length) {
    const c = Math.min(deben[i].c, lesDeben[j].c);
    if (c > 0) pagos.push({ deudorId: deben[i].id, acreedorId: lesDeben[j].id, monto: c / 100 });
    deben[i].c -= c;
    lesDeben[j].c -= c;
    if (deben[i].c === 0) i++;
    if (lesDeben[j].c === 0) j++;
  }
  return pagos;
}

// Reporte General -----------------------------------------------------------

export type AsignacionPago = { movimientoSemanalId: string; acreedorId: string; monto: number };

/**
 * Agrupa las asignaciones de pagos por quien puso el dinero: un préstamo por
 * acreedor, con sus pagos. Valida que ningún pago se asigne por encima de lo
 * pagado.
 */
export function agruparAsignaciones(
  asignaciones: AsignacionPago[],
  pagado: Map<string, number>
): { acreedorId: string; monto: number; pagos: { movimientoSemanalId: string; monto: number }[] }[] {
  const porPago = new Map<string, number>();
  for (const a of asignaciones) {
    if (!(a.monto > 0)) throw new Error("Cada monto prestado debe ser mayor a cero.");
    const tope = pagado.get(a.movimientoSemanalId);
    if (tope === undefined) throw new Error("Uno de los pagos no está en esta obra y semana, o no está pagado.");
    porPago.set(a.movimientoSemanalId, (porPago.get(a.movimientoSemanalId) ?? 0) + centavos(a.monto));
    if (porPago.get(a.movimientoSemanalId)! > centavos(tope)) throw new Error("Lo prestado en un pago no puede ser mayor a lo pagado.");
  }
  const grupos = new Map<string, Map<string, number>>();
  for (const a of asignaciones) {
    const g = grupos.get(a.acreedorId) ?? new Map<string, number>();
    g.set(a.movimientoSemanalId, (g.get(a.movimientoSemanalId) ?? 0) + centavos(a.monto));
    grupos.set(a.acreedorId, g);
  }
  return [...grupos].map(([acreedorId, pagos]) => ({
    acreedorId,
    monto: [...pagos.values()].reduce((t, c) => t + c, 0) / 100,
    pagos: [...pagos].map(([movimientoSemanalId, c]) => ({ movimientoSemanalId, monto: c / 100 })),
  }));
}
