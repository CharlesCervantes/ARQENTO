import type { ReactNode } from "react";
import { AvisosPersonal } from "@/components/personal-obra/avisos";

// Personal de obra: aviso de resultado compartido por directorio, alta y
// expediente (ver components/personal-obra/avisos.tsx).
export default function PersonalObraLayout({ children }: { children: ReactNode }) {
  return <AvisosPersonal>{children}</AvisosPersonal>;
}
