import Link from "next/link";
import { notFound } from "next/navigation";
import { Plus } from "lucide-react";
import { cn } from "@/lib/cn";
import { formatearFecha } from "@/lib/fecha";
import { requireSession } from "@/lib/server/auth/dal";
import { puedeVerPersonalObra } from "@/lib/server/permisos";
import { listarCandidatosParaObra, listarPersonalDeObra } from "@/lib/server/personal-obra";
import { RegistroNoEncontradoError } from "@/lib/server/control-de-obra/estructura-contractual";
import { ETIQUETA_ESTATUS } from "@/lib/personal-obra/reglas";
import { Card } from "@/components/ui/card";
import { ANILLO_FOCO, PANEL } from "@/components/dashboard/inicio/comun";
import { fuenteInicio } from "@/components/dashboard/inicio/fuente";
import { Avatar, BOTON_CLARO, BOTON_PILDORA } from "@/components/personal-obra/comun";
import { BotonRetirar, FormularioAsignar } from "@/components/personal-obra/acciones-plantilla";
import { AvisosPersonal } from "@/components/personal-obra/avisos";

// Pestaña «Personal» de la obra: quién está activo hoy (el conteo), asignar
// y retirar, y los retiros recientes con el estado de su baja.
export default async function PersonalObraTab({ params }: PageProps<"/control-de-obra/[id]/ejecucion/personal">) {
  const usuario = await requireSession();
  if (!puedeVerPersonalObra(usuario)) {
    return <Card className="p-6 text-sm text-[var(--muted)]">No tienes acceso a Personal de obra.</Card>;
  }
  const { id } = await params;
  let datos: Awaited<ReturnType<typeof listarPersonalDeObra>>;
  try {
    datos = await listarPersonalDeObra(usuario, id);
  } catch (error) {
    if (error instanceof RegistroNoEncontradoError) notFound();
    throw error;
  }
  const { obra, activos, retiros } = datos;
  const asignable = obra.estatus === "ACTIVO" || obra.estatus === "PAUSADO";
  const candidatos = asignable ? await listarCandidatosParaObra(usuario, id) : [];

  return (
    <AvisosPersonal>
    <div className={cn("inicio font-medium", fuenteInicio.variable)}>
      <div className="flex flex-col gap-5">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-[24px] leading-8 font-extrabold tracking-[-0.02em]">Personal</h2>
            <p className="mt-1 text-sm text-[var(--i-tinta-2)]">
              <span className="font-extrabold text-[var(--i-tinta)] tabular-nums">{activos.length}</span> trabajador{activos.length === 1 ? "" : "es"} activo{activos.length === 1 ? "" : "s"} en esta obra
            </p>
          </div>
          {asignable && (
            <Link href={`/personal-obra/nuevo?obra=${id}`} className={cn(BOTON_PILDORA, BOTON_CLARO, ANILLO_FOCO)}>
              <Plus size={16} strokeWidth={2.4} aria-hidden />
              Registrar trabajador nuevo
            </Link>
          )}
        </header>

        {asignable && (
          <section className={cn(PANEL, "p-5")}>
            <FormularioAsignar
              proyectoId={id}
              opciones={candidatos.map((c) => ({ id: c.id, nombre: c.nombre, detalle: c.estatus === "ACTIVO" ? `activo en ${c.obras.map((o) => o.nombre).join(", ")}` : ETIQUETA_ESTATUS[c.estatus].toLowerCase() }))}
              rotulo="Agregar a un trabajador ya registrado"
              vacio="Todos los trabajadores que puedes ver ya están en esta obra. Registra uno nuevo."
            />
          </section>
        )}

        <section aria-labelledby="activos-obra" className={cn(PANEL, "overflow-hidden")}>
          <h3 id="activos-obra" className="px-5 pt-5 text-[17px] font-extrabold">Activos</h3>
          {activos.length === 0 ? (
            <p className="p-5 text-sm text-[var(--i-tinta-2)]">Nadie está activo en esta obra.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-[var(--i-linea)] px-5 pb-2">
              {activos.map((a) => (
                <li key={a.asignacionId} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <Link href={`/personal-obra/${a.id}`} className={cn("flex min-w-0 items-center gap-3 rounded-xl", ANILLO_FOCO)}>
                    <Avatar id={a.id} nombre={a.nombre} tieneFoto={a.tieneFoto} version={a.version} tamano={40} />
                    <span className="min-w-0">
                      <span className="block font-bold">{a.nombre}</span>
                      <span className="block text-[13px] text-[var(--i-tinta-3)]">{a.puesto ?? "Sin puesto"} · desde el {formatearFecha(a.asignadaEn)}</span>
                    </span>
                  </Link>
                  <BotonRetirar asignacionId={a.asignacionId} trabajadorId={a.id} proyectoId={id} nombre={a.nombre} obra={obra.nombre} esUltimaObra={a.obrasActivas === 1} compacto />
                </li>
              ))}
            </ul>
          )}
        </section>

        {retiros.length > 0 && (
          <section aria-labelledby="retiros-obra" className={cn(PANEL, "overflow-hidden")}>
            <h3 id="retiros-obra" className="px-5 pt-5 text-[17px] font-extrabold">Retirados recientemente</h3>
            <ul className="flex flex-col divide-y divide-[var(--i-linea)] px-5 pb-2">
              {retiros.map((r) => (
                <li key={r.asignacionId} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <Link href={`/personal-obra/${r.id}`} className={cn("flex min-w-0 items-center gap-3 rounded-xl", ANILLO_FOCO)}>
                    <Avatar id={r.id} nombre={r.nombre} tieneFoto={r.tieneFoto} version={r.version} tamano={36} />
                    <span className="min-w-0">
                      <span className="block font-bold">{r.nombre}</span>
                      <span className="block text-[13px] text-[var(--i-tinta-3)]">
                        Retirado el {formatearFecha(r.retiradaEn)}
                        {r.retiradaPor && ` por ${r.retiradaPor}`}
                        {r.motivo && ` · ${r.motivo}`}
                      </span>
                    </span>
                  </Link>
                  <span className="text-xs font-bold text-[var(--i-tinta-2)]">
                    {r.baja?.estatus === "PENDIENTE" ? "Baja IMSS pendiente" : r.baja?.estatus === "CONFIRMADA" ? "Baja confirmada" : r.baja?.estatus === "CANCELADA" ? "Reasignado" : "Sigue en otra obra"}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
    </AvisosPersonal>
  );
}
