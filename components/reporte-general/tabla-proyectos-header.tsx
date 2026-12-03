import { GRID_PROYECTOS } from "./grid-proyectos";
import { cn } from "@/lib/cn";

export function TablaProyectosHeader() {
  return (
    <div
      className={cn(
        GRID_PROYECTOS,
        "border-b border-[var(--border)] bg-black/[0.02] px-6 py-3 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]"
      )}
    >
      <span>Obra</span>
      <span className="text-right">Contratistas</span>
      <span className="text-right">Administración</span>
      <span className="text-right">Gastos</span>
      <span className="text-right">Total semana</span>
      <span className="text-right">Pendiente</span>
      <span className="text-right">Estado</span>
    </div>
  );
}
