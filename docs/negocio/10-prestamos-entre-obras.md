# Préstamos entre obras

> Estado: **entrega 1 implementada** (diciembre 2026, rama `feature/prestamos-obras`).
> Reglas confirmadas por Administración el 3-dic-2026.

## Para qué sirve

Llevar el control que antes estaba en el Excel «CC PRIVADO PRESTAMOS» (hojas
«P.I. S…»): cuando algo de una obra se paga con dinero de otra obra o de una
persona (por ejemplo, los pagos de Mezquital con efectivo de Villas), queda
una deuda entre ellas que después se liquida o se compensa.

Un préstamo **no es gasto ni ingreso**: el costo sigue siendo de la obra que lo
debe (Utilidades no cambia). Solo dice de qué caja salió el dinero y quién le
debe a quién.

## Acceso

- Módulo `control_prestamos` («Préstamos entre obras»). Existe para una
  Empresa solo si Master lo habilita; la migración lo habilita para Grupo
  Conkuali.
- Dentro: **solo Director y Administrador** (ver, capturar, liquidar, cancelar).

## Partes

- **Obras de ARQENTO**: cualquier obra (activa o pausada).
- **Otras partes**, dadas de alta con nombre y tipo: persona (Sergio), cliente
  (Sr. Arturo) u obra fuera de ARQENTO (Rosas VA, Cerradas Valle Alto, Quinta…).
  Lo que Sergio paga por el cliente fuera de las obras (por ejemplo, el seguro
  de los carros) es un préstamo de Sergio al cliente.

## Movimientos

| Movimiento | Qué dice | Efecto |
|---|---|---|
| **Préstamo** | «A prestó a B» (A puso el dinero por B) | B le debe más a A |
| **Liquidación** | «B pagó a A»: transferencia, efectivo o compensación | B le debe menos a A |

Deuda entre dos partes = préstamos − liquidaciones; entre cada par se
compensa y solo queda el neto. El saldo corre continuo, sin hojas por periodo.
Nada se borra: un movimiento equivocado se cancela con motivo (bitácora).

Si un préstamo lleva administración, la administración se captura aparte
como gasto; aquí solo va el dinero prestado.

## Pantalla (/prestamos)

- **Posición de cada parte**: cuánto le deben o cuánto debe.
- **Quién le debe a quién**: saldo neto por par, con **Liquidar** (puede ser
  parcial) y **Ver** (filtra los movimientos de ese par). Al pie, solo si
  ahorra pagos, el **atajo para quedar todos a mano** (cruza deudas entre
  varias partes; informativo). Antes era un recuadro aparte, «Para quedar a
  mano», que repetía la tabla.
- **Movimientos**, agrupados **por mes** (con lo prestado y lo liquidado del
  mes), con filtros por mes, por parte, por par y «Mostrar»: préstamos por
  cobrar, préstamos liquidados, liquidaciones o cancelados.
- **Otras partes**.

## Vista por obra y por cliente (diciembre 2026)

Decisión de Charles: el panel tiene dos vistas, **Por obra** (la de siempre) y
**Por cliente**. La de cliente empieza simple y se entra al detalle.

- Cada obra pertenece a su cliente (Catálogos → Clientes). La parte «cliente»
  de Préstamos (Sr. Arturo) se liga a su cliente y cuenta con sus obras.
  Personas, obras fuera de ARQENTO y obras sin cliente aparecen solas.
- **Posición de cada cliente**: una tarjeta por cliente con lo que le deben o
  debe, sumando todas sus obras contra los demás. Si sus obras se deben entre
  ellas, la tarjeta lo dice aparte («Entre sus obras»).
- **Quién le debe a quién**: cliente contra cliente, ya compensado.
- **Detalle del cliente** (clic en la tarjeta o «Ver detalle»): sus obras con
  su saldo; lo que deben con otros, **obra por obra**, con Liquidar; lo que se
  deben entre sus propias obras, con Liquidar; y «Ver todos sus movimientos».
- Los préstamos entre obras del mismo cliente no cuentan contra otros
  clientes, pero siguen existiendo y se liquidan obra por obra, igual que en
  la vista Por obra. La liquidación siempre es entre dos partes concretas.

## Liquidar un préstamo en particular (diciembre 2026)

Cada préstamo vigente muestra **«Por cobrar»**, **«Falta $…»** o **«Liquidado»**
y, si le falta algo, el botón **Liquidar**: registra una liquidación ligada a
ese préstamo (quién paga y quién recibe salen del préstamo; puede ser parcial,
nunca más de lo que le falta). La liquidación muestra «Abona a: …».

Cómo se calcula lo que le falta a cada préstamo (cuadra con el saldo del par):

1. Una liquidación ligada a un préstamo abona a ese préstamo.
2. Lo demás se compensa dentro del par: las liquidaciones del par (las de
   «Liquidar» en «Quién le debe a quién») y los préstamos en sentido contrario.
   Cubren primero los **préstamos más antiguos**; lo que queda debiendo son
   los más recientes.

Por eso un préstamo puede aparecer «Liquidado» sin una liquidación propia:
quedó compensado con préstamos en sentido contrario o con una liquidación
del par.

- Un préstamo con liquidaciones ligadas no se cancela: primero se cancelan
  sus liquidaciones.
- Si un préstamo del Reporte General se reemplaza (al editar los préstamos
  de la obra), sus liquidaciones pasan al préstamo nuevo del mismo acreedor;
  si ya no hay o no alcanza, no se guarda el cambio.

## Desde el Reporte General

Cada obra (vista Por obra) tiene al final de sus pagos el botón **«Registrar
préstamos de esta obra»** (solo Director y Administrador con el módulo):

- Lista los pagos de la obra en la semana ya **liquidados o con fondo puente**.
- En cada uno se elige **«Se pagó con dinero de:»**; por omisión, su propio
  dinero (no es préstamo). Se pueden seleccionar varios y aplicar el mismo
  origen, o **dividir** un pago entre varios (ej. $12,000 Asador Guadalupe,
  $100 Sergio y $50 Villas).
- Al guardar se crea **un préstamo por quien puso el dinero**, ligado a sus
  pagos, con fecha del fin de la semana. Volver a guardar sin cambios no hace
  nada; con cambios, lo anterior se cancela (con motivo) y queda lo nuevo.
- Si la obra ya tiene préstamos de esa semana capturados a mano (por ejemplo,
  la carga inicial), se avisa para no registrarlos dos veces.
- La tarjeta de la obra muestra el resumen («2 pagos con préstamo · Villas $…»).

## Gasto pagado por otra obra (diciembre 2026)

Decisión de Charles, por el material de La Noria que Mezquital pagó para Villas.

- Al registrar un gasto, en **«¿Quién pagó?»** está la opción **«Otra obra
  (préstamo)»**. Solo la ven Director y Administrador con el módulo de
  Préstamos. El Supervisor no elige: su gasto siempre lo pagó él.
- El gasto se registra en la obra que lo usa y se cobra a **su** cliente,
  según su tratamiento (cobrable, solo Privado, no cobrable). No genera
  reposición para nadie.
- **Al aprobarlo** se crea el préstamo de la obra que pagó a la obra del gasto,
  por el mismo monto y con la fecha del gasto. Su origen es «Gasto», y su
  concepto, la descripción del gasto.
- El préstamo no se cancela por separado: **se cancela el gasto** y con él su
  préstamo, con bitácora. Si el préstamo ya tiene liquidaciones, no se cancela
  el gasto hasta cancelarlas.
- No aplica a la misma obra, a la oficina ni a gastos de empresa.
- Los préstamos de La Noria anteriores a esta opción se capturaron a mano.
  No se vuelven a generar.

### Gasto pagado por una persona (24-dic-2026)

Decisión de Charles, por gastos de obra que pagó Javi con su dinero.

- La opción se llama ahora **«Otra obra o persona (préstamo)»**. La lista trae
  primero las **personas** y otras partes activas de Préstamos que no son obra
  (Javi, Sergio, Sr. Arturo…) y después las **obras**.
- Al aprobar el gasto se crea el préstamo **de esa persona a la obra del
  gasto** («presta Javi → la obra»), con las mismas reglas que el de otra obra:
  mismo monto y fecha, origen «Gasto», sin reposición para nadie, y se cancela
  junto con el gasto.
- Una persona nueva se da de alta primero en Préstamos entre obras (Partes).

## Carga inicial (3-dic-2026)

- **Saldo al corte del 13-nov-2026** (hoja «P.I. S-44 - 46»), un saldo por par.
- **Préstamos de S47 a S49** del Reporte General en Excel (celdas naranjas y
  comentarios «PRESTA …»), con estas aclaraciones: Andrés $3,500 (S48) lo prestó
  Villas; el Jerez (S47) y la «Rep. gastos Sergio» (S48) son el mismo dinero
  (cuenta una vez); Víctor Gallegos (S47) $12,150 = $12,000 Asador Guadalupe +
  $100 Sergio + $50 Villas; La Noria (Villas S47) y la propina (Vistancia S47)
  ya estaban saldados; los $3,500 de «detalles de Lomas» son de Lomas del Sur.

## Pendientes (entrega 2)

- En Gastos y Órdenes de compra: «Lo pagó otra obra» crea el préstamo.
- Reemplazar el «fondo puente» del Reporte General por «pagado con dinero de».
