import Link from "next/link";
import { notFound } from "next/navigation";
import { requireSession } from "@/lib/server/auth/dal";
import {
  puedeAdministrarProyectos,
  puedeGestionarAdministracionInterna,
  puedeVerContratoGeneralPrivado,
} from "@/lib/server/permisos";
import { obtenerAdministracionInterna } from "@/lib/server/reporte-general/administracion-interna";
import {
  obtenerProyecto,
  proyectoTieneInformacionContractual,
  listarSupervisoresDisponibles,
  ProyectoNoEncontradoError,
} from "@/lib/server/control-de-obra/proyectos";
import { Card } from "@/components/ui/card";
import { opcionesClientesObra } from "@/lib/server/clientes-obra";
import { ProyectoForm } from "@/components/control-de-obra/proyecto-form";
import { editarProyectoAction } from "@/app/(app)/control-de-obra/actions";

function aFechaInput(fecha: Date | null): string | null {
  return fecha ? fecha.toISOString().slice(0, 10) : null;
}

export default async function EditarProyectoPage({
  params,
}: PageProps<"/control-de-obra/[id]/editar">) {
  const usuario = await requireSession();
  const { id } = await params;

  if (!puedeAdministrarProyectos(usuario)) {
    return (
      <Card className="p-6 text-sm text-[var(--muted)]">
        No tienes permiso para editar proyectos.
      </Card>
    );
  }

  let proyecto;
  try {
    proyecto = await obtenerProyecto(usuario, id);
  } catch (error) {
    if (error instanceof ProyectoNoEncontradoError) notFound();
    throw error;
  }

  // El esquema ya definido con información contractual queda bloqueado; sin
  // esquema todavía pero con información contractual, se puede asignar pero
  // exige confirmación explícita (sección 3-4 del rediseño, agosto 2026).
  const tieneInfo = await proyectoTieneInformacionContractual(id);
  const esquemaBloqueado = proyecto.esquemaContractual !== null && tieneInfo;
  const requiereConfirmacionEsquema = proyecto.esquemaContractual === null && tieneInfo;

  // % Utilidad/Administración por default es información privada — nunca se
  // manda al cliente ni se renderiza en el form si el usuario no tiene el
  // permiso, aunque el esquema ya esté bloqueado (corrección de sesión,
  // agosto 2026).
  const puedeVerPrivado = puedeVerContratoGeneralPrivado(usuario);

  const [supervisoresDisponibles, administracionInterna, clientesDisponibles] = await Promise.all([
    listarSupervisoresDisponibles(usuario),
    puedeGestionarAdministracionInterna(usuario) ? obtenerAdministracionInterna(usuario, id) : Promise.resolve(null),
    opcionesClientesObra(usuario, proyecto.clienteObraId),
  ]);

  const accionConId = editarProyectoAction.bind(null, id);

  return (
    <div className="space-y-6">
      <div>
        <Link
          href={`/control-de-obra/${id}`}
          className="text-sm text-[var(--muted)] hover:text-[var(--foreground)]"
        >
          ← {proyecto.nombre}
        </Link>
        <h1 className="mt-2 text-2xl font-semibold text-[var(--foreground)]">
          Editar proyecto
        </h1>
        <p className="mt-1 text-sm text-[var(--muted)]">{proyecto.nombre}</p>
      </div>

      <Card className="enter p-6">
        <ProyectoForm
          action={accionConId}
          modo="editar"
          textoBoton="Guardar cambios"
          esquemaBloqueado={esquemaBloqueado}
          requiereConfirmacionEsquema={requiereConfirmacionEsquema}
          puedeVerPrivado={puedeVerPrivado}
          supervisoresDisponibles={supervisoresDisponibles}
          clientesDisponibles={clientesDisponibles}
          administracionInterna={administracionInterna}
          valoresIniciales={{
            nombre: proyecto.nombre,
            tipo: proyecto.tipo,
            clienteObraId: proyecto.clienteObraId,
            clienteTexto: proyecto.clienteObraId ? null : proyecto.cliente,
            ubicacion: proyecto.ubicacion,
            numeroContrato: proyecto.numeroContrato,
            descripcion: proyecto.descripcion,
            notas: proyecto.notas,
            fechaInicio: aFechaInput(proyecto.fechaInicio),
            fechaEstimadaTermino: aFechaInput(proyecto.fechaEstimadaTermino),
            esquemaContractual: proyecto.esquemaContractual,
            porcentajeUtilidadDefault: puedeVerPrivado
              ? (proyecto.porcentajeUtilidadDefault?.toString() ?? null)
              : null,
            // Sin gate de Vista Privada — ver mismo comentario en
            // proyecto-form.tsx.
            porcentajeAdministracionDefault:
              proyecto.porcentajeAdministracionDefault?.toString() ?? null,
            porcentajeAdministracionPrivadoDefault: puedeVerPrivado
              ? (proyecto.porcentajeAdministracionPrivadoDefault?.toString() ?? null)
              : null,
            supervisorUsuarioId: proyecto.supervisorUsuarioId,
          }}
        />
      </Card>
    </div>
  );
}
