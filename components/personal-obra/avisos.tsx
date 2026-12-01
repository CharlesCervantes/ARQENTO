"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

// Aviso de resultado a nivel de página. Asignar, retirar y confirmar la baja
// hacen desaparecer la fila (y el formulario) que las originó: el mensaje de
// éxito se muestra aquí para que la persona siempre vea qué pasó.

const Contexto = createContext<((texto: string) => void) | null>(null);

export function useAvisar() {
  return useContext(Contexto);
}

export function AvisosPersonal({ children }: { children: ReactNode }) {
  const [aviso, setAviso] = useState<{ texto: string; n: number } | null>(null);
  useEffect(() => {
    if (!aviso) return;
    const t = setTimeout(() => setAviso(null), 7000);
    return () => clearTimeout(t);
  }, [aviso]);
  return (
    <Contexto.Provider value={(texto) => setAviso((a) => ({ texto, n: (a?.n ?? 0) + 1 }))}>
      {children}
      {/* «inicio» en el contenedor (aporta las variables); en el mismo <p> su
          color le ganaría a la utilidad de Tailwind. */}
      <div aria-live="polite" role="status" className="inicio pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center px-4">
        {aviso && (
          <p key={aviso.n} className="pointer-events-auto max-w-[560px] rounded-2xl bg-[var(--i-grafito)] px-5 py-3 text-sm font-semibold text-[var(--i-grafito-tinta)] shadow-[var(--i-sombra-hover)]">
            {aviso.texto}
          </p>
        )}
      </div>
    </Contexto.Provider>
  );
}
