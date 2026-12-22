import Link from "next/link";
import { requireSession } from "@/lib/server/auth/dal";
import { empresaTieneModulo, puedeAdministrarCatalogos, puedeVerInformacionPrivada } from "@/lib/server/permisos";
import { obtenerEstadoCuentaCliente } from "@/lib/server/estado-cuenta-cliente";
import { obtenerFondoCliente } from "@/lib/server/fondo-cliente";
import { FondoClienteCard } from "@/components/catalogos/fondo-cliente-card";
import { Card } from "@/components/ui/card";
import { formatMoney } from "@/lib/dinero";

// Estado de cuenta del cliente (diciembre 2026): cuánto le queda de su fondo
// con lo cobrado en todas sus obras. Lo de Préstamos es solo para Dirección.
export default async function EstadoCuentaClientePage({ params }: PageProps<"/catalogos/clientes/[id]">) {
  const usuario = await requireSession();
  const { id } = await params;
  if (!usuario.empresa || !empresaTieneModulo(usuario, "catalogos") || !puedeAdministrarCatalogos(usuario)) {
    return <Card className="p-6 text-sm text-[var(--muted)]">No tienes permiso para ver Catálogos.</Card>;
  }
  if (!puedeVerInformacionPrivada(usuario)) {
    return <Card className="p-6 text-sm text-[var(--muted)]">El estado de cuenta usa las estimaciones privadas: activa la Vista privada para verlo.</Card>;
  }
  const [e, fondo] = await Promise.all([obtenerEstadoCuentaCliente(usuario, id), obtenerFondoCliente(usuario, id)]);
  const t = e.totales;
  const fecha = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" });
  const TH = "px-3 py-2 text-left text-xs font-medium text-[var(--muted)]";
  const TD = "px-3 py-2 text-sm";
  const NUM = "text-right tabular-nums whitespace-nowrap";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/catalogos/clientes" className="text-sm text-[var(--muted)] hover:text-[var(--foreground)]">
            ← Clientes
          </Link>
          <h2 className="mt-1 text-xl font-semibold text-[var(--foreground)]">Estado de cuenta · {e.cliente.nombre}</h2>
          {e.cliente.razonSocial && <p className="text-sm text-[var(--muted)]">{e.cliente.razonSocial}</p>}
        </div>
        <a
          href={`/api/clientes/${e.cliente.id}/estado-cuenta/pdf`}
          target="_blank"
          className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-sm font-medium text-[var(--foreground)] hover:bg-black/[0.03]"
        >
          Descargar PDF para el cliente
        </a>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ["Ha puesto", t.puesto, "Fondo y pagos directos"],
          ["Se le ha cobrado", t.cobrado, "Estimaciones de todas sus obras"],
          ["Otros cargos", t.otrosCargos, "Pagado por él en persona"],
          ["Le queda", t.saldo, t.saldo < 0 ? "Debe más de lo que ha puesto" : "Saldo de su fondo"],
        ].map(([titulo, monto, nota]) => (
          <Card key={titulo as string} className="p-4">
            <p className="text-xs font-medium text-[var(--muted)]">{titulo}</p>
            <p className={`mt-1 text-xl font-semibold tabular-nums ${titulo === "Le queda" && (monto as number) < 0 ? "text-red-700" : "text-[var(--foreground)]"}`}>
              {formatMoney(monto as number)}
            </p>
            <p className="text-xs text-[var(--muted)]">{nota}</p>
          </Card>
        ))}
      </div>

      <FondoClienteCard clienteId={e.cliente.id} vista={fondo} />

      {e.interno && (
        <Card className="border-amber-200 bg-amber-50 p-5">
          <p className="text-sm font-semibold text-amber-900">Solo Dirección · no va en el PDF del cliente</p>
          <p className="mt-1 text-sm text-amber-900">
            De su dinero, {e.interno.netoPrestado >= 0 ? "está prestado a obras de otros" : "otras obras le han prestado"}{" "}
            <span className="font-semibold">{formatMoney(Math.abs(e.interno.netoPrestado))}</span>. En caja debería haber{" "}
            <span className="font-semibold">{formatMoney(e.interno.enCaja)}</span>.
          </p>
          {e.interno.pares.length > 0 && (
            <table className="mt-3 w-full max-w-2xl">
              <tbody>
                {e.interno.pares.map((p) => (
                  <tr key={`${p.obra}-${p.contraparte}`} className="border-t border-amber-200">
                    <td className="py-1.5 text-sm text-amber-900">
                      {p.sentido === "LE_DEBEN" ? `${p.contraparte} le debe a ${p.obra}` : `${p.obra} le debe a ${p.contraparte}`}
                    </td>
                    <td className={`py-1.5 text-sm font-semibold text-amber-900 ${NUM}`}>{formatMoney(p.saldo)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      )}

      <Card className="overflow-hidden">
        <h3 className="px-4 pt-4 text-sm font-semibold">Lo cobrado por obra</h3>
        <table className="mt-2 w-full">
          <thead className="border-b border-[var(--border)]">
            <tr>
              <th className={TH}>Obra</th>
              <th className={`${TH} text-right`}>Estimaciones</th>
              <th className={`${TH} text-right`}>Cobrado</th>
            </tr>
          </thead>
          <tbody>
            {e.obras.map((o) => (
              <tr key={o.id} className="border-b border-[var(--border)] last:border-0">
                <td className={TD}>
                  <Link href={`/control-de-obra/${o.id}`} className="hover:underline">
                    {o.nombre}
                  </Link>
                </td>
                <td className={`${TD} ${NUM}`}>{o.estimaciones}</td>
                <td className={`${TD} ${NUM} font-medium`}>{formatMoney(o.cobrado)}</td>
              </tr>
            ))}
            {e.obras.length === 0 && (
              <tr>
                <td colSpan={3} className={`${TD} text-[var(--muted)]`}>
                  Sin estimaciones emitidas.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>

      <Card className="overflow-hidden">
        <h3 className="px-4 pt-4 text-sm font-semibold">Lo que ha puesto</h3>
        <table className="mt-2 w-full">
          <thead className="border-b border-[var(--border)]">
            <tr>
              <th className={TH}>Fecha</th>
              <th className={TH}>Concepto</th>
              <th className={TH}>Registrado en</th>
              <th className={`${TH} text-right`}>Monto</th>
            </tr>
          </thead>
          <tbody>
            {e.aportaciones.map((a, i) => (
              <tr key={`a${i}`} className="border-b border-[var(--border)] align-top last:border-0">
                <td className={`${TD} whitespace-nowrap`}>{fecha(a.fecha)}</td>
                <td className={`${TD} whitespace-pre-line`}>{a.nota || (a.anteriorAArqento ? "Fondo anterior al sistema" : "Aportación de fondo")}</td>
                <td className={TD}>{a.obra}</td>
                <td className={`${TD} ${NUM}`}>{formatMoney(a.monto)}</td>
              </tr>
            ))}
            {e.pagosDirectos.map((p, i) => (
              <tr key={`p${i}`} className="border-b border-[var(--border)] last:border-0">
                <td className={`${TD} whitespace-nowrap`}>{fecha(p.fecha)}</td>
                <td className={TD}>Pago de estimación{p.referencia ? ` · ${p.referencia}` : ""}</td>
                <td className={TD}>{p.obra}</td>
                <td className={`${TD} ${NUM}`}>{formatMoney(p.monto)}</td>
              </tr>
            ))}
            {e.aportaciones.length + e.pagosDirectos.length === 0 && (
              <tr>
                <td colSpan={4} className={`${TD} text-[var(--muted)]`}>
                  No hay fondo capturado. Se captura en la obra: Cliente Priv. → Aportaciones.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>

      {e.otrosCargos.length > 0 && (
        <Card className="overflow-hidden">
          <h3 className="px-4 pt-4 text-sm font-semibold">Otros cargos</h3>
          <table className="mt-2 w-full">
            <tbody>
              {e.otrosCargos.map((c, i) => (
                <tr key={i} className="border-b border-[var(--border)] last:border-0">
                  <td className={`${TD} whitespace-nowrap`}>{fecha(c.fecha)}</td>
                  <td className={TD}>{c.concepto}</td>
                  <td className={`${TD} ${NUM}`}>{c.monto < 0 ? `A su favor ${formatMoney(-c.monto)}` : formatMoney(c.monto)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
