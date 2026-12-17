import { Document, Page, View, Text, Image, StyleSheet } from "@react-pdf/renderer";
import type { DatosPdfReciboPersonal } from "@/lib/server/reporte-general/recibos-personal";

// Recibo de pagos de Personal / Administración (diciembre 2026). A diferencia
// del recibo de contratista (conformidad con la estimación), este SÍ es
// recepción de dinero: el total es lo que se le entregó (los montos
// liquidados, aunque se hayan redondeado), igual que el sobre. Lo pendiente se
// lista aparte y no suma.

// Formato compacto (diciembre 2026): carta, una hoja y máximo dos. No bajar de
// 8 pt: deja de ser legible impreso.

const styles = StyleSheet.create({
  page: { paddingVertical: 26, paddingHorizontal: 32, fontSize: 8.5, fontFamily: "Helvetica", color: "#111827" },
  encabezado: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 8,
    paddingBottom: 6,
    borderBottom: "1pt solid #111827",
  },
  identidad: { flexDirection: "row", alignItems: "center", gap: 10 },
  logo: { width: 96, height: 38, objectFit: "contain" },
  razonSocial: { fontSize: 11, fontWeight: 700 },
  subtitulo: { fontSize: 8.5, marginTop: 1, color: "#374151" },
  titulo: { fontSize: 12, fontWeight: 700, textAlign: "right" },
  folio: { fontSize: 8, color: "#6b7280", textAlign: "right", marginTop: 1 },
  sustituido: { fontSize: 9, color: "#b91c1c", fontWeight: 700, textAlign: "right", marginTop: 2 },
  filaDatos: { flexDirection: "row", marginBottom: 2 },
  etiquetaDato: { width: 62, color: "#6b7280" },
  valorDato: { fontWeight: 700 },
  seccion: { marginTop: 8 },
  seccionTitulo: { fontSize: 8, fontWeight: 700, color: "#6b7280", marginBottom: 3, textTransform: "uppercase" },
  tablaEncabezado: { flexDirection: "row", backgroundColor: "#f3f4f6", paddingVertical: 3, paddingHorizontal: 4, fontWeight: 700 },
  tablaFila: { paddingVertical: 2.5, paddingHorizontal: 4, borderBottom: "0.5pt solid #e5e7eb" },
  fila: { flexDirection: "row" },
  nota: { fontSize: 8, color: "#6b7280", marginTop: 1 },
  colObra: { flex: 2.2, paddingRight: 6 },
  colConcepto: { flex: 2.4, paddingRight: 8 },
  colSemana: { flex: 1.1 },
  colMonto: { flex: 1.3, textAlign: "right" },
  filaTotal: { flexDirection: "row", justifyContent: "flex-end", alignItems: "center", marginTop: 4, paddingTop: 4, borderTop: "1pt solid #111827" },
  totalEtiqueta: { fontSize: 10, fontWeight: 700, marginRight: 12 },
  totalValor: { fontSize: 13, fontWeight: 700 },
  leyenda: { marginTop: 10, fontSize: 8.5, color: "#374151", lineHeight: 1.3 },
  // El espacio de arriba es para firmar a mano: no reducirlo.
  firmas: { flexDirection: "row", marginTop: 44, gap: 32 },
  firmaBloque: { flex: 1 },
  firmaLinea: { borderTop: "1pt solid #111827", paddingTop: 4 },
  firmaEtiqueta: { fontSize: 8, fontWeight: 700, color: "#374151" },
  firmaNombre: { fontSize: 8, color: "#6b7280", marginTop: 1 },
});

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

function formatMoney(n: number): string {
  return `$${n.toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
// Guion normal: Helvetica no tiene el signo «−» y salía sin signo.
const formatDiferencia = (n: number | null) => (n === null || n === 0 ? "—" : `${n > 0 ? "+" : "-"}${formatMoney(Math.abs(n))}`);

function formatFecha(iso: string): string {
  const d = new Date(iso);
  return `${d.getDate()} de ${MESES[d.getMonth()]} de ${d.getFullYear()}`;
}

function formatPeriodo(inicioIso: string, finIso: string): string {
  const inicio = new Date(inicioIso);
  const fin = new Date(finIso);
  return inicio.getMonth() === fin.getMonth()
    ? `${inicio.getUTCDate()}–${fin.getUTCDate()} ${MESES[fin.getUTCMonth()]} ${fin.getUTCFullYear()}`
    : `${inicio.getUTCDate()} ${MESES[inicio.getUTCMonth()]} – ${fin.getUTCDate()} ${MESES[fin.getUTCMonth()]} ${fin.getUTCFullYear()}`;
}

export function ReciboPersonalDocumento({ recibo }: { recibo: DatosPdfReciboPersonal }) {
  const pagados = recibo.lineas.filter((l) => l.pagado !== null);
  const pendientes = recibo.lineas.filter((l) => l.pagado === null);
  const totalOriginal = pagados.reduce((t, l) => t + l.importeOriginal, 0);
  return (
    <Document>
      <Page size="LETTER" style={styles.page}>
        <View style={styles.encabezado}>
          <View style={styles.identidad}>
            {/* eslint-disable-next-line jsx-a11y/alt-text -- @react-pdf/renderer Image, no es <img> HTML */}
            {recibo.logoBuffer && <Image src={recibo.logoBuffer} style={styles.logo} />}
            <View>
              <Text style={styles.razonSocial}>{recibo.razonSocial}</Text>
              <Text style={styles.subtitulo}>Recibo de pago · Personal / Administración</Text>
            </View>
          </View>
          <View>
            <Text style={styles.titulo}>Recibo de pago</Text>
            <Text style={styles.folio}>Folio {recibo.folio}</Text>
            <Text style={styles.folio}>{formatFecha(recibo.generadoEn)}</Text>
            {!recibo.vigente && <Text style={styles.sustituido}>SUSTITUIDO POR UN RECIBO MÁS RECIENTE</Text>}
          </View>
        </View>

        <View style={styles.filaDatos}>
          <Text style={styles.etiquetaDato}>Recibe</Text>
          <Text style={styles.valorDato}>{recibo.persona}</Text>
        </View>
        <View style={styles.filaDatos}>
          <Text style={styles.etiquetaDato}>Periodo</Text>
          <Text style={styles.valorDato}>
            Semana {recibo.semana.numero} · {formatPeriodo(recibo.semana.inicio, recibo.semana.fin)}
          </Text>
        </View>

        <View style={styles.seccion}>
          <Text style={styles.seccionTitulo}>Pagos recibidos</Text>
          <View style={styles.tablaEncabezado}>
            <Text style={styles.colObra}>Obra</Text>
            <Text style={styles.colConcepto}>Concepto</Text>
            <Text style={styles.colSemana}>Semana</Text>
            <Text style={styles.colMonto}>Importe</Text>
            <Text style={styles.colMonto}>Pagado</Text>
            <Text style={styles.colMonto}>Diferencia</Text>
          </View>
          {pagados.map((l) => (
            <View key={l.movimientoId} style={styles.tablaFila} wrap={false}>
              <View style={styles.fila}>
                <Text style={styles.colObra}>{l.obra}</Text>
                <Text style={styles.colConcepto}>
                  {l.concepto}
                  {l.estado === "PUENTE" ? " · con fondo puente" : ""}
                </Text>
                <Text style={styles.colSemana}>{l.semana}</Text>
                <Text style={styles.colMonto}>{formatMoney(l.importeOriginal)}</Text>
                <Text style={[styles.colMonto, { fontWeight: 700 }]}>{formatMoney(l.pagado ?? 0)}</Text>
                <Text style={styles.colMonto}>{formatDiferencia(l.diferencia)}</Text>
              </View>
              {l.nota && <Text style={styles.nota}>{l.nota}</Text>}
            </View>
          ))}
          <View style={styles.filaTotal}>
            <Text style={styles.totalEtiqueta}>Total recibido</Text>
            <Text style={styles.totalValor}>{formatMoney(recibo.total)}</Text>
          </View>
          {Math.round((recibo.total - totalOriginal) * 100) !== 0 && (
            <Text style={[styles.nota, { textAlign: "right" }]}>
              Importe original {formatMoney(totalOriginal)} · diferencia {formatDiferencia(Math.round((recibo.total - totalOriginal) * 100) / 100)}
            </Text>
          )}
        </View>

        {pendientes.length > 0 && (
          <View style={styles.seccion}>
            <Text style={styles.seccionTitulo}>Pendientes de pago (no incluidos en el total)</Text>
            {pendientes.map((l) => (
              <View key={l.movimientoId} style={styles.tablaFila} wrap={false}>
                <View style={styles.fila}>
                  <Text style={styles.colObra}>{l.obra}</Text>
                  <Text style={styles.colConcepto}>{l.concepto}</Text>
                  <Text style={styles.colSemana}>{l.semana}</Text>
                  <Text style={styles.colMonto}>{formatMoney(l.importeOriginal)}</Text>
                  <Text style={styles.colMonto}> </Text>
                  <Text style={styles.colMonto}> </Text>
                </View>
              </View>
            ))}
          </View>
        )}

        <Text style={styles.leyenda}>
          Recibí de {recibo.razonSocial} la cantidad de {formatMoney(recibo.total)} (pesos mexicanos) por los pagos arriba
          descritos.
        </Text>

        <View style={styles.firmas} wrap={false}>
          <View style={styles.firmaBloque}>
            <View style={styles.firmaLinea}>
              <Text style={styles.firmaEtiqueta}>Recibe</Text>
              <Text style={styles.firmaNombre}>{recibo.persona}</Text>
            </View>
          </View>
          <View style={styles.firmaBloque}>
            <View style={styles.firmaLinea}>
              <Text style={styles.firmaEtiqueta}>Entrega</Text>
              <Text style={styles.firmaNombre}> </Text>
            </View>
          </View>
        </View>
      </Page>
    </Document>
  );
}
