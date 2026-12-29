"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { actualizarVistaPrivadaAction } from "@/app/(app)/perfil/actions";
import { ModalPrestamo } from "@/components/prestamos/panel-prestamos";
import type { OpcionParte } from "@/lib/server/prestamos";

// Acciones de cliente del Reporte General (diciembre 2026).

export const BOTON_HOJA =
  "inline-flex min-h-10 items-center gap-1.5 rounded-[10px] border border-[#d9d2c4] bg-white px-3.5 text-[13px] font-semibold text-[#152420] hover:bg-[#f6f3ed] disabled:opacity-60";
export const BOTON_HOJA_OSCURO =
  "inline-flex min-h-10 items-center gap-1.5 rounded-[10px] border border-[#152420] bg-[#152420] px-3.5 text-[13px] font-semibold text-white hover:bg-[#1d322c]";

/** El mismo interruptor de Vista privada de Mi perfil, a la mano en el reporte. */
export function BotonVistaPrivada({ activa }: { activa: boolean }) {
  const router = useRouter();
  const [pendiente, startTransition] = useTransition();
  return (
    <button
      type="button"
      aria-pressed={activa}
      disabled={pendiente}
      onClick={() =>
        startTransition(async () => {
          await actualizarVistaPrivadaAction(!activa);
          router.refresh();
        })
      }
      className={activa ? BOTON_HOJA_OSCURO : BOTON_HOJA}
    >
      Vista privada: {activa ? "activada" : "desactivada"}
    </button>
  );
}

export function BotonRegistrarPrestamo({ opciones, hoy }: { opciones: OpcionParte[]; hoy: string }) {
  const [abierto, setAbierto] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setAbierto(true)} className={BOTON_HOJA}>
        Registrar préstamo
      </button>
      {abierto && <ModalPrestamo opciones={opciones} hoy={hoy} onClose={() => setAbierto(false)} />}
    </>
  );
}

/** Abre o cierra todas las obras de la hoja. */
export function BotonAbrirTodas() {
  const [abiertas, setAbiertas] = useState(false);
  return (
    <button
      type="button"
      className={BOTON_HOJA}
      onClick={() => {
        document.querySelectorAll<HTMLDetailsElement>("details[data-obra]").forEach((d) => (d.open = !abiertas));
        setAbiertas(!abiertas);
      }}
    >
      {abiertas ? "Cerrar todas" : "Abrir todas"}
    </button>
  );
}
