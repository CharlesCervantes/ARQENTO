# Configuración de la Empresa

Página **Configuración** (sidebar general, arriba del perfil). La consulta cualquier usuario de la Empresa, y la edita solo **Administrador** o **Director**.

- La empresa se toma siempre de la sesión.
- El permiso se valida en el servidor (`puedeEditarConfiguracionEmpresa`).
- Se organiza en secciones, con una tarjeta por opción; agregar otra opción no cambia el resto de la página.
- Dentro de un proyecto (sidebar contextual) el acceso no aparece.

## Gastos → Corte semanal de gastos (noviembre 2026)

**Qué es.** Un día de la semana y una hora local que se repiten cada semana. Se guardan en `Empresa.corteGastosDia` (1 = lunes … 7 = domingo) y `Empresa.corteGastosMinuto` (minuto del día). La hora se interpreta en `Empresa.zonaHoraria`, la misma que ya usa Comercialización; si no hay zona, America/Monterrey. La pantalla muestra la zona.

**Sin configurar** (ambos campos vacíos): el registro de gastos sigue exactamente como antes.

### Cómo se determina la semana de un gasto nuevo
La regla vive en el servidor: `aplicarCorteAlRegistrarGasto`, llamada desde `crearGasto`.

1. Se toma la hora de registro del servidor y se convierte a la zona de la empresa. La fecha del comprobante se guarda aparte (`GastoObra.fecha`) y nunca decide la semana.
2. Con esa hora se calculan la semana actual del calendario de ARQENTO (semana ISO, lunes a domingo; el ciclo operativo es lunes a sábado) y su momento de corte.
3. Se compara a nivel de minuto. Hasta el minuto del corte inclusive (16:00 exactas, aunque sean 16:00:59), el gasto sigue el flujo vigente. Desde el minuto siguiente (16:01), se asigna a la **semana siguiente**.
4. Según la semana que pide el flujo:

| Semana pedida | Resultado |
|---|---|
| La actual, antes del corte | Se guarda en la actual (flujo vigente) |
| La actual, después del corte | Se guarda de inmediato en la **siguiente**. Si esa semana no existe se crea con el mismo `obtenerOCrearSemana` del calendario; si ya existe se reutiliza |
| Una semana **anterior** a la actual | **Se rechaza** con un aviso que indica la primera semana permitida (decisión del 29-nov-2026) |
| Una semana futura | Se respeta |

5. El gasto nace como siempre en **pendiente de revisión** y queda visible de inmediato, en su semana asignada, para quien ya tiene permiso de verlo.
6. Al aprobarse con los permisos actuales, solo afecta su semana asignada (reposición, Reporte General, estimaciones y totales), según las reglas existentes.
7. Aplica a todos los roles que registran gastos, aunque la semana actual siga abierta.
8. Si la semana destino está cerrada para la obra, se usa el flujo actual de semanas cerradas: el cierre y la reapertura no cambian.
9. La bitácora del gasto registra la semana pedida y la asignada cuando el corte lo movió.

Cambiar el horario aplica a registros nuevos; los gastos ya capturados conservan su semana.

### Excepción de Administrador y Director (diciembre 2026)

Decisión del usuario (7-dic-2026). Para obras que cierran su estimación hasta el sábado, con gastos que salen el jueves o el viernes:

- Administrador y Director ven en el último paso del registro la casilla **«fuera de corte»**. Viene desmarcada; sin marcarla, aplica la regla normal.
- **Después del corte**, la casilla registra el gasto en la **semana actual**, en vez de la siguiente.
- **Antes del corte** (lunes, martes…), la casilla registra el gasto en la **semana pasada**. Al llegar el corte de la semana actual, la semana pasada queda cerrada para todos.
- El Supervisor nunca usa la excepción. El servidor lo valida, no solo la pantalla.
- La bitácora del gasto guarda «Registrado fuera de corte (Administrador/Director)» y la semana asignada.
- Efectos: si la estimación de esa semana sigue en borrador, el gasto cobrable entra en ella al aprobarse. Si ya se emitió, entra en la siguiente estimación en borrador. Si lo pagó una persona y su reposición de esa semana ya se pagó, se crea otra reposición pendiente.

### Puntos de registro
| Punto | ¿Aplica el corte? |
|---|---|
| Módulo Gastos (`crearGastoGlobalAction`) | Sí. Pide la semana actual |
| Proyecto → Ejecución → Gastos (`crearGastoAction`) | Sí. Pide la semana que se está viendo |
| Contabilidad → carga inteligente, «crear como nueva operación» (`confirmarComoGastoNuevo`) | Sí. Pide la semana elegida |
| Gasto real de una OC autorizada | **No.** Hereda la semana de la OC (decisión del 29-nov-2026) |
| Gastos recurrentes generados por el sistema | **No.** Se generan en su propia semana (decisión del 29-nov-2026) |
| Edición de un gasto | No cambia la semana |

### En pantalla
- En **Gastos** y en **Proyecto → Gastos**, junto al botón de registrar, se muestra el horario vigente, o «sin configurar».
- En el último paso del formulario, antes de guardar, se avisa si el gasto quedará en la semana siguiente o si la semana que se ve ya no admite gastos. El aviso se recalcula en el navegador con la misma lógica que el servidor (`lib/control-de-obra/corte-gastos.ts`).
- Al terminar, se confirma la semana asignada.

### Nota técnica
`lib/server/semanas.ts` calcula la semana actual con la hora local del proceso (UTC en Vercel). Para el corte se usa siempre la zona de la empresa, y las semanas se comparan por número y año ISO, nunca por fecha.
