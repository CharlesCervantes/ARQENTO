import { Card } from "@/components/ui/card";
import { formatMoney } from "@/lib/dinero";
import { formatearFecha } from "@/lib/fecha";
import type { ControlContractual } from "@/lib/server/control-de-obra/financiero-cliente";

const ESQUEMA_CONTRACTUAL_LABEL: Record<string, string> = {
  PRECIO_ALZADO: "Precio alzado",
  ADMINISTRACION: "Administración",
};

// Dos bloques deliberadamente separados, nunca mezclados en una fórmula
// (rediseño Cliente/Cliente Priv., agosto 2026): "Avance contractual" varía
// según la capa de valorización de la pantalla (operativo en Cliente,
// privado en Cliente Priv.) y es visible sin restricción financiera. "Fondo
// del cliente" es dinero real, ancorado siempre al total privado — el
// servidor ya lo omite (`datos.financiero === null`) si el usuario no tiene
// puedeVerFinancieroCliente, así que aquí solo se decide si HAY algo que
// pintar, nunca si se debe ocultar un dato que sí llegó.
export function ResumenControlContractual({
  datos,
}: {
  proyectoId: string;
  datos: ControlContractual;
}) {
  return (
    <div className="space-y-4">
      {/* Estado de cuenta del cliente — CONTRATO/ESTIMADO/COBRADO/POR COBRAR
          (Cobros de cliente, septiembre 2026). Vive aquí, dentro de Cliente/
          Cliente Priv., no en un módulo aparte. */}
      <Card className="enter p-5">
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Dato etiqueta="Contrato" valor={formatMoney(datos.avanceContractual.montoContrato)} />
          <Dato etiqueta="Estimado" valor={formatMoney(datos.avanceContractual.trabajosEstimados)} />
          {datos.financiero ? (
            <>
              <Dato etiqueta="Cobrado" valor={formatMoney(datos.financiero.totalCubierto)} />
              <Dato
                etiqueta="Por cobrar"
                valor={formatMoney(datos.financiero.pendienteFinancieroReal)}
                resaltar={datos.financiero.pendienteFinancieroReal > 0}
              />
            </>
          ) : (
            <>
              <Dato etiqueta="Cobrado" valor="—" />
              <Dato etiqueta="Por cobrar" valor="—" />
            </>
          )}
        </dl>
        {datos.avanceContractual.estimadoExterno > 0 && (
          <p className="mt-3 text-xs text-[var(--muted)]">
            Estimado incluye {formatMoney(datos.avanceContractual.estimadoExterno)} de estimaciones emitidas antes de ARQENTO, sin IVA.
            {datos.financiero && " Cobrado y por cobrar no las incluyen: su cobro está por conciliar."}
          </p>
        )}
        {datos.financiero && <TotalEstimadoCliente total={datos.financiero.totalEstimadoCliente} trabajos={datos.avanceContractual.trabajosEstimados} />}
      </Card>

      <Card className="enter p-5">
        <p className="text-xs font-semibold tracking-wide text-[var(--muted)] uppercase">
          Información contractual
        </p>
        <dl className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-3">
          <Dato
            etiqueta="Monto del contrato"
            valor={formatMoney(datos.avanceContractual.montoContrato)}
          />
          <Dato
            etiqueta="Esquema contractual"
            valor={
              datos.proyecto.esquemaContractual
                ? (ESQUEMA_CONTRACTUAL_LABEL[datos.proyecto.esquemaContractual] ??
                  datos.proyecto.esquemaContractual)
                : "Sin definir"
            }
          />
          <Dato
            etiqueta="Fecha de inicio"
            valor={datos.proyecto.fechaInicio ? formatearFecha(new Date(datos.proyecto.fechaInicio)) : "—"}
          />
        </dl>
      </Card>

      <Card className="enter p-5 ring-2 ring-emerald-200">
        <p className="text-xs font-semibold tracking-wide text-[var(--muted)] uppercase">
          Avance contractual
        </p>
        <dl className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-3">
          <Dato
            etiqueta="Trabajos contractuales estimados"
            valor={formatMoney(datos.avanceContractual.trabajosEstimados)}
          />
          <Dato
            etiqueta="Saldo contractual por ejercer"
            valor={formatMoney(datos.avanceContractual.saldoPorEjercer)}
          />
          <Dato
            etiqueta="% avance"
            valor={`${datos.avanceContractual.porcentajeEjercido.toLocaleString("es-MX", { maximumFractionDigits: 1 })}%`}
          />
        </dl>
      </Card>

      {datos.financiero?.fondo && (
        <Card className="enter p-5">
          <p className="text-xs font-semibold tracking-wide text-[var(--muted)] uppercase">
            {datos.financiero.fondoCliente ? `Fondo del cliente · ${datos.financiero.fondoCliente}` : "Fondo disponible del proyecto"}
          </p>
          <p className="mt-0.5 text-xs text-[var(--muted)]">
            {datos.financiero.fondoCliente
              ? "Un solo fondo para todas las obras del cliente: lo que deposita en cualquiera de ellas paga las estimaciones de todas. Al emitir, la estimación se paga sola con este fondo hasta donde alcance."
              : datos.financiero.fondoHistorico
              ? "Incluye el fondo recibido antes de ARQENTO, que solo existe en Privado. Las aportaciones normales se comparten con General."
              : "Efectivo real del proyecto — compartido entre General y Privado, nunca partido entre capas."}
          </p>
          <dl className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-3">
            <Dato etiqueta="Total aportado" valor={formatMoney(datos.financiero.fondo.aportado)} />
            <Dato etiqueta="Total aplicado" valor={formatMoney(datos.financiero.fondo.aplicado)} />
            {datos.financiero.fondo.disponible >= 0 ? (
              <Dato etiqueta="Fondo disponible" valor={formatMoney(datos.financiero.fondo.disponible)} />
            ) : (
              <Dato
                etiqueta="Fondo por reponer"
                valor={formatMoney(Math.abs(datos.financiero.fondo.disponible))}
                resaltar
              />
            )}
          </dl>
          {datos.financiero.fondoHistorico && <FondoHistorico resumen={datos.financiero.fondoHistorico} />}
        </Card>
      )}
    </div>
  );
}

// Total estimado al cliente (diciembre 2026): lo que se le ha estimado en
// total, gastos incluidos. «Estimado» arriba solo cuenta trabajos del
// contrato porque es el que consume el contrato; este es el que sirve para
// saber cuánto ha gastado el cliente. La diferencia se muestra aparte para que
// las dos cifras siempre se puedan conciliar.
function TotalEstimadoCliente({ total, trabajos }: { total: number; trabajos: number }) {
  const otros = Math.round((total - trabajos) * 100) / 100;
  return (
    <div className="mt-4 border-t border-[var(--border)] pt-4">
      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Dato etiqueta="Total estimado al cliente" valor={formatMoney(total)} />
        <Dato etiqueta="Trabajos del contrato" valor={formatMoney(trabajos)} />
        <Dato etiqueta="Gastos cobrables, administración de gastos e IVA" valor={formatMoney(otros)} />
      </dl>
      <p className="mt-2 text-xs text-[var(--muted)]">
        Suma completa de todas las estimaciones de esta pantalla (incluye las anteriores a ARQENTO). «Estimado» solo cuenta los trabajos del contrato.
      </p>
    </div>
  );
}

// Fondo recibido antes de ARQENTO (diciembre 2026): cuánto cubrió de las
// estimaciones privadas importadas y cuánto quedó para las nuevas.
function FondoHistorico({ resumen }: { resumen: NonNullable<NonNullable<ControlContractual["financiero"]>["fondoHistorico"]> }) {
  const total = resumen.modalidad === "FONDO_TOTAL_HISTORICO";
  return (
    <div className="mt-4 border-t border-[var(--border)] pt-4">
      <p className="text-xs font-semibold text-[var(--foreground)]">
        Fondo anterior a ARQENTO · {total ? "fondo total histórico" : "saldo disponible al corte"}
      </p>
      <dl className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Dato etiqueta={total ? "Fondo total capturado" : "Saldo al corte capturado"} valor={formatMoney(resumen.aportado)} />
        {total ? (
          <>
            <Dato
              etiqueta={`Aplicado al histórico (${resumen.estimacionesCubiertas} de ${resumen.estimacionesImportadas} est.)`}
              valor={formatMoney(resumen.aplicadoHistorico)}
            />
            <Dato
              etiqueta="Histórico sin cubrir"
              valor={formatMoney(resumen.pendienteHistorico)}
              resaltar={resumen.pendienteHistorico > 0}
            />
          </>
        ) : (
          <Dato etiqueta="Aplicado al histórico" valor="No aplica" />
        )}
        <Dato etiqueta="Disponible para estimaciones nuevas" valor={formatMoney(resumen.disponible)} />
      </dl>
      <p className="mt-2 text-xs text-[var(--muted)]">
        {total
          ? `Las ${resumen.estimacionesImportadas} estimaciones privadas importadas suman ${formatMoney(resumen.importeImportado)} con IVA. Su folio, importe e historial no cambian.`
          : "El saldo al corte ya descuenta las estimaciones importadas: no se aplica a ellas."}{" "}
        No se cuenta como ingreso en Inicio ni en Contabilidad, y General no lo ve.
      </p>
    </div>
  );
}

function Dato({
  etiqueta,
  valor,
  resaltar,
}: {
  etiqueta: string;
  valor: string;
  resaltar?: boolean;
}) {
  return (
    <div>
      <dt className="text-xs text-[var(--muted)]">{etiqueta}</dt>
      <dd
        className={`mt-0.5 text-sm font-semibold tabular-nums ${
          resaltar ? "text-red-600" : "text-[var(--foreground)]"
        }`}
      >
        {valor}
      </dd>
    </div>
  );
}
