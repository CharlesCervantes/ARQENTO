import { Document, Page, View, Text, Image, StyleSheet } from "@react-pdf/renderer";
import type { DatosPdfRecibo } from "@/lib/server/control-de-obra/recibos";

// Documento @react-pdf/renderer — se renderiza en el servidor (route
// handler), nunca en el navegador. Una página por recibo: sirve tanto para
// la descarga individual (un solo elemento en `recibos`) como para el
// combinado "Descargar todos los recibos de la semana".
//
// El documento representa CONFORMIDAD con la estimación (trabajo reconocido
// y aceptado), nunca recepción de pago — el estado real de pago vive en
// MovimientoSemanal.estatusPago (Reporte General) y nunca se afirma aquí.
// Las firmas son "Contratista"/"Supervisor" (conformidad), no "quien
// recibe"/"fecha de recepción" (Contratistas: Control Contractual +
// Estimaciones, septiembre 2026).

// Formato compacto (diciembre 2026): se imprime en carta y debe salir en una
// hoja, máximo dos. Letra mínima: 7 pt en la parte legal, 7.5 pt en la
// descripción de los conceptos y 8 pt en cantidades e importes; no bajar de
// ahí, deja de ser legible impreso.

const styles = StyleSheet.create({
  page: { paddingTop: 26, paddingBottom: 28, paddingHorizontal: 32, fontSize: 8.5, fontFamily: "Helvetica", color: "#111827" },
  encabezado: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 8,
    paddingBottom: 6,
    borderBottom: "1pt solid #111827",
  },
  identidadEmpresa: { flexDirection: "row", alignItems: "center", gap: 10 },
  logo: { width: 96, height: 38, objectFit: "contain" },
  razonSocial: { fontSize: 13, fontWeight: 700 },
  titulo: { fontSize: 10, marginTop: 1, color: "#374151" },
  // El identificador PRINCIPAL es "Estimación No. X" (contractual/
  // cronológico) — el folio oficial (REC-000045) es secundario, más pequeño y
  // debajo, para que nunca compitan visualmente (decisión de sesión,
  // septiembre 2026).
  numeroEstimacion: { fontSize: 12, fontWeight: 700, textAlign: "right" },
  folio: { fontSize: 8, color: "#6b7280", textAlign: "right", marginTop: 1 },
  fecha: { fontSize: 8, color: "#6b7280", textAlign: "right", marginTop: 1 },
  // Datos en dos columnas: obra y contratista | semana y corte.
  datos: { flexDirection: "row", gap: 16 },
  datosIzquierda: { flex: 3 },
  datosDerecha: { flex: 2 },
  filaDatos: { flexDirection: "row", marginBottom: 2 },
  etiquetaDato: { width: 62, color: "#6b7280" },
  valorDato: { flex: 1, fontWeight: 700 },
  seccion: { marginTop: 8 },
  seccionTitulo: {
    fontSize: 8,
    fontWeight: 700,
    color: "#6b7280",
    marginBottom: 3,
    textTransform: "uppercase",
  },
  resumenGrid: { flexDirection: "row", gap: 6 },
  resumenCelda: { flex: 1 },
  resumenEtiqueta: { fontSize: 7.5, color: "#6b7280" },
  resumenValor: { fontSize: 9, fontWeight: 700, marginTop: 1 },
  tablaEncabezado: {
    flexDirection: "row",
    backgroundColor: "#f3f4f6",
    paddingVertical: 3,
    paddingHorizontal: 3,
    fontSize: 8,
    fontWeight: 700,
  },
  tablaFila: {
    flexDirection: "row",
    paddingVertical: 2,
    paddingHorizontal: 3,
    fontSize: 8,
    borderBottom: "0.5pt solid #e5e7eb",
  },
  // Cantidades e importes con ancho fijo: todo lo que sobra es para la
  // descripción, que es lo que hace crecer el recibo.
  colDescripcion: { flex: 1, paddingRight: 6 },
  descripcion: { fontSize: 7.5, lineHeight: 1.1 },
  colUnidad: { width: 34, textAlign: "center" },
  colCantidad: { width: 48, textAlign: "right" },
  colEstaSemana: { width: 56, textAlign: "right" },
  colPU: { width: 54, textAlign: "right" },
  colImporte: { width: 62, textAlign: "right" },
  filaTotal: {
    flexDirection: "row",
    justifyContent: "flex-end",
    marginTop: 4,
    paddingTop: 4,
    borderTop: "1pt solid #111827",
  },
  totalEtiqueta: { fontSize: 10, fontWeight: 700, marginRight: 12 },
  totalValor: { fontSize: 12, fontWeight: 700 },
  // Bloque de pago (diciembre 2026): lo realmente pagado con este recibo.
  pagoBloque: { marginTop: 5, marginLeft: "auto", width: 280, padding: 5, backgroundColor: "#f3f4f6" },
  pagoFila: { flexDirection: "row", justifyContent: "space-between", marginBottom: 2 },
  pagoEtiqueta: { fontSize: 8.5, color: "#374151" },
  pagoValor: { fontSize: 8.5 },
  pagoPrincipalEtiqueta: { fontSize: 10, fontWeight: 700 },
  pagoPrincipalValor: { fontSize: 11, fontWeight: 700 },
  pagoNota: { fontSize: 7.5, color: "#6b7280", marginTop: 1 },
  marcaSaldo: { fontSize: 9, fontWeight: 700, color: "#b45309", textAlign: "right", marginTop: 2 },
  leyendaTitulo: { marginTop: 10, fontSize: 8, fontWeight: 700, color: "#374151" },
  leyendaColumnas: { flexDirection: "row", gap: 14, marginTop: 3 },
  leyendaColumna: { flex: 1 },
  leyenda: { fontSize: 7, color: "#374151", lineHeight: 1.2 },
  leyendaParrafo: { marginBottom: 3 },
  // El espacio de arriba es para firmar a mano: no reducirlo.
  firmas: { flexDirection: "row", marginTop: 12, gap: 32 },
  firmaBloque: { flex: 1 },
  firmaLinea: { borderTop: "1pt solid #111827", marginTop: 36, paddingTop: 3 },
  firmaEtiqueta: { fontSize: 8, fontWeight: 700, color: "#374151" },
  firmaNombre: { fontSize: 8, color: "#6b7280", marginTop: 1 },
  pie: { position: "absolute", bottom: 12, left: 32, right: 32, fontSize: 7, color: "#6b7280", textAlign: "right" },
});

// No partir palabras con guion al final del renglón.
const sinGuiones = (palabra: string) => [palabra];

function formatMoney(n: number): string {
  return `$${n.toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatCantidad(n: number): string {
  return n.toLocaleString("es-MX", { maximumFractionDigits: 3 });
}

function formatPorcentaje(n: number): string {
  return `${n.toLocaleString("es-MX", { maximumFractionDigits: 1 })}%`;
}

function formatFecha(iso: string): string {
  return new Date(iso).toLocaleDateString("es-MX", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

// Mismo criterio que formatearRangoSemana (lib/server/semanas.ts) — se
// reimplementa aquí en vez de importarlo porque ese helper toma objetos Date
// (server-side) y este componente ya recibe las fechas serializadas a ISO.
function formatPeriodo(inicioIso: string, finIso: string): string {
  const inicio = new Date(inicioIso);
  const fin = new Date(finIso);
  const MESES = [
    "enero", "febrero", "marzo", "abril", "mayo", "junio",
    "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
  ];
  const mismoMes = inicio.getMonth() === fin.getMonth();
  return mismoMes
    ? `${inicio.getDate()}–${fin.getDate()} ${MESES[fin.getMonth()]} ${fin.getFullYear()}`
    : `${inicio.getDate()} ${MESES[inicio.getMonth()]} – ${fin.getDate()} ${MESES[fin.getMonth()]} ${fin.getFullYear()}`;
}

function CeldaResumen({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <View style={styles.resumenCelda}>
      <Text style={styles.resumenEtiqueta}>{etiqueta}</Text>
      <Text style={styles.resumenValor}>{valor}</Text>
    </View>
  );
}

function FilaPago({ etiqueta, valor, principal }: { etiqueta: string; valor: number; principal?: boolean }) {
  return (
    <View style={styles.pagoFila}>
      <Text style={principal ? styles.pagoPrincipalEtiqueta : styles.pagoEtiqueta}>{etiqueta}</Text>
      <Text style={principal ? styles.pagoPrincipalValor : styles.pagoValor}>{formatMoney(valor)}</Text>
    </View>
  );
}

// Lo realmente pagado con este recibo cuando no coincide con la estimación,
// o el recibo del pago de un saldo (diciembre 2026).
function BloquePago({ pago }: { pago: NonNullable<DatosPdfRecibo["pago"]> }) {
  const semana = `semana ${pago.semanaPago.numero}`;
  return (
    <View style={styles.pagoBloque}>
      {pago.pagadoAntes > 0 && <FilaPago etiqueta="Pagado anteriormente" valor={pago.pagadoAntes} />}
      <FilaPago
        etiqueta={pago.liquidado ? (pago.esSaldo ? `Pago del saldo (${semana})` : "Pagado en esta liquidación") : `Saldo por pagar (${semana})`}
        valor={pago.esteRecibo}
        principal
      />
      {pago.tipoDiferencia === "PENDIENTE_SIGUIENTE_SEMANA" && (
        <FilaPago
          etiqueta={`Saldo pendiente${pago.semanaSiguiente ? ` (se paga en la semana ${pago.semanaSiguiente.numero})` : ""}`}
          valor={pago.diferencia}
        />
      )}
      {pago.tipoDiferencia === "CERRADO_SIN_PAGAR" && <FilaPago etiqueta="Diferencia no pagada (saldo cerrado)" valor={pago.diferencia} />}
      {pago.tipoDiferencia === "PAGADO_DE_MAS" && <FilaPago etiqueta="Pagado de más" valor={pago.diferencia} />}
      <Text style={styles.pagoNota}>El contratista recibe con este documento el importe marcado en negritas.</Text>
    </View>
  );
}

// La parte legal en dos columnas de largo parecido, sin partir párrafos. Una
// leyenda mucho más larga que la actual (configurable por empresa) ya no cabe
// junto con las firmas: fluye a una columna para no recortar el texto.
const MAX_LEYENDA_COLUMNAS = 6000;

function Leyenda({ titulo, texto }: { titulo: string; texto: string }) {
  const parrafos = texto.split(/\r?\n/).map((p) => p.trim()).filter(Boolean);
  const total = parrafos.reduce((s, p) => s + p.length, 0);
  const columnas: string[][] = [[], []];
  if (total > MAX_LEYENDA_COLUMNAS) columnas[0] = parrafos;
  else {
    let acumulado = 0;
    for (const p of parrafos) {
      columnas[acumulado + p.length / 2 <= total / 2 ? 0 : 1].push(p);
      acumulado += p.length;
    }
  }
  return (
    <View>
      <Text style={styles.leyendaTitulo}>{titulo}</Text>
      <View style={styles.leyendaColumnas}>
        {columnas.filter((c) => c.length > 0).map((columna, i) => (
          <View key={i} style={styles.leyendaColumna}>
            {columna.map((p, j) => (
              <Text key={j} style={[styles.leyenda, styles.leyendaParrafo]} hyphenationCallback={sinGuiones}>
                {p}
              </Text>
            ))}
          </View>
        ))}
      </View>
    </View>
  );
}

function PaginaRecibo({ recibo }: { recibo: DatosPdfRecibo }) {
  const { configuracion, resumenContractual } = recibo;
  const leyenda = configuracion.mostrarLeyenda ? configuracion.leyenda : null;
  return (
    <Page size="LETTER" style={styles.page}>
      <View style={styles.encabezado}>
        <View style={styles.identidadEmpresa}>
          {/* eslint-disable-next-line jsx-a11y/alt-text -- @react-pdf/renderer Image, no es <img> HTML */}
          {recibo.logoBuffer && <Image src={recibo.logoBuffer} style={styles.logo} />}
          <View>
            {/* Con logo, el logo ES la identidad — se omite el nombre en texto
                para que el logo pueda verse más grande (mismo criterio que el
                sidebar de la app). Sin logo, el nombre sigue siendo necesario. */}
            {!recibo.logoBuffer && <Text style={styles.razonSocial}>{configuracion.razonSocial}</Text>}
            <Text style={styles.titulo}>{configuracion.titulo}</Text>
          </View>
        </View>
        <View>
          <Text style={styles.numeroEstimacion}>Estimación No. {recibo.numeroEstimacion ?? "—"}</Text>
          <Text style={styles.folio}>Folio {recibo.folio}</Text>
          <Text style={styles.fecha}>{formatFecha(recibo.fechaCorte)}</Text>
          {recibo.pago?.esSaldo && (
            <Text style={styles.marcaSaldo}>
              Pago de saldo · Semana {recibo.pago.semanaPago.numero}-{recibo.pago.semanaPago.anio}
            </Text>
          )}
        </View>
      </View>

      <View style={styles.datos}>
        <View style={styles.datosIzquierda}>
          <View style={styles.filaDatos}>
            <Text style={styles.etiquetaDato}>Proyecto</Text>
            <Text style={styles.valorDato} hyphenationCallback={sinGuiones}>
              {recibo.proyectoNombre}
              {recibo.proyectoNumeroContrato ? ` — Contrato ${recibo.proyectoNumeroContrato}` : ""}
            </Text>
          </View>
          <View style={styles.filaDatos}>
            <Text style={styles.etiquetaDato}>Contratista</Text>
            <Text style={styles.valorDato} hyphenationCallback={sinGuiones}>
              {recibo.contratistaNombre}
              {recibo.especialidadContratista ? ` — ${recibo.especialidadContratista}` : ""}
            </Text>
          </View>
        </View>
        <View style={styles.datosDerecha}>
          <View style={styles.filaDatos}>
            <Text style={styles.etiquetaDato}>Semana</Text>
            <Text style={styles.valorDato}>
              {recibo.semanaNumero} · {formatPeriodo(recibo.semanaFechaInicio, recibo.semanaFechaFin)}
            </Text>
          </View>
          <View style={styles.filaDatos}>
            <Text style={styles.etiquetaDato}>Fecha de corte</Text>
            <Text style={styles.valorDato}>{formatFecha(recibo.fechaCorte)}</Text>
          </View>
        </View>
      </View>

      {resumenContractual && (
        <View style={styles.seccion}>
          <Text style={styles.seccionTitulo}>Resumen contractual</Text>
          <View style={styles.resumenGrid}>
            <CeldaResumen etiqueta="Monto contratado" valor={formatMoney(resumenContractual.montoContrato)} />
            <CeldaResumen etiqueta="Estimado anterior" valor={formatMoney(resumenContractual.estimadoAnterior)} />
            <CeldaResumen etiqueta="Esta estimación" valor={formatMoney(resumenContractual.estaEstimacion)} />
            <CeldaResumen etiqueta="Estimado acumulado" valor={formatMoney(resumenContractual.estimadoAcumulado)} />
            <CeldaResumen etiqueta="Saldo contractual" valor={formatMoney(resumenContractual.saldoContractual)} />
            <CeldaResumen etiqueta="% avance" valor={formatPorcentaje(resumenContractual.porcentajeAvance)} />
          </View>
        </View>
      )}

      {configuracion.mostrarDetalle && (
        <View style={styles.seccion}>
          <Text style={styles.seccionTitulo}>Trabajos de esta semana</Text>
          <View style={styles.tablaEncabezado}>
            <Text style={styles.colDescripcion}>Concepto</Text>
            <Text style={styles.colUnidad}>Unidad</Text>
            <Text style={styles.colCantidad}>Contratada</Text>
            <Text style={styles.colEstaSemana}>Esta semana</Text>
            <Text style={styles.colCantidad}>Acumulada</Text>
            {configuracion.mostrarPU && <Text style={styles.colPU}>P.U.</Text>}
            <Text style={styles.colImporte}>Importe</Text>
          </View>
          {recibo.detalle.map((linea, i) => (
            <View style={styles.tablaFila} key={i} wrap={false}>
              <Text style={[styles.colDescripcion, styles.descripcion]} hyphenationCallback={sinGuiones}>
                {linea.descripcion}
              </Text>
              <Text style={styles.colUnidad}>{linea.unidad}</Text>
              <Text style={styles.colCantidad}>{formatCantidad(linea.cantidadContratada)}</Text>
              <Text style={styles.colEstaSemana}>{formatCantidad(linea.cantidad)}</Text>
              <Text style={styles.colCantidad}>{formatCantidad(linea.cantidadAcumulada)}</Text>
              {configuracion.mostrarPU && (
                <Text style={styles.colPU}>{formatMoney(linea.precioUnitario)}</Text>
              )}
              <Text style={styles.colImporte}>{formatMoney(linea.importe)}</Text>
            </View>
          ))}
        </View>
      )}

      {/* El total y lo pagado se mantienen juntos en la misma hoja. */}
      <View wrap={false}>
        <View style={styles.filaTotal}>
          <Text style={styles.totalEtiqueta}>Total de esta estimación</Text>
          <Text style={styles.totalValor}>{formatMoney(recibo.total)}</Text>
        </View>

        {recibo.pago && <BloquePago pago={recibo.pago} />}
      </View>

      {/* La parte legal va enseguida del total (antes empezaba siempre en hoja
          nueva y todo recibo gastaba dos). Se mantiene junta con las firmas:
          si no cabe, pasan completas a la segunda hoja. */}
      <View wrap={!!leyenda && leyenda.length > MAX_LEYENDA_COLUMNAS}>
        {leyenda && <Leyenda titulo={configuracion.tituloLeyenda} texto={leyenda} />}

        <View style={styles.firmas} wrap={false}>
          <View style={styles.firmaBloque}>
            <View style={styles.firmaLinea}>
              <Text style={styles.firmaEtiqueta}>Contratista</Text>
              <Text style={styles.firmaNombre}>{recibo.contratistaNombre}</Text>
            </View>
          </View>
          <View style={styles.firmaBloque}>
            <View style={styles.firmaLinea}>
              <Text style={styles.firmaEtiqueta}>Supervisor</Text>
              {/* Sin Supervisor asignado al proyecto: la línea queda sin nombre
                  impreso, nunca se sustituye por quien cerró/generó (ver
                  Proyecto.supervisorUsuarioId). */}
              {recibo.supervisorNombre && <Text style={styles.firmaNombre}>{recibo.supervisorNombre}</Text>}
            </View>
          </View>
        </View>
      </View>

      {/* Solo si el recibo usa más de una hoja: identifica la hoja de las firmas. */}
      <Text
        style={styles.pie}
        fixed
        render={({ subPageNumber, subPageTotalPages }) =>
          subPageTotalPages > 1 ? `Folio ${recibo.folio} · ${recibo.contratistaNombre} · Total ${formatMoney(recibo.total)} · Hoja ${subPageNumber} de ${subPageTotalPages}` : ""
        }
      />
    </Page>
  );
}

export function ReciboPagoDocumento({ recibos }: { recibos: DatosPdfRecibo[] }) {
  return (
    <Document>
      {recibos.map((recibo) => (
        <PaginaRecibo key={recibo.folio} recibo={recibo} />
      ))}
    </Document>
  );
}
