// Plantilla de columnas compartida entre el encabezado (tabla-proyectos-header),
// cada fila de obra (obra-card) y el renglón de totales, para que las cifras
// queden alineadas como una tabla real aunque cada fila sea un <details>
// distinto. Rediseño (diciembre 2026): Obra | Contratistas | Administración |
// Gastos | Total semana | Pendiente | Estado. La tabla vive en una caja con
// scroll horizontal en pantallas angostas.
export const GRID_PROYECTOS =
  "grid grid-cols-[minmax(220px,2fr)_minmax(110px,1fr)_minmax(110px,1fr)_minmax(110px,1fr)_minmax(120px,1.1fr)_minmax(130px,1.1fr)_150px] items-center gap-3";

export const ANCHO_MINIMO_TABLA = "min-w-[1020px]";
