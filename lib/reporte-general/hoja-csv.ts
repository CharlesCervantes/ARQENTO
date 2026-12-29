import { CATEGORIA_GASTO_LABEL, type CategoriaGasto } from "@/lib/control-de-obra/categorias-gasto";
import { sumaPar, type CeldaEstimacion, type FilaHoja, type HojaObra, type Par } from "@/lib/reporte-general/hoja";

// CSV de la hoja del Reporte General (diciembre 2026). Una fila por renglón de
// cada obra, con las dos semanas y el total, igual que en pantalla. Solo los
// montos que cuentan; el estado de pago va en texto junto al monto.

type HojaCsv = {
  semanas: Par<{ numero: number; anio: number }>;
  obras: HojaObra[];
  gastosEmpresa: Par<{ total: number; categorias: { categoria: string; monto: number }[] }> | null;
  privado: boolean;
  verPrestamos: boolean;
};

const ESTADO: Record<string, string> = {
  LIQUIDADO: "pagado",
  PENDIENTE_PAGO: "pendiente",
  PAGADO_PUENTE: "pagado con puente",
};

const num = (n: number | null) => (n === null ? "" : n.toFixed(2));
const campo = (v: string) => (/[",\n;]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const linea = (cols: string[]) => cols.map(campo).join(",");

function estadoCelda<T>(fila: FilaHoja<T>, i: 0 | 1, estado: (v: T) => string | null): string {
  return [...new Set(fila.celdas[i].map(estado).filter((x): x is string => !!x))].join(" / ");
}

function estimacion(c: CeldaEstimacion | null): string {
  if (!c) return "";
  if (c.estatus === "BORRADOR") return "borrador";
  return `Est. ${c.numero ?? ""}`.trim();
}

export function hojaACsv(hoja: HojaCsv): string {
  const [a, b] = hoja.semanas;
  const filas: string[] = [linea(["Obra", "Sección", "Concepto", `S${a.numero}`, `Estado S${a.numero}`, `S${b.numero}`, `Estado S${b.numero}`, "Total"])];
  const agregar = (obra: string, seccion: string, concepto: string, v: Par<number | null>, e: Par<string> = ["", ""]) =>
    filas.push(linea([obra, seccion, concepto, num(v[0]), e[0], num(v[1]), e[1], num(sumaPar(v))]));

  for (const o of hoja.obras.filter((x) => x.conMovimiento)) {
    const n = o.proyecto.nombre;
    for (const f of o.personas) {
      agregar(n, "Personas", f.detalle ? `${f.nombre} · ${f.detalle}` : f.nombre, f.importes, [
        estadoCelda(f, 0, (x) => (x.estatusAprobacion === "APROBADO" ? (ESTADO[x.estatusPago ?? ""] ?? null) : "por validar")),
        estadoCelda(f, 1, (x) => (x.estatusAprobacion === "APROBADO" ? (ESTADO[x.estatusPago ?? ""] ?? null) : "por validar")),
      ]);
    }
    for (const f of o.gastos) {
      const est = (x: (typeof f.celdas)[0][number]) =>
        x.tipo === "pago"
          ? x.fila.estatusAprobacion === "APROBADO"
            ? (ESTADO[x.fila.estatusPago ?? ""] ?? null)
            : "por validar"
          : x.gasto.aprobado
            ? null
            : "por aprobar";
      agregar(n, "Gastos", f.detalle ? `${f.nombre} · ${f.detalle}` : f.nombre, f.importes, [estadoCelda(f, 0, est), estadoCelda(f, 1, est)]);
    }
    if (hoja.verPrestamos) {
      for (const f of o.prestamos) {
        const quien = (x: (typeof f.celdas)[0][number]) => x.contraparte;
        agregar(n, "Préstamos (no suma)", f.nombre, f.importes, [estadoCelda(f, 0, quien), estadoCelda(f, 1, quien)]);
      }
    }
    agregar(n, "Total", "Total de la semana (personas + gastos)", o.total);
    const emitido = (p: Par<CeldaEstimacion | null>): Par<number | null> => [
      p[0]?.estatus === "EMITIDA" ? p[0].importe : null,
      p[1]?.estatus === "EMITIDA" ? p[1].importe : null,
    ];
    agregar(n, "Cobro al cliente", "Estimación General (sin IVA)", emitido(o.general), [estimacion(o.general[0]), estimacion(o.general[1])]);
    const hayPrivada = hoja.privado && o.privada.some(Boolean);
    if (hayPrivada) agregar(n, "Cobro al cliente", "Estimación Privada (sin IVA)", emitido(o.privada), [estimacion(o.privada[0]), estimacion(o.privada[1])]);
    agregar(n, "Utilidad", "Utilidad General", o.utilidadGeneral);
    if (hayPrivada) agregar(n, "Utilidad", "Utilidad Privada", o.utilidadPrivada);
  }

  if (hoja.gastosEmpresa) {
    const g = hoja.gastosEmpresa;
    const cats = [...new Set([...g[0].categorias, ...g[1].categorias].map((c) => c.categoria))];
    const m = (i: 0 | 1, c: string) => g[i].categorias.find((x) => x.categoria === c)?.monto ?? 0;
    for (const c of cats) agregar("Gastos de empresa", "Gastos", CATEGORIA_GASTO_LABEL[c as CategoriaGasto] ?? c, [m(0, c), m(1, c)]);
    agregar("Gastos de empresa", "Total", "Total", [g[0].total, g[1].total]);
  }
  // BOM para que Excel respete acentos.
  return "\uFEFF" + filas.join("\r\n") + "\r\n";
}
