import Link from "next/link";
import { requireSession } from "@/lib/server/auth/dal";
import {
  puedeAdministrarProyectos,
  puedeGestionarAdministracionInterna,
  puedeVerContratoGeneralPrivado,
} from "@/lib/server/permisos";
import { listarSupervisoresDisponibles } from "@/lib/server/control-de-obra/proyectos";
import { obtenerOpcionesAdministracionInterna } from "@/lib/server/reporte-general/administracion-interna";
import { Card } from "@/components/ui/card";
import { opcionesClientesObra } from "@/lib/server/clientes-obra";
import { ProyectoForm } from "@/components/control-de-obra/proyecto-form";
import { crearProyectoAction } from "../actions";

export default async function NuevoProyectoPage() {
  const usuario = await requireSession();

  if (!puedeAdministrarProyectos(usuario)) {
    return (
      <Card className="p-6 text-sm text-[var(--muted)]">
        No tienes permiso para crear proyectos.
      </Card>
    );
  }

  const [supervisoresDisponibles, opcionesAdministracion, clientesDisponibles] = await Promise.all([
    listarSupervisoresDisponibles(usuario),
    puedeGestionarAdministracionInterna(usuario) ? obtenerOpcionesAdministracionInterna(usuario) : Promise.resolve(null),
    opcionesClientesObra(usuario),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/control-de-obra"
          className="text-sm text-[var(--muted)] hover:text-[var(--foreground)]"
        >
          ← Control de Obra
        </Link>
        <h1 className="mt-2 text-2xl font-semibold text-[var(--foreground)]">
          Nuevo proyecto
        </h1>
        <p className="mt-1 text-sm text-[var(--muted)]">Control de Obra</p>
      </div>

      <Card className="enter p-6">
        <ProyectoForm
          action={crearProyectoAction}
          modo="crear"
          textoBoton="Crear proyecto"
          puedeVerPrivado={puedeVerContratoGeneralPrivado(usuario)}
          supervisoresDisponibles={supervisoresDisponibles}
          clientesDisponibles={clientesDisponibles}
          administracionInterna={
            opcionesAdministracion ? { ...opcionesAdministracion, vigente: null, historial: [] } : null
          }
        />
      </Card>
    </div>
  );
}
