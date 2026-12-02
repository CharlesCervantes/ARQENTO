"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CampoDinero } from "@/components/ui/campo-dinero";
import { crearConceptoAction, proponerConceptoEnPropuestaAction, type FormState } from "@/app/(proyecto)/control-de-obra/[id]/actions";
import type { EsquemaContractual } from "@/lib/generated/prisma/enums";
import { PreguntaDestino } from "./pregunta-destino";

// Campos operativos — descripción, unidad, cantidad, P.U., y P.U. materiales
// cuando aplica (Precio Alzado). El resto de lo privado (Indirectos,
// Herramienta, %) se edita después en el concepto con la Vista privada.
// Con la Vista privada (`preguntarDestino`), pregunta si es solo para
// privado; un concepto solo privado (o en una partida solo privada) captura
// además su P.U. privado (diciembre 2026).
export function FormNuevoConcepto({
  partidaId,
  proyectoId,
  esquemaContractual,
  proponer = false,
  enPropuesta = false,
  preguntarDestino = false,
  partidaSoloPrivado = false,
}: {
  // Con `enPropuesta`, es el id de una partida todavía por aprobar.
  partidaId: string;
  proyectoId: string;
  esquemaContractual: EsquemaContractual | null;
  proponer?: boolean;
  enPropuesta?: boolean;
  preguntarDestino?: boolean;
  partidaSoloPrivado?: boolean;
}) {
  const action = (enPropuesta ? proponerConceptoEnPropuestaAction : crearConceptoAction).bind(null, partidaId, proyectoId);
  const [state, formAction, pending] = useActionState<FormState, FormData>(
    action,
    undefined
  );
  const [destino, setDestino] = useState<"general" | "privado" | null>(null);
  const esSoloPrivado = partidaSoloPrivado || destino === "privado";

  const esPrecioAlzado = esquemaContractual === "PRECIO_ALZADO";

  return (
    <form action={formAction} className="space-y-4">
      {preguntarDestino && !partidaSoloPrivado && <PreguntaDestino que="concepto" destino={destino} onCambiar={setDestino} />}
      {partidaSoloPrivado && <p className="text-xs text-amber-800">La partida es solo privada: este concepto también lo será.</p>}

      <Textarea
        name="descripcion"
        required
        placeholder="Descripción — admite varias líneas para especificaciones largas"
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input name="unidad" required placeholder="Unidad (m², ml…)" />
        <Input
          name="cantidadContratada"
          required
          type="number"
          step="0.001"
          min="0"
          placeholder="Cantidad total"
        />
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-2">
        <CampoDinero name="precioUnitarioContratista" placeholder={esSoloPrivado ? "P.U. contratista" : "P.U. (presupuesto)"} />
        {esPrecioAlzado && (
          <CampoDinero name="precioUnitarioMateriales" placeholder="P.U. materiales (presupuesto)" />
        )}
        {esSoloPrivado && <CampoDinero name="precioUnitarioContratistaPrivado" placeholder="P.U. privado (al cliente, sin administración)" />}
      </div>

      <div className="flex items-center gap-3">
        <Button type="submit" disabled={pending} className="shrink-0">
          {pending ? "Guardando…" : proponer ? "Enviar a aprobación" : "Guardar concepto"}
        </Button>
        {state?.error && <p className="text-sm text-red-700">{state.error}</p>}
      </div>
    </form>
  );
}
