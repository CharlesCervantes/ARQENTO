// Fondo del cliente: cálculo puro (diciembre 2026). Una sola fórmula para
// Control contractual, "Aplicar fondo", emitir estimación, editar y cancelar
// aportaciones, y la aplicación del fondo histórico.
//
// Dos clases de aportación:
// - Normal (modalidadHistorica null): dinero que entra hoy. Compartida por
//   ambas capas, exactamente como antes de este cambio.
// - Histórica (fondo recibido antes de ARQENTO): solo de Privado. General
//   nunca la ve ni la consume.
//
// Las aplicaciones de Privado consumen primero el fondo histórico y solo el
// excedente consume fondo compartido. Sin aportaciones históricas, ambas
// capas dan el mismo resultado de siempre: aportado − aplicado de todas las
// capas.

export type ModalidadFondoHistorico = "FONDO_TOTAL_HISTORICO" | "SALDO_AL_CORTE";

export type MovimientoFondo = {
  tipo: "APORTACION_FONDO" | "PAGO_ESTIMACION" | "APLICACION_ESTIMACION";
  monto: number;
  modalidadHistorica?: ModalidadFondoHistorico | null;
  // Capa de la estimación de ARQENTO a la que se aplicó; null si no tiene.
  capaAplicacion?: "OPERATIVO" | "PRIVADO" | null;
  // Aplicación a una estimación emitida antes de ARQENTO (siempre Privado).
  estimacionExternaId?: string | null;
};

export type SituacionFondo = {
  compartido: { aportado: number; consumido: number };
  historico: { modalidad: ModalidadFondoHistorico | null; aportado: number; aplicadoHistorico: number };
  // Lo que ve y puede usar cada capa.
  privado: { aportado: number; aplicado: number; disponible: number };
  operativo: { aportado: number; aplicado: number; disponible: number };
};

// Redondeo a centavos, mitad hacia arriba. Los importes importados traen 6
// decimales (EstimacionExterna): el ajuste de 1e-9 evita que 2500.555 quede
// en 2500.55 por la representación binaria.
export const centavos = (x: number) => Math.round((x + Math.sign(x) * 1e-9) * 100) / 100;

export function situacionFondo(movimientos: MovimientoFondo[]): SituacionFondo {
  let aportadoCompartido = 0;
  let aportadoHistorico = 0;
  let modalidad: ModalidadFondoHistorico | null = null;
  let aplicadoOperativo = 0;
  let aplicadoPrivado = 0;
  let aplicadoHistorico = 0;
  for (const m of movimientos) {
    if (m.tipo === "APORTACION_FONDO") {
      if (m.modalidadHistorica) {
        aportadoHistorico += m.monto;
        modalidad = m.modalidadHistorica;
      } else aportadoCompartido += m.monto;
    } else if (m.tipo === "APLICACION_ESTIMACION") {
      if (m.estimacionExternaId) {
        aplicadoPrivado += m.monto;
        aplicadoHistorico += m.monto;
      } else if (m.capaAplicacion === "PRIVADO") aplicadoPrivado += m.monto;
      // Operativo, y las aplicaciones anteriores a las capas (sin capa).
      else aplicadoOperativo += m.monto;
    }
  }
  const aplicadoTotal = aplicadoOperativo + aplicadoPrivado;
  const consumidoCompartido = aplicadoOperativo + Math.max(0, aplicadoPrivado - aportadoHistorico);
  const disponiblePrivado = aportadoCompartido + aportadoHistorico - aplicadoTotal;
  const disponibleOperativo = Math.max(0, Math.min(disponiblePrivado, aportadoCompartido - consumidoCompartido));
  return {
    compartido: { aportado: centavos(aportadoCompartido), consumido: centavos(consumidoCompartido) },
    historico: { modalidad, aportado: centavos(aportadoHistorico), aplicadoHistorico: centavos(aplicadoHistorico) },
    privado: {
      aportado: centavos(aportadoCompartido + aportadoHistorico),
      aplicado: centavos(aplicadoTotal),
      disponible: centavos(disponiblePrivado),
    },
    operativo: {
      aportado: centavos(aportadoCompartido),
      aplicado: centavos(Math.min(consumidoCompartido, aportadoCompartido)),
      disponible: centavos(disponibleOperativo),
    },
  };
}

// Ningún movimiento queda sin respaldo: Privado no aplicó más de lo aportado
// y General no consumió más del fondo compartido. Se usa antes de reducir o
// cancelar una aportación.
export function fondoCubierto(movimientos: MovimientoFondo[]): boolean {
  const s = situacionFondo(movimientos);
  return s.privado.disponible >= -0.005 && s.compartido.aportado - s.compartido.consumido >= -0.005;
}

export type ExternaPorCubrir = { id: string; numero: number; importeNeto: number; aplicado: number };

// Aplicación del FONDO TOTAL HISTÓRICO a las estimaciones privadas emitidas
// antes de ARQENTO: cubre cada una, en orden de folio, solo por lo que le
// falta. Repetirla no descuenta dos veces: lo ya aplicado ya no falta.
// `disponible` es el tope (fondo histórico sin aplicar, nunca más que el
// disponible de Privado).
export function aplicacionesHistoricasPendientes(
  externas: ExternaPorCubrir[],
  disponible: number
): { estimacionExternaId: string; numero: number; monto: number }[] {
  const salida: { estimacionExternaId: string; numero: number; monto: number }[] = [];
  let resto = centavos(disponible);
  for (const e of [...externas].sort((a, b) => a.numero - b.numero)) {
    if (resto <= 0) break;
    const falta = centavos(centavos(e.importeNeto) - e.aplicado);
    if (falta <= 0) continue;
    const monto = Math.min(falta, resto);
    salida.push({ estimacionExternaId: e.id, numero: e.numero, monto });
    resto = centavos(resto - monto);
  }
  return salida;
}

export function disponibleParaHistorico(s: SituacionFondo): number {
  if (s.historico.modalidad !== "FONDO_TOTAL_HISTORICO") return 0;
  return centavos(Math.max(0, Math.min(s.historico.aportado - s.historico.aplicadoHistorico, s.privado.disponible)));
}
