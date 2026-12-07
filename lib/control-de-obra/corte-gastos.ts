// Corte semanal de gastos (Configuración → Gastos, noviembre 2026). Lógica
// PURA — sin servidor ni base de datos — para que el servidor (la regla al
// registrar, lib/server/configuracion/corte-gastos.ts) y el formulario (el
// aviso antes de guardar) usen exactamente el mismo cálculo.
//
// Regla:
// - El corte es un día ISO (1 = lunes … 7 = domingo) y una hora local en la
//   zona horaria de la Empresa, y se repite cada semana del calendario de
//   ARQENTO (semanas ISO, lunes a domingo; el ciclo operativo es lunes a
//   sábado, ver lib/server/semanas.ts).
// - Se compara a nivel de minuto: hasta el minuto del corte inclusive (16:00
//   exactas, aunque sean 16:00:59) el gasto sigue el flujo vigente; desde el
//   minuto siguiente (16:01) se asigna a la semana siguiente.
// - Manda el instante de registro (hora del servidor), nunca la fecha del
//   comprobante.

export const ZONA_CORTE_PREDETERMINADA = "America/Monterrey";

export const DIAS_SEMANA: { dia: number; nombre: string }[] = [
  { dia: 1, nombre: "lunes" },
  { dia: 2, nombre: "martes" },
  { dia: 3, nombre: "miércoles" },
  { dia: 4, nombre: "jueves" },
  { dia: 5, nombre: "viernes" },
  { dia: 6, nombre: "sábado" },
  { dia: 7, nombre: "domingo" },
];

export type CorteGastos = { dia: number; minuto: number; zona: string };

// Fecha de calendario (sin hora) — se maneja como partes para no depender de
// la zona horaria del proceso (Vercel corre en UTC).
export type FechaCalendario = { anio: number; mes: number; dia: number };

export type SemanaCalendario = { numero: number; anio: number; inicio: FechaCalendario; fin: FechaCalendario };

export function zonaEfectiva(zona: string | null | undefined): string {
  if (!zona) return ZONA_CORTE_PREDETERMINADA;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zona });
    return zona;
  } catch {
    return ZONA_CORTE_PREDETERMINADA;
  }
}

export function corteDesdeEmpresa(empresa: {
  corteGastosDia: number | null;
  corteGastosMinuto: number | null;
  zonaHoraria: string | null;
}): CorteGastos | null {
  if (empresa.corteGastosDia == null || empresa.corteGastosMinuto == null) return null;
  return { dia: empresa.corteGastosDia, minuto: empresa.corteGastosMinuto, zona: zonaEfectiva(empresa.zonaHoraria) };
}

export function horaATexto(minuto: number): string {
  return `${String(Math.floor(minuto / 60)).padStart(2, "0")}:${String(minuto % 60).padStart(2, "0")}`;
}

export function textoAHora(texto: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(texto.trim());
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

export function nombreDia(dia: number): string {
  return DIAS_SEMANA.find((d) => d.dia === dia)?.nombre ?? "";
}

// "jueves a las 16:00"
export function describirCorte(corte: Pick<CorteGastos, "dia" | "minuto">): string {
  return `${nombreDia(corte.dia)} a las ${horaATexto(corte.minuto)}`;
}

// Día ISO, minuto del día y fecha de calendario de un instante en una zona.
export function partesEnZona(instante: Date, zona: string): { fecha: FechaCalendario; diaISO: number; minuto: number } {
  const partes = new Intl.DateTimeFormat("en-US", {
    timeZone: zona,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    hourCycle: "h23",
    weekday: "short",
  }).formatToParts(instante);
  const valor = (tipo: string) => partes.find((p) => p.type === tipo)?.value ?? "";
  const dias: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };
  return {
    fecha: { anio: Number(valor("year")), mes: Number(valor("month")), dia: Number(valor("day")) },
    diaISO: dias[valor("weekday")],
    minuto: Number(valor("hour")) * 60 + Number(valor("minute")),
  };
}

function sumarDias(f: FechaCalendario, dias: number): FechaCalendario {
  const d = new Date(Date.UTC(f.anio, f.mes - 1, f.dia + dias));
  return { anio: d.getUTCFullYear(), mes: d.getUTCMonth() + 1, dia: d.getUTCDate() };
}

// Mismo cálculo ISO-8601 que lib/server/semanas.ts (lunes a domingo; la
// semana que contiene el primer jueves del año es la 1). Rango lunes–sábado.
export function semanaDeFecha(f: FechaCalendario): SemanaCalendario {
  const d = new Date(Date.UTC(f.anio, f.mes - 1, f.dia));
  const diaISO = d.getUTCDay() || 7;
  const inicio = sumarDias(f, 1 - diaISO);
  const jueves = new Date(d);
  jueves.setUTCDate(d.getUTCDate() + 4 - diaISO);
  const inicioAnio = new Date(Date.UTC(jueves.getUTCFullYear(), 0, 1));
  const numero = Math.ceil(((jueves.getTime() - inicioAnio.getTime()) / 86400000 + 1) / 7);
  return { numero, anio: jueves.getUTCFullYear(), inicio, fin: sumarDias(inicio, 5) };
}

// Semana ISO a partir de su número y año (el 4 de enero siempre está en la
// semana 1). Independiente de la zona horaria del proceso.
export function semanaISO(anio: number, numero: number): SemanaCalendario {
  const cuatroEnero = new Date(Date.UTC(anio, 0, 4));
  const lunesSemana1 = sumarDias({ anio, mes: 1, dia: 4 }, 1 - (cuatroEnero.getUTCDay() || 7));
  return semanaDeFecha(sumarDias(lunesSemana1, (numero - 1) * 7));
}

export function compararFechas(a: FechaCalendario, b: FechaCalendario): number {
  return a.anio - b.anio || a.mes - b.mes || a.dia - b.dia;
}

export type AsignacionPorCorte = {
  // Semana del calendario a la que pertenece el instante de registro.
  semanaActual: SemanaCalendario;
  // Pasó el corte de la semana actual (minuto siguiente al corte en adelante).
  despuesDelCorte: boolean;
  // Primera semana que admite gastos nuevos: la actual o, después del corte,
  // la siguiente.
  semanaAsignable: SemanaCalendario;
};

export function asignacionPorCorte(instante: Date, corte: CorteGastos): AsignacionPorCorte {
  const { fecha, diaISO, minuto } = partesEnZona(instante, corte.zona);
  const semanaActual = semanaDeFecha(fecha);
  const despuesDelCorte = diaISO > corte.dia || (diaISO === corte.dia && minuto > corte.minuto);
  const semanaAsignable = despuesDelCorte ? semanaDeFecha(sumarDias(semanaActual.inicio, 7)) : semanaActual;
  return { semanaActual, despuesDelCorte, semanaAsignable };
}

// Excepción de Administrador/Director (diciembre 2026): la única semana a la
// que pueden registrar un gasto que el corte ya no admite. Después del corte,
// la semana actual (en vez de la siguiente); antes del corte (lunes, martes…),
// la semana pasada, que queda cerrada para todos al llegar el corte de esta.
export function semanaFueraDeCorte(instante: Date, corte: CorteGastos): SemanaCalendario {
  const a = asignacionPorCorte(instante, corte);
  return a.despuesDelCorte ? a.semanaActual : semanaDeFecha(sumarDias(a.semanaActual.inicio, -7));
}

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

// "Semana 49 · 30 nov – 5 dic 2026"
export function describirSemana(s: Pick<SemanaCalendario, "numero" | "inicio" | "fin">): string {
  const ini = `${s.inicio.dia} ${MESES[s.inicio.mes - 1]}`;
  const fin = `${s.fin.dia} ${MESES[s.fin.mes - 1]} ${s.fin.anio}`;
  return `Semana ${s.numero} · ${ini} – ${fin}`;
}

// Confirmación al terminar de registrar: siempre dice en qué semana quedó el
// gasto; si fue por el corte, lo explica.
export function avisoGastoRegistrado(corte: { movidoPorCorte: boolean; fueraDeCorte?: boolean; semanaAsignada: string }): string {
  if (corte.fueraDeCorte) return `Gasto registrado fuera de corte en la ${corte.semanaAsignada}.`;
  return corte.movidoPorCorte
    ? `Registrado después del corte: el gasto quedó pendiente de aprobación en la ${corte.semanaAsignada}.`
    : `Gasto registrado en la ${corte.semanaAsignada}.`;
}

// Fecha de calendario de una Semana guardada (fechaInicio/fechaFin son
// DateTime creados con la hora local del servidor; ver lib/server/semanas.ts).
export function fechaCalendarioDeLocal(fecha: Date): FechaCalendario {
  return { anio: fecha.getFullYear(), mes: fecha.getMonth() + 1, dia: fecha.getDate() };
}
