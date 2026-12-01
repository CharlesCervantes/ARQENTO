// Reglas puras de Personal de obra (diciembre 2026). Sin acceso a datos: las
// comparten el servidor (validación) y la pantalla (etiquetas, filtros).
// Ver docs/negocio/08-personal-de-obra.md.

export type EstatusTrabajador = "ACTIVO" | "BAJA_PENDIENTE" | "BAJA_CONFIRMADA" | "SIN_OBRA";

export const ETIQUETA_ESTATUS: Record<EstatusTrabajador, string> = {
  ACTIVO: "Activo",
  BAJA_PENDIENTE: "Baja IMSS pendiente",
  BAJA_CONFIRMADA: "Baja confirmada",
  SIN_OBRA: "Sin obra",
};

/**
 * Estatus que se muestra. Activo si tiene al menos una obra activa (aunque
 * tenga historia de bajas). Sin obras activas: lo decide su baja más reciente.
 */
export function estatusTrabajador(
  obrasActivas: number,
  bajas: { estatus: "PENDIENTE" | "CONFIRMADA" | "CANCELADA"; creadaEn: Date }[]
): EstatusTrabajador {
  if (obrasActivas > 0) return "ACTIVO";
  if (bajas.some((b) => b.estatus === "PENDIENTE")) return "BAJA_PENDIENTE";
  const ultima = [...bajas].filter((b) => b.estatus !== "CANCELADA").sort((a, b) => b.creadaEn.getTime() - a.creadaEn.getTime())[0];
  if (ultima?.estatus === "CONFIRMADA") return "BAJA_CONFIRMADA";
  return "SIN_OBRA";
}

// Filtro de estatus del directorio (?estatus=). Por omisión, Activos.
export const FILTROS_ESTATUS = [
  { valor: "activos", etiqueta: "Activos", estatus: ["ACTIVO"] },
  { valor: "baja-pendiente", etiqueta: "Baja IMSS pendiente", estatus: ["BAJA_PENDIENTE"] },
  { valor: "baja-confirmada", etiqueta: "Baja confirmada", estatus: ["BAJA_CONFIRMADA"] },
  { valor: "todos", etiqueta: "Todos", estatus: ["ACTIVO", "BAJA_PENDIENTE", "BAJA_CONFIRMADA", "SIN_OBRA"] },
] as const satisfies readonly { valor: string; etiqueta: string; estatus: readonly EstatusTrabajador[] }[];

export type FiltroEstatus = (typeof FILTROS_ESTATUS)[number]["valor"];

export function aFiltroEstatus(valor: string | undefined): FiltroEstatus {
  return FILTROS_ESTATUS.find((f) => f.valor === valor)?.valor ?? "activos";
}

export function cumpleFiltroEstatus(filtro: FiltroEstatus, estatus: EstatusTrabajador): boolean {
  return (FILTROS_ESTATUS.find((f) => f.valor === filtro)!.estatus as readonly EstatusTrabajador[]).includes(estatus);
}

// CURP: 18 caracteres con la estructura oficial (4 letras, fecha, sexo,
// entidad, 3 consonantes, homoclave y dígito). NSS: 11 dígitos. Solo se
// valida el formato; ARQENTO no consulta RENAPO ni al IMSS.
const PATRON_CURP = /^[A-Z][AEIOUX][A-Z]{2}\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])[HMX](AS|BC|BS|CC|CL|CM|CS|CH|DF|DG|GT|GR|HG|JC|MC|MN|MS|NT|NL|OC|PL|QT|QR|SP|SL|SR|TC|TS|TL|VZ|YN|ZS|NE)[B-DF-HJ-NP-TV-Z]{3}[A-Z\d]\d$/;

export function normalizarCurp(valor: string | null | undefined): string | null {
  const limpio = (valor ?? "").replace(/\s+/g, "").toUpperCase();
  return limpio || null;
}

export function curpValida(curp: string): boolean {
  return PATRON_CURP.test(curp);
}

export function normalizarNss(valor: string | null | undefined): string | null {
  const limpio = (valor ?? "").replace(/[\s-]+/g, "");
  return limpio || null;
}

export function nssValido(nss: string): boolean {
  return /^\d{11}$/.test(nss);
}

// Documentos del expediente. «foto» es el recorte de la INE (avatar); la INE
// completa se guarda aparte.
export const TIPOS_DOCUMENTO = ["foto", "ine-frente", "ine-reverso", "contrato"] as const;
export type TipoDocumento = (typeof TIPOS_DOCUMENTO)[number];

export const ETIQUETA_DOCUMENTO: Record<TipoDocumento, string> = {
  foto: "Foto",
  "ine-frente": "INE frente",
  "ine-reverso": "INE reverso",
  contrato: "Contrato personal",
};

export function aTipoDocumento(valor: string): TipoDocumento | null {
  return (TIPOS_DOCUMENTO as readonly string[]).includes(valor) ? (valor as TipoDocumento) : null;
}

// Una carga por solicitud, con el mismo margen que Comercialización
// (lib/comercializacion/cargas.ts): el límite efectivo de Vercel es 4.5 MB.
export const MAX_BYTES_DOCUMENTO = 4 * 1024 * 1024;

/** Iniciales para el avatar sin foto. */
export function iniciales(nombre: string): string {
  const partes = nombre.trim().split(/\s+/).filter(Boolean);
  return ((partes[0]?.[0] ?? "") + (partes.length > 1 ? partes[partes.length > 2 ? partes.length - 2 : 1][0] : "")).toUpperCase() || "?";
}

// Estado del directorio en la URL (?estatus=&obra=&q=&vista=), como Proyectos.
export type VistaDirectorio = "tarjetas" | "lista";
export type EstadoDirectorio = { estatus: FiltroEstatus; obra: string | null; q: string; vista: VistaDirectorio };

export function hrefDirectorio(e: EstadoDirectorio): string {
  const p = new URLSearchParams();
  // Con búsqueda, el estatus va siempre explícito: sin él se busca en todos.
  if (e.estatus !== "activos" || e.q) p.set("estatus", e.estatus);
  if (e.obra) p.set("obra", e.obra);
  if (e.q) p.set("q", e.q);
  if (e.vista !== "tarjetas") p.set("vista", e.vista);
  const s = p.toString();
  return s ? `/personal-obra?${s}` : "/personal-obra";
}
