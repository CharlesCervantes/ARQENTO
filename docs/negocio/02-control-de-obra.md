# Proceso: Control de Obra y Módulos de Soporte

## Control de Obra (dos versiones sincronizadas)

Todo proyecto requiere **dos versiones paralelas**, sincronizadas en tiempo real:
1. **Versión supervisor** — cantidades y avance, sin precios reales.
2. **Versión privada** — precios reales, solo Charles y Sergio.

### Avance de obra como módulo único (diciembre 2026)

Contrato General, Contrato General Priv. y Avance de obra se unieron en
**Avance de obra**. Sus rutas viejas (`/contrato/...`) redirigen ahí.

- Ahí se captura el avance de la semana y, quien administra la obra
  (Administrador/Director), agrega y edita partidas y conceptos: clic en el
  concepto para editarlo, «+ Agregar concepto» dentro de cada partida y
  «+ Agregar partida» al final. El Supervisor sigue proponiendo y su
  propuesta queda por aprobar (hasta la Entrega 3).
- Arriba se muestra el monto del contrato general y, con Vista privada, el
  del privado.
- **Con Vista privada:**
  - columna **P.U. Priv.** (sin administración, con su % debajo);
  - enlace «Datos privados» en cada concepto, para editar lo privado;
  - conceptos y partidas solo privados con su etiqueta;
  - la captura del **estimado privado de la semana**, que antes estaba en
    Cliente Priv.
- Todo lo privado se decide en el servidor: sin permiso privado no se
  consulta ni se manda al navegador.

### Conceptos y partidas solo privados (diciembre 2026)

Un concepto (`Concepto.soloPrivado`) o una partida (`Partida.soloPrivado`)
puede existir **solo en la versión privada**. Caso que lo originó: el
mobiliario de MEZQUITAL PA, aditiva que se cobra al cliente en Cliente Priv. y
no debe aparecer en el general.

- **Nunca** aparece en Contrato General ni en Cliente General, ni para el
  Administrador, y no cuenta en el monto de contrato del general.
- Sí aparece con la Vista privada (etiqueta «Solo privado») y en Cliente
  Priv., donde cuenta normalmente.
- En Avance de obra y Contratistas solo lo ve quien tiene permiso privado
  (Administrador o Director con Vista privada). El Supervisor no lo ve, no
  puede capturarle avance, no puede proponer en una partida solo privada y no
  ve su asignación a contratista.
- **Alta:** con la Vista privada, al agregar una partida o un concepto se
  pregunta «¿Para quién es?» (contrato general / solo privado); la respuesta
  es obligatoria. Todo concepto de una partida solo privada nace solo
  privado.
- Un concepto solo privado captura su **P.U. privado** y su **P.U. de
  contratista**, con lo que se le puede asignar contratista.

## Ciclo operativo semanal (lunes a sábado)

Tareas asignadas por día a Charles y Andrés (ver calendario de actividades documentado
en sesión). Resumen:
- Charles: cortes de estados de cuenta, cotización de materiales, entrega de
  estimaciones a clientes, actualización del Reporte General, corte con Sergio para
  reponer gastos.
- Andrés: actualización real de pagos vs. estimaciones, requisición de materiales
  (a más tardar martes temprano), levantamiento de materiales reales, entrega de
  pre-estimaciones de contratistas, supervisión detallada de obra, actualización de
  programas de obra, listado de pendientes administrativos, revisión de contratos.

## Reporte General — sistema de estatus (4 colores, exclusivo)

- **Neutral** = sin movimiento aún.
- **Rojo** = confirmado, pendiente de pago.
- **Naranja** = pagado usando fondos de Sergio o de la empresa como puente.
- **Verde** = liquidado por completo.

El Reporte General consolida: proyectos formales, obras momentáneas (con reporte
simplificado del supervisor) y una partición "Oficina" para gastos administrativos
generales.

> Nota: la estructura real del Reporte General (entidades Contratista / Proveedor /
> Administración, columnas por semana, etc.) está detallada en
> `03-modulo-reporte-general.md`.

## Recibo de Pago

- Se genera **después** de que Sergio aprueba una estimación.
- Flujo actual (Opción A): se imprime, se firma físicamente, se escanea y se sube
  como evidencia.
- **Folios únicos a nivel compañía** (no por proyecto).
- Aplica a: contratistas formales, jornaleros informales, y pagos
  administrativos/honorarios (estos últimos requieren validación de lenguaje legal
  antes de usarse en producción).
- Se requiere historial acumulado de pagos por contratista.

## Control de Préstamos

Módulo documentado — pendiente de detallar en próxima sesión si aplica.

## Gastos Semanales

- Supervisores suben foto de ticket/factura con: monto, método de pago (tarjeta
  de la empresa → requiere factura formal; o tarjeta personal → se repone en
  efectivo), y comentario explicativo.
- **Charles debe autorizar cada gasto** antes de que entre al Reporte General en
  estatus rojo.

## Requisición de Materiales

1. Supervisor genera la orden de compra el **lunes**.
2. Charles cotiza el mismo día.
3. Sergio paga durante la semana.
4. Se refleja en Control de Obra **solo después de confirmado el pago** (no antes).

> **Especificación detallada del módulo:** la estructura completa de proyectos,
> Control Contractual Cliente, Estimación Cliente, contratos y estimaciones de
> contratistas, partidas, conceptos, aditivas, versiones normal/privada y
> generación de reportes se documenta en `04-modulo-control-de-obra.md`.
>
> Este documento (`02-control-de-obra.md`) conserva únicamente la visión general
> del proceso y su relación con los demás módulos.
