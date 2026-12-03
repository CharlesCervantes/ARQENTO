// Administración interna por obra — cálculo puro (diciembre 2026). Una sola
// fórmula para el formulario del proyecto, la generación de pagos al emitir
// la estimación General y las pruebas.
//
// - El porcentaje de cada persona se aplica sobre el importe de
//   administración (trabajos + gastos) de las estimaciones General emitidas
//   de la obra en la semana. Si hay más de una, se suman antes de repartir.
// - Se redondea a centavos por persona. Lo no asignado (100 % − Σ) no genera
//   ningún pago.
// - Independiente del % de administración del contrato.

export type ParticipanteAdministracion = { beneficiarioId: string; porcentaje: number };
// Estimación General de la semana de la que sale la base: emitida en ARQENTO
// (EstimacionClienteCapa) o importada de antes de ARQENTO (EstimacionExterna).
export type EstimacionOrigenAdministracion = {
  id: string;
  // PRELIMINAR (diciembre 2026): la General de una semana ya cerrada que
  // todavía no se emite; se calcula en vivo y se confirma al emitir.
  tipo: "ARQENTO" | "IMPORTADA" | "PRELIMINAR";
  numero: number | null;
  administracion: number;
};

// Renglón Administración de una estimación General importada: el importe
// antes de IVA menos la suma de los importes base de sus conceptos importados
// (lo que se estimó antes de administración). null si falta la base de algún
// concepto: entonces no se puede saber y no se genera pago.
export function administracionImportada(importeAntesDeIva: number, bases: (number | null)[]): number | null {
  if (bases.length === 0 || bases.some((b) => b === null)) return null;
  const adm = centavos(centavos(importeAntesDeIva) - centavos(bases.reduce((t: number, b) => t + (b ?? 0), 0)));
  return adm >= 0 ? adm : null;
}
export type RepartoPersona = { beneficiarioId: string; porcentaje: number; importe: number };

// Redondeo a centavos, mitad hacia arriba (mismo criterio que el fondo del
// cliente: el ajuste de 1e-9 evita que x.xx5 baje por la representación binaria).
export const centavos = (x: number) => Math.round((x + Math.sign(x) * 1e-9) * 100) / 100;

// Porcentajes con hasta 4 decimales: se comparan como enteros de diezmilésimas
// para que 28.5 + 6.5 + 65 sume exactamente 100.
const DIEZMILESIMAS = 10000;
const aDiezmilesimas = (p: number) => Math.round(p * DIEZMILESIMAS);

export const MAX_DECIMALES_PORCENTAJE = 4;

export function totalAsignado(participantes: ParticipanteAdministracion[]): number {
  return participantes.reduce((t, p) => t + aDiezmilesimas(p.porcentaje), 0) / DIEZMILESIMAS;
}

export function porcentajeDisponible(participantes: ParticipanteAdministracion[]): number {
  return (100 * DIEZMILESIMAS - aDiezmilesimas(totalAsignado(participantes))) / DIEZMILESIMAS;
}

// Mensaje del primer problema encontrado, o null si la lista es válida. Una
// lista vacía es válida (obra sin reparto).
export function validarParticipantes(participantes: ParticipanteAdministracion[]): string | null {
  const vistos = new Set<string>();
  for (const p of participantes) {
    if (!p.beneficiarioId) return "Selecciona la persona de cada renglón.";
    if (vistos.has(p.beneficiarioId)) return "Una persona aparece más de una vez. Deja un solo renglón por persona.";
    vistos.add(p.beneficiarioId);
    if (!Number.isFinite(p.porcentaje) || p.porcentaje <= 0) return "Cada porcentaje debe ser mayor a 0.";
    if (Math.abs(p.porcentaje * DIEZMILESIMAS - aDiezmilesimas(p.porcentaje)) > 1e-6) {
      return `Usa hasta ${MAX_DECIMALES_PORCENTAJE} decimales en cada porcentaje.`;
    }
  }
  if (aDiezmilesimas(totalAsignado(participantes)) > 100 * DIEZMILESIMAS) {
    return "La suma de los porcentajes no puede superar el 100 %.";
  }
  return null;
}

export function baseAdministracion(estimaciones: EstimacionOrigenAdministracion[]): number {
  return centavos(estimaciones.reduce((t, e) => t + e.administracion, 0));
}

// Lo que corresponde a cada persona. Sin base (sin estimación o con
// administración en cero) no hay reparto; una persona cuyo importe redondea a
// $0.00 tampoco genera pago.
export function calcularReparto(
  estimaciones: EstimacionOrigenAdministracion[],
  participantes: ParticipanteAdministracion[]
): { base: number; reparto: RepartoPersona[] } {
  const base = baseAdministracion(estimaciones);
  if (base <= 0) return { base, reparto: [] };
  const reparto = participantes
    .map((p) => ({ beneficiarioId: p.beneficiarioId, porcentaje: p.porcentaje, importe: centavos((base * p.porcentaje) / 100) }))
    .filter((r) => r.importe > 0);
  return { base, reparto };
}

// La versión que rige una semana: la de fecha de inicio más reciente que no
// sea posterior al inicio de la semana. null = la obra no tenía configuración.
export function versionVigente<V extends { fechaDesde: Date }>(versiones: V[], inicioSemana: Date): V | null {
  let vigente: V | null = null;
  for (const v of versiones) {
    if (v.fechaDesde.getTime() > inicioSemana.getTime()) continue;
    if (!vigente || v.fechaDesde.getTime() > vigente.fechaDesde.getTime()) vigente = v;
  }
  return vigente;
}

export function mismosParticipantes(a: ParticipanteAdministracion[], b: ParticipanteAdministracion[]): boolean {
  if (a.length !== b.length) return false;
  const mapa = new Map(a.map((p) => [p.beneficiarioId, aDiezmilesimas(p.porcentaje)]));
  return b.every((p) => mapa.get(p.beneficiarioId) === aDiezmilesimas(p.porcentaje));
}
