# Módulo: Control de Obra

## 1. Propósito del documento

Este documento define la lógica funcional del módulo **Control de Obra** de Grupo
Conkuali.

Control de Obra es la principal fuente operativa de información de cada proyecto.
Desde este módulo se administran:

- proyectos;
- estructura contractual;
- partidas y conceptos;
- contratos de contratistas;
- estimaciones semanales de contratistas;
- avances físicos;
- aditivas;
- gastos y materiales relacionados con obra;
- Estimación Cliente;
- Control Contractual Cliente;
- versión normal/supervisor;
- versión privada;
- histórico de estimaciones;
- y posteriormente generación de reportes PDF.

El objetivo principal es que la información sea capturada **una sola vez en su punto
de origen** y fluya automáticamente hacia los demás procesos.

Ejemplo:

Estimación contratista
→ Estimación Cliente
→ Control Contractual
→ Reporte General

No se debe obligar al usuario a volver a capturar manualmente información que ya
existe dentro del sistema.

---

# 2. Relación con otros documentos

Este documento amplía la sección de Control de Obra descrita en:

`02-control-de-obra.md`

También debe respetar las reglas generales establecidas en:

- `00-decisiones-fundamentales.md`
- `01-administracion-pagos-semanales.md`
- `02-control-de-obra.md`
- `03-modulo-reporte-general.md`

En caso de desarrollar funcionalidades correspondientes específicamente a Control
de Obra, este documento (`04-modulo-control-de-obra.md`) debe considerarse la fuente
funcional principal.

---

# 3. Principios fundamentales

## 3.1 Una sola fuente de verdad

La información física de una obra no debe duplicarse entre versión normal y versión
privada.

Por ejemplo:

- proyecto;
- partidas;
- conceptos;
- unidades;
- cantidades;
- avances físicos;
- estimaciones;
- acumulados.

deben partir de una misma fuente de información.

La versión normal y la privada son diferentes **capas de visualización y valoración
financiera** de la misma realidad física.

---

## 3.2 No duplicar Normal y Privado

NO se deben crear dos controles de obra completamente independientes que requieran
capturar dos veces el mismo avance.

Ejemplo incorrecto:

- Estimación Normal independiente.
- Estimación Privada independiente.
- Capturar manualmente 35 m² en ambas.

Ejemplo correcto:

Se registran una sola vez:

`35 m² ejecutados`

y el sistema puede valuarlos utilizando distintos precios según la capa correspondiente.

---

# 4. Roles principales

Los nombres siguientes representan el funcionamiento actual de Grupo Conkuali.
La implementación debe continuar utilizando roles genéricos del sistema.

## Supervisor de campo — actualmente Andrés

Puede:

- consultar los proyectos a los que tiene acceso;
- consultar contratos y conceptos permitidos;
- trabajar con contratistas;
- preparar estimaciones semanales;
- registrar cantidades proyectadas;
- posteriormente registrar avance físico real;
- proponer aditivas;
- registrar trabajos extraordinarios;
- registrar gastos de obra;
- subir evidencia;
- consultar información operativa permitida.

NO debe tener acceso a precios financieros privados.

> **Nota de arquitectura técnica (ver sección 49.9):** esta línea se
> precisa en la sesión de agosto 2026 — el Supervisor sí ve el presupuesto
> operativo del Contrato General (Contratista, Materiales, cantidades,
> avance), pero no el Contrato General Privado (Indirectos, Herramienta, %
> utilidad/administración, precio final al cliente, márgenes comerciales).

**Diciembre 2026 (decisión de Charles) — Contratistas y Resumen, solo en
sus obras asignadas:**

- **Contratistas, gestión completa:**
  - agregar contratistas, eligiendo uno del catálogo o dando de alta uno nuevo (queda en el catálogo de la empresa), y editar los datos del contrato;
  - asignar y quitar conceptos;
  - ver estimaciones;
  - generar el recibo de un corte (asigna el siguiente folio de la empresa), descargarlo y subir el firmado.
- **Bitácora:** queda quién hizo cada operación.
- **Excepción que se mantiene:** quitar un concepto con avance aprobado sigue siendo de Administración/Dirección; uno que ya está en un corte no lo quita nadie.
- **Resumen del proyecto:** el Supervisor consulta la información general, pero no ve «Editar información general». La página de edición ya lo rechazaba en el servidor.

---

## Administrador — actualmente Charles

Puede:

- administrar proyectos;
- revisar información capturada por supervisores;
- validar gastos;
- revisar estimaciones;
- consultar Reporte General;
- consultar información financiera permitida;
- acceder a la versión privada cuando tenga permiso;
- preparar/revisar la información que será presentada al cliente.

Actualmente Charles realiza manualmente gran parte de la consolidación de
estimaciones de contratistas hacia la Estimación Cliente. El sistema debe automatizar
este trabajo.

---

## Director — actualmente Sergio

Tiene acceso total dentro de la empresa.

Entre otras acciones puede:

- autorizar aditivas;
- consultar información privada;
- definir/modificar precios privados;
- registrar conceptos exclusivamente privados;
- registrar gastos/materiales exclusivamente privados;
- autorizar información financiera;
- participar en el flujo de pagos.

---

# 5. Administración de proyectos

El módulo **Control de Obra** es el módulo responsable de administrar los proyectos.

Reporte General utiliza los proyectos creados aquí, pero no es el módulo dueño del
catálogo de proyectos.

La pantalla principal de Control de Obra debe permitir posteriormente:

- consultar proyectos;
- crear proyecto;
- editar información general;
- activar proyecto;
- pausar proyecto;
- cerrar proyecto;
- consultar proyecto histórico.

No se debe eliminar físicamente un proyecto que ya tenga información.

---

# 6. Información general del proyecto

Cada proyecto debe poder almacenar, como mínimo:

- Empresa propietaria (tenant)
- Nombre del proyecto
- Cliente
- Ubicación
- Tipo de proyecto
- Estatus
- Fecha de inicio
- Fecha estimada de terminación
- Fecha real de cierre
- Número/referencia contractual cuando aplique
- Descripción general
- Notas

Los campos exactos podrán ampliarse al revisar los archivos históricos existentes.

---

# 7. Estructura base del proyecto

Actualmente, al iniciar una obra, Grupo Conkuali crea dentro del archivo de control
una hoja similar a:

`ADM OBRA GRIS`

Esta hoja contiene la estructura inicial de la obra y los precios acordados con los
contratistas.

En el sistema esta información NO debe modelarse simplemente como una hoja de Excel.

Debe convertirse en la **estructura contractual interna del proyecto**.

Conceptualmente:

Proyecto
→ Partidas
→ Conceptos
→ Contratista asignado
→ Cantidad contratada
→ Unidad
→ Precio unitario acordado con contratista
→ Importe contractual

Ejemplo:

PARTIDA: Albañilería

| Concepto | Unidad | Cantidad | Contratista | P.U. contratista |
|---|---|---:|---|---:|
| Block #6 | m² | 850 | Contratista A | $X |
| Castillos | ml | 175 | Contratista A | $X |
| Cerramientos | ml | 130 | Contratista A | $X |

Esta estructura permite generar posteriormente el contrato del contratista.

---

# 8. Partidas y conceptos

Cada proyecto puede contener múltiples partidas.

Ejemplos reales:

- Obra Civil
- Firmes y Exteriores
- Zarpeo y Afines
- Plomería
- Electricidad
- Retiros
- Piloteadora y Retro
- IMSS
- Otros / Materiales

Cada partida contiene uno o varios conceptos.

Un concepto debe poder manejar al menos:

- código;
- descripción;
- unidad;
- cantidad contratada;
- orden;
- partida;
- notas;
- estatus.

La información financiera relacionada con el concepto debe manejarse según la capa
correspondiente y no mezclarse con el avance físico.

---

# 9. Contratistas dentro del proyecto

Los contratistas son beneficiarios que participan en uno o más proyectos.

Un mismo contratista puede:

- trabajar en múltiples proyectos;
- tener diferentes contratos por proyecto;
- participar en diferentes conceptos;
- potencialmente tener más de un contrato/concepto dentro del mismo proyecto.

No se debe duplicar la identidad global del beneficiario por cada proyecto.

Debe existir una relación entre:

Beneficiario
→ Proyecto
→ Participación/Contrato
→ Partidas/Conceptos

Cada participación contractual puede tener:

- proyecto;
- contratista;
- número de contrato;
- descripción;
- fecha;
- conceptos asignados;
- monto contractual calculado;
- aditivas;
- estimaciones;
- pagos acumulados;
- saldo.

> **Nota de arquitectura técnica (ver sección 49):** `BeneficiarioProyecto` (la
> relación única beneficiario-proyecto de `03-modulo-reporte-general.md`) **no**
> se convierte en el contrato. Un mismo contratista con varios contratos en la
> misma obra se modela con una entidad `ContratoContratista` (1:N debajo de
> `BeneficiarioProyecto`), no con múltiples `BeneficiarioProyecto`.

---

# 10. Contrato del contratista

El contrato de un contratista debe poder construirse a partir de los conceptos
asignados.

Conceptualmente:

`Importe concepto = Cantidad contratada × P.U. contratista`

y:

`Contrato original = suma de conceptos contractuales`

Las aditivas autorizadas deben aumentar el contrato vigente.

`Contrato vigente = Contrato original + Aditivas autorizadas`

Los pagos realizados NO deben modificar el monto contractual.

Se utilizarán para calcular:

`Saldo financiero = Contrato vigente - pagos aplicables`

La definición exacta de qué estados de pago se consideran para este cálculo debe
respetar las reglas del módulo Reporte General.

---

# 11. Ciclo semanal de estimación del contratista

Actualmente el proceso real funciona de la siguiente manera:

1. Entre lunes y martes Andrés revisa la obra.
2. Habla con cada contratista.
3. Definen qué trabajos se realizarán durante esa semana.
4. Revisan los conceptos que pertenecen al contrato.
5. Proyectan cuánto avanzarán.
6. Se genera una estimación por contratista.
7. Actualmente Andrés entrega estas estimaciones a Charles en PDF.
8. Charles utiliza los PDF para construir manualmente la Estimación Cliente.
9. Charles vuelve a consultar los mismos PDF para capturar en Reporte General cuánto
   solicita cobrar cada contratista.

El sistema debe eliminar estas recapturas.

---

# 12. Pre-estimación semanal

La estimación preparada al inicio de la semana debe considerarse conceptualmente una
**pre-estimación/proyección semanal**.

Representa:

> Lo que el contratista proyecta ejecutar y solicita cobrar durante esa semana.

Debe contener:

- proyecto;
- contratista/contrato;
- semana;
- número de estimación;
- conceptos;
- cantidad anterior;
- cantidad proyectada de la semana;
- cantidad acumulada proyectada;
- monto solicitado;
- observaciones;
- usuario que la creó;
- fechas;
- estatus.

La aplicación debe poder generar posteriormente un PDF formal de esta información.

---

# 13. Pago solicitado no equivale a avance físico real

Esta es una regla fundamental.

El monto solicitado por el contratista y el avance físico real NO son necesariamente
iguales.

Ejemplo:

Monto solicitado semana: $40,000  
Avance físico realmente ejecutado equivalente: $28,000  
Pago realizado: $35,000

Los tres valores son válidos y deben conservarse.

Nunca se debe modificar retroactivamente el avance físico para hacerlo coincidir con
el dinero pagado.

Tampoco se debe modificar automáticamente el pago para hacerlo coincidir con el
avance real.

---

# 14. Avance físico real

Además de la pre-estimación, el sistema debe permitir registrar posteriormente cuánto
se ejecutó realmente.

Por concepto se debe poder comparar:

- cantidad contractual;
- cantidad acumulada anterior;
- cantidad proyectada esta semana;
- cantidad real ejecutada esta semana;
- cantidad real acumulada;
- cantidad pendiente;
- porcentaje de avance.

Ejemplo:

| Concepto | Proyectado | Real |
|---|---:|---:|
| Block #6 | 20 m² | 14 m² |
| Castillos | 15 ml | 11 ml |

La diferencia debe quedar visible.

El avance físico real debe conservar histórico semanal.

---

# 15. Pago autorizado y pago real

La pre-estimación representa cuánto solicita cobrar el contratista.

El sistema debe permitir que posteriormente:

`Monto solicitado ≠ Monto autorizado ≠ Monto pagado`

Ejemplo:

Solicitado: $40,000  
Autorizado: $40,000  
Pagado: $30,000  
Pendiente: $10,000

También puede existir:

Solicitado: $40,000  
Pagado: $50,000

En este caso existe un adelanto/sobrepago de $10,000.

El sistema debe conservar estas diferencias y hacerlas visibles.

No debe eliminar o sobrescribir información histórica para esconder diferencias.

> **Nota de arquitectura técnica (ver sección 49):** `MovimientoSemanal` (Reporte
> General) representa el movimiento/programación del pago, **no** se declara como
> la fuente definitiva de cuánto se pagó realmente. Pagos múltiples/parciales se
> resolverán con una futura entidad `PagoReal` (1:N desde `MovimientoSemanal`).

---

# 16. Comparación pago vs. avance

Una de las funcionalidades futuras más importantes será comparar:

- porcentaje físico ejecutado;
- porcentaje contractual pagado.

Ejemplo:

Avance físico: 55%  
Contrato pagado: 70%

El sistema debe poder mostrar claramente que existe un adelanto financiero respecto
al avance físico.

Esta información debe poder consultarse por:

- contratista;
- contrato;
- proyecto.

---

# 17. Aditivas de contratistas

Cuando un trabajo no está contemplado dentro del contrato original de un contratista,
Andrés puede proponer una aditiva.

La aditiva pertenece a:

Proyecto
→ Contratista/Participación contractual
→ Aditiva

Debe poder contener:

- descripción;
- conceptos;
- unidad;
- cantidad;
- precio propuesto cuando aplique;
- importe;
- evidencia/observaciones;
- fecha;
- usuario solicitante;
- estatus;
- usuario autorizador;
- fecha de autorización.

Flujo:

1. Andrés crea la aditiva.
2. Queda pendiente.
3. Sergio la revisa.
4. Sergio puede autorizarla o rechazarla.
5. Solo una aditiva autorizada aumenta el contrato.
6. Una aditiva rechazada se conserva en histórico.

Las aditivas no deben eliminarse para ocultar rechazos.

> **Nota de arquitectura técnica (ver sección 49):** una aditiva puede tener
> **varias líneas** (cabecera + detalle), no un único concepto. La cabecera
> conserva proyecto/contrato, descripción, solicitante/autorizador, estatus y
> fechas; el detalle contiene concepto, unidad, cantidad y precios por línea.
> Cuando exista `ContratoContratista`, la aditiva se relacionará con ese
> contrato específico, no con la participación completa.

---

# 18. Trabajos extraordinarios sin contratista existente

Puede ocurrir que aparezca un trabajo fuera de contrato y que quien lo realiza no
tenga previamente un contrato dentro de la obra.

Actualmente estos trabajos pueden terminar agrupados como "Extras".

En el nuevo sistema NO se debe crear necesariamente un contratista ficticio llamado
"Extras".

Debe existir la posibilidad de registrar un:

**Trabajo extraordinario / no asignado**

y posteriormente relacionarlo con:

- una persona;
- un proveedor;
- un nuevo contratista;
- u otra participación correspondiente.

Esto evita mezclar dentro de una sola identidad ficticia trabajos realizados por
personas diferentes.

La definición detallada de este flujo se terminará al diseñar esta funcionalidad.

---

# 19. Estimación Cliente

Cada proyecto maneja una **Estimación Cliente**.

Actualmente Charles construye esta estimación manualmente utilizando los PDF de las
estimaciones de cada contratista.

El objetivo del sistema es automatizar esta consolidación.

Conceptualmente:

Estimaciones de contratistas
→ cantidades/conceptos de la semana
→ consolidación
→ Estimación Cliente

Charles debe revisar la estimación antes de considerarla definitiva.

---

# 20. Estructura de Estimación Cliente

El formato actual contiene información como:

## Encabezado

- Hoja
- Proyecto
- Estimación N°
- Número de contrato
- Ubicación
- Tipo de estimación:
  - Normal
  - Excedente
  - Extraordinaria
- Fecha
- Contratista
- Periodo
- Cargo a

## Detalle

Por partida/concepto:

- Código
- Descripción
- Unidad
- Cantidad contractual
- Precio unitario
- Importe contractual
- Cantidad de esta estimación
- Importe de esta estimación
- Cantidad acumulada anterior
- Cantidad acumulada nueva
- Importe acumulado
- Importe por ejercer
- Porcentaje por ejercer
- Porcentaje de avance acumulado

## Totales

- Subtotal por partida
- Total contratado
- Total aditivas
- Monto del contrato
- Esta estimación
- Administración
- IVA
- Total

La aplicación debe calcular automáticamente los campos derivados.

---

# 21. Estimación Cliente: cantidades y precios

La cantidad física debe tener una sola fuente de verdad.

Un mismo avance puede tener diferentes valoraciones financieras.

Conceptualmente:

Cantidad ejecutada
→ P.U. contratista
→ valoración contratista

Cantidad ejecutada
→ P.U. capa normal
→ valoración normal

Cantidad ejecutada
→ P.U. privado
→ valoración privada

No se debe duplicar la cantidad física para obtener estas valoraciones.

> **Nota de arquitectura técnica (ver sección 49):** el modelo soporta los tres
> precios (contratista/normal/privado) pero **no asume que siempre son distintos
> entre sí** — es una capacidad flexible, no una regla funcional confirmada hasta
> revisar más archivos reales. Además, cualquier estimación histórica debe
> conservar el precio que aplicó **en ese momento** (snapshot), nunca
> recalcularse con un precio vigente actualizado después.

---

# 22. Versión normal / supervisor

Cada proyecto tiene una versión normal/supervisor.

Esta versión contiene la información que puede utilizarse en la operación diaria sin
exponer precios privados.

Debe compartir con la versión privada:

- estructura física;
- partidas;
- conceptos;
- cantidades;
- avances;
- acumulados;
- información operativa permitida.

Los permisos exactos sobre precios deben respetar la política de confidencialidad
establecida en los documentos generales.

---

# 23. Versión privada

Cada proyecto tiene una versión privada accesible únicamente para usuarios autorizados,
principalmente Administrador y Director.

La versión privada utiliza la misma información física del proyecto pero puede tener:

- precios unitarios privados;
- importes privados;
- administración privada;
- información financiera del cliente;
- anticipos reales;
- conceptos exclusivamente privados;
- materiales exclusivamente privados;
- otros costos exclusivamente privados.

La versión privada NO debe ser una copia independiente que requiera volver a capturar
el avance.

---

# 24. Diferencias reales entre normal y privado

Los formatos actuales demuestran que una misma cantidad física puede tener precios
diferentes.

Ejemplo real de referencia:

Obra Civil:

Cantidad contractual: 1,198 m²

Versión normal:
P.U.: $4,080.00

Versión privada:
P.U.: $5,300.00

Por lo tanto:

`Cantidad física = compartida`

`Precio = depende de la capa`

Esta regla debe respetarse en el diseño de datos.

---

# 25. Aditivas y versión privada

Cuando Andrés crea una aditiva desde la versión normal:

1. Se registra la información física/operativa.
2. La aditiva queda pendiente de autorización.
3. Sergio debe poder verla desde la versión privada.
4. Sergio puede revisar/modificar el precio unitario privado.
5. Sergio confirma la información financiera privada.
6. Al autorizarse, aumenta el contrato correspondiente según las reglas de cada capa.

La cantidad/concepto no debe duplicarse innecesariamente entre normal y privado.

---

# 26. Conceptos exclusivamente privados

Sergio debe poder agregar información que únicamente exista en la capa privada.

Ejemplos:

- aditivas privadas;
- materiales privados;
- otros costos privados;
- ajustes financieros privados.

Estos registros:

- pertenecen al mismo proyecto;
- pueden afectar la estimación/contractual privado;
- NO deben aparecer al supervisor;
- NO deben filtrarse accidentalmente a PDFs normales.

El sistema de permisos debe proteger esta información también a nivel de API, no
solamente ocultándola visualmente.

---

# 27. Otros / Materiales

La Estimación Cliente contiene una partida denominada:

`Otros / Materiales`

Uno de sus principales orígenes son los gastos realizados por Andrés para la obra.

Flujo esperado:

1. Andrés registra gasto.
2. Selecciona proyecto.
3. Captura monto.
4. Captura descripción.
5. Indica método de pago cuando corresponda.
6. Adjunta foto de ticket/factura/evidencia.
7. Queda pendiente de validación.
8. Charles revisa.
9. Charles aprueba o rechaza.
10. Si se aprueba, puede alimentar la partida Otros / Materiales correspondiente.

La versión privada incluye estos gastos aprobados y adicionalmente puede incluir
gastos/materiales privados registrados por Sergio u otro usuario autorizado.

---

# 28. Relación de gastos con Reporte General

Un gasto aprobado puede tener dos efectos distintos:

### Control de Obra

Puede convertirse en costo/material cobrable dentro de la Estimación Cliente.

Reglas vigentes (decisión de Charles, noviembre 2026):

- **Semana abierta (preliminar):** Cliente y Cliente Priv. muestran los gastos cobrables
  aprobados que entrarían al cerrar la semana, con su subtotal y la administración/utilidad
  de cada vista, sumados al total preliminar. Es solo consulta: no crea estimaciones ni liga
  gastos. Usa exactamente los mismos criterios que el cierre.
- **Semana cerrada sin estimación:** al aprobar un gasto cobrable de esa semana se crean sus
  estimaciones (General y Privada, en borrador) y se liga el gasto. Si la semana ya tiene
  estimación, no se crea otra; una estimación emitida nunca se modifica y el gasto pasa a la
  siguiente en borrador.
- El pago de la reposición a quien pagó el gasto es independiente del cobro al cliente.

### Reporte General

Puede representar dinero que debe pagarse o reponerse.

La misma información no debe capturarse nuevamente.

Debe existir trazabilidad entre el registro origen y los movimientos derivados.

---

# 29. Relación con Reporte General — estimaciones

Actualmente Charles consulta los PDF enviados por Andrés y vuelve a capturar en Reporte
General cuánto está solicitando cada contratista.

El sistema debe eliminar esa recaptura.

Conceptualmente:

Pre-estimación contratista aprobada/revisada
→ genera o propone movimiento en Reporte General

Ejemplo:

Villas La Herradura  
Juan Pérez  
Estimación #18  
Solicitado: $72,500

→

Reporte General  
Villas La Herradura  
Juan Pérez  
Estimación #18  
$72,500  
Pendiente de pago

Debe conservarse referencia entre ambos registros.

---

# 30. Administración

Los pagos administrativos no necesariamente nacen de una estimación de contratista.

Actualmente Sergio captura/define información relacionada con administración.

El módulo Reporte General continuará manejando esta información según su propia
especificación.

Control de Obra solamente debe integrarse cuando exista una relación real con costos
del proyecto.

---

# 31. Control Contractual Cliente

Cada proyecto maneja también un **Control Contractual Cliente**.

Su función es mostrar el comportamiento financiero acumulado del contrato semana tras
semana.

Actualmente el reporte contiene al menos:

## Encabezado

- Hoja
- Fecha
- Estimación N°
- Tipo:
  - Normal
  - Excedente
  - Extraordinaria
- Proveedor
- Número de contrato
- Descripción de los trabajos
- Fecha de contrato
- Importe original del contrato
- Fecha de inicio
- Contrato revisado
- Fecha de terminación
- IVA
- Total contrato

---

# 32. Anticipos

El Control Contractual puede manejar anticipos.

Por registro se contemplan campos como:

- número/referencia;
- monto de anticipo;
- amortización;
- retención;
- otros/multas;
- importe;
- IVA;
- importe neto;
- fecha de recepción;
- fecha de pago cuando aplique;
- concepto/comentario.

La versión privada puede contener anticipos reales del cliente que no deben ser
visibles en la versión normal.

---

# 33. Histórico de estimaciones en Control Contractual

Cada estimación cerrada/alimentada debe reflejarse en el Control Contractual.

Actualmente se manejan campos como:

- referencia;
- monto de estimación;
- amortización;
- retención;
- otros/multas;
- importe;
- IVA;
- importe neto;
- fecha de recepción;
- fecha de pago;
- concepto.

El sistema debe generar esta información desde las estimaciones existentes siempre que
sea posible, en lugar de requerir una captura duplicada.

---

# 34. Órdenes de cambio

El Control Contractual contiene una sección de:

`ÓRDENES DE CAMBIO`

relacionada con aditivas/cambios contractuales.

Debe conservar:

- referencia;
- monto;
- amortización;
- retención;
- otros/multas;
- importe;
- IVA;
- importe neto;
- fechas;
- concepto.

La integración exacta con las aditivas deberá mantener trazabilidad entre el cambio
contractual origen y su representación financiera.

---

# 35. Resumen contractual

El Control Contractual debe poder calcular un resumen financiero.

Actualmente contempla conceptos como:

### A la fecha

- Requisitado
- Amortizado
- Retenido
- Otros
- Pagado

### Por ejercer

- Por requisitar
- Por amortizar
- Por pagar

Los cálculos exactos deben documentarse y validarse contra los archivos históricos
antes de automatizar definitivamente cada fórmula.

No se deben inferir fórmulas financieras cuando los archivos existentes no permitan
confirmarlas.

---

# 36. Cierre de estimación

Una estimación debe conservar histórico.

Una vez que una estimación haya sido considerada definitiva y utilizada para generar
reportes, no debe modificarse silenciosamente.

Las correcciones posteriores deben conservar:

- valor anterior;
- valor nuevo;
- usuario;
- fecha;
- motivo.

La estrategia exacta de estados de estimación y reapertura se definirá antes de
implementar el flujo final.

---

# 37. Bitácora

Toda acción relevante de Control de Obra debe generar bitácora.

Como mínimo:

- creación de proyecto;
- modificación de proyecto;
- creación/modificación de contrato;
- creación de estimación;
- modificación de cantidades;
- registro de avance real;
- creación de aditiva;
- autorización/rechazo de aditiva;
- modificación de precio privado;
- creación de concepto privado;
- aprobación/rechazo de gasto;
- cierre/reapertura de estimación.

Registrar:

- usuario;
- fecha/hora;
- acción;
- entidad afectada;
- valor anterior cuando aplique;
- valor nuevo cuando aplique;
- motivo cuando corresponda.

---

# 38. Histórico

Principio no negociable:

**No eliminar información histórica de negocio.**

Los registros pueden:

- cancelarse;
- rechazarse;
- desactivarse;
- corregirse mediante flujo controlado;

pero no deben desaparecer físicamente cuando ya participaron en un proceso financiero
u operativo.

---

# 39. Reportes PDF

La aplicación debe generar directamente los reportes formales utilizados en la
operación.

Como referencia existen actualmente reportes como:

- Control Contractual;
- Estimación de Obra;
- versión normal;
- versión privada.

Los nuevos PDF deben mantener un estilo:

- profesional;
- consistente;
- corporativo;
- legible;
- con identidad de Grupo Conkuali/empresa correspondiente;
- apto para envío a cliente;
- apto para archivo histórico.

No es obligatorio copiar pixel por pixel el diseño actual.

Sí es obligatorio conservar toda la información funcional necesaria.

### Estimación semanal (Cliente y Cliente Priv.) — diciembre 2026

- Conceptos y Gastos de obra / Materiales con las mismas columnas: Unidad,
  Cantidad, P.U., Importe, Adm. (con su %) y Total. En Precio Alzado la
  columna se rotula Util.
- El % va en el encabezado; si una semana tuviera conceptos con % distintos
  (override por concepto), se muestra en cada renglón.
- La Adm. de gastos se reparte por línea en proporción a su importe; la suma
  de la columna es exactamente la administración emitida.
- Resumen: solo «Estimación con administración» y «Gastos con
  administración»; IVA únicamente si la estimación lo lleva; después el Total.

---

# 40. PDF normal vs. PDF privado

La generación de PDF debe respetar estrictamente la capa de información.

### PDF normal

Solo información permitida para esa capa.

### PDF privado

Información financiera privada autorizada.

Nunca debe existir la posibilidad de que un PDF normal incluya accidentalmente:

- P.U. privado;
- importes privados;
- anticipos privados;
- conceptos privados;
- gastos privados.

La separación debe aplicarse desde el origen de los datos, no únicamente ocultando
columnas en la plantilla del PDF.

---

# 41. Histórico de PDFs

Idealmente cada PDF definitivo generado debe poder quedar asociado a:

- proyecto;
- tipo de reporte;
- estimación;
- versión/capa;
- fecha de generación;
- usuario que lo generó.

La estrategia exacta de almacenamiento de archivos se definirá al implementar el
módulo documental/reportes.

---

# 42. Flujo conceptual completo

El flujo objetivo es:

```text
CREAR PROYECTO
      ↓
DEFINIR ESTRUCTURA CONTRACTUAL
      ↓
PARTIDAS / CONCEPTOS
      ↓
ASIGNAR CONTRATISTAS
      ↓
GENERAR CONTRATOS
      ↓
────────────────────────────────
        CICLO SEMANAL
────────────────────────────────
      ↓
ANDRÉS + CONTRATISTA
definen avance proyectado
      ↓
PRE-ESTIMACIÓN CONTRATISTA
      ↓
se determina monto solicitado
      ↓
CHARLES REVISA / CONSOLIDA
      ↓
ESTIMACIÓN CLIENTE
      ↓
NORMAL ───────── PRIVADA
          misma
        información
          física
      ↓
CONTROL CONTRACTUAL
      ↓
REPORTE GENERAL
      ↓
AUTORIZACIÓN / PAGO
```

Paralelamente:

```text
ANDRÉS
  ↓
GASTO + EVIDENCIA
  ↓
CHARLES VALIDA
  ↓
┌──────────────────────────┐
│                          │
ESTIMACIÓN CLIENTE    REPORTE GENERAL
Otros / Materiales     Pago / reposición
```

Y:

```text
ANDRÉS
  ↓
PROPONE ADITIVA
  ↓
SERGIO REVISA
  ↓
DEFINE/CONFIRMA PRECIO PRIVADO
  ↓
AUTORIZA
  ↓
AUMENTA CONTRATO
```

---

# 43. Separación entre avance, solicitud y pago

El sistema debe tratar como conceptos independientes:

## A. Proyección / pre-estimación

¿Qué esperamos ejecutar esta semana?

## B. Avance físico real

¿Qué se ejecutó realmente?

## C. Monto solicitado

¿Cuánto solicita cobrar el contratista?

## D. Monto autorizado

¿Cuánto se autorizó pagar?

## E. Monto pagado

¿Cuánto dinero recibió realmente?

Estos valores pueden ser diferentes.

El sistema debe mostrar las diferencias en lugar de intentar hacerlas coincidir
automáticamente.

---

# 44. Integración entre módulos

Control de Obra será fuente de información para otros módulos.

Debe diseñarse pensando en relaciones explícitas entre entidades, no copiando valores
sin trazabilidad.

Ejemplos:

`EstimaciónContratista → MovimientoReporteGeneral`

`GastoObra → MovimientoReporteGeneral`

`GastoObra → ConceptoOtrosMateriales`

`Aditiva → Contrato`

`EstimaciónCliente → ControlContractual`

Cada registro derivado debe poder rastrearse hasta su origen.

---

# 45. No implementar toda la lógica de una sola vez

Control de Obra es un módulo complejo.

Debe construirse por etapas.

Propuesta inicial:

### Etapa 1 — Proyectos

- listado;
- alta;
- edición;
- estatus;
- permisos.

### Etapa 2 — Estructura contractual

- partidas;
- conceptos;
- contratistas;
- contratos;
- cantidades;
- precios correspondientes.

### Etapa 3 — Estimaciones de contratistas

- pre-estimaciones;
- cantidades proyectadas;
- monto solicitado;
- histórico.

### Etapa 4 — Avance físico

- avance real;
- acumulados;
- diferencias contra proyección.

### Etapa 5 — Aditivas

- captura;
- autorización;
- precios privados;
- integración contractual.

### Etapa 6 — Estimación Cliente

- consolidación automática;
- normal;
- privado;
- revisión/cierre.

### Etapa 7 — Control Contractual

- anticipos;
- histórico de estimaciones;
- órdenes de cambio;
- resumen financiero.

### Etapa 8 — Gastos / Otros / Materiales

- evidencia;
- validación;
- integración con estimación;
- integración con Reporte General.

### Etapa 9 — Reportes PDF

- Estimación Cliente;
- Control Contractual;
- normal;
- privado;
- histórico.

El orden puede ajustarse si existen dependencias técnicas, pero no se debe intentar
construir todo el módulo simultáneamente.

---

# 46. Migración de archivos históricos

Grupo Conkuali cuenta con información histórica importante en Excel.

La migración NO debe realizarse hasta que el modelo de datos correspondiente esté
aprobado.

Orden recomendado:

1. Proyectos
2. Partidas
3. Conceptos
4. Beneficiarios/contratistas
5. Contratos
6. Aditivas
7. Estimaciones históricas
8. Gastos/materiales
9. Información contractual del cliente
10. Relaciones con Reporte General

Debe desarrollarse una estrategia controlada de importación.

No modificar los archivos históricos originales.

---

# 47. Información todavía pendiente de cerrar

Las siguientes reglas todavía requieren análisis antes de considerarse definitivas:

- estados exactos de una pre-estimación;
- flujo exacto de revisión/aprobación de estimaciones;
- momento exacto en que una estimación alimenta Reporte General;
- reglas para pagar menos o más de lo solicitado;
- tratamiento posterior de adelantos/sobrepagos;
- fórmula exacta de ciertos campos del Control Contractual;
- reapertura/corrección de estimaciones cerradas;
- estructura definitiva de trabajos extraordinarios sin contratista;
- relación exacta entre múltiples contratos del mismo contratista;
- reglas de administración por proyecto;
- IVA según proyecto/contrato;
- retenciones;
- amortizaciones;
- excedentes;
- estimaciones extraordinarias;
- almacenamiento definitivo de PDFs;
- reglas exactas para determinar qué conceptos de contratistas consolidan en cada
  concepto de Estimación Cliente.

Estas reglas NO deben inventarse durante el desarrollo.

Cuando una implementación llegue a uno de estos puntos, debe detenerse y solicitar
definición funcional antes de asumir comportamiento.

---

# 48. Objetivo final

Control de Obra debe reemplazar progresivamente el trabajo manual realizado
actualmente entre:

- Excel;
- PDFs;
- WhatsApp;
- Reporte General;
- controles privados.

La meta no es digitalizar exactamente el Excel.

La meta es construir una única fuente de información donde:

- Andrés capture información de campo una sola vez;
- Charles revise y administre;
- Sergio autorice y controle información privada;
- las estimaciones se generen automáticamente;
- el Reporte General reciba información sin recaptura;
- los reportes cliente se generen desde el sistema;
- se conserve todo el histórico;
- y los precios privados permanezcan protegidos.

---

# 49. Decisiones de arquitectura técnica (sesión de diseño, agosto 2026)

Esta sección documenta cómo el análisis técnico de este módulo (hecho junto con
Claude, comparando este documento contra `prisma/schema.prisma` y los módulos ya
construidos) ajustó algunos de los conceptos descritos arriba. **Donde haya
diferencia, esta sección manda** sobre las secciones anteriores para efectos de
implementación — el resto del documento sigue siendo válido como descripción del
negocio.

## 49.1 `BeneficiarioProyecto` no es el contrato

`BeneficiarioProyecto` (entidad ya implementada, ver `03-modulo-reporte-general.md`)
conserva su significado actual: la relación única entre un Beneficiario y un
Proyecto (`@@unique([beneficiarioId, proyectoId])`, sin cambio). Reporte General
sigue trabajando a ese nivel sin modificaciones.

La estructura contractual detallada que pide este documento (partidas, conceptos,
múltiples contratos por obra) se resuelve con entidades nuevas **debajo** de
`BeneficiarioProyecto`, todavía no implementadas:

```text
Beneficiario
   ↓
BeneficiarioProyecto        (ya existe — sin cambio)
   ↓ 1:N
ContratoContratista          (futuro — Etapa 2)
   ↓ 1:N
ContratoConcepto              (futuro — Etapa 2)
```

Ejemplo: Juan Pérez tiene un `BeneficiarioProyecto` en Villas La Herradura, y
dentro de ese `BeneficiarioProyecto` puede tener dos filas de `ContratoContratista`
("Contrato 01 — Obra Civil" y "Contrato 02 — Firmes y Exteriores"). Nunca dos
`BeneficiarioProyecto` para representar dos contratos.

Consecuencia futura ya anticipada: cuando exista `ContratoContratista`, `Aditiva`
se relacionará con el contrato específico (`ContratoContratista`), no con el
`BeneficiarioProyecto` completo — eso implicará mover su FK en esa etapa.

## 49.2 Aditiva: cabecera + detalle

`Aditiva` (ya implementada, con flujo Supervisor-solicita → Director-autoriza) va
a evolucionar a cabecera + detalle, no a extenderse con campos planos:

```text
Aditiva                 (cabecera: proyecto/contrato, descripción, solicitante,
   └── AditivaDetalle     autorizador, estatus, fechas, monto = suma del detalle)
                         (detalle: concepto opcional, descripción, unidad,
                          cantidad, P.U. contratista, valoración normal,
                          P.U. privado, importe)
```

Motivo: una aditiva puede representar varias líneas de trabajo (ej. "Aditiva 03 —
Modificación terraza": demolición adicional + block + zarpeo + instalación
pluvial), no necesariamente un solo concepto.

## 49.3 Tres precios posibles, no una regla de "siempre tres distintos"

El modelo debe soportar tres valoraciones por concepto — precio contratista
(lo que Conkuali paga), precio normal (capa supervisor) y precio privado (capa
Administrador/Director) — pero **no se asume todavía** que en todos los proyectos
los tres sean siempre diferentes o independientes entre sí. Es una capacidad del
modelo, no una regla de negocio confirmada. Se revisará contra más archivos reales
antes de convertirla en regla definitiva.

## 49.4 Snapshots de precios históricos

Los precios "vigentes" de un concepto sirven como default para nuevas capturas,
pero cualquier registro histórico (estimación, y después Estimación Cliente) debe
conservar el precio que aplicó **en el momento en que se generó**, nunca
recalcularse si el precio vigente cambia después. Ejemplo: una estimación de
febrero con P.U. privado $5,300 debe seguir mostrando $5,300 aunque en junio el
precio vigente suba a $5,600.

**Corrección del P.U. de contratista (diciembre 2026, caso MEZQUITAL PA).** Al
asignar un concepto a un contratista, su P.U. se copia al contrato
(`ContratoConcepto`), y Avance de obra y el cierre de semana usan ese P.U.
Cuando se corrige el P.U. de contratista del concepto en Contrato General:

- si el concepto aún no está en ningún corte, el contrato del contratista toma
  el P.U. nuevo y los avances de semanas abiertas capturados con monto se
  recalculan (cantidad × P.U. nuevo) conservando su aprobación;
- semanas cerradas, históricas importadas y cortes generados o pagados no se
  tocan;
- si el concepto ya está en un corte, solo cambia el concepto y se avisa a
  quien edita para que lo revise en Contratistas.

Todo queda en bitácora (Concepto, ContratoConcepto y AvanceConcepto).

## 49.5 `MovimientoSemanal` no es la fuente definitiva del pago real

`MovimientoSemanal` (Reporte General) sigue representando el movimiento/
programación del pago dentro del ciclo semanal — no se declara como el registro
definitivo de cuánto dinero se entregó realmente. Se deja abierta la posibilidad
de una futura entidad `PagoReal` (1:N desde `MovimientoSemanal`) para soportar
pagos parciales/múltiples, fechas, métodos, comprobantes y folio:

```text
EstimacionContratista → MovimientoSemanal → PagoReal (futuro, no implementado)
```

No implementado todavía — el diseño actual de `MovimientoSemanal` no bloquea
agregarlo después (sería una tabla nueva con FK hacia `MovimientoSemanal`).

## 49.6 Seguridad Normal/Privado

Confirmado: la protección de información privada se aplica desde el
servicio/query/API (el `select`/`where` de la consulta misma nunca incluye campos
privados para un solicitante sin permiso), nunca únicamente ocultando componentes
en el frontend. Ver sección 26.

## 49.7 Alcance de la Etapa 1

La Etapa 1 (administración de proyectos) **solo** agrega campos generales a
`Proyecto` (`cliente`, `ubicacion`, `numeroContrato`, `descripcion`, `notas`,
`fechaEstimadaTermino` — todos opcionales) y la pantalla/servicios para
administrarlo. `cliente` es texto libre por ahora (no hay todavía un catálogo
`Cliente` con razón social/RFC/contactos). `numeroContrato` representa el
contrato principal del proyecto con el cliente — **no** los contratos de
contratistas, que se resuelven después con `ContratoContratista`. Ninguna de las
entidades de las secciones 49.1–49.5 se crea en esta etapa.

## 49.8 Avance físico (`AvanceConcepto`) — decisión de sesión, agosto 2026

`AvanceConcepto` se agrega como entidad nueva, aditiva, sin tocar el modelo
contractual existente:

```text
Concepto (ya existe)
   ↓ 1:N
AvanceConcepto (nuevo) — único por (conceptoId, semanaId)
```

Decisiones tomadas:

- **El avance vive a nivel de `Concepto`, no de `ContratoConcepto`.** Es la
  única fuente de verdad de la cantidad física ejecutada (sección 14). Cuando
  un concepto está asignado a un solo contratista, su avance se muestra en la
  tarjeta de ese contratista (pestaña Contratistas) sin ambigüedad. Cuando un
  concepto está repartido entre varios `ContratoContratista`, el sistema **no
  prorratea ni atribuye** el avance a ninguno — se muestra `—` con la nota
  "Concepto compartido · avance no atribuible por contratista". Atribuir avance
  por contratista de forma fina, si se necesita en el futuro, requeriría
  capturar por `ContratoConcepto` en lugar de por `Concepto` — cambio que no se
  hizo aquí a propósito.
- **Nada calculado se guarda.** `AvanceConcepto.cantidadEjecutada` es lo
  capturado esa semana únicamente. Acumulado, pendiente y % de avance se
  derivan siempre en lectura sumando las filas de todas las semanas hasta la
  consultada (ordenadas por `Semana.fechaInicio`, no por `numero`/`anio`, para
  no romperse en cambios de año).
- **`empresaId` explícito** en `AvanceConcepto` (por decisión de arquitectura,
  aunque sea alcanzable transitivamente vía `concepto → partida → proyecto →
  empresa` — a diferencia de `ContratoConcepto`, que no lo tiene).
- **Excedente sobre lo contratado**: bloquea el guardado con un mensaje claro
  (no hay todavía regla de aditivas/excedentes extraordinarios — sección 5 del
  documento original). Se revisará cuando se diseñe el manejo de cantidades
  extraordinarias.
- **"Avance físico general" del proyecto** queda sin calcular — no existe
  todavía una metodología válida para promediar % entre conceptos con
  unidades distintas (m², piezas, ml) sin una base de ponderación económica, y
  esta pantalla no maneja precios. El indicador queda preparado visualmente
  ("— · Pendiente de definir metodología") hasta que se defina esa base.
- **Permisos explícitos**: `puedeReportarAvance()` lista los 4 roles actuales
  (Supervisor, Administrador, Director, Master) uno por uno, no "cualquier
  usuario activo" — un rol nuevo en el futuro no hereda este permiso
  automáticamente.
- La lógica de `Semana` (antes en `lib/server/reporte-general/semanas.ts`) se
  reubicó a `lib/server/semanas.ts` — es una entidad de la Empresa, compartida
  por Reporte General y Control de Obra, no propia de ningún módulo.

## 49.9 Contrato General / Contrato General Privado — decisión de sesión, agosto 2026 (Etapa A: schema base)

Esta sección **sustituye** el modelo de "tres precios normal/privado" descrito
en las secciones 19-27 y 49.3. Ya no se trata de tres precios equivalentes con
distinta visibilidad — son **componentes de costo distintos**
(contratista/materiales/indirectos/herramienta) más un % de utilidad o
administración, y la línea Normal/Privado corta por campo específico, no por
"todo o nada". También sustituye la frase de la sección 4 *"[Supervisor] NO
debe tener acceso a precios financieros privados"* — el Supervisor sí ve el
presupuesto operativo del Contrato General (ver más abajo qué campos exactos).

### Dos esquemas contractuales por proyecto

`Proyecto.esquemaContractual` (`PRECIO_ALZADO | ADMINISTRACION`, nullable —
**no se infiere** para proyectos existentes, Administrador/Director lo asigna
a propósito):

- **Precio Alzado**: costo base = Contratista + Materiales + Indirectos +
  Herramienta; precio cliente = costo base × (1 + % utilidad).
- **Administración**: no usa Indirectos ni Herramienta; precio cliente = costo
  real (Contratista + Materiales + otros gastos) × (1 + % administración). El
  cliente sí puede ver el % de administración en este esquema (no así la
  utilidad de Precio Alzado).

Los campos de Indirectos/Herramienta existen en el schema para ambos esquemas
(no se ocultan a nivel de columna) — qué aplica según el esquema se valida en
el servicio, no en la base de datos.

### Contrato General vs. Contrato General Privado

No son dos contratos ni dos fuentes de verdad — es la misma estructura
(`Partida` → `Concepto`) con visibilidad distinta por campo:

- **Contrato General** (Supervisor, Administrador, Director, Master):
  descripción, unidad, cantidad, presupuesto de Contratista, presupuesto de
  Materiales, subtotal por partida, avance físico.
- **Contrato General Privado** (solo Administrador/Director/Master — mismo
  rol-set que `puedeAdministrarProyectos()`, sin permiso nuevo): Indirectos,
  Herramienta, % utilidad/administración, precio unitario final al cliente,
  márgenes comerciales.

### Precio recomendado vs. precio comercial

`Concepto.precioUnitarioClienteOverride` (nullable) es la única cifra
comercial que se **guarda** — es una decisión de Administrador/Director que no
se puede derivar de nada. El precio recomendado (costo base × 1+%) nunca se
guarda, se calcula siempre en lectura. Regla:

```
precioUnitarioCliente = concepto.precioUnitarioClienteOverride ?? precioCalculado
```

Cuando existe override, ambos valores (recomendado y comercial) deben poder
verse simultáneamente — nunca solo el resultado final, para poder analizar
margen después.

### Porcentajes — siempre campos separados, nunca uno genérico

`Proyecto.porcentajeUtilidadDefault` / `Proyecto.porcentajeAdministracionDefault`,
y a nivel `Concepto`: `porcentajeUtilidad` / `porcentajeAdministracion`
(override; `null` = usa el default del proyecto). Se mantienen separados a
propósito — un campo único cuyo significado dependiera de
`esquemaContractual` fue descartado explícitamente para que el dato nunca sea
ambiguo por sí mismo.

### Pagos por contrato específico (preparación, no implementado)

`MovimientoSemanal.contratoContratistaId` (nullable) permite, cuando
corresponda, ligar un pago a un `ContratoContratista` específico — sin asumir
"un contratista = un contrato por proyecto". Mientras sea `null`, el
movimiento sigue funcionando exactamente igual que hoy (asociado solo a
`BeneficiarioProyecto`). Esto prepara —sin implementar todavía— Pagado
acumulado/Saldo/comparación avance-vs-pagado/Estado de cuenta por contrato.

### Qué NO se hizo en esta etapa (a propósito)

- No se movió la relación de `Aditiva` hacia `ContratoContratista` (sigue
  ligada a `BeneficiarioProyecto`, ver 49.1) — toca cálculos que ya usa
  Reporte General, se hará en una etapa separada.
- No existe todavía `EstimacionContratista` (cabecera+detalle, sección 12 del
  rediseño) ni Estado de Cuenta por contratista.
- No hay todavía captura de gasto real de materiales (sección 13) — el módulo
  de requisiciones/compras/gastos no existe aún; `precioUnitarioMateriales`
  por ahora es solo presupuesto.
- Ninguna UI se modificó en esta etapa — solo schema (migración
  `20260814041200_contrato_general_base`, totalmente aditiva, sin defaults
  que alteren proyectos/conceptos existentes).
  por Reporte General y Control de Obra, no propia de ningún módulo.
## 49.10 Semanas históricas importadas (migración de obras desde Excel, noviembre 2026)

Estado: **implementado** (noviembre 2026). Primera obra: MISSISSIPPI.

- `CierreSemanaProyecto.historicoImportado` marca una semana cuyo avance aprobado se migró desde Excel y cuya estimación se emitió fuera de ARQENTO. Solo la escribe el importador.
- Una semana así **no se reabre**, **no se materializa** su estimación y aprobar un gasto en ella no crea estimación. Así no se generan otra vez cortes, estimación ni folios por todo el histórico.
- **Asignación con cantidad completa (decisión del 1-dic-2026, sustituye la regla de noviembre).** Al asignar un concepto, el contrato del contratista lleva la **cantidad contratada completa**, aunque el concepto ya esté ejecutado en parte o al 100 % en el histórico. Así se arman los contratos completos de las obras migradas.
- **El histórico cuenta como del contratista asignado**, ejecutado, estimado y **ya pagado fuera de ARQENTO**:
  - En Contratistas, "Ejecutado" incluye el histórico, con la nota "incluye X histórico importado".
  - "Estimado acumulado" suma el histórico (cantidad histórica, a lo más la asignada, × P.U. de la asignación). Lo hace antes del primer corte, así que también entra en "estimado anterior" del detalle del corte y del recibo. El saldo contractual no lo vuelve a cobrar.
  - "Pagado acumulado" sigue contando solo dinero de movimientos registrados en ARQENTO. El histórico no genera cortes, movimientos ni recibos.
  - En Reporte General, "Acumulado aprobado" incluye el histórico, con el mismo saldo que Contratistas.
- **Asignaciones anteriores.** Las asignaciones creadas con la regla anterior (contratada menos histórico) se suben a la cantidad contratada con `scripts/mantenimiento/completar-asignaciones-historico.ts`. El script tiene vista previa, es idempotente y deja cada cambio en la bitácora. En producción había 9, en MEZQUITAL PA, MISSISSIPPI (Corte) y VILLAS LA HERRADURA.
- Una obra sin semanas históricas importadas se comporta exactamente igual que antes.

### Partida de materiales y gastos: no se asigna a contratistas (1-dic-2026)

Los conceptos de la partida «OTROS // MATERIALES» son materiales y gastos de la obra, no trabajo de un contratista:
- No aparecen en el selector «Asignar concepto» de Contratistas.
- El servidor rechaza asignarlos.
- Aplica en todas las obras, migradas o no.

La partida no tiene otra marca, así que se reconoce por el nombre, sin importar mayúsculas, acentos ni signos. Entra si todas sus palabras son de este grupo y al menos una es «material» o «materiales»: otros, material(es), y, gasto(s). Entran «OTROS // MATERIALES», «Materiales» y «Material y gastos». No entra «ELECTRICIDAD MANO DE OBRA Y MATERIAL», que sí es de un contratista.

### Procedimiento: ajustar solo el P.U. de una asignación (antes del primer cierre)

La interfaz todavía no permite editar una asignación. Mientras tanto, el ajuste se hace con `scripts/mantenimiento/ajustar-pu-asignacion.ts`. El script cambia **únicamente** `ContratoConcepto.precioUnitarioContratista` de esa asignación.

- **Lo que no toca:** la cantidad asignada, salvo que se indique `NUEVA_CANTIDAD`. Tampoco el P.U. General ni el Privado del concepto, otras asignaciones, avances, cortes, recibos, movimientos ni estimaciones.
- **Cuándo hacerlo:** antes de cerrar la primera semana con avance de ese concepto. Un corte ya generado conserva el precio con que se generó; el nuevo precio aplica a los cortes siguientes.

Pasos:

1. Vista previa, sin escribir nada:
   ```
   PROYECTO_ID=… CONCEPTO_TEXTO="<inicio de la descripción>" NUEVO_PU=… USUARIO_EMAIL=<admin> \
   MOTIVO="<acuerdo que lo respalda>" node --conditions=react-server --import tsx scripts/mantenimiento/ajustar-pu-asignacion.ts
   ```
2. Revisar que la vista previa diga `Cantidad: X → X` (sin cambio) y el P.U. esperado.
3. Repetir con `APLICAR=1`. El cambio queda en bitácora (`ContratoConcepto`, EDITAR, con el motivo).
4. Verificar en Contratistas el nuevo contrato vigente del contratista.

Los precios que se usaron en las pruebas de la migración **no constituyen un acuerdo aprobado**. Cada ajuste requiere la confirmación de Sergio o Charles.

## 49.11 Cantidad estimada por capa (noviembre 2026)

Estado: **implementado** (noviembre 2026). Decisión de Charles, 24-nov-2026: el Privado necesita cantidades estimadas propias, también en semanas nuevas.

Cuatro datos distintos que no se mezclan:

1. **Cantidad contratada por capa.** `Concepto.cantidadContratada` es el General; el Privado usa `cantidadContratadaPrivado` cuando existe. Esto aplica también al monto de contrato privado de Control Contractual.
2. **Avance físico** (`AvanceConcepto`). Es lo único que decide lo ejecutado, lo disponible para asignar, los cortes y los saldos de contratistas. No cambia con esta regla.
3. **Cantidad e importe estimados por capa** (`EstimadoCapaConcepto`). Es lo que una capa estima al cliente en una semana:
   - **Semana normal:** sin captura, la capa estima el avance físico aprobado, igual que antes. Con captura, estima la cantidad capturada. `importeBase` opcional fija el importe exacto antes de administración.
   - **Semana histórica importada:** la capa estima solo lo que trae el Excel por estimación, con su cantidad e importe originales. El físico de esas semanas nunca se convierte en estimado.
   - El "anterior" de cada capa en una estimación nueva es la suma de lo que esa capa estimó en semanas anteriores.
4. **Cobros y pagos.** Solo los movimientos registrados (`MovimientoFinancieroCliente`, movimientos semanales). Un importe estimado no es un cobro.

Reglas de la captura privada (Cliente Priv. → Estimación):

- Solo Administrador o Director con Vista privada activa y Privado habilitado en la Empresa. El servidor lo valida (`puedeCapturarEstimadoPrivado`).
- Solo en semanas no históricas, y mientras la estimación privada de esa semana no esté emitida.
- Requiere motivo, que queda en bitácora (`EstimadoCapaConcepto`, CREAR / EDITAR / ELIMINAR).
- No crea cortes, movimientos, deuda de contratistas ni cuentas por cobrar.
- Al emitir, la capa congela sus propias cantidades en `EstimacionClienteCapaConcepto` (columnas nuevas, nulas en las emisiones anteriores).
- Una captura en 0 excluye el concepto solo de la estimación privada de esa semana. Por ejemplo, una semana de vigilancia ya cobrada en otra estimación privada.
- La capa General solo tiene filas importadas de semanas históricas. No se captura en semanas nuevas.

Una obra sin semanas históricas importadas y sin capturas privadas se comporta exactamente igual que antes.

## 49.12 Bloqueo de cierre y estimaciones por obra (noviembre 2026)

`Proyecto.motivoBloqueoEstimaciones` con texto hace que el servidor rechace, solo en esa obra: cerrar semanas, crear estimaciones (cierre o materialización) y emitirlas. Aprobar un gasto sigue permitido, pero no crea estimación. Vacío = opera normal.

Se usa cuando operar duplicaría cargos resueltos fuera de ARQENTO. Primera obra: MISSISSIPPI, mientras se resuelve el arranque de la estimación 42. Se pone y se quita con `scripts/mantenimiento/bloqueo-estimaciones.ts` (bitácora). El motivo lo ve cualquier rol de la obra: no debe incluir información privada.

Capturar y aprobar avance físico, y asignar contratistas, sigue permitido.

## 49.12.1 Emitir la Privada emite también la General (diciembre 2026)

Decisión del usuario (7-dic-2026):

- Al emitir la estimación **Privada** de una semana, en la misma operación se emite la **General** de esa semana si sigue en borrador. Queda con su propio folio y su propio IVA (el que tenga configurado su borrador), y no se le aplica fondo: el cobro real ya es de la Privada.
- Al emitir la **General**, la Privada **no** se emite.
- Si la General no tiene importe o no existe, la Privada se emite sola y la pantalla avisa por qué no se emitió la General.
- Emitir la General de esta forma genera, igual que a mano, los pagos de administración interna de la semana en el Reporte General.
- No es retroactiva: las semanas con la Privada ya emitida y la General en borrador (Asador S47, Ciénega S48 y S49, Lomas del sur S49, Mississippi S49) se quedan así; su General se emite a mano si se necesita.

## 49.12.2 Las estimaciones se emiten en orden de semana (diciembre 2026)

Decisión del usuario (8-dic-2026). El folio se asigna al emitir, así que emitir una semana posterior antes que una anterior dejaba los números al revés (caso ASADOR GUADALUPE: la General de la semana 49 se emitió primero y quedó como Estimación 1, y la de la 47 como Estimación 2).

- No se puede emitir una semana mientras una semana **anterior de la misma capa** (General o Privada) siga en borrador **con importe**. El aviso dice cuál emitir primero. Los folios ya emitidos nunca se renumeran solos.
- Un borrador anterior **sin importe** no bloquea, porque nunca se puede emitir.
- Al emitir la Privada, si la General de esa semana va detrás de una General anterior sin emitir, la General no se emite sola (la Privada sí), y la pantalla dice cuál falta. La ventana de emitir ya no anuncia «También se emitirá la General» en ese caso.
- Al 8-dic-2026 solo CIÉNEGA tiene una General anterior en borrador (semana 48, antes que la 49), así que su General 48 se emite antes que las siguientes.
- Corrección de datos (8-dic-2026, autorizada por el usuario): en ASADOR GUADALUPE la General de la semana 47 pasó a Estimación 1 y la de la 49 a Estimación 2. Ninguna tenía pagos aplicados. Queda en bitácora. Respaldo previo: `prd-2026-12-08-antes-folios-asador.dump`.

## 49.12.3 Cancelar emisión (diciembre 2026)

Decisión del usuario (18-dic-2026), después de emitir por error VILLAS LA HERRADURA S51 y ASADOR GUADALUPE S51 (las dos se revirtieron a mano ese día, con respaldo y bitácora).

- Botón **«Cancelar emisión»** en la estimación emitida (General o Privada). Solo Administrador y Director (quienes emiten). Pide **motivo**.
- La estimación regresa a **borrador** y su folio regresa al contador: al volver a emitir toma **el mismo número**.
- Solo la **última emitida** de su tipo. No se puede si tiene **cobros o fondo aplicado vigentes** (se cancelan antes en Control contractual) o si ya está **en Contabilidad**.
- Al cancelar la **Privada** se puede cancelar también la **General** de la misma semana (casilla marcada por default; emitir la Privada la emite sola). Todo o nada.
- Se borra lo congelado al emitir (precios, gastos de la capa) y los datos del documento congelados en la primera descarga (fecha de corte, monto de contrato, logo); todo queda completo en la bitácora con el motivo.
- Si se cancela una General, la administración interna de la semana vuelve a su base preliminar del cierre; si ya estaba pagada, queda marcada para revisión (sin cambiar lo pagado).
- La semana sigue **cerrada**; ya sin nada emitido se puede reabrir.

## 49.13 Gasto cobrable solo en Privado (noviembre 2026)

Un gasto u orden de compra puede ser «Cobrable solo en Privado»: entra a la estimación privada con su administración y nunca a la General. Solo la elige quien ve información privada. Para el Supervisor el gasto no existe: tampoco su orden de compra, PDF, archivos, requisición o reposición, salvo lo que él capturó, solicitó o pagó (lo ve como no cobrable). Administrador o Director con Vista privada apagada lo ven como no cobrable, porque es un pago real de la empresa; si lo editan se conserva. Las órdenes de compra ahora también dejan elegir el tratamiento, que pasa al gasto que generan. «Cobrable en estimación» sigue entrando a las dos capas.

Decisión (24-nov-2026): la estimación 42 de MISSISSIPPI es la semana 48 normal, en ambas capas: vigilancia en General y Privado, y material Jerez solo en Privado. Sustituye la representación aparte de la 42; sus cobros y pagos todavía no se realizan.

### Asignar y quitar conceptos a contratistas (noviembre 2026)

El Supervisor puede asignar conceptos a los contratos existentes de sus obras y quitarlos. Crear contratistas o contratos sigue siendo de Administrador/Director. Quitar deja el concepto libre y conserva su avance; queda en bitácora. No se puede quitar si ya está en un corte. Con avance aprobado de una semana operada en ARQENTO solo lo quita Administrador o Director, porque cambia a quién se le pagaría.

### Partidas y conceptos propuestos por el Supervisor (noviembre 2026)

El Supervisor propone partidas y conceptos en Contrato General de sus obras; quedan por aprobar en `PropuestaContrato`, fuera del contrato: no suman, no se capturan ni se asignan. Administrador o Director aprueban (se crea la partida o el concepto) o rechazan con motivo. Aprobar un concepto de una partida pendiente aprueba la partida; rechazar la partida rechaza sus conceptos pendientes. El Supervisor retira lo suyo y ve el motivo de lo rechazado 30 días. No edita ni elimina lo ya aprobado. Todo queda en bitácora.

### Avance que excede lo contratado (noviembre 2026)

Sustituye el bloqueo de 49.8. Se puede guardar; se ve en rojo y queda pendiente. Solo Administrador o Director lo aprueba, confirmando la nueva cantidad. Al aprobar, lo contratado sube hasta lo ejecutado: Contrato General, la cantidad propia de Privado si su estimado también la rebasa (sin cantidad propia sigue a General) y la cantidad del contrato del contratista (completa, también en obras migradas; ver 49.10). Los P.U., estimaciones emitidas y cortes no cambian; contratos, saldos y avances se recalculan solos. Rechazar no cambia el contrato. Solo aumenta: si después se corrige a la baja, lo contratado se ajusta a mano en Contrato General. Todo queda en bitácora.

### Aumentar cantidad en Contrato General (noviembre 2026)

Al subir a mano la cantidad de un concepto en Contrato General, el contrato del contratista que lo tiene asignado sube la misma diferencia (si tenía 8 de 8 y el General pasa a 12, el contrato pasa a 12; si a propósito tenía menos, conserva esa diferencia). Solo aumenta: bajar la cantidad no reduce el contrato. No cambia P.U., cortes, recibos ya generados ni estimaciones emitidas; la cantidad propia de Privado tampoco (sin ella, Privado ya sigue a General). Queda en bitácora. Antes de esta regla, el General subía y el contrato del contratista no, y su saldo salía negativo (caso Nelson Acosta, CIENEGA, corregido el 26-nov-2026 con su recibo S48 regenerado como REC-000017).

### Captura de avance por monto (noviembre 2026)

Todo rol que reporta avance, Supervisor incluido, puede capturar la cantidad o el monto; el otro se calcula solo. Un concepto sin contratista usa el P.U. del concepto en Contrato General, el mismo que hereda la asignación. El monto tecleado se conserva exacto para el corte del contratista; la estimación al cliente sigue calculándose con la cantidad (3 decimales). Queda pendiente de aprobación como siempre, y la semana no cierra con conceptos sin contratista.

### Dos personas capturando la misma partida (diciembre 2026)

- **Qué se envía:** cada partida manda solo los conceptos modificados, incluido un cambio explícito a cero. Cada concepto va con la versión que el usuario vio al empezar a editarlo (fecha de última modificación del avance).
- **Verificación en el guardado:** se bloquean los conceptos (mismo orden que aprobar). En la misma transacción se revisan la versión, la semana cerrada y el candado de cortes liquidados o con recibo firmado antes de escribir.
- **Conceptos distintos:** se conservan ambos cambios.
- **Mismo concepto ya guardado por otra persona** (o aprobado o rechazado después de abrir la pantalla):
  - se rechaza la partida completa y no se escribe nada;
  - la pantalla conserva la captura y muestra lo guardado (cantidad, monto, estado, quién y cuándo);
  - el usuario puede elegir «Usar valor guardado» o volver a guardar, ya revisado, para conservar su captura.
- Si lo guardado ya es exactamente lo capturado, no hay conflicto.

### Actualización automática (piloto, diciembre 2026)

- **Cuándo consulta:** mientras la pestaña está visible, Avance de obra pregunta cada 10 s si cambió algo de esa obra y semana, y pregunta de inmediato al volver a la pestaña. Con la pestaña oculta no consulta.
- **Cómo consulta:** una ruta GET de solo lectura, `/api/control-de-obra/proyectos/[id]/avance/version`, con el mismo acceso que la pantalla. Regresa una huella sin importes: conteos y fechas de avance, cierre, partidas, conceptos y asignaciones. No es una Server Action, para no retrasar los guardados.
- **Qué pasa cuando cambia:** solo entonces se recarga la tabla. Totales y columnas se recalculan en el servidor. Los conceptos que el usuario no está editando toman lo guardado; su captura en curso se conserva. Si cerraron o reabrieron la semana, la pantalla cambia a solo lectura o vuelve a ser editable.
- **Interruptor:** `AVANCE_ACTUALIZACION_AUTOMATICA=off` lo apaga sin cambiar código.
- **Costo estimado:** 6 consultas por minuto por usuario con la pantalla abierta (unas 3 lecturas cada una). Mientras alguien tenga la pantalla visible, la base de datos de producción no se suspende.

### Partida ADITIVAS (noviembre 2026)

Toda obra nueva (formal o momentánea) nace con la partida «ADITIVAS», y esa partida siempre va al final: Contrato General, Privado, Avance, Contratistas, estimaciones y PDF. Las partidas que se agreguen después, también las que propone el Supervisor, quedan arriba de ella. El final se guarda como un orden reservado (`ORDEN_PARTIDA_ADITIVAS`, `lib/control-de-obra/partida-aditivas.ts`), y ninguna otra partida puede alcanzarlo. Cuenta como partida de aditivas cualquier partida activa cuyo nombre empiece con «Aditiva» o «Aditivas» (por ejemplo «ADITIVA 01»).

Obras existentes (migración `20261207090000_partida_aditivas`): a las que no tenían partida de aditivas se les agregó «ADITIVAS». Las que ya tenían una («Proyecto demo 1» y «MISSISSIPPI (Corte)») conservan la suya, que pasa al final. Gastos de Empresa no es obra y no la lleva. Cada alta y cada cambio de orden queda en bitácora. Las estimaciones ya congeladas conservan su orden.

## 49.14 Obras visibles por Supervisor (noviembre 2026)

Administrador y Director eligen qué obras ve cada Supervisor en Proyectos → Accesos de supervisores (tabla `accesos_obra`, con bitácora). El servidor lo aplica en Proyectos, Inicio, Gastos, órdenes de compra, requisiciones, archivos y cualquier enlace directo: una obra sin acceso «no existe» para él. Regla única en `lib/server/control-de-obra/obras-visibles.ts`.

- Los supervisores que ya existían conservan todas sus obras hasta que se ajusten; obras y supervisores nuevos empiezan sin acceso.
- Nombrar a un Supervisor responsable de una obra le da acceso a ella.
- Reporte General del Supervisor: solo sus pagos (por su registro de pago vinculado) y los gastos que capturó o pagó, de cualquier obra: perder el acceso no oculta lo que se le debe.
- Gastos de Empresa: puede capturar, pero solo ve los suyos.
- **Gastos de otras obras (diciembre 2026):** al registrar un gasto en el módulo Gastos, el Supervisor puede elegir cualquier obra activa o pausada de la empresa, aunque no la tenga asignada (hace gastos que caen en otras obras y se cobran ahí). De esa obra solo ve, corrige y envía a revisión los gastos que él capturó, y su reposición; nada más. Administrador o Director lo aprueban o rechazan en la obra, y de ahí se cobra en la estimación.
- Administrador, Director y Master no cambian. Comercialización tiene su propio alcance y no cambia.

## 49.15 Estimaciones emitidas antes de ARQENTO (noviembre 2026)

`EstimacionExterna` guarda, por número y capa, el importe, IVA, neto, fechas y concepto de la hoja contractual de origen. Es solo consulta y la escribe el importador. Decisión: los montos coinciden con la hoja renglón por renglón y no se recalculan desde los conceptos.

- Suma en estimado, saldo y avance de Control contractual (pantalla y PDF). No entra a cobrado ni por cobrar: su cobro no está conciliado.
- La semana histórica muestra sus conceptos cargados y, si no suman lo mismo que la hoja, un «Ajuste a la hoja original».
- La fecha de pago es la escrita en la hoja; no es un cobro. Privado exige ver información privada.

### Fondo del cliente recibido antes de ARQENTO (diciembre 2026)

Para obras migradas cuyo cliente entregó un fondo antes de ARQENTO (primer caso: Villas La Herradura). Lo captura el usuario en **Cliente Priv. → Control contractual → Aportaciones → Registrar aportación**, eligiendo el «Tipo de abono». Ningún importador lo carga.

| Tipo de abono | Qué es | Qué hace ARQENTO |
|---|---|---|
| Aportación | Dinero que entra hoy | Igual que siempre: fondo compartido por General y Privado, y aparece como ingreso |
| Fondo total histórico | Todo lo que el cliente entregó antes de ARQENTO | Al capturarlo se aplica **una sola vez** a las estimaciones privadas importadas, en orden de folio y por lo que le falta a cada una. Lo que sobra queda disponible para la siguiente estimación privada |
| Saldo disponible al corte | Lo que quedaba después de la última estimación importada | No se aplica a las importadas (ya están descontadas). Queda disponible completo para la siguiente estimación privada |

Reglas:
- El fondo anterior a ARQENTO es **solo de Privado**. General no lo ve ni lo consume, aunque su estimación se emita primero con «aplicar fondo». Las aplicaciones de Privado consumen primero este fondo y después el normal.
- No es un ingreso nuevo: no aparece en Contabilidad → Ingresos, no admite datos fiscales ni decoración de Ingreso, y no cuenta en las entradas de Inicio.
- Uno vigente por obra, de un solo tipo, para no descontar dos veces las estimaciones importadas.
- La `EstimacionExterna` no cambia: folio, importe e historial quedan como se importaron. Cada aplicación es un `APLICACION_ESTIMACION` ligado a `estimacionExternaId`, y un CHECK en la base impide mezclarlo con estimaciones de ARQENTO.
- «Aplicar al histórico» se puede repetir: solo cubre lo que falta. Si el fondo total no alcanza, cubre hasta donde llega y Control contractual muestra el «Histórico sin cubrir».
- El monto no se edita: se cancela con motivo y se captura de nuevo. Cancelar un fondo total cancela también sus aplicaciones al histórico. Se bloquea si el fondo ya cubrió estimaciones nuevas.
- Control contractual Privado muestra el fondo capturado, lo aplicado al histórico («N de M est.»), lo que falta cubrir y lo disponible para estimaciones nuevas. La tabla de estimaciones importadas agrega la columna «Cubierto con fondo».

## 49.16 Quién pagó un gasto y cancelar un gasto aprobado (noviembre 2026)

Decisión de Charles, a raíz de un gasto de gasolina en CIENEGA que se aprobó sin indicar que lo había pagado Andrés.

- **Supervisor:** todo gasto que registra lo pagó él. No elige quién pagó; el sistema lo pone a su beneficiario de pago vinculado y, al aprobarse, entra a su reposición. Sin beneficiario vinculado no puede registrar gastos hasta que un Administrador lo vincule en Catálogos.
- **Administrador y Director:** siguen eligiendo entre la empresa, ellos mismos u otra persona. Desde diciembre 2026, quien ve Préstamos entre obras también puede elegir **«Otra obra o persona (préstamo)»**: otra obra o una persona de Préstamos, como Javi (ver [10-prestamos-entre-obras.md](10-prestamos-entre-obras.md), «Gasto pagado por otra obra» y «Gasto pagado por una persona»).
- **Obra cerrada, pausada o cancelada (24-dic-2026):** ya no recibe gastos nuevos. No aparece al registrar un gasto (en ningún rol) y el servidor rechaza el gasto aunque se intente desde la obra. Sus gastos anteriores se conservan y se pueden revisar. Los gastos de empresa no cambian. Caso: VISTANCIAS FRAILE se cerró al terminar la obra.
- **Cancelar un gasto aprobado:** solo Administrador o Director, con motivo. El gasto no se borra: queda «Cancelado» con su motivo, conserva quién lo aprobó y todo queda en bitácora. Quien lo capturó lo vuelve a subir bien.
  - Si estaba en una reposición sin pagar, sale de ella y su pago pendiente en Reporte General se recalcula. Si la reposición se queda sin gastos, queda rechazada y su movimiento cancelado en $0; un gasto aprobado después abre una reposición nueva.
  - Si estaba en una estimación al cliente en borrador, se desliga de ella.
  - No se puede cancelar, y no cambia nada, si su reposición ya tiene abonos o está pagada, si ya está en una estimación emitida, si viene de una orden de compra o si Contabilidad ya registró su pago.

## 49.17 Recibos y estimaciones para el Supervisor; concepto en Reporte General (noviembre 2026)

Decisión de Charles.

- **Supervisor:** en Contratistas de sus obras ve las estimaciones de cada contratista (importe, acumulado, saldo, estado de pago, detalle) y descarga sus recibos y el recibo firmado. También «Descargar todos los recibos» de una semana cerrada, que para él solo baja los recibos que ya existen.
- **Solo Administrador y Director** generan recibos (y regeneran con folio nuevo) y suben el recibo firmado. Nada de esto cambia para ellos.
- El Supervisor nunca ve recibos ni estimaciones de obras que no tiene asignadas.
- **Reporte General, Administración:** nueva columna «Concepto» con el concepto de la persona en la obra. En una reposición (en cualquier sección), esa celda muestra de qué gastos se compone: el primero y cuántos más, y al abrirla cada gasto con su fecha e importe.

> **Actualización (diciembre 2026):** el Supervisor también genera recibos y sube el firmado en sus obras. Ver «Supervisor de campo» al inicio de este documento.

## 49.18 Gastos de la obra: actualización automática y ediciones simultáneas (diciembre 2026)

**Actualización automática (piloto).** Aplica solo al listado de Gastos de la obra: Proyecto → Ejecución → Gastos, con la sección de reposiciones de esa misma pantalla.
- **Cuándo consulta:** mientras la pestaña está visible, cada 10 s y en cuanto se vuelve a ella. Con la pestaña oculta no consulta.
- **Cómo consulta:** una ruta GET de solo lectura, `/api/control-de-obra/proyectos/[id]/gastos/version`, con el mismo componente de Avance de obra.
  - La huella cuenta gastos, reposiciones y abonos de la obra y la semana, y sus fechas de modificación. No incluye importes.
  - Usa **los mismos filtros y permisos que el listado**: obras visibles del Supervisor, gastos «solo Privado», categorías sensibles y reposiciones visibles. Un cambio en algo que el usuario no ve no mueve su versión.
- **Qué detecta:**
  - registros, ediciones, aprobaciones, rechazos, cancelaciones, facturas, reposiciones y abonos;
  - un gasto que el corte manda a la semana siguiente solo aparece a quien ve esa semana.
- **Qué pasa cuando cambia:** solo entonces se recarga el listado y sus totales, con la semana elegida. Un formulario abierto conserva sus campos y el comprobante elegido.
- **Interruptor:** `GASTOS_ACTUALIZACION_AUTOMATICA=off` en Vercel, con redeploy, lo apaga sin cambiar código.

**Edición simultánea de un gasto pendiente.**
- **Verificación al guardar:** el formulario envía la versión del gasto que se abrió (fecha de última modificación). La edición bloquea la fila del gasto (el mismo bloqueo que aprobar) y verifica la versión dentro de la transacción antes de escribir.
- **Si alguien lo editó, aprobó, rechazó o canceló antes:**
  - no se guarda nada;
  - se avisa qué pasó, quién y cuándo, con lo guardado ahora (descripción, importe, estado y motivo de rechazo);
  - la captura del usuario se conserva en el formulario.
  - Si el gasto sigue editable, «Guardar mi versión» la guarda ya revisada. Si ya no es editable, la captura queda solo para revisarla.
- **Detalles de implementación:**
  - el formulario ya no se envía con la prop `action` de React, que limpiaba los campos y el comprobante también al regresar un error;
  - antes de subir un comprobante se revisa la versión, para no dejar archivos sueltos si ya hay conflicto;
  - quien no tiene permiso para editar el gasto recibe «sin permiso», no el detalle del conflicto.

**Gastos recurrentes al abrir Gastos o Reporte General.**
- Una sola lectura averigua qué plantillas activas ya tienen su ocurrencia: de la semana si es semanal o quincenal, del mes si es mensual. Si todas la tienen, no se abre ninguna transacción.
- Solo las que faltan pasan por la transacción con bloqueo de siempre, así que la protección contra duplicados no cambia.
- Antes, cada plantilla semanal abría su transacción en cada apertura e intentaba crear la ocurrencia, y el índice único la rechazaba.

## 49.19 Clientes de obra (diciembre 2026)

Decisión de Charles, para ver Préstamos entre obras por cliente.

- El cliente de una obra deja de ser texto libre. Ahora hay un catálogo: **Catálogos → Clientes**, con nombre y, opcional, empresa o razón social (Miguel Pérez · Láminas El Tigre). Ahí se ven sus obras.
- En Nuevo y Editar proyecto, «Cliente» se elige del catálogo. «+ Cliente nuevo…» lo da de alta ahí mismo; si ya existe uno con ese nombre (sin importar mayúsculas), se usa ese.
- Si una obra todavía no tiene cliente del catálogo, el formulario muestra lo que decía antes para elegir el correcto.
- La obra conserva una copia del nombre en el campo anterior, para listados y búsquedas. Si el cliente cambia de nombre, la copia se actualiza.
- Un cliente no se borra: se desactiva. Inactivo no sale para obras nuevas, pero la obra que ya lo tiene lo conserva.
- Solo Administrador y Director administran clientes.

## 49.20 Orden de Proyectos por movimiento y aviso de datos faltantes (diciembre 2026)

Decisión de Charles.

- **Orden en Proyectos** (lista y tarjetas): primero por estatus, como antes (activos, pausados, cerrados, cancelados). Dentro de cada estatus va arriba la obra con más movimiento en las últimas 8 semanas, y en empate, por nombre. Antes el orden era por salud.
- **Qué cuenta como movimiento:** avances capturados con cantidad, gastos no cancelados y pagos del Reporte General no cancelados.
- **Aviso en Resumen de la obra** (solo Administrador y Director, que pueden completarlo): lista lo que falta y enlaza a Editar información general. Gastos de Empresa no lleva aviso.
  - **Clave** (en rojo): esquema contractual; y % Administración cuando el esquema es Administración. Sin eso no se calculan bien los precios ni la estimación al cliente.
  - **Recomendado** (en ámbar): cliente, supervisor responsable, número de contrato (sale en los recibos), ubicación y fecha de inicio.

## 49.21 Estado de cuenta del cliente (diciembre 2026)

Decisión de Charles, por el fondo de Sr Arturo. En los Excel el fondo está anotado en Villas, pero se usa para todas sus obras y para lo que otros pagan por él.

- **Dónde:** Catálogos → Clientes → «Estado de cuenta». Solo Administrador y Director con Vista privada, porque usa las estimaciones privadas.
- **Lo que ha puesto:** las aportaciones de fondo de cualquiera de sus obras, incluido el fondo anterior a ARQENTO, más los pagos directos de estimaciones. El fondo se sigue capturando en una obra (Cliente Priv. → Aportaciones); el reporte lo junta.
- **Lo cobrado:** las estimaciones **privadas** emitidas de todas sus obras, con administración y gastos cobrables, incluidas las de antes de ARQENTO. La General no cuenta.
- **Otros cargos:** lo que otros pagaron por él en persona (su parte «cliente» en Préstamos), lo que siga pendiente. Si él paga de su bolsa, deja de contar. Si él puso dinero por otros, sale a su favor.
- **Saldo** = lo que ha puesto − lo cobrado − otros cargos.
- **Solo Dirección** (además, con el módulo de Préstamos): cuánto de su dinero está prestado a obras de otros clientes, o cuánto le han prestado, y cuánto debería haber en caja (saldo − neto prestado). Los préstamos entre sus propias obras no mueven su caja.
- **PDF para el cliente:** lo que ha puesto, las estimaciones por obra, otros cargos y el saldo. Nunca lleva préstamos entre obras.

## 49.22 Total estimado al cliente en Control contractual (diciembre 2026)

- **Estimado** (arriba) y **Trabajos contractuales estimados** cuentan solo los trabajos del contrato con su administración, porque es lo que consume el contrato (avance y saldo por ejercer).
- **Total estimado al cliente** suma todas las estimaciones de la pantalla: trabajos, gastos cobrables, administración de gastos e IVA, incluidas las de antes de ARQENTO con IVA. Es la cifra para saber cuánto ha gastado el cliente.
- Se muestra la diferencia entre las dos (gastos cobrables, administración de gastos e IVA) para que siempre se puedan conciliar.
- Solo la ve quien tiene permiso financiero de esa capa.

## 49.23 Fondo por cliente (diciembre 2026)

Confirmado por Administración el 21-dic-2026.

- Un cliente puede tener **un solo fondo para todas sus obras** (Catálogos → Clientes → su estado de cuenta → «Fondo del cliente»). Ejemplo: el Sr Arturo dio su dinero en Villas, pero paga Estanzuela, Ladera, Fraile, etc.
- Al activarlo se elige la obra donde se registran sus abonos. El fondo disponible se calcula con las aportaciones y aplicaciones de **todas** sus obras (también el fondo anterior a ARQENTO, que solo usa Privado).
- **Al emitir**, la estimación de cualquiera de sus obras se paga sola con su fondo, se marque o no la casilla.
- **Si no alcanza**, se paga lo que alcance y el resto queda por cobrar; la ficha del cliente lista lo pendiente y tiene «Pagar pendientes con su fondo».
- **Al activarlo**, se pagan con su fondo las estimaciones importadas (antes de ARQENTO) y las emitidas que tengan saldo, en orden de semana. Cada aplicación lleva la fecha de emisión de su estimación.
- **Abonos** desde la ficha del cliente: se registran como aportación normal en la obra del fondo y pagan lo pendiente. La cuenta receptora y el comprobante se completan desde Contabilidad.
- Desactivarlo no deshace lo ya pagado. Una aportación usada por otra obra del cliente no se puede reducir ni cancelar sin cancelar antes esas aplicaciones.
- Con esto, Utilidades (cobrado − pagado por obra) ya ve cobradas las estimaciones de sus obras sin registrar cada cobro.
