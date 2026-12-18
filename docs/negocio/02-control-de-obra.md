# Proceso: Control de Obra y Módulos de Soporte

## Control de Obra (dos versiones sincronizadas)

Todo proyecto requiere **dos versiones paralelas**, sincronizadas en tiempo real:
1. **Versión supervisor** — cantidades y avance, sin precios reales.
2. **Versión privada** — precios reales, solo Charles y Sergio.

### Avance de obra y Avance de obra Priv. (diciembre 2026)

Contrato General y Contrato General Priv. se unieron al avance en dos
pantallas. Sus rutas viejas (`/contrato/...`) redirigen a Avance de obra.

- **Avance de obra:**
  - se captura el avance de la semana;
  - quien administra la obra (Administrador/Director) agrega y edita partidas
    y conceptos del contrato general: clic en el concepto para editarlo,
    «+ Agregar concepto» en cada partida y «+ Agregar partida» al final;
  - el Supervisor también agrega partidas y conceptos (ver «Conceptos nuevos
    del Supervisor»).
  - **Nunca muestra nada privado, ni con la Vista privada.**
- **Arriba de las dos pantallas**, el mismo cuadro grande con las cifras de su
  capa: contrato sin administración, administración (% y monto), total,
  estimado acumulado, por ejercer y % de avance. El Supervisor ve el del
  contrato general; el privado solo con permiso privado.
- **Partidas:** siempre empiezan cerradas. Las que tienen movimiento en la
  semana llevan la etiqueta «● N con movimiento», y dentro, los conceptos con
  movimiento se resaltan en verde clarito.
- **Avance de obra Priv.** (solo con permiso privado):
  - hereda partidas, conceptos, cantidades y avance del normal;
  - la **cantidad de la semana** de un concepto general es la cantidad
    privada: hereda la física (gris) y se puede ajustar (verde si es mayor,
    rojo si es menor). Guardarla igual a la física vuelve a heredar. Solo
    cambia lo que se estima al cliente en Cliente Priv., nunca el avance
    físico, los contratistas ni sus pagos;
  - si el acumulado privado pasa el **total contratado privado**, se marca en
    naranja y al guardar ese total se amplía solo (como aprobar un excedente
    en el general; en Privado no hay aprobación). Queda en la bitácora;
  - «Importe fijo…» en el renglón permite cobrar un monto exacto esa semana,
    con motivo;
  - solo se cambia mientras la semana lo admite (no histórica y sin la
    estimación privada emitida);
  - lo que se agrega aquí es **solo privado**, sin preguntar;
  - los conceptos solo privados capturan aquí su avance físico, con
    aprobación.
- **P.U. privado:** se edita con un clic. **Gris** = igual al del contratista
  (heredado); **verde** = subido a mano; **rojo** = bajado a mano. Nunca sube
  solo; el % de administración se aplica al estimar y no se muestra debajo del
  P.U. Guardarlo igual al del contratista lo deja heredado; vacío también.
- Todo lo privado se decide en el servidor: sin permiso privado no se consulta
  ni se manda. El resumen de cierre de semana tampoco muestra conceptos solo
  privados a quien no tiene ese permiso.

### Resumen de la semana y cierre pendiente (diciembre 2026)

- **Resumen de la semana**, al final de Avance de obra y de Avance de obra
  Priv.: además de los conteos, la lista de **contratistas que participan esa
  semana** con el monto que recibirían por su avance aprobado, y aparte
  «+ $X por aprobar» si hay avance capturado sin aprobar, con el total de la
  semana.
- **Proyectos:** el indicador **«Cierre pendiente · S49»** marca las obras con
  avance aprobado en una semana (la actual o anteriores) que aún no se cierra.
  En tarjetas va debajo del estado; en lista, en la columna Estado. Lo ve
  también el Supervisor, en sus obras.
- **Proyectos:** el indicador **«Por emitir · S48, S49»** marca las semanas
  ya cerradas cuya estimación sigue en borrador con importe (un borrador sin
  importe no se puede emitir y no se avisa; tampoco una obra con estimaciones
  bloqueadas ni una semana histórica migrada). Va junto a «Cierre pendiente» y
  lleva a la estimación General, o a la Privada si la primera semana solo
  tiene pendiente la Privada. La Privada solo cuenta con Vista privada activa.
  Solo lo ven Administrador y Director (quienes emiten). Diciembre 2026.
- **Proyectos:** el indicador **«N gastos por aprobar»** va junto a «N avances
  por aprobar», aunque la obra muestre otro motivo (por ejemplo, un pago
  pendiente). Lleva a Gastos de la obra. Solo lo ven quienes aprueban gastos.
- **Proyectos:** recuerda por usuario la última vista elegida (Tarjetas o
  Lista).
- **Menú de la obra:** Avance de obra Priv. y Cliente Priv. van en naranja.

### Conceptos nuevos del Supervisor (diciembre 2026)

El Supervisor agrega partidas y conceptos desde Avance de obra con los mismos
datos que tenía la propuesta (descripción, unidad, cantidad, P.U.). Existen de
inmediato como **por aprobar** (`aprobacion = PENDIENTE`, con quién los
agregó) y les puede capturar avance de la semana.

- **Aprobar:** Administrador o Director, en un solo paso. Con avance, el
  botón «Aprobar concepto y avance» aprueba los dos (con la misma regla de
  excedente de siempre); sin avance, «Aprobar concepto». Antes pueden corregir
  los datos con un clic en el concepto. Aprobar un concepto aprueba también su
  partida si era nueva.
- **Rechazar:** con motivo. El concepto queda cancelado y su avance rechazado;
  la historia se conserva. Rechazar una partida nueva rechaza sus conceptos
  pendientes (no si ya tiene alguno aprobado).
- **Mientras está por aprobar:** no cuenta en el monto del contrato, no se
  asigna a contratistas, no entra a Cliente General ni Cliente Priv. y la
  semana no se puede cerrar. El aviso del menú de Avance de obra lo marca.
- **El Supervisor** corrige o retira lo suyo solo mientras siga por aprobar.
  Nunca agrega en una partida solo privada, y la bitácora que ve no trae
  campos privados.
- **Leyenda «Nuevo»:** Admin y Director la ven en los conceptos creados esa
  semana (a la siguiente ya no sale). El botón «Nuevos esta semana (N)»
  filtra lo nuevo y lo por aprobar, aunque no tenga avance.
- Las propuestas del formato anterior que quedaban pendientes se siguen
  resolviendo con sus botones de siempre; ya no se crean nuevas.

#### Contratista del concepto nuevo (diciembre 2026)

- **Al agregar el concepto**, el Supervisor puede elegir contratista
  (opcional) entre los que tienen contrato activo en esa obra. Si un
  contratista tiene más de un contrato en la obra, se elige el contrato. Solo
  se puede si el concepto tiene P.U. y no es de la partida de materiales.
- **Mientras está por aprobar** el contratista queda *propuesto*
  (`Concepto.contratoPropuestoId`): Admin y Director lo ven debajo del P.U.
  («NOMBRE · propuesto»), pero no cuenta en el contrato del contratista.
- **Al aprobar** (con «Aprobar concepto» o «Aprobar concepto y avance») se
  crea la asignación real, con la cantidad y el P.U. vigentes al aprobar (si
  se corrigieron antes, con los corregidos), y queda en la bitácora.
- **Al rechazar** se quita el concepto y su contratista propuesto. El botón
  «Rechazar» abre una ventana de confirmación que dice qué se quita y pide el
  motivo (también al rechazar una partida nueva).
- **Lista debajo de «Sin contratista»** en Avance de obra y Avance de obra
  Priv. (Administrador, Director y Supervisor): en un concepto aprobado,
  elegir lo asigna de inmediato (mismas reglas que en Contratistas); en uno
  por aprobar, propone, cambia o quita el contratista propuesto. Cambiar una
  asignación ya hecha sigue siendo desde Contratistas.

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
- **Alta:** se agregan en Avance de obra Priv., donde todo lo nuevo es solo
  privado.
- Un concepto solo privado captura su **P.U. privado** (obligatorio) y su
  **P.U. de contratista** (opcional), con lo que se le puede asignar
  contratista.
- **Solo para cobrar** (diciembre 2026): si el P.U. de contratista se deja
  vacío o en 0 y no tiene contratista asignado, el concepto solo se le cobra
  al cliente y no se le paga a nadie. Muestra «Sin contratista», su avance
  aprobado no genera corte y no impide cerrar la semana ni emitir la
  estimación. Su P.U. privado no puede quedar vacío (no hay de dónde
  heredarlo).
- **Borrar desde Avance de obra Priv.** (diciembre 2026): al hacer clic en el
  concepto, «Borrar concepto» con motivo obligatorio. Si el concepto también
  está en el general, se avisa que se borra también de Avance de obra,
  Contrato General y Cliente. Si ya tiene avance acumulado (capturado,
  estimado, en un corte o en una estimación emitida) **no se deja borrar**.
  Sin acumulado se borra por completo (o queda cancelado si tenía otro
  historial, como un contratista asignado). Queda en bitácora con el motivo.
- **Por cualquier camino** (Contrato General, Avance de obra o Priv.): un
  concepto con avance capturado (por aprobar o aprobado) en una semana que
  sigue abierta no se borra ni se cancela. Antes había que hacerlo a mano:
  cancelado, ese avance quedaba invisible y bloqueaba el cierre (caso
  MISSISSIPPI, diciembre 2026). Primero se rechaza o se quita la cantidad.
- El concepto «solo para cobrar» calcula su **Monto** en Avance de obra Priv.
  con su P.U. privado.

### Contratos de contratista solo privados (diciembre 2026)

Caso que lo originó: IRIS AIMEE en MISSISSIPPI. Su contrato solo tenía un
concepto solo privado, pero el contratista aparecía en Avance de obra general.

- **Alta:** en Contratistas → «+ Agregar contratista», el Administrador y el
  Director ven la palomita **«Solo privado»** (`ContratoContratista.soloPrivado`).
  El Supervisor no la ve.
- Se puede marcar o quitar después desde la tarjeta del contratista
  («Marcar como solo privado» / «Quitar "solo privado"»), con bitácora. Para
  marcarlo, todos sus conceptos asignados deben ser solo privados.
- Un contrato solo privado **solo lleva conceptos solo privados**. Un contrato
  normal sigue aceptando de los dos tipos.
- **Avance de obra (general):** nunca lo ofrece al asignar contratista ni al
  agregar un concepto, ni siquiera al Administrador. Se asigna desde Avance de
  obra Priv., donde aparece como «(solo privado)» y solo para conceptos solo
  privados.
- **Contratistas y resumen del cierre de semana:** solo lo ve quien tiene
  permiso privado. El Supervisor no ve su tarjeta ni su corte.
- **Resumen de la semana en Avance de obra (general) y en Cliente:** no
  muestra contratistas, montos ni conteos de conceptos solo privados, ni
  siquiera al Administrador. Ese desglose solo sale en Avance de obra Priv.
  Si un concepto solo privado impide cerrar la semana (por estar sin
  contratista o pendiente de aprobar), el aviso sí aparece también en la vista
  general, para que el botón «Cerrar semana» no falle sin explicación.
- El contratista sigue en el catálogo de contratistas de la empresa (lista
  «Contratista existente» al dar de alta uno), porque puede tener contratos
  normales en otras obras.
- El Reporte General solo lo ven el Director y el Administrador, así que ahí
  no cambia nada.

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
