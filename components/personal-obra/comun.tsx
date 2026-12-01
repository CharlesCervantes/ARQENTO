import { cn } from "@/lib/cn";
import { ETIQUETA_ESTATUS, iniciales, type EstatusTrabajador } from "@/lib/personal-obra/reglas";

// Piezas visuales compartidas de Personal de obra. Mismo lenguaje que
// Proyectos (clase `.inicio`, tokens --i-*).

export const BOTON_PILDORA =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-[18px] text-sm font-bold transition-[background-color,box-shadow] duration-150 ease-[var(--ease-out)] disabled:cursor-not-allowed disabled:opacity-60";

export const BOTON_OSCURO = "bg-[var(--i-grafito)] text-[var(--i-grafito-tinta)] hover:bg-[var(--i-grafito-2)]";
export const BOTON_CLARO = "bg-[var(--i-tarjeta)] font-semibold shadow-[var(--i-sombra)] hover:shadow-[var(--i-sombra-hover)]";
export const BOTON_BORDE = "border border-[var(--i-linea)] bg-[var(--i-tarjeta)] font-semibold text-[var(--i-tinta)] hover:bg-[var(--i-suave)]";

export const CAMPO =
  "min-h-11 w-full rounded-xl border border-[var(--i-linea)] bg-[var(--i-tarjeta)] px-3.5 text-sm text-[var(--i-tinta)] outline-none placeholder:text-[var(--i-tinta-3)] focus:border-[var(--i-tinta-3)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--marca-tinta)]";

export const ETIQUETA = "mb-1.5 block text-[13px] font-semibold text-[var(--i-tinta-2)]";

const CLASE_ESTATUS: Record<EstatusTrabajador, string> = {
  ACTIVO: "bg-[var(--i-ok-suave)] text-[var(--i-ok)]",
  BAJA_PENDIENTE: "bg-[var(--i-aviso-suave)] text-[var(--i-aviso)]",
  BAJA_CONFIRMADA: "bg-[var(--i-suave)] text-[var(--i-tinta-2)]",
  SIN_OBRA: "bg-[var(--i-suave)] text-[var(--i-tinta-2)]",
};

export function ChipEstatus({ estatus }: { estatus: EstatusTrabajador }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold whitespace-nowrap", CLASE_ESTATUS[estatus])}>
      <span aria-hidden className="h-[7px] w-[7px] rounded-full bg-current" />
      {ETIQUETA_ESTATUS[estatus]}
    </span>
  );
}

/**
 * Foto del trabajador (recorte de la INE) o sus iniciales. La imagen pasa por
 * la ruta autenticada; `version` evita que el navegador muestre una foto
 * reemplazada.
 */
export function Avatar({
  id,
  nombre,
  tieneFoto,
  version,
  tamano = 48,
  className,
}: {
  id: string;
  nombre: string;
  tieneFoto: boolean;
  version?: string;
  tamano?: number;
  className?: string;
}) {
  const estilo = { width: tamano, height: tamano };
  if (!tieneFoto) {
    return (
      <span
        aria-hidden
        style={{ ...estilo, fontSize: Math.round(tamano * 0.36) }}
        className={cn("grid shrink-0 place-items-center rounded-full bg-[var(--i-suave)] font-extrabold text-[var(--i-tinta-2)]", className)}
      >
        {iniciales(nombre)}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- archivo privado servido por una ruta autenticada
    <img
      src={`/api/personal-obra/${id}/archivo/foto${version ? `?v=${encodeURIComponent(version)}` : ""}`}
      alt=""
      width={tamano}
      height={tamano}
      loading="lazy"
      style={estilo}
      className={cn("shrink-0 rounded-full bg-[var(--i-suave)] object-cover", className)}
    />
  );
}

export function Mensaje({ estado }: { estado: { error?: string; ok?: string } | undefined }) {
  if (!estado?.error && !estado?.ok) return null;
  return (
    <p
      role={estado.error ? "alert" : "status"}
      className={cn(
        "rounded-xl px-3.5 py-2.5 text-[13px] font-semibold",
        estado.error ? "bg-[var(--i-alerta-suave)] text-[var(--i-alerta)]" : "bg-[var(--i-ok-suave)] text-[var(--i-ok)]"
      )}
    >
      {estado.error ?? estado.ok}
    </p>
  );
}
