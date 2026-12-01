"use client";

import { startTransition, useActionState, type FormEvent } from "react";
import type { EstadoPersonal } from "@/app/(app)/personal-obra/actions";

// React 19 limpia los campos no controlados de un <form action> aunque la
// acción responda con error. Aquí se envía a mano (onSubmit) para que la
// persona no pierda lo que escribió si algo falla.
export function useAccion(accion: (estado: EstadoPersonal, fd: FormData) => Promise<EstadoPersonal>) {
  const [estado, ejecutar, pendiente] = useActionState(accion, undefined);
  function enviar(fd: FormData) {
    startTransition(() => ejecutar(fd));
  }
  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    enviar(new FormData(e.currentTarget));
  }
  return { estado, pendiente, onSubmit, enviar };
}
