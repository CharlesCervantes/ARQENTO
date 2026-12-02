"use client";

import Link from "next/link";
import type { ComponentProps } from "react";
import { guardarVistaProyectosAction } from "@/app/(app)/control-de-obra/actions";

// Botón Tarjetas/Lista de Proyectos (diciembre 2026): además de navegar, guarda
// la vista como preferencia del usuario para la próxima vez que entre.
export function EnlaceVista({ vista, onClick, ...props }: ComponentProps<typeof Link> & { vista: "tarjetas" | "lista" }) {
  return (
    <Link
      {...props}
      onClick={(e) => {
        void guardarVistaProyectosAction(vista);
        onClick?.(e);
      }}
    />
  );
}
