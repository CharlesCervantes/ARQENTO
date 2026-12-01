import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { cn } from "@/lib/cn";
import { requireSession } from "@/lib/server/auth/dal";
import { puedeVerDatosReservadosPersonal, puedeVerPersonalObra } from "@/lib/server/permisos";
import { listarObrasAsignables } from "@/lib/server/personal-obra";
import { Card } from "@/components/ui/card";
import { ANILLO_FOCO, PANEL } from "@/components/dashboard/inicio/comun";
import { fuenteInicio } from "@/components/dashboard/inicio/fuente";
import { FormularioTrabajador } from "@/components/personal-obra/formulario-trabajador";

export default async function NuevoTrabajadorPage({ searchParams }: { searchParams: Promise<{ obra?: string }> }) {
  const usuario = await requireSession();
  if (!puedeVerPersonalObra(usuario)) {
    return <Card className="p-6 text-sm text-[var(--muted)]">No tienes acceso a Personal de obra.</Card>;
  }
  const { obra } = await searchParams;
  const obras = await listarObrasAsignables(usuario);
  return (
    <div className={cn("inicio font-medium", fuenteInicio.variable)}>
      <div className="mx-auto flex max-w-[760px] flex-col gap-5">
        <Link href="/personal-obra" className={cn("inline-flex w-fit items-center gap-1.5 rounded-lg text-[13px] font-semibold text-[var(--i-tinta-2)] hover:text-[var(--i-tinta)]", ANILLO_FOCO)}>
          <ArrowLeft size={15} aria-hidden />
          Personal de obra
        </Link>
        <h1 className="text-[28px] leading-9 font-extrabold tracking-[-0.02em]">Nuevo trabajador</h1>
        <section className={cn(PANEL, "p-6")}>
          {obras.length === 0 ? (
            <p className="text-sm text-[var(--i-tinta-2)]">No tienes obras activas a las que asignar personal.</p>
          ) : (
            <FormularioTrabajador datosReservados={puedeVerDatosReservadosPersonal(usuario)} obras={obras} obraInicial={obras.some((o) => o.id === obra) ? obra : null} />
          )}
        </section>
      </div>
    </div>
  );
}
