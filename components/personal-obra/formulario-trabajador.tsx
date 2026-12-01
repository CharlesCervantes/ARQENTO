"use client";

import { cn } from "@/lib/cn";
import { crearTrabajadorAction, editarTrabajadorAction } from "@/app/(app)/personal-obra/actions";
import { ANILLO_FOCO } from "@/components/dashboard/inicio/comun";
import { BOTON_OSCURO, BOTON_PILDORA, CAMPO, ETIQUETA, Mensaje } from "./comun";
import { useAccion } from "./usar-accion";

type Datos = { nombre: string; puesto: string | null; fechaIngreso: string | null; telefono: string | null; nss: string | null; curp: string | null };

/** Alta (con su primera obra) o edición de los datos del expediente. */
export function FormularioTrabajador({
  datosReservados,
  trabajador,
  obras,
  obraInicial,
}: {
  /** NSS y CURP: solo Administrador y Director los ven y capturan. */
  datosReservados: boolean;
  trabajador?: Datos & { id: string };
  obras?: { id: string; nombre: string }[];
  obraInicial?: string | null;
}) {
  const nuevo = !trabajador;
  const { estado, pendiente, onSubmit } = useAccion(nuevo ? crearTrabajadorAction : editarTrabajadorAction);
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      {trabajador && <input type="hidden" name="trabajadorId" value={trabajador.id} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label htmlFor="t-nombre" className={ETIQUETA}>Nombre completo</label>
          <input id="t-nombre" name="nombre" required minLength={3} maxLength={150} autoComplete="off" defaultValue={trabajador?.nombre} className={CAMPO} />
        </div>
        <div>
          <label htmlFor="t-puesto" className={ETIQUETA}>Puesto</label>
          <input id="t-puesto" name="puesto" maxLength={80} placeholder="Ej. Albañil, Ayudante, Fierrero" defaultValue={trabajador?.puesto ?? ""} className={CAMPO} />
        </div>
        <div>
          <label htmlFor="t-ingreso" className={ETIQUETA}>Fecha de ingreso a la empresa</label>
          <input id="t-ingreso" name="fechaIngreso" type="date" min="1950-01-01" defaultValue={trabajador?.fechaIngreso ?? ""} className={cn(CAMPO, "tabular-nums")} />
        </div>
        <div>
          <label htmlFor="t-telefono" className={ETIQUETA}>Teléfono</label>
          <input id="t-telefono" name="telefono" type="tel" inputMode="tel" placeholder="10 dígitos" defaultValue={trabajador?.telefono ?? ""} className={CAMPO} />
        </div>
        {datosReservados && (<>
        <div>
          <label htmlFor="t-nss" className={ETIQUETA}>NSS</label>
          <input id="t-nss" name="nss" inputMode="numeric" maxLength={14} placeholder="11 dígitos" defaultValue={trabajador?.nss ?? ""} className={cn(CAMPO, "tabular-nums")} />
        </div>
        <div>
          <label htmlFor="t-curp" className={ETIQUETA}>CURP</label>
          <input id="t-curp" name="curp" maxLength={18} autoCapitalize="characters" placeholder="18 caracteres" defaultValue={trabajador?.curp ?? ""} className={cn(CAMPO, "uppercase placeholder:normal-case")} />
        </div>
        </>)}
        {nuevo && (
          <div className="sm:col-span-2">
            <label htmlFor="t-obra" className={ETIQUETA}>Obra en la que trabajará</label>
            <select id="t-obra" name="proyectoId" required defaultValue={obraInicial ?? ""} className={CAMPO}>
              <option value="" disabled>Elige una obra</option>
              {(obras ?? []).map((o) => (
                <option key={o.id} value={o.id}>{o.nombre}</option>
              ))}
            </select>
          </div>
        )}
      </div>
      <Mensaje estado={estado} />
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pendiente} className={cn(BOTON_PILDORA, BOTON_OSCURO, ANILLO_FOCO)}>
          {pendiente ? "Guardando…" : nuevo ? "Registrar trabajador" : "Guardar datos"}
        </button>
        {nuevo && (
          <span className="text-[13px] text-[var(--i-tinta-3)]">
            {datosReservados
              ? "Después podrás cargar la INE, la CSF, el comprobante de domicilio y el contrato en su expediente."
              : "El NSS, la CURP y los documentos los completan Administración o Dirección."}
          </span>
        )}
      </div>
    </form>
  );
}
