import Link from "next/link";

function construirHref(
  fechaParametro: string,
  otrosParametros: { estado?: string; q?: string; vista?: string }
): string {
  const params = new URLSearchParams();
  params.set("fecha", fechaParametro);
  if (otrosParametros.estado && otrosParametros.estado !== "todos") {
    params.set("estado", otrosParametros.estado);
  }
  if (otrosParametros.q) params.set("q", otrosParametros.q);
  if (otrosParametros.vista && otrosParametros.vista !== "obra") params.set("vista", otrosParametros.vista);
  return `/reporte-general?${params.toString()}`;
}

const FLECHA =
  "flex h-10 w-11 items-center justify-center rounded-lg text-[var(--muted)] transition-colors duration-150 ease-out hover:bg-black/[0.04] hover:text-[var(--foreground)]";

// Selector de semana compacto (rediseño, diciembre 2026): flechas a los lados
// y la semana con su rango al centro.
export function NavegacionSemana({
  etiquetaSemana,
  rango,
  fechaAnteriorParametro,
  fechaSiguienteParametro,
  estado,
  q,
  vista,
}: {
  etiquetaSemana: string;
  rango?: string;
  fechaAnteriorParametro: string;
  fechaSiguienteParametro: string;
  estado?: string;
  q?: string;
  vista?: string;
}) {
  return (
    <nav
      aria-label="Semana"
      className="inline-flex items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1"
    >
      <Link href={construirHref(fechaAnteriorParametro, { estado, q, vista })} aria-label="Semana anterior" className={FLECHA}>
        <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M15 18l-6-6 6-6" />
        </svg>
      </Link>
      <div className="flex min-w-[150px] flex-col items-center px-2">
        <span className="text-sm font-semibold text-[var(--foreground)]">{etiquetaSemana}</span>
        {rango && <span className="text-xs text-[var(--muted)]">{rango}</span>}
      </div>
      <Link href={construirHref(fechaSiguienteParametro, { estado, q, vista })} aria-label="Semana siguiente" className={FLECHA}>
        <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M9 18l6-6-6-6" />
        </svg>
      </Link>
    </nav>
  );
}
