"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CampoDinero } from "@/components/ui/campo-dinero";
import { crearConceptoAction, proponerConceptoEnPropuestaAction, type FormState } from "@/app/(proyecto)/control-de-obra/[id]/actions";
import type { EsquemaContractual } from "@/lib/generated/prisma/enums";
import type { OpcionContrato } from "@/lib/server/control-de-obra/conceptos-nuevos";

// Campos operativos — descripción, unidad, cantidad, P.U., y P.U. materiales
// cuando aplica (Precio Alzado). El resto de lo privado (Indirectos,
// Herramienta, %) se edita después en el concepto con la Vista privada.
// En Avance de obra Priv. (`soloPrivado`) todo concepto nuevo es solo
// privado, sin preguntar, y captura además su P.U. privado (diciembre 2026).
export function FormNuevoConcepto({
  partidaId,
  proyectoId,
  esquemaContractual,
  proponer = false,
  enPropuesta = false,
  soloPrivado = false,
  contratos = [],
}: {
  // Con `enPropuesta`, es el id de una partida todavía por aprobar.
  partidaId: string;
  proyectoId: string;
  esquemaContractual: EsquemaContractual | null;
  proponer?: boolean;
  enPropuesta?: boolean;
  soloPrivado?: boolean;
  // Supervisor (diciembre 2026): contratista opcional, de los que tienen
  // contrato en la obra. Se asigna al aprobarse el concepto.
  contratos?: OpcionContrato[];
}) {
  const action = (enPropuesta ? proponerConceptoEnPropuestaAction : crearConceptoAction).bind(null, partidaId, proyectoId);
  const [state, formAction, pending] = useActionState<FormState, FormData>(
    action,
    undefined
  );
  const esSoloPrivado = soloPrivado;

  const esPrecioAlzado = esquemaContractual === "PRECIO_ALZADO";

  return (
    <form action={formAction} className="space-y-4">
      {soloPrivado && (
        <>
          <input type="hidden" name="preguntaDestino" value="1" />
          <input type="hidden" name="destino" value="privado" />
          <p className="text-xs text-amber-800">Será solo privado: no aparece en Avance de obra ni en Cliente General.</p>
        </>
      )}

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
        <CampoDinero name="precioUnitarioContratista" placeholder={esSoloPrivado ? "P.U. contratista (opcional)" : "P.U. (presupuesto)"} />
        {esPrecioAlzado && (
          <CampoDinero name="precioUnitarioMateriales" placeholder="P.U. materiales (presupuesto)" />
        )}
        {esSoloPrivado && <CampoDinero name="precioUnitarioContratistaPrivado" placeholder="P.U. privado (al cliente, sin administración)" />}
      </div>
      {proponer && contratos.length > 0 && (
        <div>
          <label className="mb-1 block text-sm font-medium text-[var(--foreground)]">
            Contratista <span className="font-normal text-[var(--muted)]">(opcional)</span>
          </label>
          <select
            name="contratoContratistaId"
            defaultValue=""
            className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-sm text-[var(--foreground)] focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand)]/15 focus:outline-none"
          >
            <option value="">Sin contratista por ahora</option>
            {contratos.map((c) => (
              <option key={c.id} value={c.id}>
                {c.etiqueta}
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs text-[var(--muted)]">Necesita P.U. Queda asignado cuando el Administrador o Director apruebe el concepto.</p>
        </div>
      )}

      {esSoloPrivado && (
        <p className="text-xs text-[var(--muted)]">
          Deja el P.U. contratista vacío o en 0 si el concepto es solo para cobrar: queda «Sin contratista» y no
          impide cerrar la semana ni emitir.
        </p>
      )}

      <div className="flex items-center gap-3">
        <Button type="submit" disabled={pending} className="shrink-0">
          {pending ? "Guardando…" : proponer ? "Enviar a aprobación" : "Guardar concepto"}
        </Button>
        {state?.error && <p className="text-sm text-red-700">{state.error}</p>}
      </div>
    </form>
  );
}
