# Documentación de Proceso — Módulo "Reporte General"
**Grupo Conkuali — Sistema de Administración de Pagos Semanales**
Versión 1.0 — para revisión de Charles antes de diseño técnico

> **Nota de arquitectura (ver `/docs/arquitectura/00-decisiones-fundamentales.md`):**
> el sistema es multi-tenant desde el día 1. Todas las entidades descritas aquí
> (Proyecto, Beneficiario, Movimiento Semanal, etc.) pertenecen a una Empresa.
> Conkuali es la primera empresa (tenant), no un caso especial.
>
> **Versión 2 de esta sección (revisada en sesión de diseño técnico, agosto 2026):**
> el modelo de datos se refinó respecto a la v1 de este documento — ver sección 2.
> Implementado en `prisma/schema.prisma`.

---

## 1. Propósito del módulo

Digitalizar el "Reporte General" que hoy vive en Excel: el registro semanal de pagos
(contratistas, proveedores/servicios y administración/sueldos) por proyecto, con su
resumen consolidado, evitando la mezcla actual de datos y comentarios en una sola celda.

---

## 2. Entidades principales

### 2.1 Proyecto (Obra)

| Campo | Descripción |
|---|---|
| Nombre | Ej. MISSISSIPPI, VILLAS HERRADURA |
| Tipo | `Formal` / `Momentánea` (reporte simplificado del supervisor) / `Oficina` (partición de gastos administrativos generales — no es una obra real, pero entra al Reporte General igual que una obra) |
| Estatus | `Activo` / `Pausado` / `Cerrado` / `Cancelado` |
| Fecha de inicio / cierre | Para historial |

**Reglas de estatus (confirmadas por Charles):**
- **Activo** → visible en la vista principal, opera con normalidad.
- **Pausado** → sigue visible igual que un activo, pero marcado visualmente como pausado. Se **detiene** la generación automática de renglones semanales hasta reactivarse.
- **Cerrado** → pasa a un histórico; se puede seguir consultando pero ya no aparece en la vista operativa del día a día.
- **Cancelado** → estatus adicional para proyectos que no se concluyeron (distinto de "cerrado" porque cerrado implica que sí se terminó).

**Formulario de proyecto (diciembre 2026):** Nuevo proyecto y Editar proyecto usan el mismo formulario, con las mismas etiquetas, orden y validaciones. Secciones:
1. Datos del proyecto (incluye Supervisor responsable, salvo en Oficina).
2. Contrato General (esquema y porcentajes, con las mismas reglas en ambas pantallas).
3. Administración interna (ver 2.6.2; solo Administrador/Director, salvo en Oficina).
4. Descripción y notas.

Al editar se conservan los bloqueos del esquema contractual cuando ya hay información de contrato. Se retiró «Imagen de portada» de ambos formularios. Las imágenes ya guardadas y sus archivos se conservan; ninguna pantalla las muestra hoy.

---

### 2.2 Beneficiario — identidad única de a quién se le paga

Unifica Contratista/Proveedor/Administración en un solo concepto para evitar duplicar
a la misma persona o empresa varias veces. Todo Beneficiario tiene un **tipo**
(`Contratista` / `Proveedor` / `Administración`) que determina cómo aparece organizado
en el Reporte General.

No tiene relación con `Usuario` (login del sistema) — son conceptos independientes
aunque correspondan a la misma persona real (ej. Charles inicia sesión como Usuario,
pero cobra sueldo como Beneficiario tipo Administración).

- **Proveedor** (datos que no cambian de una obra a otra): Giro, Vendedor, Teléfono,
  Crédito y Cuenta bancaria — estos dos últimos **solo informativos, no afectan
  cálculos** (confirmado).
- **Administración** (datos biográficos): N.S.S., fecha de nacimiento.

---

### 2.3 Participación del Beneficiario en un Proyecto — *pieza clave del rediseño*

Un mismo Beneficiario puede participar en **varias obras a la vez**, cada una con su
propio contrato/puesto/saldo — nunca se mezclan salvo que se pida explícitamente un
total global. Aquí vive todo lo que depende de la combinación beneficiario+obra:

| Campo | Aplica a | Descripción |
|---|---|---|
| Concepto / especialidad | Contratista | Ej. "Obra Civil", "Electricidad" |
| Contrato | Contratista | Monto total contratado en **esa** obra |
| Puesto | Administración | Puede variar según la obra asignada |
| Sueldo / Sueldo variable | Administración | — |
| Fecha de ingreso | Administración | A esa obra específica |

Para un contratista:
- **Monto contractual vigente** = Contrato + Aditivas autorizadas (ver 2.4) **de esa obra**
- **Pagado** = acumulado de Movimientos Semanales `Aprobados` **de esa obra** (no manual)
- **Saldo** = Monto contractual vigente − Pagado, **por obra**

Una vista "global" del beneficiario (ej. "cuánto se le debe a Juan sumando todas sus
obras") se calcula sumando todas sus participaciones — no es un campo guardado.

---

### 2.4 Aditivas

Trabajo fuera del alcance contratado original. Pertenecen a la participación del
beneficiario en un proyecto específico (no al beneficiario en general), porque el
mismo contratista puede tener aditivas distintas en cada obra.

**Flujo confirmado:** el Supervisor (Andrés) la solicita → el Director (Sergio) debe
autorizarla → **solo una aditiva autorizada aumenta el monto contractual vigente**.
Se conserva historial completo (monto, descripción, quién la solicitó, quién la
autorizó, fechas) — nunca se convierte en un número editable a mano sobre el contrato.

*(Nota: la mecánica de precio unitario/cantidad y su relación con la versión privada
de Control de Obra se resuelve en ese módulo, no aquí — ver sección 7.)*

---

### 2.5 Semana

Compartida por todas las obras de la empresa — el ciclo semanal de pagos es a nivel
compañía, no por proyecto.

| Campo | Descripción |
|---|---|
| Número / Año | Ej. Semana 32, 2026 |
| Fecha inicio / fin | |
| Estado | `Abierta` / `Cerrada` |

---

### 2.6 Movimiento Semanal — *rediseño clave*

Aplica a Contratista, Proveedor y Administración por igual, vía la participación del
beneficiario en el proyecto (2.3). **Reemplaza la columna ambigua "Comentario y/o
Estimación" del Excel actual**, separando el reporte de gasto real de las notas de
contexto. Único por participación+semana — nunca se duplica un registro, siempre se
edita el existente.

| Campo | Descripción |
|---|---|
| Semana | Referencia a la semana correspondiente |
| Monto entre semana / fin de semana | Los importes reales |
| **Estado de aprobación** | `Pendiente de validación` / `Aprobado` / `Rechazado` / `Pospuesto a siguiente semana` / `Cancelado` — el flujo de "¿esto ya es oficial?" |
| **Estado de pago** | `Sin movimiento` (Neutral) / `Pendiente de pago` (Rojo) / `Pagado puente` (Naranja) / `Liquidado` (Verde) — el color del Reporte General (`02-control-de-obra.md`). Solo aplica una vez que el estado de aprobación es `Aprobado` |
| Cubierto por fondo puente | Sí/No + quién lo puso (Sergio, o fondos de la empresa) — bandera para el futuro módulo de Préstamos/Reposiciones; se conserva aunque el movimiento ya esté `Liquidado` |
| Enviado por | Usuario |
| Aprobado por | Usuario |
| Fechas de envío / aprobación | |

**Estos dos estados van separados a propósito — no se mezclan en un solo campo:**

**Flujo de aprobación (confirmado):**
- Lo captura el **Supervisor** (Andrés) → nace `Pendiente de validación`. **No entra a
  ningún total oficial del Reporte General hasta que se apruebe.**
- Lo captura directamente el **Administrador** (Charles) o el **Director** (Sergio) →
  nace ya `Aprobado`, porque son quienes validan y administran el Reporte General.

Todos los totales (pagado, saldo, resumen semanal, resumen por obra) se calculan
**solo con movimientos en estado de aprobación `Aprobado`**.

### 2.6.1 Liquidar con monto pagado (diciembre 2026)

El modal **Liquidar pago** pide **Monto pagado**, precargado con el saldo pendiente, además de fecha, método, referencia y notas. Aplica a todo pago que se liquida desde el Reporte General.

- **Igual al pendiente:** liquida.
- **Mayor:** liquida y registra el monto completo que salió. El importe original no cambia y la diferencia queda visible (ej. pendiente $2,850.00, pagado $2,900.00, diferencia $50.00, saldo $0.00).
- **Menor:** antes de guardar muestra pendiente, pagado y diferencia, y ofrece:
  - **Liquidar con este monto:** registra lo pagado y cierra el saldo por decisión del usuario. La diferencia queda en el historial, no como dinero pagado.
  - **Pasar saldo a la siguiente semana:** registra lo pagado y crea un movimiento «Saldo trasladado» Pendiente de pago por la diferencia, ligado al original. Va a la semana siguiente a la fecha de pago (el día de calendario capturado), y como mínimo a la siguiente a la del movimiento original. Si esa semana está marcada como cerrada, pasa a la primera abierta después. Si ese saldo se vuelve a pagar por menos, puede trasladarse otra vez. (Confirmado el 30-nov-2026.)
  - **Cancelar:** regresa al formulario sin guardar.
- Reposiciones (confirmado): igual o mayor se liquidan como siempre (abono final por el saldo). Para pagar menos se conserva el flujo de abonos parciales: el modal lo indica con un enlace a Proyecto → Ejecución → Gastos → Reposiciones → «Registrar abono»; el saldo queda pendiente en la reposición.
- El servidor valida monto positivo con hasta dos decimales y el saldo vigente al guardar. Pago, decisión y traslado se registran en una sola transacción. Reintentar no paga ni traslada dos veces.
- **Detalle del pago** (Estado → «Ver pago» / «Pagado $…»): importe original, monto pagado, diferencia, saldo pendiente y a qué semana pasó el saldo.
- **Totales:** un movimiento liquidado con monto cuenta en la columna y en los totales por lo que realmente se pagó. Así un saldo trasladado aparece una sola vez, en la semana a la que pasó. Inicio (dinero que salió) y el «Pagado acumulado» de los recibos de contratistas usan el monto real.
- **Contratistas en el Reporte General:**
  - **Acumulado aprobado:** importe de los cortes aprobados, pagados o no. Es lo que se resta al contrato vigente para el **Saldo**; el cálculo del saldo no cambió.
  - **Pagado acumulado:** dinero efectivamente pagado por sus cortes, incluidos los abonos (saldos trasladados ya liquidados) y lo pagado de más. Un saldo trasladado cuenta solo cuando se liquida, y lo pagado del corte original se cuenta una sola vez. Los cortes liquidados antes de este cambio cuentan por su importe registrado. Lo pendiente, lo cerrado sin pagar y los fondos puente no cuentan.
- Los movimientos liquidados antes de este cambio no tienen monto registrado: se toman por su importe.
- **Recibo del contratista con pago parcial (confirmado el 11-dic-2026):**
  - El recibo sigue siendo la estimación completa: «Total de esta estimación» y la leyenda no cambian.
  - Debajo se muestra lo realmente pagado, en negritas: «Pagado en esta liquidación». También se muestra qué pasó con la diferencia: «Saldo pendiente (se paga en la semana N)», «Diferencia no pagada (saldo cerrado)» o «Pagado de más».
  - Si se pagó exacto o todavía no se paga, el recibo se ve igual que antes.
  - El pago se lee en vivo del movimiento, así que un recibo generado antes de liquidar ya muestra lo pagado al descargarlo otra vez.
  - **Recibo del saldo:** la fila «Saldo trasladado» de un corte de contratista tiene su propio recibo (Generar / Descargar), con folio nuevo y la misma estimación.
    - Muestra «Pagado anteriormente» y «Pago del saldo (semana N)», o «Saldo por pagar» si todavía no se liquida.
    - No reemplaza al recibo del corte, que sigue siendo el que aparece en Contratistas y en «Descargar todos los recibos de la semana».
    - Un saldo que no viene de un corte (orden de compra, reposición) no lleva recibo de contratista.

### 2.6.2 Administración interna por obra (diciembre 2026)

Reparto de la administración de la estimación General entre personas de Administración. Se configura en **Nuevo proyecto / Editar proyecto → Administración interna**. Solo Administrador y Director la consultan y editan (también en servidor); Master y Supervisor no.

- Cada renglón: un beneficiario activo de tipo Administración de la empresa y su porcentaje, con decimales. Validaciones: porcentaje mayor a 0, sin personas repetidas, suma de 100 % como máximo. Se muestran asignado y disponible. Una obra puede guardarse sin participantes.
- El porcentaje se aplica sobre el **importe de administración de la estimación General de la semana** (administración de trabajos + de gastos, el mismo renglón «Administración» del documento; confirmado el 30-nov-2026). En una estimación General **importada de antes de ARQENTO** (EstimacionExterna, sin desglose propio) el renglón Administración se obtiene de lo guardado: importe antes de IVA − Σ importe base de sus conceptos importados de esa semana. Si a algún concepto le falta su base, no se adivina y esa estimación no genera pago. Es independiente del porcentaje de administración del contrato. Lo no asignado no genera pago.
- **Vigencia por semana:** cada cambio rige desde la semana de ARQENTO elegida. Las semanas anteriores conservan la configuración que tenían, con historial visible en el formulario y bitácora.
- **Desde el cierre (diciembre 2026):** igual que los cortes de contratistas, al **cerrar la semana** se crean los pagos de administración interna en el Reporte General, Pendientes de pago. Mientras la estimación General no se emite, la base es **preliminar**: el mismo cálculo que al emitir, con la General en borrador. En pantalla se marca «Preliminar · se confirma al emitir». Al **emitir** se recalcula con lo emitido: si el pago aún no tiene pagos se actualiza; si ya se pagó, el importe no se toca y queda «Requiere revisión». Si se **reabre** la semana, los pagos se quedan y se recalculan al volver a cerrar (confirmado). Configurar o cambiar el reparto también genera las semanas ya cerradas desde su vigencia. Arranque: la semana 49 de 2026 se generó con `scripts/mantenimiento/administracion-interna-al-cierre.ts` para las obras con reparto que ya la habían cerrado.
- El porcentaje se captura como porcentaje (28.5 = 28.5 %), no como fracción; el formulario avisa si alguno es menor a 1 %.
- **Generación:** (antes de diciembre 2026) al **emitir** la estimación General se crea un movimiento «Administración interna» Pendiente de pago por persona, obra y semana. Va en la sección Administración, con su base, porcentaje y folios de origen. Guardar un cambio de configuración también genera o actualiza las semanas que ya tienen estimación General emitida o importada desde su vigencia (confirmado), así se puede configurar el reparto después de emitir. Cerrar la semana (borrador), una vista preliminar o abrir el Reporte General no crean nada. Sin estimación emitida o con administración en cero no hay pago. Si una semana tuviera más de una estimación General emitida, se suman sus administraciones. Hoy el modelo admite una por obra y semana.
- Redondeo a centavos por persona. Ejemplo de prueba (Villas): administración de $10,000.00, Andrés 28.5 % → $2,850.00, Charles 6.5 % → $650.00, y el 65 % restante sin pago.
- **Reintentos y correcciones:** la generación es idempotente (único por persona + obra + semana). Mientras el movimiento no tenga pagos, un recálculo actualiza su importe, o lo cancela si la persona salió del reparto; nunca se borra. Con pagos (liquidado, fondo puente o saldo trasladado) el importe no se toca, y el cálculo vigente se muestra como «Requiere revisión».
- **Pagos manuales:** coincidir solo en persona, obra y semana no basta (una reposición, una supervisión u otro pago manual conviven con el reparto). Un pago Manual corresponde claramente a la misma administración cuando además tiene **el mismo importe al centavo**. Entonces:
  - el pago manual se conserva íntegro (liquidado o no);
  - el movimiento automático queda **En revisión** (`Pendiente de validación`, sin movimiento de pago): fuera del total y del pendiente, y sin «Liquidar»;
  - Administrador o Director decide en el Reporte General: **Es el mismo pago** (el automático se cancela; no se borra) o **Son pagos distintos** (pasa a Pendiente de pago). La decisión queda en bitácora y no se vuelve a marcar.
- Fuera de esta entrega: la utilidad de Sergio y el importe a cobrar al cliente.

### Formato impreso de los recibos (17-dic-2026)

Los recibos de contratista y de Personal / Administración se imprimen en carta y deben salir en **una hoja, máximo dos** en el uso normal (petición del usuario, para ahorrar papel).

- La parte legal va enseguida del total, en dos columnas y junto con las firmas. Ya **no** empieza siempre en hoja nueva (regla de septiembre 2026, sustituida).
- Si no caben, la parte legal y las firmas pasan juntas a la segunda hoja, con folio, contratista, total y «Hoja 2 de 2» al pie.
- Letra mínima: 7 pt en la parte legal, 7.5 pt en la descripción de los conceptos y 8 pt en cantidades e importes. No cambia ningún dato ni el texto legal.
- Aplica también a los recibos ya generados al volver a descargarlos.

### 2.6.3 Recibo de Personal / Administración (diciembre 2026)

Recibo por persona y semana para quien es Personal / Administración (beneficiario de tipo Administración), desde la vista **Por persona** del Reporte General. Esas personas aparecen hasta arriba, con la etiqueta «Personal / Administración» y el botón **Generar recibo** a la izquierda de su pendiente.

- **Con lo liquidado (confirmado):** el recibo se puede generar en cuanto haya pagos liquidados. Cada pago lleva su obra, concepto, semana, **importe original, monto pagado y diferencia**. El total es **lo que realmente se pagó** (el monto capturado al liquidar, aunque se haya redondeado), igual que el sobre que arma el pagador. Lo pendiente se lista aparte y **no suma**. Un saldo que se pasó a otra semana queda anotado.
- Incluye los pagos de la semana, los de semanas anteriores que se pagaron en esta semana y, solo listados, los de semanas anteriores que siguen pendientes. Los pagos con fondo puente cuentan como pagados.
- **Desactualizado (confirmado):** si después de generarlo cambia algún pago (se liquida otro o se corrige un monto), el recibo se marca «desactualizado» y se puede regenerar. El anterior queda **sustituido**: no se borra y su PDF lo indica. Todo queda en bitácora.
- Folio de la misma serie que los recibos de contratistas (`REC-…`). Lo generan los mismos roles que los recibos de contratistas, salvo el Supervisor, que no ve los pagos de otras personas.
- Tabla `recibos_personal` (migración `20261216090000_recibo_personal`).

### 2.6.4 Nómina desde Gastos recurrentes (diciembre 2026)

Para pagar a una persona un monto fijo cada periodo (caso real: practicante en MISSISSIPPI, $1,500 cada viernes).

- En **Gastos → Gastos recurrentes**, con destino una obra, categoría **Nómina** pide **la persona** (solo Personal / Administración, activa; si no aparece, se da de alta en Catálogos → Personal / Administración) y un **monto fijo**. No lleva «quién paga».
- Cada periodo (semanal, quincenal o mensual) se genera un **pago a la persona** en el Reporte General de esa obra: origen «Nómina», **aprobado y Pendiente de pago** (confirmado). Sale en la sección de administración de la obra y en la vista Por persona, con su recibo de Personal / Administración. **No es un gasto de la obra ni se cobra al cliente** (confirmado).
- El primer pago es la **semana que contiene la fecha de inicio** (empezar el viernes paga esa misma semana). No se duplica: uno por nómina y periodo. Editar o desactivar la nómina no toca los pagos ya generados.
- En Gastos de Empresa, la categoría Nómina sigue siendo un gasto de la empresa sin persona, como antes.

### 2.7 Comentarios (separado del monto)

Hilo de notas libres, ligado a un movimiento semanal. Cualquier usuario autorizado
puede dejar contexto sin que se confunda con el monto a pagar (esto es justo lo que
hoy resuelves metiendo texto libre en la misma celda del importe).

### 2.8 Bitácora / Auditoría

Todo movimiento (creación, edición, aprobación, rechazo, cambio de estatus de
proyecto) queda registrado: quién, cuándo, qué cambió, valor anterior → nuevo.
*(Ya establecido como requisito no negociable en sesiones anteriores; implementado
como tabla genérica `RegistroAuditoria`, reutilizable por cualquier módulo.)*

---

## 3. Vista resumen (Reporte General / Dashboard)

Igual que en el Excel actual:
- **Resumen General**: total de la semana en curso a nivel compañía.
- **Resumen Desglosado**: total por proyecto, separado por Entre Semana / Fin de Semana.

Este resumen se calcula automáticamente a partir de los Movimientos Semanales en
estado de aprobación `Aprobado` — ya no se captura manualmente como en el Excel.

**Noviembre 2026 (pantalla):**
- Ya no se muestra «Entre semana» (ni tarjeta ni columnas). Nunca se usó: todo movimiento tenía $0 ahí. El dato se conserva y el Total semana lo sigue sumando.
- En Contratistas, la columna «Concepto» dice de qué sale el pago. Si viene de un corte, aparece el concepto (o «N conceptos»). Al hacer clic se abre una ventana con **solo las líneas de ese corte**: cantidad ejecutada, unidad, importe y el total del corte. Un **saldo trasladado** muestra los conceptos del corte de la semana de donde viene. Si viene de otro saldo, se sigue la cadena hasta el corte original. Un pago sin corte (p. ej. manual) muestra los conceptos de su contrato en la obra, y la ventana lo indica. Un beneficiario antiguo sin contrato por conceptos muestra su texto de concepto (diciembre 2026).
- Columna «Recibo», a la derecha de «Fin de semana»: si el movimiento viene de un corte de contratista, ofrece «Descargar» el recibo vigente o «Generar» si todavía no existe. Es el mismo recibo de Contratistas → Expediente (folio, datos congelados y bitácora). Solo Administrador y Director.

---

### 3.1 Pagos de semanas anteriores (diciembre 2026)

Un pago de una semana anterior que sigue sin hacerse (aprobado y **pendiente
de pago** o **pagado con puente**) se muestra también en la **semana actual**,
con la etiqueta de su semana («de Semana 48 · 2026»).

- **No se mueve ni se duplica:** sigue siendo de su semana y ahí se sigue
  viendo.
- **Liquidar desde la semana actual** liquida el original, y deja de aparecer.
- **Totales:** no suma en los de la semana actual. Va aparte en la tarjeta
  «Pendiente de semanas anteriores» y en el encabezado de cada obra
  («+ $X de semanas anteriores»).
- **Sin validar:** los pagos que el Supervisor capturó y nunca se validaron no
  se arrastran.
- Solo la semana en curso los recibe; al consultar una semana pasada se ve
  como siempre.

### 3.2 Cancelar liquidación (diciembre 2026)

Decisión del usuario (18-dic-2026). Debajo de un pago liquidado, el enlace
**«Cancelar liquidación»** (quienes pueden liquidar; pide **motivo**) regresa el
pago a **pendiente** para volver a liquidarlo, por ejemplo con otra cantidad.

- El pago no se borra ni cambia su importe; la liquidación anterior (fecha,
  método, monto pagado) queda completa en la bitácora.
- Si al liquidar se pasó un **saldo a otra semana** y sigue pendiente, se
  cancela junto. Si ese saldo ya se pagó, primero se cancela esa liquidación.
- No aplica a **reposiciones** (se corrigen en Gastos → Reposiciones) ni a
  pagos cubiertos por un **préstamo entre obras**.
- Un recibo ya generado no se toca: al volver a generarlo, el anterior queda
  reemplazado.

## 4. Reglas de negocio confirmadas (acumuladas de sesiones anteriores + esta sesión)

1. Los montos pueden cambiar entre la estimación inicial (lunes) y el pago final (viernes).
2. Los pagos recurrentes generan renglones semanales automáticos con **monto en blanco**.
3. Los renglones no pagados pueden pasar a la siguiente semana o cancelarse — nunca se eliminan.
4. Toda acción queda en bitácora.
5. Cada contratista está ligado a un expediente de cotización/contrato con su monto total y alcance (proceso a documentar en sesión aparte).
6. Los "extras" (trabajo fuera de alcance) se registran como Aditivas, separado del contrato base.
7. Roles genéricos: "Supervisor" (hoy Andrés) puede reportar gastos con evidencia en sus proyectos asignados, pero no captura ni modifica montos directamente — los sube como propuesta y Charles valida.
8. Proyecto tiene 4 estatus posibles: Activo, Pausado, Cerrado, Cancelado, con las reglas de visibilidad descritas en 2.1.
9. El campo de comentario libre se separa del reporte real de gasto (sección 2.6 y 2.7).
10. Los campos "Crédito" y "Cuenta bancaria" de Proveedores son solo informativos.
11. Un mismo Beneficiario puede participar en varias obras a la vez; su saldo/pagado siempre es por obra, no se mezcla salvo un total global explícito (sección 2.3).
12. El estado de aprobación (flujo interno) y el estado de pago (color del Reporte General) son dos campos independientes — nunca se mezclan (sección 2.6).
13. Un movimiento capturado directamente por Administrador o Director nace `Aprobado`; uno capturado por Supervisor nace `Pendiente de validación` y no cuenta en los totales hasta aprobarse.
14. "Oficina" (gastos administrativos generales) se maneja como un Proyecto más (`tipo = Oficina`), no como un caso especial aparte.

---

## 5. Pendientes / preguntas abiertas antes de diseño final

- [x] Comportamiento exacto de generación automática de renglones cuando un proyecto está `Pausado`: se detiene; requiere reactivación explícita a `Activo` para reanudar (ver sección 2.1).
- [x] ¿Quién puede confirmar movimientos además de Charles? **Tanto Charles como Sergio pueden confirmar/rechazar movimientos.**
- [x] Relación Beneficiario ↔ Proyecto: resuelta vía `BeneficiarioProyecto` (sección 2.3), permite múltiples participaciones sin duplicar al beneficiario.
- [x] Separación entre estado de aprobación y estado de pago: resuelta (sección 2.6).
- [ ] Matriz de permisos completa por rol (Supervisor / Administrador / Director / Master) sobre cada entidad: crear, editar, confirmar, cancelar, ver histórico. Jerarquía tentativa documentada en `/docs/arquitectura/00-decisiones-fundamentales.md` (sección Roles) — falta detallar permiso por permiso.
- [ ] Proceso de cotización/contrato de contratistas — sesión aparte ya agendada.
- [ ] Módulo de Préstamos/Reposiciones (a quién y cuánto se le debe reponer por pagos con fondo puente) — el Reporte General solo deja la bandera lista (sección 2.6), el módulo en sí se diseña después.

---

## 6. Fuera de alcance en esta etapa (Reporte General)

No se implementa todavía, aunque el modelo de datos no lo bloquea a futuro:
- Sincronización entre la versión supervisor y la versión privada de **Control de Obra**
  (precios unitarios reales, conceptos exclusivamente privados de Sergio, revisión de
  aditivas con ajuste de precio). Esto es un módulo aparte.
- Migración del histórico del Excel — se hace después de que el módulo esté funcionando,
  de forma controlada (no automática).
- Exportables (Excel/PDF) y reportes para cliente.

---

## 7. Próximos pasos

1. ~~Confirmar los pendientes de la sección 5~~ — permisos detallados y cotización de
   contratistas quedan para sesión aparte; no bloquean el Reporte General.
2. ~~Construir módulo de Usuarios / Inicio de sesión~~ — hecho.
3. Construir módulo **Reporte General** por etapas (base de datos → vista de una semana
   → captura/edición → histórico → catálogos → migración del Excel → exportables).

## Solo personas con pago al abrir una obra (diciembre 2026)

Al abrir una obra solo aparecen las personas, contratistas y proveedores con pago en la semana (o arrastrado de semanas anteriores). Quien está en $0 y sin pagar no se lista. Un pago ya hecho (liquidado o con fondo puente) se sigue viendo para su recibo y para poder cancelar la liquidación. Los totales no cambian. La vista «Por persona» usa el mismo criterio.

## Reporte General en dos semanas, tipo Excel (diciembre 2026)

Reemplaza la pantalla anterior del Reporte General y la de Préstamos entre
obras (mockup aprobado el 29-dic-2026).

**Semanas.** Se ven dos semanas lado a lado. De inicio son la pasada y la
actual. Se avanza o retrocede de una en una (‹ ›) o de dos en dos (« 2 sem. /
2 sem. »). «Ir a la semana actual» regresa. La semana actual va en verde
ARQENTO, y arriba siempre dice cuál es.

**Obras.** Van una debajo de otra, cerradas por default. «Abrir todas» las
abre. El renglón de cada obra dice cuánto salió cada semana, lo pendiente de
pago y la utilidad. Al abrirla se ve su hoja:

1. **Personas que cobraron**: contratistas (cortes), administración interna,
   supervisión, nómina y pagos manuales. Cada celda tiene su estado, Liquidar,
   cancelar liquidación y recibo, igual que antes. Un pago pendiente de una
   semana anterior aparece en la semana actual en su propio renglón («pendiente
   de S…») y no suma. Si su semana ya está a la izquierda, no se repite.
2. **Gastos**: reposiciones a personas y proveedores (con Liquidar). También
   los gastos que **pagó la empresa** directo y los que **pagó otra obra o
   persona** (préstamo), agrupados por quién pagó. Un gasto en revisión se ve
   y no suma.
3. **Préstamos** (solo Director/Administrador con el módulo): recibió préstamo
   de, prestó a, abonó a su deuda con, le abonaron.
4. **Total de la semana = personas + gastos** (solo lo aprobado). Los
   préstamos **no suman**: solo dicen quién puso el dinero de un pago o gasto
   que ya está arriba, y sumarlos lo contaría dos veces.
5. **Cobro al cliente**: Estimación General y Estimación Privada de la semana,
   con su folio y si está cobrada, cubierta con fondo, con cobro parcial, por
   cobrar o en borrador.
6. **Utilidad**, por semana:
   - **Privada** = estimado Privado de la semana (sin IVA) − total de la
     semana. Es la regla de Administración (29-dic-2026): todo lo que se
     gastó esa semana contra lo que se le estimó al cliente en la privada.
   - **General** = estimado General (sin IVA) − salidas sin los gastos «solo
     privado».
   - Solo sale cuando la estimación de esa semana ya está **emitida**. En
     borrador todavía no hay importe.
   - El resumen de la obra usa la Privada si se ve; si no, la General.

**Vista general.** Sin permiso de lo privado, o con la Vista privada apagada,
no se ve la Estimación Privada, ni los gastos «solo privado», ni la utilidad
privada. El total de la semana tampoco los suma. El interruptor «Vista
privada» está en el mismo reporte para quien puede usarlo (es el de Mi
perfil).

**Abajo** van **Gastos de empresa** (por categoría, las dos semanas) y
**Préstamos entre obras** (por obra, por cliente, movimientos, registrar y
liquidar). /prestamos lleva aquí y ya no sale en el menú. El módulo
`control_prestamos` sigue dando el permiso.

**Acciones de arriba**:
- Registrar gasto (Gastos).
- Registrar préstamo.
- Liquidar pagos: la vista «Por persona» de una semana, para liquidar de
  corrido y generar recibos de Personal.
- Descargar Excel: CSV con la misma hoja y el mismo filtro de lo privado.

Por obra: + Gasto aquí, Abrir obra y Préstamos de la semana.

**Fuera de alcance por ahora**:
- Una reposición que incluye un gasto «solo privado» se muestra completa en
  la vista general, porque es lo que se le debe a la persona, igual que antes.
- Las estimaciones importadas de Excel (obras migradas) no salen en «Cobro al
  cliente».

**«+ Gasto aquí» (diciembre 2026).** Abre ahí mismo el formulario de Proyecto →
Gastos con la obra ya elegida (su nombre va en el título). El gasto se
registra en la semana actual, con las mismas reglas del corte semanal que en
Gastos; al guardar sale la confirmación de la semana asignada y el reporte se
actualiza sin cerrar la obra. Solo aparece para quien puede capturar gastos.
