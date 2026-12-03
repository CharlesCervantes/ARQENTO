import Link from "next/link";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/dinero";
import { sumarResumenes } from "@/lib/utilidades/calculo";
import type { FilaObraUtilidad } from "@/lib/server/utilidades";
import { ANILLO_FOCO, PANEL } from "@/components/dashboard/inicio/comun";
import { fuenteInicio } from "@/components/dashboard/inicio/fuente";

// Utilidades por obra (diciembre 2026): resumen de todas las obras. Página de
// servidor; las cifras llegan calculadas (lib/utilidades/calculo.ts).

export const dinero = (n: number) => (n <= -0.005 ? `-${formatMoney(Math.abs(n))}` : formatMoney(Math.abs(n) < 0.005 ? 0 : n));
export const porcentaje = (n: number | null) => (n === null ? "—" : `${(n * 100).toFixed(1)} %`);
const colorUtilidad = (n: number) => (n < 0 ? "text-[var(--i-alerta)]" : n > 0 ? "text-[var(--i-ok)]" : "");

export function ChipAviso({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center rounded-full bg-[var(--i-aviso-suave)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--i-aviso)]">
      {children}
    </span>
  );
}

function Tarjeta({ titulo, valor, nota, destacada }: { titulo: string; valor: string; nota: string; destacada?: boolean }) {
  return (
    <div
      className={cn(
        "rounded-[22px] p-5 shadow-[var(--i-sombra)]",
        destacada ? "bg-[var(--i-grafito)] text-[var(--i-grafito-tinta)]" : "bg-[var(--i-tarjeta)]"
      )}
    >
      <p className={cn("text-[13px] font-semibold", destacada ? "opacity-80" : "text-[var(--i-tinta-2)]")}>{titulo}</p>
      <p className="mt-2 text-[26px] leading-8 font-extrabold tracking-[-0.02em] tabular-nums">{valor}</p>
      <p className={cn("mt-1 text-xs", destacada ? "opacity-75" : "text-[var(--i-tinta-3)]")}>{nota}</p>
    </div>
  );
}

const TH = "px-3 py-2.5 text-left text-[11px] font-bold tracking-[0.04em] text-[var(--i-tinta-2)] uppercase";
const TD = "px-3 py-3 text-sm";
const NUM = "text-right tabular-nums whitespace-nowrap";

export function ListaUtilidades({ obras, incluirInactivas }: { obras: FilaObraUtilidad[]; incluirInactivas: boolean }) {
  const completas = obras.filter((o) => !o.historicoIncompleto);
  const incompletas = obras.filter((o) => o.historicoIncompleto);
  const t = sumarResumenes(completas.map((o) => o.resumen));
  return (
    <div className={cn("inicio font-medium", fuenteInicio.variable)}>
      <div className="flex flex-col gap-5">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[13px] text-[var(--i-tinta-2)]">Dirección · Director y Administrador</p>
            <h1 className="mt-1 text-[30px] leading-9 font-extrabold tracking-[-0.02em] max-sm:text-[26px] max-sm:leading-8">
              Utilidades por obra
            </h1>
            <p className="mt-1.5 text-sm text-[var(--i-tinta-2)]">
              Lo que el cliente pagó (sin IVA) menos todo lo que se pagó en la obra.
            </p>
          </div>
          <Link
            href={incluirInactivas ? "/utilidades" : "/utilidades?todas=1"}
            className={cn("text-sm font-semibold text-[var(--i-tinta-2)] underline-offset-4 hover:underline", ANILLO_FOCO)}
          >
            {incluirInactivas ? "Solo obras activas" : "Mostrar también obras pausadas y cerradas"}
          </Link>
        </header>

        <section aria-label="Resumen" className="grid grid-cols-4 gap-4 max-lg:grid-cols-2 max-sm:grid-cols-1">
          <Tarjeta titulo="Cobrado al cliente (sin IVA)" valor={dinero(t.ingresoNeto)} nota={`${completas.length} obras con histórico completo`} />
          <Tarjeta titulo="Pagado en obra" valor={dinero(t.egresos)} nota="Mano de obra, gastos, administración y nómina" />
          <Tarjeta titulo="Utilidad real" valor={dinero(t.utilidadReal)} nota={`Retiros: ${dinero(t.retirado)}`} />
          <Tarjeta titulo="Disponible para cobrar" valor={dinero(t.disponible)} nota="Las obras en negativo no restan" destacada />
        </section>

        <section aria-label="Por obra" className={cn(PANEL, "overflow-hidden")}>
          <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-4 pb-2">
            <h2 className="text-base font-extrabold">Por obra</h2>
            <p className="text-[13px] text-[var(--i-tinta-2)]">Abre una obra para ver el detalle, registrar pagos del cliente y retiros</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1080px] border-collapse">
              <thead className="border-b border-[var(--i-linea)]">
                <tr>
                  <th className={TH}>Obra</th>
                  <th className={cn(TH, "text-right")}>Cobrado</th>
                  <th className={cn(TH, "text-right")}>Pagado</th>
                  <th className={cn(TH, "text-right")}>Utilidad real</th>
                  <th className={cn(TH, "text-right")}>Margen</th>
                  <th className={cn(TH, "text-right")}>Retirado</th>
                  <th className={cn(TH, "text-right")}>Disponible</th>
                  <th className={cn(TH, "text-right")}>Por cobrar</th>
                  <th className={cn(TH, "text-right")}>Por pagar</th>
                  <th className={cn(TH, "text-right")}>Proyectada</th>
                </tr>
              </thead>
              <tbody>
                {completas.map((o) => (
                  <tr key={o.proyectoId} className="border-b border-[var(--i-linea)] last:border-0 hover:bg-[var(--i-suave)]">
                    <td className={TD}>
                      <Link href={`/utilidades/${o.proyectoId}`} className={cn("font-bold underline-offset-4 hover:underline", ANILLO_FOCO)}>
                        {o.nombre}
                      </Link>
                      <span className="mt-0.5 block text-xs text-[var(--i-tinta-3)]">
                        {[
                          o.estatus !== "ACTIVO" ? o.estatus.toLowerCase() : null,
                          o.porCobrarEstimaciones > 0
                            ? `${o.porCobrarEstimaciones} ${o.porCobrarEstimaciones === 1 ? "estimación" : "estimaciones"} por cobrar`
                            : null,
                          o.tieneSaldoInicial ? "incluye saldo inicial" : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </td>
                    <td className={cn(TD, NUM)}>{dinero(o.resumen.ingresoNeto)}</td>
                    <td className={cn(TD, NUM)}>{dinero(o.resumen.egresos)}</td>
                    <td className={cn(TD, NUM, "font-bold", colorUtilidad(o.resumen.utilidadReal))}>{dinero(o.resumen.utilidadReal)}</td>
                    <td className={cn(TD, NUM)}>{o.resumen.utilidadReal < 0 ? "—" : porcentaje(o.resumen.margen)}</td>
                    <td className={cn(TD, NUM)}>{dinero(o.resumen.retirado)}</td>
                    <td className={cn(TD, NUM, "font-bold", o.resumen.disponible <= 0 && "text-[var(--i-tinta-3)]", o.resumen.disponible < 0 && "text-[var(--i-alerta)]")}>
                      {dinero(o.resumen.disponible)}
                    </td>
                    <td className={cn(TD, NUM)}>{dinero(o.resumen.porCobrar)}</td>
                    <td className={cn(TD, NUM)}>{dinero(o.resumen.porPagar)}</td>
                    <td className={cn(TD, NUM)}>{dinero(o.resumen.proyectada)}</td>
                  </tr>
                ))}
                {incompletas.map((o) => (
                  <tr key={o.proyectoId} className="border-b border-[var(--i-linea)] bg-[var(--i-suave)] last:border-0">
                    <td className={TD}>
                      <Link href={`/utilidades/${o.proyectoId}`} className={cn("font-bold underline-offset-4 hover:underline", ANILLO_FOCO)}>
                        {o.nombre}
                      </Link>{" "}
                      <ChipAviso>Histórico incompleto</ChipAviso>
                    </td>
                    <td colSpan={9} className={cn(TD, "text-[var(--i-tinta-2)]")}>
                      Falta el saldo inicial (cobrado y pagado antes de ARQENTO); no se suma a los totales.{" "}
                      <Link href={`/utilidades/${o.proyectoId}#saldo-inicial`} className={cn("font-semibold underline underline-offset-4", ANILLO_FOCO)}>
                        Capturar saldo inicial
                      </Link>
                    </td>
                  </tr>
                ))}
                {obras.length === 0 && (
                  <tr>
                    <td colSpan={10} className={cn(TD, "py-8 text-center text-[var(--i-tinta-2)]")}>
                      No hay obras {incluirInactivas ? "" : "activas"}.
                    </td>
                  </tr>
                )}
              </tbody>
              {completas.length > 0 && (
                <tfoot className="border-t-2 border-[var(--i-tinta)]">
                  <tr>
                    <td className={cn(TD, "font-extrabold")}>Total ({completas.length} obras)</td>
                    <td className={cn(TD, NUM, "font-bold")}>{dinero(t.ingresoNeto)}</td>
                    <td className={cn(TD, NUM, "font-bold")}>{dinero(t.egresos)}</td>
                    <td className={cn(TD, NUM, "font-extrabold", colorUtilidad(t.utilidadReal))}>{dinero(t.utilidadReal)}</td>
                    <td className={cn(TD, NUM)}>{porcentaje(t.margen)}</td>
                    <td className={cn(TD, NUM)}>{dinero(t.retirado)}</td>
                    <td className={cn(TD, NUM, "font-extrabold")}>{dinero(t.disponible)}</td>
                    <td className={cn(TD, NUM)}>{dinero(t.porCobrar)}</td>
                    <td className={cn(TD, NUM)}>{dinero(t.porPagar)}</td>
                    <td className={cn(TD, NUM, "font-bold")}>{dinero(t.proyectada)}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </section>

        <section aria-label="Cómo se calcula" className="grid grid-cols-3 gap-4 max-lg:grid-cols-1">
          <div className={cn(PANEL, "p-5")}>
            <h3 className="text-sm font-extrabold">Utilidad real</h3>
            <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--i-tinta-2)]">
              Pagos del cliente a sus estimaciones (y fondo ya aplicado), sin IVA, menos los pagos liquidados del Reporte
              General de la obra —cortes, reposiciones, órdenes de compra, administración interna y nómina— y los gastos que
              la empresa pagó directo.
            </p>
          </div>
          <div className={cn(PANEL, "p-5")}>
            <h3 className="text-sm font-extrabold">Disponible</h3>
            <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--i-tinta-2)]">
              Utilidad real menos los retiros de utilidad ya registrados en esa obra. Una obra en negativo no tiene disponible
              y no resta a las demás.
            </p>
          </div>
          <div className={cn(PANEL, "p-5")}>
            <h3 className="text-sm font-extrabold">Proyectada</h3>
            <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--i-tinta-2)]">
              Utilidad real más las estimaciones emitidas que falta cobrar (sin IVA) menos los pagos pendientes del Reporte
              General. Solo informativa.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
