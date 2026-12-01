"use client";

import { useRef } from "react";
import { cn } from "@/lib/cn";
import { asignarTrabajadorAction, confirmarBajaAction, retirarDeObraAction } from "@/app/(app)/personal-obra/actions";
import { ANILLO_FOCO } from "@/components/dashboard/inicio/comun";
import { BOTON_BORDE, BOTON_OSCURO, BOTON_PILDORA, CAMPO, ETIQUETA, Mensaje } from "./comun";
import { useAccion } from "./usar-accion";

/**
 * «Retirar de la obra». Pide confirmación en un diálogo porque, si es su
 * última obra activa, nace la baja IMSS pendiente.
 */
export function BotonRetirar({
  asignacionId,
  trabajadorId,
  proyectoId,
  nombre,
  obra,
  esUltimaObra,
  compacto = false,
}: {
  asignacionId: string;
  trabajadorId: string;
  proyectoId: string;
  nombre: string;
  obra: string;
  esUltimaObra: boolean;
  compacto?: boolean;
}) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const { estado, pendiente, onSubmit } = useAccion(
    async (s, fd) => {
      const r = await retirarDeObraAction(s, fd);
      if (r?.ok) dialogo.current?.close();
      return r;
    },
    { avisoGlobal: true }
  );
  return (
    <>
      <button
        type="button"
        onClick={() => dialogo.current?.showModal()}
        className={cn(compacto ? "inline-flex min-h-9 items-center rounded-[10px] px-3 text-[13px]" : BOTON_PILDORA, BOTON_BORDE, ANILLO_FOCO)}
      >
        Retirar de la obra
      </button>
      <dialog
        ref={dialogo}
        aria-labelledby={`retirar-${asignacionId}`}
        className="inicio m-auto w-[min(460px,calc(100vw-32px))] rounded-[22px] bg-[var(--i-tarjeta)] p-0 text-[var(--i-tinta)] shadow-[var(--i-sombra-hover)] backdrop:bg-black/40"
      >
        <form onSubmit={onSubmit} className="flex flex-col gap-4 p-6">
          <input type="hidden" name="asignacionId" value={asignacionId} />
          <input type="hidden" name="trabajadorId" value={trabajadorId} />
          <input type="hidden" name="proyectoId" value={proyectoId} />
          <h2 id={`retirar-${asignacionId}`} className="text-lg font-extrabold">Retirar a {nombre} de {obra}</h2>
          <p className="text-sm text-[var(--i-tinta-2)]">
            {esUltimaObra
              ? "Es su última obra activa: saldrá del conteo de esta obra y quedará en «Baja IMSS pendiente» hasta que administración la confirme."
              : "Saldrá del conteo de esta obra. Sigue activo en su otra obra, así que no se genera baja IMSS."}
          </p>
          <div>
            <label htmlFor={`motivo-${asignacionId}`} className={ETIQUETA}>Motivo (opcional)</label>
            <input id={`motivo-${asignacionId}`} name="motivo" maxLength={300} placeholder="Ej. Terminó su frente de trabajo" className={CAMPO} />
          </div>
          <Mensaje estado={estado?.error ? estado : undefined} />
          <div className="flex justify-end gap-2.5">
            <button type="button" onClick={() => dialogo.current?.close()} className={cn(BOTON_PILDORA, BOTON_BORDE, ANILLO_FOCO)}>Cancelar</button>
            <button type="submit" disabled={pendiente} className={cn(BOTON_PILDORA, BOTON_OSCURO, ANILLO_FOCO)}>{pendiente ? "Retirando…" : "Retirar"}</button>
          </div>
        </form>
      </dialog>
    </>
  );
}

/** Confirmar la baja IMSS: fecha efectiva (por omisión, hoy). Solo Administrador/Director lo ven. */
export function FormularioConfirmarBaja({ bajaId, trabajadorId, hoy }: { bajaId: string; trabajadorId: string; hoy: string }) {
  const { estado, pendiente, onSubmit } = useAccion(confirmarBajaAction, { avisoGlobal: true });
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-2">
      <input type="hidden" name="bajaId" value={bajaId} />
      <input type="hidden" name="trabajadorId" value={trabajadorId} />
      <div className="flex flex-wrap items-end gap-2">
        <div>
          <label htmlFor={`fecha-${bajaId}`} className="mb-1 block text-xs font-semibold text-[var(--i-tinta-3)]">Fecha efectiva</label>
          <input id={`fecha-${bajaId}`} type="date" name="fechaEfectiva" required max={hoy} defaultValue={hoy} className={cn(CAMPO, "min-h-10 w-auto")} />
        </div>
        <button type="submit" disabled={pendiente} className={cn("inline-flex min-h-10 items-center rounded-xl px-3.5 text-[13px] font-bold disabled:opacity-60", BOTON_OSCURO, ANILLO_FOCO)}>
          {pendiente ? "Confirmando…" : "Confirmar baja"}
        </button>
      </div>
      <Mensaje estado={estado?.error ? estado : undefined} />
    </form>
  );
}

/**
 * Asignar a una obra. Desde el expediente se elige la obra; desde la pestaña
 * de la obra se elige al trabajador.
 */
export function FormularioAsignar({
  trabajadorId,
  proyectoId,
  opciones,
  rotulo,
  vacio,
}: {
  trabajadorId?: string;
  proyectoId?: string;
  opciones: { id: string; nombre: string; detalle?: string }[];
  rotulo: string;
  vacio: string;
}) {
  const { estado, pendiente, onSubmit } = useAccion(asignarTrabajadorAction, { avisoGlobal: true });
  if (opciones.length === 0) return <p className="text-[13px] text-[var(--i-tinta-3)]">{vacio}</p>;
  const campo = trabajadorId ? "proyectoId" : "trabajadorId";
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-2">
      {trabajadorId && <input type="hidden" name="trabajadorId" value={trabajadorId} />}
      {proyectoId && <input type="hidden" name="proyectoId" value={proyectoId} />}
      <label htmlFor={`asignar-${campo}`} className={ETIQUETA}>{rotulo}</label>
      <div className="flex flex-wrap gap-2">
        <select id={`asignar-${campo}`} name={campo} required defaultValue="" className={cn(CAMPO, "w-auto min-w-[220px] flex-1")}>
          <option value="" disabled>Elige…</option>
          {opciones.map((o) => (
            <option key={o.id} value={o.id}>{o.detalle ? `${o.nombre} — ${o.detalle}` : o.nombre}</option>
          ))}
        </select>
        <button type="submit" disabled={pendiente} className={cn(BOTON_PILDORA, BOTON_OSCURO, ANILLO_FOCO)}>{pendiente ? "Asignando…" : "Asignar"}</button>
      </div>
      <Mensaje estado={estado?.error ? estado : undefined} />
    </form>
  );
}
