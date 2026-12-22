# Utilidades por obra

> Estado: **implementado** (diciembre 2026, rama `feature/utilidades-obra`).
> Reglas confirmadas por Administración el 3-dic-2026.

## Para qué sirve

Saber cuánto ganó realmente cada obra y cuánto puede cobrar el dueño (Sergio)
de su utilidad. Antes se hacía a mano: del pago del cliente Priv. se restaba
todo lo gastado en la obra (mano de obra, gastos, administración…).

Es una vista **de caja (efectivo)**, distinta del Estado de Resultados de
Contabilidad (que es devengado y depende de «Incluido en contabilidad»).

## Acceso

- Módulo `utilidades`. Existe para una Empresa solo si Master lo habilita
  (Portal Master → Empresas → Módulos). La migración lo habilita para Grupo
  Conkuali.
- Dentro: **solo Director y Administrador**, con Vista privada activa y la
  capacidad Privada de la Empresa (muestra cobros Priv. y márgenes). Supervisor
  y Master no lo ven, tampoco en el servidor.

## Fórmulas (lib/utilidades/calculo.ts)

| Cifra | Cálculo |
|---|---|
| **Cobrado (sin IVA)** | Cobro real de cada estimación emitida: pagos directos y fondo **aplicado**, de ambas capas, vigentes. Se quita el IVA en la proporción IVA/total de la capa real (Privado emitida si existe, si no Operativo). |
| **Pagado** | Pagos aprobados del Reporte General de la obra **liquidados o con fondo puente**, por lo realmente pagado (`montoPagado`; si no hay, el importe), más los gastos aprobados que **la empresa pagó directo** (sin reposición a nadie ni orden de compra). |
| **Utilidad real** | Cobrado sin IVA + saldo inicial cobrado − pagado − saldo inicial pagado. |
| **Disponible** | max(utilidad real, 0) − retiros vigentes. Una obra en negativo no tiene disponible y no resta a las demás; un retiro de más sí deja el disponible en negativo. |
| **Por cobrar** | Saldo de las estimaciones emitidas, sin IVA. |
| **Por pagar** | Pagos aprobados del Reporte General pendientes de pago. |
| **Proyectada** | Utilidad real + por cobrar − por pagar. Solo informativa. |
| **Margen** | Utilidad real / ingreso neto. |

Categorías del pagado: mano de obra (cortes), gastos (reposiciones, órdenes de
compra, gastos pagados directo), administración interna, nómina y otros
(manuales). Un saldo trasladado toma la categoría del pago original.

Decisiones confirmadas (3-dic-2026):

1. El IVA **no** es utilidad: se descuenta de lo cobrado.
2. Un depósito al fondo del cliente cuenta como cobrado **solo cuando se
   aplica** a una estimación.
3. Los retiros de Sergio se registran **solo en Utilidades**; no generan pago
   en el Reporte General.
4. Obras migradas de Excel: **saldo inicial capturable**.

No cuentan: Gastos de Empresa (oficina), lo pendiente de pago, pagos
rechazados/cancelados, cobros cancelados.

## Pantallas

- **/utilidades** — tarjetas (cobrado, pagado, utilidad real, disponible) y
  tabla por obra. Por defecto solo obras activas; un enlace muestra pausadas y
  cerradas. Las obras con histórico incompleto se listan aparte y no se suman.
- **/utilidades/[obra]** — de dónde sale la utilidad, disponible y
  proyección, cobros por estimación (con **Registrar pago**), pagos por
  semana, saldo inicial y retiros.

### Registrar pago del cliente

Usa el mismo registro que Cliente / Cliente Priv. (`registrarPagoEstimacion`:
saldo de la capa real, pagos parciales, bitácora). Cuenta receptora,
comprobante y factura se completan después desde Contabilidad.

### Retiros de utilidad (`RetiroUtilidad`)

Fecha, monto, forma de pago y nota. Si el monto pasa el disponible, la
pantalla avisa pero permite registrarlo. Nunca se borra: se cancela con motivo.
Alta y cancelación quedan en la bitácora.

### Saldo inicial (`SaldoInicialUtilidad`)

Uno por obra: cobrado sin IVA y pagado antes de ARQENTO, con fecha de corte y
nota. Cada corrección queda en la bitácora con el valor anterior. Como
referencia se muestra la suma (sin IVA) de las estimaciones importadas con
fecha de pago.

Una obra se marca **histórico incompleto** (y no se suma a los totales)
cuando tiene estimaciones importadas o semanas de histórico importado y aún no
tiene saldo inicial. Una obra que empezó fuera de ARQENTO sin importación (por
ejemplo, MISSISSIPPI) no se detecta sola: se le captura su saldo inicial desde
su detalle («¿Esta obra tuvo cobros o pagos antes de ARQENTO?»).

## Pendientes

- Elegir un corte a una semana pasada (hoy siempre es al día).
- PDF/Excel del resumen.

## Fondo por cliente (diciembre 2026)

Si el cliente tiene **fondo para todas sus obras** (doc 04 §49.23), sus estimaciones se pagan solas con su fondo al emitir. Así cuentan como cobradas en la utilidad de cada obra sin registrar el cobro una por una.
