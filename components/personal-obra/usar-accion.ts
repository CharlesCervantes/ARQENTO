"use client";

import { startTransition, useActionState, type FormEvent } from "react";
import type { EstadoPersonal } from "@/app/(app)/personal-obra/actions";
import { useAvisar } from "./avisos";

// React 19 limpia los campos no controlados de un <form action> aunque la
// acción responda con error. Aquí se envía a mano (onSubmit) para que la
// persona no pierda lo que escribió si algo falla.
//
// avisoGlobal: el mensaje de éxito va al aviso de la página (avisos.tsx),
// para acciones cuya fila desaparece al terminar (asignar, retirar, confirmar).
export function useAccion(accion: (estado: EstadoPersonal, fd: FormData) => Promise<EstadoPersonal>, opciones?: { avisoGlobal?: boolean }) {
  const avisar = useAvisar();
  const global = Boolean(opciones?.avisoGlobal);
  const [estado, ejecutar, pendiente] = useActionState(async (s: EstadoPersonal, fd: FormData) => {
    const r = await accion(s, fd);
    if (r?.ok && global) avisar?.(r.ok);
    return r;
  }, undefined);
  function enviar(fd: FormData) {
    startTransition(() => ejecutar(fd));
  }
  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    enviar(new FormData(e.currentTarget));
  }
  return { estado, pendiente, onSubmit, enviar };
}
