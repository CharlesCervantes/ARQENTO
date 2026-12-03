import Link from "next/link";
import { cn } from "@/lib/cn";
import { BuscadorProyectos } from "./buscador-proyectos";

const ESTADOS: { valor: string; label: string }[] = [
  { valor: "todos", label: "Todos" },
  { valor: "pendientes", label: "Pendientes" },
  { valor: "puente", label: "Puente" },
  { valor: "liquidados", label: "Liquidados" },
];

const VISTAS: { valor: string; label: string }[] = [
  { valor: "obra", label: "Por obra" },
  { valor: "persona", label: "Por persona" },
];

function construirHref(p: { estado: string; vista: string; fecha?: string; q?: string }): string {
  const params = new URLSearchParams();
  if (p.fecha) params.set("fecha", p.fecha);
  if (p.estado !== "todos") params.set("estado", p.estado);
  if (p.vista !== "obra") params.set("vista", p.vista);
  if (p.q) params.set("q", p.q);
  const query = params.toString();
  return query ? `/reporte-general?${query}` : "/reporte-general";
}

function Segmentado({
  etiqueta,
  opciones,
  activo,
  href,
}: {
  etiqueta: string;
  opciones: { valor: string; label: string }[];
  activo: string;
  href: (valor: string) => string;
}) {
  return (
    <div role="group" aria-label={etiqueta} className="flex gap-1 rounded-[10px] bg-black/[0.05] p-1">
      {opciones.map((o) => {
        const esActivo = o.valor === activo;
        return (
          <Link
            key={o.valor}
            href={href(o.valor)}
            aria-current={esActivo ? "true" : undefined}
            className={cn(
              "flex min-h-9 items-center rounded-lg px-3.5 text-sm transition-colors duration-150 ease-out",
              esActivo
                ? "bg-[var(--surface)] font-semibold text-[var(--foreground)] shadow-[0_1px_2px_rgba(15,23,42,0.08)]"
                : "font-medium text-[var(--muted)] hover:text-[var(--foreground)]"
            )}
          >
            {o.label}
          </Link>
        );
      })}
    </div>
  );
}

// Filtros por estado, vista (por obra / por persona) y buscador en una sola
// fila (rediseño, diciembre 2026).
export function FiltrosProyectos({
  estadoActivo,
  vistaActiva = "obra",
  fecha,
  q,
}: {
  estadoActivo: string;
  vistaActiva?: string;
  fecha?: string;
  q?: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Segmentado
        etiqueta="Estado"
        opciones={ESTADOS}
        activo={estadoActivo}
        href={(estado) => construirHref({ estado, vista: vistaActiva, fecha, q })}
      />
      <Segmentado
        etiqueta="Agrupar"
        opciones={VISTAS}
        activo={vistaActiva}
        href={(vista) => construirHref({ estado: estadoActivo, vista, fecha, q })}
      />
      <div className="min-w-[240px] flex-1">
        <BuscadorProyectos valorInicial={q ?? ""} />
      </div>
    </div>
  );
}
