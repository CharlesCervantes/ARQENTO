import Link from "next/link";
import { AlertTriangle, LayoutGrid, List, Plus, Search, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { formatearFecha } from "@/lib/fecha";
import { ANILLO_FOCO, PANEL } from "@/components/dashboard/inicio/comun";
import { fuenteInicio } from "@/components/dashboard/inicio/fuente";
import { FILTROS_ESTATUS, hrefDirectorio, type EstadoDirectorio, type FiltroEstatus } from "@/lib/personal-obra/reglas";
import type { BajaPendiente, TrabajadorListado } from "@/lib/server/personal-obra";
import { Avatar, BOTON_CLARO, BOTON_OSCURO, BOTON_PILDORA, CAMPO, ChipEstatus } from "./comun";
import { FormularioConfirmarBaja } from "./acciones-plantilla";

// Directorio de Personal de obra: mismo patrón que Proyectos (filtros y
// vista en la URL, tarjetas o lista). Página de servidor; los datos llegan ya
// recortados por Empresa, obra y rol.

export function DirectorioView({
  estado,
  trabajadores,
  conteo,
  obras,
  bajas,
  puedeConfirmar,
  buscaReservados,
  hoy,
}: {
  estado: EstadoDirectorio;
  trabajadores: TrabajadorListado[];
  conteo: Record<FiltroEstatus, number>;
  obras: { id: string; nombre: string }[];
  bajas: BajaPendiente[];
  puedeConfirmar: boolean;
  /** Solo Administrador y Director buscan por NSS o CURP. */
  buscaReservados: boolean;
  hoy: string;
}) {
  const obraElegida = obras.find((o) => o.id === estado.obra) ?? null;
  const vacio = estado.q
    ? `Nadie coincide con «${estado.q}».`
    : estado.estatus === "activos"
      ? "No hay trabajadores activos con este filtro."
      : "No hay trabajadores con este filtro.";
  return (
    <div className={cn("inicio font-medium", fuenteInicio.variable)}>
      <div className="flex flex-col gap-5">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-[30px] leading-9 font-extrabold tracking-[-0.02em] max-sm:text-[26px] max-sm:leading-8">Personal de obra</h1>
            <p className="mt-1.5 text-sm text-[var(--i-tinta-2)]">
              {conteo.activos} activo{conteo.activos === 1 ? "" : "s"}
              {obraElegida ? ` en ${obraElegida.nombre}` : ""} · {bajas.length} baja{bajas.length === 1 ? "" : "s"} IMSS pendiente{bajas.length === 1 ? "" : "s"}
            </p>
          </div>
          <Link href={`/personal-obra/nuevo${estado.obra ? `?obra=${estado.obra}` : ""}`} className={cn(BOTON_PILDORA, BOTON_OSCURO, ANILLO_FOCO)}>
            <Plus size={16} strokeWidth={2.4} aria-hidden />
            Nuevo trabajador
          </Link>
        </header>

        {/* Siempre visible: es el acceso a las Bajas IMSS pendientes, aunque hoy no haya. */}
        <PanelBajas bajas={bajas} puedeConfirmar={puedeConfirmar} hoy={hoy} />

        <div className="flex flex-wrap items-center gap-3">
          <nav aria-label="Filtrar por estatus" className="max-w-full overflow-x-auto rounded-full bg-[var(--i-tarjeta)] p-1 shadow-[var(--i-sombra)]">
            <ul className="flex gap-0.5">
              {FILTROS_ESTATUS.map((f) => {
                const activo = f.valor === estado.estatus;
                return (
                  <li key={f.valor}>
                    <Link
                      href={hrefDirectorio({ ...estado, estatus: f.valor })}
                      aria-current={activo ? "page" : undefined}
                      className={cn(
                        "inline-flex min-h-10 items-center gap-2 rounded-full px-3.5 text-[13px] font-semibold whitespace-nowrap transition-colors duration-150 ease-[var(--ease-out)]",
                        activo ? "bg-[var(--i-grafito)] text-[var(--i-grafito-tinta)]" : "text-[var(--i-tinta-2)] hover:bg-[var(--i-suave)]",
                        ANILLO_FOCO
                      )}
                    >
                      {f.etiqueta}
                      <span className={cn("rounded-full px-[7px] py-0.5 text-[11px] font-bold tabular-nums", activo ? "bg-[var(--i-grafito-2)] text-[var(--i-grafito-tinta)]" : "bg-[var(--i-suave)] text-[var(--i-tinta-2)]")}>
                        {conteo[f.valor]}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>

          <nav aria-label="Vista" className="ml-auto inline-flex gap-0.5 rounded-full bg-[var(--i-tarjeta)] p-1 shadow-[var(--i-sombra)]">
            {(
              [
                { clave: "tarjetas", texto: "Tarjetas", Icono: LayoutGrid },
                { clave: "lista", texto: "Lista", Icono: List },
              ] as const
            ).map(({ clave, texto, Icono }) => (
              <Link
                key={clave}
                href={hrefDirectorio({ ...estado, vista: clave })}
                aria-current={estado.vista === clave ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-10 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold transition-colors duration-150 ease-[var(--ease-out)]",
                  estado.vista === clave ? "bg-[var(--i-suave)] text-[var(--i-tinta)]" : "text-[var(--i-tinta-2)] hover:bg-[var(--i-suave)]",
                  ANILLO_FOCO
                )}
              >
                <Icono size={16} aria-hidden />
                {texto}
              </Link>
            ))}
          </nav>
        </div>

        <form action="/personal-obra" method="get" role="search" className="flex flex-wrap items-center gap-2.5 sm:flex-nowrap">
          {estado.estatus !== "activos" && <input type="hidden" name="estatus" value={estado.estatus} />}
          {estado.vista !== "tarjetas" && <input type="hidden" name="vista" value={estado.vista} />}
          <div className="flex min-h-12 min-w-0 flex-1 basis-full items-center sm:basis-auto gap-2.5 rounded-full bg-[var(--i-tarjeta)] pr-2 pl-4 text-[var(--i-tinta-3)] shadow-[var(--i-sombra)] focus-within:outline-2 focus-within:outline-[var(--marca-tinta)]">
            <Search size={16} aria-hidden className="shrink-0" />
            <label htmlFor="buscar-trabajador" className="sr-only">Buscar trabajador</label>
            <input
              id="buscar-trabajador"
              type="search"
              name="q"
              defaultValue={estado.q}
              placeholder={buscaReservados ? "Buscar por nombre, NSS o CURP" : "Buscar por nombre"}
              className="min-w-0 flex-1 bg-transparent text-sm text-[var(--i-tinta)] outline-none placeholder:text-[var(--i-tinta-3)]"
            />
            {estado.q && (
              <Link href={hrefDirectorio({ ...estado, q: "" })} aria-label="Quitar búsqueda" className={cn("grid h-8 w-8 place-items-center rounded-full hover:bg-[var(--i-suave)]", ANILLO_FOCO)}>
                <X size={16} aria-hidden />
              </Link>
            )}
          </div>
          <label htmlFor="filtro-obra" className="sr-only">Obra</label>
          <select id="filtro-obra" name="obra" defaultValue={estado.obra ?? ""} className={cn(CAMPO, "min-h-12 w-auto max-w-[260px] rounded-full border-0 shadow-[var(--i-sombra)]")}>
            <option value="">Todas las obras</option>
            {obras.map((o) => (
              <option key={o.id} value={o.id}>{o.nombre}</option>
            ))}
          </select>
          <button type="submit" className={cn(BOTON_PILDORA, BOTON_CLARO, "min-h-12", ANILLO_FOCO)}>Aplicar</button>
        </form>

        {trabajadores.length === 0 ? (
          <p className={cn(PANEL, "p-7 text-center text-sm text-[var(--i-tinta-2)]")}>{vacio}</p>
        ) : estado.vista === "tarjetas" ? (
          <ul className="enter grid grid-cols-1 gap-[18px] max-sm:gap-3.5 min-[700px]:grid-cols-2 min-[1100px]:grid-cols-3 min-[1500px]:grid-cols-4 min-[2000px]:grid-cols-5">
            {trabajadores.map((t) => (
              <li key={t.id} className="flex">
                <Tarjeta t={t} />
              </li>
            ))}
          </ul>
        ) : (
          <Tabla trabajadores={trabajadores} />
        )}
      </div>
    </div>
  );
}

function ObrasDe({ t }: { t: TrabajadorListado }) {
  if (t.obras.length > 0) return <>{t.obras.map((o) => o.nombre).join(" · ")}</>;
  return <span className="text-[var(--i-tinta-3)]">{t.ultimaObra ? `Última obra: ${t.ultimaObra}` : "Sin obra"}</span>;
}

function Tarjeta({ t }: { t: TrabajadorListado }) {
  return (
    <Link
      href={`/personal-obra/${t.id}`}
      className={cn(PANEL, "flex w-full items-start gap-4 p-5 transition-shadow duration-200 ease-[var(--ease-out)] hover:shadow-[var(--i-sombra-hover)]", ANILLO_FOCO)}
    >
      <Avatar id={t.id} nombre={t.nombre} tieneFoto={t.tieneFoto} version={t.version} tamano={64} />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <h2 className="text-[16px] leading-[21px] font-extrabold tracking-[-0.01em] break-words">{t.nombre}</h2>
        <p className="text-[13px] text-[var(--i-tinta-2)]">{t.puesto ?? "Sin puesto"}</p>
        <p className="truncate text-[13px] text-[var(--i-tinta-2)]"><ObrasDe t={t} /></p>
        <div className="mt-1"><ChipEstatus estatus={t.estatus} /></div>
      </div>
    </Link>
  );
}

function Tabla({ trabajadores }: { trabajadores: TrabajadorListado[] }) {
  return (
    <div className={cn(PANEL, "enter overflow-x-auto")}>
      <table className="w-full min-w-[720px] border-collapse text-sm">
        <thead>
          <tr className="text-left text-xs text-[var(--i-tinta-3)]">
            <th scope="col" className="px-5 py-4 font-semibold">Trabajador</th>
            <th scope="col" className="px-3 py-4 font-semibold">Puesto</th>
            <th scope="col" className="px-3 py-4 font-semibold">Obra</th>
            <th scope="col" className="px-3 py-4 font-semibold">Estatus</th>
            <th scope="col" className="px-5 py-4"><span className="sr-only">Abrir</span></th>
          </tr>
        </thead>
        <tbody>
          {trabajadores.map((t) => (
            <tr key={t.id} className="border-t border-[var(--i-linea)] align-middle hover:bg-[var(--i-suave)]/50">
              <td className="px-5 py-3">
                <div className="flex items-center gap-3">
                  <Avatar id={t.id} nombre={t.nombre} tieneFoto={t.tieneFoto} version={t.version} tamano={36} />
                  <span className="font-bold">{t.nombre}</span>
                </div>
              </td>
              <td className="px-3 py-3 text-[var(--i-tinta-2)]">{t.puesto ?? "—"}</td>
              <td className="max-w-[280px] truncate px-3 py-3 text-[var(--i-tinta-2)]"><ObrasDe t={t} /></td>
              <td className="px-3 py-3"><ChipEstatus estatus={t.estatus} /></td>
              <td className="px-5 py-3 text-right">
                <Link href={`/personal-obra/${t.id}`} className={cn("inline-flex min-h-9 items-center rounded-[10px] px-3.5 text-[13px] font-bold", BOTON_OSCURO, ANILLO_FOCO)}>
                  Expediente
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PanelBajas({ bajas, puedeConfirmar, hoy }: { bajas: BajaPendiente[]; puedeConfirmar: boolean; hoy: string }) {
  if (bajas.length === 0) {
    return (
      <section aria-labelledby="bajas-pendientes" className={cn(PANEL, "flex flex-wrap items-center justify-between gap-2 px-5 py-4")}>
        <h2 id="bajas-pendientes" className="flex items-center gap-2 text-[15px] font-extrabold">
          Bajas IMSS pendientes
          <span className="rounded-full bg-[var(--i-suave)] px-2 py-0.5 text-xs font-bold text-[var(--i-tinta-2)] tabular-nums">0</span>
        </h2>
        <Link href={hrefDirectorio({ estatus: "baja-confirmada", obra: null, q: "", vista: "lista" })} className={cn("rounded-lg text-[13px] font-semibold text-[var(--i-tinta-2)] underline-offset-2 hover:underline", ANILLO_FOCO)}>
          Sin pendientes · ver bajas confirmadas
        </Link>
      </section>
    );
  }
  return (
    <section aria-labelledby="bajas-pendientes" className={cn(PANEL, "flex flex-col gap-3 p-5")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="bajas-pendientes" className="flex items-center gap-2 text-[17px] font-extrabold">
          <AlertTriangle size={18} aria-hidden className="text-[var(--i-aviso)]" />
          Bajas IMSS pendientes
          <span className="rounded-full bg-[var(--i-aviso-suave)] px-2 py-0.5 text-xs font-bold text-[var(--i-aviso)] tabular-nums">{bajas.length}</span>
        </h2>
        <p className="text-[13px] text-[var(--i-tinta-3)]">
          {puedeConfirmar ? "Confirma cada baja cuando ya se haya hecho ante el IMSS. Solo se registra en ARQENTO." : "Administración las confirma cuando se hayan hecho ante el IMSS."}
        </p>
      </div>
      <ul className="flex flex-col divide-y divide-[var(--i-linea)]">
        {bajas.map((b) => (
          <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <Link href={`/personal-obra/${b.trabajadorId}`} className={cn("flex min-w-0 items-center gap-3 rounded-xl", ANILLO_FOCO)}>
              <Avatar id={b.trabajadorId} nombre={b.nombre} tieneFoto={b.tieneFoto} version={b.version} tamano={40} />
              <span className="min-w-0">
                <span className="block font-bold">{b.nombre}</span>
                <span className="block text-[13px] text-[var(--i-tinta-3)]">
                  {b.puesto ?? "Sin puesto"} · Retirado de {b.obra ?? "su obra"} el {formatearFecha(b.creadaEn)} por {b.creadaPor}
                </span>
              </span>
            </Link>
            {puedeConfirmar && <FormularioConfirmarBaja bajaId={b.id} trabajadorId={b.trabajadorId} hoy={hoy} />}
          </li>
        ))}
      </ul>
    </section>
  );
}
