"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FormularioGasto } from "@/components/control-de-obra/formulario-gasto";
import { ConfirmacionGastoGuardado } from "@/components/control-de-obra/aviso-corte-gastos";
import type { CorteGastos } from "@/lib/control-de-obra/corte-gastos";

// Reporte General → «+ Gasto aquí» (diciembre 2026): abre ahí mismo el
// formulario de Proyecto → Gastos con la obra ya elegida, en la semana actual
// (el corte semanal puede pasarlo a la siguiente, igual que en Gastos).
export type DatosGastoHoja = {
  semanaId: string;
  semana: { numero: number; anio: number };
  beneficiarios: { id: string; nombre: string; tipo: string }[];
  beneficiarioVinculado: { id: string; nombre: string } | null;
  obrasPrestamistas: { id: string; nombre: string }[];
  verPrivado: boolean;
  pagadorFijo: boolean;
  corte: CorteGastos | null;
  puedeFueraDeCorte: boolean;
};

export function BotonGastoObra({
  proyectoId,
  obraNombre,
  datos,
  className,
}: {
  proyectoId: string;
  obraNombre: string;
  datos: DatosGastoHoja;
  className: string;
}) {
  const router = useRouter();
  const [abierto, setAbierto] = useState(false);
  const [confirmacion, setConfirmacion] = useState<string | null>(null);
  return (
    <>
      <button type="button" onClick={() => setAbierto(true)} className={className}>
        + Gasto aquí
      </button>
      {abierto && (
        <FormularioGasto
          proyectoId={proyectoId}
          obraNombre={obraNombre}
          semanaId={datos.semanaId}
          beneficiarios={datos.beneficiarios}
          beneficiarioVinculado={datos.beneficiarioVinculado}
          obrasPrestamistas={datos.obrasPrestamistas.filter((o) => o.id !== proyectoId)}
          gasto={null}
          verPrivado={datos.verPrivado}
          pagadorFijo={datos.pagadorFijo}
          corte={datos.corte}
          puedeFueraDeCorte={datos.puedeFueraDeCorte}
          semanaDestino={datos.semana}
          onGuardado={(aviso) => {
            setConfirmacion(aviso ?? "Gasto registrado.");
            router.refresh();
          }}
          onClose={() => setAbierto(false)}
        />
      )}
      {confirmacion && (
        <div className="fixed right-4 bottom-4 z-40 w-[min(420px,calc(100vw-2rem))] bg-[var(--surface)] shadow-lg">
          <ConfirmacionGastoGuardado mensaje={confirmacion} onCerrar={() => setConfirmacion(null)} />
        </div>
      )}
    </>
  );
}
