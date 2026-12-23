"use client";

import { useEffect, useRef, useTransition } from "react";
import { useRouter } from "next/navigation";

// Actualización automática de una pantalla (diciembre 2026): piloto en Avance
// de obra y en Gastos de la obra.
//
// - Cada `intervaloMs` (10 s en Avance, 5 s en Gastos), y solo con la
//   pestaña visible, pregunta a una ruta GET
//   de versión si cambió algo (una consulta ligera, sin importes). Al volver
//   a la pestaña pregunta de inmediato.
// - Solo si la versión cambió, recarga la ruta (router.refresh): los totales
//   y columnas se recalculan en el servidor y React conserva el estado del
//   cliente, así que lo que el usuario está capturando no se pierde (en
//   Avance, los conceptos que no edita toman lo guardado; en Gastos, un
//   formulario abierto conserva sus campos y su comprobante).
// - Nunca hay dos consultas en curso; un guardado propio ya trae la versión
//   nueva con la página y no provoca una recarga extra.
const INTERVALO_MS = 10_000;
// Gastos de la obra consulta más seguido (decisión de Charles, diciembre 2026).
const INTERVALO_GASTOS_MS = 5_000;

export function AutoActualizar({
  urlVersion,
  intervaloMs = INTERVALO_MS,
  version,
}: {
  // Ruta GET que regresa { version }.
  urlVersion: string;
  // Cada cuánto preguntar con la pestaña visible.
  intervaloMs?: number;
  // Versión con la que se dibujó la página (cambia tras cada recarga).
  version: string;
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const conocida = useRef(version);

  useEffect(() => {
    conocida.current = version;
  }, [version]);

  useEffect(() => {
    let temporizador: ReturnType<typeof setTimeout> | undefined;
    let enCurso: AbortController | null = null;
    let activo = true;

    async function consultar() {
      if (!activo || enCurso || document.visibilityState !== "visible") return;
      enCurso = new AbortController();
      try {
        const r = await fetch(urlVersion, { cache: "no-store", signal: enCurso.signal });
        if (r.ok) {
          const { version: actual } = (await r.json()) as { version: string };
          if (activo && actual !== conocida.current) {
            conocida.current = actual;
            startTransition(() => router.refresh());
          }
        }
      } catch {
        // Sin red o cancelada: se reintenta en el siguiente ciclo.
      } finally {
        enCurso = null;
      }
    }

    function programar() {
      clearTimeout(temporizador);
      temporizador = setTimeout(async () => {
        await consultar();
        if (activo) programar();
      }, intervaloMs);
    }

    function alCambiarVisibilidad() {
      if (document.visibilityState === "visible") {
        void consultar();
        programar();
      } else {
        clearTimeout(temporizador);
      }
    }

    programar();
    document.addEventListener("visibilitychange", alCambiarVisibilidad);
    return () => {
      activo = false;
      clearTimeout(temporizador);
      enCurso?.abort();
      document.removeEventListener("visibilitychange", alCambiarVisibilidad);
    };
  }, [urlVersion, intervaloMs, router]);

  return null;
}

// Avance de obra: versión de la obra y semana.
export function AutoActualizarAvance({ proyectoId, semanaId, version }: { proyectoId: string; semanaId: string; version: string }) {
  return (
    <AutoActualizar
      urlVersion={`/api/control-de-obra/proyectos/${proyectoId}/avance/version?semanaId=${encodeURIComponent(semanaId)}`}
      version={version}
    />
  );
}

// Gastos de la obra: versión del listado de la semana.
export function AutoActualizarGastos({ proyectoId, semanaId, version }: { proyectoId: string; semanaId: string; version: string }) {
  return (
    <AutoActualizar
      urlVersion={`/api/control-de-obra/proyectos/${proyectoId}/gastos/version?semanaId=${encodeURIComponent(semanaId)}`}
      version={version}
      intervaloMs={INTERVALO_GASTOS_MS}
    />
  );
}
