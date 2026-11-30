import type { ReactNode } from "react";

// Sección de la página Configuración (noviembre 2026). Cada opción nueva se
// agrega como una tarjeta dentro de su sección (Gastos, …), sin tocar el
// resto de la página.
export function SeccionConfiguracion({ titulo, descripcion, children }: { titulo: string; descripcion?: string; children: ReactNode }) {
  return (
    <section aria-labelledby={`seccion-${titulo}`} className="space-y-3">
      <div>
        <h2 id={`seccion-${titulo}`} className="text-base font-semibold text-[var(--foreground)]">
          {titulo}
        </h2>
        {descripcion && <p className="mt-0.5 text-sm text-[var(--muted)]">{descripcion}</p>}
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  );
}
