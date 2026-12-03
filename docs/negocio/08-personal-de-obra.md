# Personal de obra

Módulo **Personal de obra** (diciembre 2026). Sirve para tres cosas:

- llevar un directorio de trabajadores con su expediente;
- saber quién está activo en cada obra;
- dar seguimiento a las bajas del IMSS hasta confirmarlas.

Estado: implementado en la rama `feature/personal-obra`, pendiente de revisión. Las migraciones `20261211090000_personal_obra` y `20261211100000_personal_obra_expediente` todavía no están aplicadas en producción.

## Expediente

| Campo | Notas |
|---|---|
| Nombre completo | Obligatorio. |
| Puesto | Opcional. |
| Fecha de ingreso a la empresa | Opcional. Es la fecha en que entró a la empresa, no a una obra: la fecha de cada obra la da su asignación. Se guarda como fecha de calendario (sin zona horaria) y admite años anteriores a 2000. |
| Teléfono | Opcional, 10 dígitos (puede llevar lada internacional). |
| CURP | Opcional, se valida el formato y es única por empresa. |
| NSS | Opcional, 11 dígitos y único por empresa. |

| Documento | Formato |
|---|---|
| INE frente | Solo imagen: al cargarla se recorta la foto del trabajador (avatar). |
| INE reverso | Imagen o PDF. |
| Constancia de Situación Fiscal (CSF) | Imagen o PDF. |
| Comprobante de domicilio | Imagen o PDF. |
| Contrato personal | Imagen o PDF. |

Cada documento se puede reemplazar; el archivo anterior se borra del almacenamiento después de guardar el nuevo. El cambio queda en la bitácora.

## Decisiones confirmadas (1-dic-2026)

| Tema | Decisión |
|---|---|
| Catálogo | Catálogo **nuevo** de trabajadores (`Trabajador`). No se reutiliza Personal/Beneficiario, porque un beneficiario es a quien se le paga y aparece cada semana en Reporte General. Se puede vincular más adelante. |
| Supervisor | **Solo en sus obras**: ve la plantilla, las fotos y los estatus; registra, asigna y retira. *Cambio del 1-dic-2026:* ya **no** ve el expediente completo. |
| Datos reservados | El NSS, la CURP y los documentos (INE frente y reverso, CSF, comprobante de domicilio, contrato) solo los ven, buscan, capturan y cargan el **Administrador** y el **Director** de la empresa (1-dic-2026). La foto (avatar) no es reservada. |
| Confirmar la baja IMSS | Solo **Administrador** o **Director**. |
| Reingreso | Si se reasigna a alguien con baja pendiente, la baja se **cancela** y queda en el historial como «cancelada por reasignación», con fecha y usuario. |
| Menú | Módulo propio «Personal de obra» en el menú lateral, más una pestaña **Personal** dentro de cada obra (grupo Ejecución). |
| Habilitación | Igual que Compras: la migración lo habilita solo para Grupo Conkuali (`empresa_modulos`). A otras empresas se les habilita desde Portal Master. |

## Reglas

**Un solo expediente por persona y empresa.**
- La CURP y el NSS son únicos dentro de la empresa cuando se capturan (índices únicos parciales).
- Si alguien intenta registrar a una persona que ya existe, se le pide buscarla y asignarla.
- Otra empresa puede tener su propio expediente de la misma persona.
- Formatos: la CURP lleva 18 caracteres con la estructura oficial y el NSS 11 dígitos. Solo se valida el formato; ARQENTO no consulta a RENAPO ni al IMSS.

**Alta.** Todo trabajador nuevo se registra con su primera obra (es obligatoria), para que nadie quede fuera de todos los conteos. Los documentos se cargan después, en el expediente. Si lo registra un Supervisor, el formulario no pide NSS ni CURP: los completa después Administración o Dirección, igual que los documentos y la foto (que sale de la INE de frente).

> **Por confirmar:** que el Supervisor siga registrando sin NSS ni CURP (sin esos datos no se detecta un duplicado al registrar), y que no cargue la INE ni la foto. Se dejó así por mínimo acceso.

**Asignación.**
- Un trabajador puede estar activo en varias obras de su empresa al mismo tiempo.
- A lo más tiene una asignación activa por obra.
- Solo se asigna a obras activas o en pausa; nunca a Gastos de Empresa (tipo Oficina).

**Retirar de la obra.**
- La asignación queda inactiva con fecha, usuario y motivo opcional, y sale del conteo activo de esa obra en ese momento. No se borra nada.
- Si conserva otra obra activa, sigue **activo** ahí y no se genera baja.
- Si era su última obra activa, nace su **baja IMSS pendiente**, ligada a ese retiro.

**Confirmar la baja.**
- Administrador o Director capturan la **fecha efectiva**, que no puede ser posterior a hoy (zona America/Monterrey).
- Queda registrado quién confirmó y cuándo.
- Confirmar solo registra el hecho en ARQENTO. No se comunica con el IMSS.

**Estatus que se muestra.**

| Estatus | Cuándo |
|---|---|
| Activo | Tiene al menos una obra activa, aunque tenga bajas anteriores. |
| Baja IMSS pendiente | No tiene obras activas y tiene una baja pendiente. |
| Baja confirmada | No tiene obras activas y su última baja está confirmada. |
| Sin obra | Ninguno de los anteriores. Hoy no ocurre, porque el alta exige obra. |

**Historial.** Se conservan:
- el expediente;
- todas las asignaciones, con quién asignó y quién retiró;
- todas las bajas: pendientes, confirmadas y canceladas.

Cada operación queda en la bitácora de auditoría.

## Acceso (siempre en el servidor)

- **Empresa:** todo se filtra por la empresa de la sesión.
- **Rol:** pueden ver y gestionar la plantilla el Administrador, el Director y el Supervisor. Master no opera aquí.
- **Datos reservados:** el NSS, la CURP y los documentos solo llegan al navegador del Administrador y el Director. Para el Supervisor el servidor no los manda (ni si existen ni cómo se llaman), no busca por ellos y rechaza capturarlos o cargarlos.
- **Obra (Supervisor):** ve a quien está activo en una de sus obras. También ve a quien ya no tiene obras activas pero estuvo en una de las suyas, para dar seguimiento a la baja o reasignarlo. Si a esa persona la reasignan a una obra que no es suya, deja de verla.
- **Archivos:**
  - El almacenamiento es privado.
  - Foto, INE frente y reverso, CSF, comprobante de domicilio y contrato se sirven por `/api/personal-obra/[id]/archivo/[tipo]`. Esa ruta revisa sesión, empresa, módulo, rol y obra antes de redirigir a una URL firmada de 60 segundos (sin caché compartida).
  - La foto la abre quien ve al trabajador. Los demás documentos, solo Administrador y Director.
  - Sin sesión responde 401. Sin acceso a ese expediente o a ese documento, 404 (como si no existiera). Sin el módulo, 403.

## Pantallas

**Directorio** (`/personal-obra`).
- Mismo patrón que Proyectos: vistas Tarjetas y Lista.
- Filtros por estatus (Activos, Baja IMSS pendiente, Baja confirmada y Todos, con su conteo) y por obra.
- Búsqueda por nombre; Administrador y Director también por NSS o CURP.
- Cada tarjeta muestra foto, nombre, puesto, todas sus obras activas y estatus. Un trabajador con dos obras aparece una sola vez (un expediente).
- Arriba aparece siempre el panel de **Bajas IMSS pendientes**, también cuando no hay ninguna (con acceso a las confirmadas). Administrador y Director confirman ahí mismo con la fecha efectiva.

**Expediente** (`/personal-obra/[id]`).
- Datos editables y documentos. El Supervisor ve y edita nombre, puesto, teléfono y fecha de ingreso; en lugar de los documentos ve un aviso de que los consulta Administración o Dirección.
- Obras activas, con «Retirar de la obra» y la opción de asignar a otra obra (o reasignar).
- Historial de bajas IMSS y de obras.

**INE de frente.**
- Al cargarla, la persona mueve y ajusta un recuadro sobre la foto del trabajador, con vista previa circular.
- Se guardan por separado la INE completa (máximo 2000 px, JPEG) y el recorte (480 px), que es el avatar.
- Para cambiar la foto se vuelve a cargar la INE de frente.

**Otros documentos.**
- El reverso, la CSF, el comprobante de domicilio y el contrato aceptan imagen o PDF.
- Límite de 4 MB por carga, el mismo margen que Comercialización por el límite de Vercel.

**Pestaña Personal de la obra** (`/control-de-obra/[id]/ejecucion/personal`).
- Muestra el conteo de activos y la lista de activos, cada uno con «Retirar».
- Permite agregar a un trabajador ya registrado o registrar uno nuevo con la obra preseleccionada.
- Lista los retiros recientes con el estado de su baja.

**Avisos.** Asignar, retirar y confirmar la baja muestran su resultado en un aviso de la página, porque la fila que originó la acción desaparece al terminar.

## Modelo de datos

| Tabla | Contenido |
|---|---|
| `trabajadores` | Expediente: datos, referencias a documentos y quién lo registró. |
| `asignaciones_trabajador_obra` | Periodos en cada obra. Restricciones: una activa por trabajador y obra (índice parcial), y un retiro siempre con fecha y usuario (CHECK). |
| `bajas_imss` | Estatus `PENDIENTE`, `CONFIRMADA` o `CANCELADA`. Restricciones: una pendiente por trabajador (índice parcial). Una confirmada exige fecha efectiva, usuario y momento; una cancelada exige usuario y momento (CHECK). |

Asignar, retirar, confirmar y cargar documentos bloquean la fila del trabajador (`FOR UPDATE`). Por eso dos retiros simultáneos de sus dos últimas obras generan exactamente una baja pendiente.

## Pendiente

- Aplicar la migración en producción y desplegar (requiere autorización aparte).
  - Ensayo del 1-dic-2026 en una copia del respaldo de producción (79 migraciones, igual a producción tras el 30-nov): las dos migraciones son solo aditivas (3 tablas nuevas vacías, 1 tipo y 1 módulo habilitado para Grupo Conkuali); no cambió ninguna fila existente.
  - Mientras la versión anterior siga publicada con las migraciones ya aplicadas, todo funciona igual, pero el menú de Grupo Conkuali muestra «Personal de obra · Próximamente» (sin enlace), porque esa versión no conoce el módulo. Desaparece al publicar la nueva; conviene migrar y publicar seguidos.
- Vincular un trabajador con un beneficiario (pagos) si se decide más adelante.

## Usuario «Solo Personal de obra» (diciembre 2026)

Para quien solo lleva Personal de obra (caso real: practicante que lleva la plantilla de MISSISSIPPI). Es un usuario **Supervisor** con la marca **Solo Personal de obra**, que un Administrador o Director activa en **Proyectos → Accesos de supervisores**, junto con sus obras.

- Solo ve el módulo **Personal de obra** (y su perfil). Al entrar lo lleva directo ahí.
- Proyectos, Gastos, Reporte General, Inicio, órdenes de compra y requisiciones **no existen para él**, también en el servidor: aunque llegue por un enlace directo a una de sus obras, responde como si no existiera.
- En Personal de obra trabaja solo en **sus obras marcadas**: registra, asigna y retira; ve y captura el **expediente completo** (NSS, CURP, INE, CSF, comprobante, contrato) y **confirma bajas IMSS**, siempre solo de los trabajadores de sus obras (confirmado).
- Un Supervisor sin la marca no cambia: sin datos reservados ni confirmación de bajas.
- Activar o quitar la marca queda en bitácora. Columna `usuarios.soloPersonalObra` (migración `20261218090000_usuario_solo_personal_obra`).
