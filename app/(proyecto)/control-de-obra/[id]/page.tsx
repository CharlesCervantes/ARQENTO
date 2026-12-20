import Link from "next/link";
import { requireSession } from "@/lib/server/auth/dal";
import { obtenerProyecto } from "@/lib/server/control-de-obra/proyectos";
import { puedeAdministrarProyectos } from "@/lib/server/permisos";
import { Card } from "@/components/ui/card";
import { formatearFecha } from "@/lib/fecha";
import { datosFaltantesProyecto } from "@/lib/control-de-obra/datos-faltantes";

const TIPO_LABEL: Record<string, string> = {
  FORMAL: "Obra formal",
  MOMENTANEA: "Obra momentánea",
  OFICINA: "Oficina",
};

export default async function ResumenProyectoPage({
  params,
}: PageProps<"/control-de-obra/[id]">) {
  const usuario = await requireSession();
  const { id } = await params;
  const proyecto = await obtenerProyecto(usuario, id);

  // Aviso de datos faltantes (diciembre 2026): solo a quien puede completarlos.
  const puedeEditar = puedeAdministrarProyectos(usuario);
  const faltantes = puedeEditar ? datosFaltantesProyecto(proyecto) : [];
  const faltanClave = faltantes.some((x) => x.nivel === "clave");

  const campos: { label: string; valor: string }[] = [
    { label: "Tipo", valor: TIPO_LABEL[proyecto.tipo] ?? proyecto.tipo },
    { label: "Cliente", valor: proyecto.cliente ?? "—" },
    { label: "Ubicación", valor: proyecto.ubicacion ?? "—" },
    { label: "Número de contrato", valor: proyecto.numeroContrato ?? "—" },
    { label: "Fecha de inicio", valor: formatearFecha(proyecto.fechaInicio) },
    {
      label: "Fecha estimada de término",
      valor: formatearFecha(proyecto.fechaEstimadaTermino),
    },
    { label: "Fecha real de cierre", valor: formatearFecha(proyecto.fechaCierre) },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-[var(--foreground)]">Resumen</h1>
        <p className="mt-1 text-sm text-[var(--muted)]">{proyecto.nombre}</p>
      </div>

      {faltantes.length > 0 && (
        <div
          role="status"
          className={
            faltanClave
              ? "enter rounded-xl border border-red-200 bg-red-50 p-5 text-red-900"
              : "enter rounded-xl border border-amber-200 bg-amber-50 p-5 text-amber-900"
          }
        >
          <p className="text-sm font-semibold">
            {faltanClave ? "Falta información clave de la obra" : "Falta información de la obra"}
          </p>
          <ul className="mt-2 space-y-1.5 text-sm">
            {faltantes.map((x) => (
              <li key={x.campo}>
                <span className="font-semibold">{x.etiqueta}</span>
                {x.nivel === "clave" && (
                  <span className="ml-1.5 rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-800">Clave</span>
                )}
                <span className="opacity-80"> · {x.motivo}</span>
              </li>
            ))}
          </ul>
          <Link href={`/control-de-obra/${id}/editar`} className="mt-3 inline-block text-sm font-semibold underline underline-offset-2">
            Completar en Editar información general →
          </Link>
        </div>
      )}

      <Card className="enter p-6">
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          {campos.map((c) => (
            <div key={c.label}>
              <dt className="text-xs font-medium text-[var(--muted)]">{c.label}</dt>
              <dd className="mt-0.5 text-sm text-[var(--foreground)]">{c.valor}</dd>
            </div>
          ))}
        </dl>

        {proyecto.descripcion && (
          <div className="mt-4 border-t border-[var(--border)] pt-4">
            <dt className="text-xs font-medium text-[var(--muted)]">Descripción</dt>
            <dd className="mt-0.5 text-sm text-[var(--foreground)]">
              {proyecto.descripcion}
            </dd>
          </div>
        )}

        {proyecto.notas && (
          <div className="mt-4 border-t border-[var(--border)] pt-4">
            <dt className="text-xs font-medium text-[var(--muted)]">Notas</dt>
            <dd className="mt-0.5 text-sm text-[var(--foreground)]">{proyecto.notas}</dd>
          </div>
        )}

        {/* Solo quien puede editar la información general (Administrador,
            Director, Master) ve el acceso; el Supervisor la consulta. */}
        {puedeEditar && (
        <div className="mt-4 border-t border-[var(--border)] pt-4">
          <Link
            href={`/control-de-obra/${id}/editar`}
            className="text-sm text-[var(--brand)] hover:underline"
          >
            Editar información general →
          </Link>
        </div>
        )}
      </Card>
    </div>
  );
}
