import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { cn } from "@/lib/cn";
import { formatearFecha } from "@/lib/fecha";
import { requireSession } from "@/lib/server/auth/dal";
import { puedeConfirmarBajaImss, puedeVerPersonalObra } from "@/lib/server/permisos";
import { listarObrasAsignables, obtenerExpediente, type Expediente } from "@/lib/server/personal-obra";
import { RegistroNoEncontradoError } from "@/lib/server/control-de-obra/estructura-contractual";
import { hoyNegocio } from "@/lib/comercializacion/fechas";
import { Card } from "@/components/ui/card";
import { ANILLO_FOCO, PANEL } from "@/components/dashboard/inicio/comun";
import { fuenteInicio } from "@/components/dashboard/inicio/fuente";
import { Avatar, ChipEstatus } from "@/components/personal-obra/comun";
import { FormularioTrabajador } from "@/components/personal-obra/formulario-trabajador";
import { Documentos } from "@/components/personal-obra/documentos";
import { BotonRetirar, FormularioAsignar, FormularioConfirmarBaja } from "@/components/personal-obra/acciones-plantilla";

// Expediente del trabajador: datos, documentos (INE y contrato solo aquí,
// detrás de la ruta autenticada), obras activas e historial completo. El NSS,
// la CURP y los documentos solo llegan a Administrador y Director
// (obtenerExpediente los omite para el Supervisor).
export default async function ExpedientePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ nuevo?: string }> }) {
  const usuario = await requireSession();
  if (!puedeVerPersonalObra(usuario)) {
    return <Card className="p-6 text-sm text-[var(--muted)]">No tienes acceso a Personal de obra.</Card>;
  }
  const { id } = await params;
  const { nuevo } = await searchParams;
  let t: Expediente;
  try {
    t = await obtenerExpediente(usuario, id);
  } catch (error) {
    if (error instanceof RegistroNoEncontradoError) notFound();
    throw error;
  }
  const obrasAsignables = await listarObrasAsignables(usuario);
  const activas = t.asignaciones.filter((a) => a.activa);
  const disponibles = obrasAsignables.filter((o) => !activas.some((a) => a.proyecto.id === o.id));
  const puedeConfirmar = puedeConfirmarBajaImss(usuario);
  const hoy = hoyNegocio();

  return (
    <div className={cn("inicio font-medium", fuenteInicio.variable)}>
      <div className="mx-auto flex max-w-[1100px] flex-col gap-5">
        <Link href="/personal-obra" className={cn("inline-flex w-fit items-center gap-1.5 rounded-lg text-[13px] font-semibold text-[var(--i-tinta-2)] hover:text-[var(--i-tinta)]", ANILLO_FOCO)}>
          <ArrowLeft size={15} aria-hidden />
          Personal de obra
        </Link>

        <header className={cn(PANEL, "flex flex-wrap items-center gap-5 p-6")}>
          <Avatar id={t.id} nombre={t.nombre} tieneFoto={t.documentos.foto} version={t.updatedAt.toISOString()} tamano={88} />
          <div className="min-w-0 flex-1">
            <h1 className="text-[26px] leading-8 font-extrabold tracking-[-0.02em] break-words">{t.nombre}</h1>
            <p className="mt-1 text-sm text-[var(--i-tinta-2)]">
              {t.puesto ?? "Sin puesto"}
              {activas.length > 0 && ` · ${activas.map((a) => a.proyecto.nombre).join(" · ")}`}
            </p>
            <div className="mt-2.5"><ChipEstatus estatus={t.estatus} /></div>
          </div>
          <div className="text-right text-xs text-[var(--i-tinta-3)]">
            {t.fechaIngreso && <p className="font-semibold text-[var(--i-tinta-2)]">Ingreso a la empresa: {formatearFecha(`${t.fechaIngreso}T12:00:00`)}</p>}
            <p>Registrado el {formatearFecha(t.createdAt)} por {t.creadoPor.nombre}</p>
          </div>
        </header>

        {nuevo && t.datosReservados && !t.documentos["ine-frente"] && (
          <p role="status" className="rounded-2xl bg-[var(--i-ok-suave)] px-4 py-3 text-sm font-semibold text-[var(--i-ok)]">
            Trabajador registrado. Carga su INE (frente y reverso), CSF, comprobante de domicilio y contrato para completar el expediente.
          </p>
        )}

        <div className="grid gap-5 min-[1000px]:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <section aria-labelledby="sec-documentos" className={cn(PANEL, "flex flex-col gap-4 p-6")}>
            <h2 id="sec-documentos" className="text-[17px] font-extrabold">Documentos</h2>
            {!t.datosReservados ? (
              <p className="text-sm text-[var(--i-tinta-2)]">
                La INE, la CSF, el comprobante de domicilio, el contrato, el NSS y la CURP solo los consultan y cargan Administración o Dirección.
              </p>
            ) : (
            <Documentos
              trabajadorId={t.id}
              cargados={t.documentos}
              nombres={{
                "ine-frente": t.ineFrenteNombre,
                "ine-reverso": t.ineReversoNombre,
                csf: t.csfNombre,
                "comprobante-domicilio": t.comprobanteDomicilioNombre,
                contrato: t.contratoNombre,
              }}
            />
            )}
          </section>

          <section aria-labelledby="sec-datos" className={cn(PANEL, "flex flex-col gap-4 p-6")}>
            <h2 id="sec-datos" className="text-[17px] font-extrabold">Datos</h2>
            <FormularioTrabajador datosReservados={t.datosReservados} trabajador={{ id: t.id, nombre: t.nombre, puesto: t.puesto, fechaIngreso: t.fechaIngreso, telefono: t.telefono, nss: t.nss, curp: t.curp }} />
          </section>
        </div>

        <section aria-labelledby="sec-obras" className={cn(PANEL, "flex flex-col gap-4 p-6")}>
          <h2 id="sec-obras" className="text-[17px] font-extrabold">Obras activas</h2>
          {activas.length === 0 ? (
            <p className="text-sm text-[var(--i-tinta-2)]">No está activo en ninguna obra.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-[var(--i-linea)]">
              {activas.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div>
                    <div className="font-bold">{a.proyecto.nombre}</div>
                    <div className="text-[13px] text-[var(--i-tinta-3)]">Desde el {formatearFecha(a.asignadaEn)} · asignado por {a.asignadaPor.nombre}</div>
                  </div>
                  {a.puedeRetirar && (
                    <BotonRetirar asignacionId={a.id} trabajadorId={t.id} proyectoId={a.proyecto.id} nombre={t.nombre} obra={a.proyecto.nombre} esUltimaObra={activas.length === 1} compacto />
                  )}
                </li>
              ))}
            </ul>
          )}
          <FormularioAsignar
            trabajadorId={t.id}
            opciones={disponibles}
            rotulo={t.estatus === "BAJA_PENDIENTE" ? "Reasignar a una obra (cancela la baja pendiente)" : "Asignar a otra obra"}
            vacio="No hay otras obras activas a las que puedas asignarlo."
          />
        </section>

        <div className="grid gap-5 min-[1000px]:grid-cols-2">
          <section aria-labelledby="sec-bajas" className={cn(PANEL, "flex flex-col gap-3 p-6")}>
            <h2 id="sec-bajas" className="text-[17px] font-extrabold">Bajas IMSS</h2>
            {t.bajasImss.length === 0 ? (
              <p className="text-sm text-[var(--i-tinta-2)]">Sin bajas registradas.</p>
            ) : (
              <ul className="flex flex-col divide-y divide-[var(--i-linea)]">
                {t.bajasImss.map((b) => (
                  <li key={b.id} className="flex flex-col gap-2 py-3 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={cn(
                          "rounded-full px-2.5 py-0.5 text-xs font-bold",
                          b.estatus === "PENDIENTE" ? "bg-[var(--i-aviso-suave)] text-[var(--i-aviso)]" : "bg-[var(--i-suave)] text-[var(--i-tinta-2)]"
                        )}
                      >
                        {b.estatus === "PENDIENTE" ? "Pendiente" : b.estatus === "CONFIRMADA" ? "Confirmada" : "Cancelada"}
                      </span>
                      <span className="text-[var(--i-tinta-2)]">
                        Al retirarlo de {b.asignacion?.proyecto.nombre ?? "su obra"} el {formatearFecha(b.creadaEn)} ({b.creadaPor.nombre})
                      </span>
                    </div>
                    {b.estatus === "CONFIRMADA" && (
                      <p className="text-[13px] text-[var(--i-tinta-3)]">
                        Fecha efectiva {formatearFecha(b.fechaEfectiva!.toISOString().slice(0, 10) + "T12:00:00")} · confirmada por {b.confirmadaPor?.nombre} el {formatearFecha(b.confirmadaEn)}
                      </p>
                    )}
                    {b.estatus === "CANCELADA" && (
                      <p className="text-[13px] text-[var(--i-tinta-3)]">
                        {b.motivoCancelacion ?? "Cancelada"} · {b.canceladaPor?.nombre} el {formatearFecha(b.canceladaEn)}
                      </p>
                    )}
                    {b.estatus === "PENDIENTE" && puedeConfirmar && <FormularioConfirmarBaja bajaId={b.id} trabajadorId={t.id} hoy={hoy} />}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="sec-historial" className={cn(PANEL, "flex flex-col gap-3 p-6")}>
            <h2 id="sec-historial" className="text-[17px] font-extrabold">Historial de obras</h2>
            <ul className="flex flex-col divide-y divide-[var(--i-linea)]">
              {t.asignaciones.map((a) => (
                <li key={a.id} className="py-3 text-sm">
                  <div className="font-bold">{a.proyecto.nombre}</div>
                  <div className="text-[13px] text-[var(--i-tinta-3)]">
                    {formatearFecha(a.asignadaEn)} – {a.activa ? "a la fecha" : formatearFecha(a.retiradaEn)}
                    {!a.activa && a.retiradaPor && ` · retirado por ${a.retiradaPor.nombre}`}
                    {a.motivoRetiro && ` · ${a.motivoRetiro}`}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
