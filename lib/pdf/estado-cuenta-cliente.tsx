import { Document, Page, View, Text, Image, StyleSheet } from "@react-pdf/renderer";
import type { EstadoCuentaCliente } from "@/lib/server/estado-cuenta-cliente";

// Estado de cuenta para el cliente (diciembre 2026): lo que ha puesto, lo que
// se le ha cobrado por obra, otros cargos y lo que le queda. Nunca incluye
// Préstamos entre obras (eso es solo para Dirección). Carta, compacto.

const styles = StyleSheet.create({
  page: { paddingVertical: 26, paddingHorizontal: 32, fontSize: 8.5, fontFamily: "Helvetica", color: "#111827" },
  encabezado: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 10, paddingBottom: 6, borderBottom: "1pt solid #111827" },
  identidad: { flexDirection: "row", alignItems: "center", gap: 10 },
  logo: { width: 96, height: 38, objectFit: "contain" },
  razonSocial: { fontSize: 11, fontWeight: 700 },
  subtitulo: { fontSize: 8.5, marginTop: 1, color: "#374151" },
  titulo: { fontSize: 12, fontWeight: 700, textAlign: "right" },
  fecha: { fontSize: 8, color: "#6b7280", textAlign: "right", marginTop: 1 },
  cliente: { fontSize: 10, fontWeight: 700 },
  resumen: { flexDirection: "row", gap: 8, marginTop: 8 },
  caja: { flex: 1, border: "0.5pt solid #d1d5db", padding: 6 },
  cajaEtiqueta: { fontSize: 7.5, color: "#6b7280", textTransform: "uppercase" },
  cajaValor: { fontSize: 11, fontWeight: 700, marginTop: 2 },
  seccion: { marginTop: 10 },
  seccionTitulo: { fontSize: 8, fontWeight: 700, color: "#6b7280", marginBottom: 3, textTransform: "uppercase" },
  encabezadoTabla: { flexDirection: "row", backgroundColor: "#f3f4f6", paddingVertical: 3, paddingHorizontal: 4, fontWeight: 700 },
  fila: { flexDirection: "row", paddingVertical: 2.5, paddingHorizontal: 4, borderBottom: "0.5pt solid #e5e7eb" },
  total: { flexDirection: "row", paddingVertical: 3, paddingHorizontal: 4, fontWeight: 700, borderTop: "1pt solid #111827" },
  colFecha: { width: 70 },
  colTexto: { flex: 1, paddingRight: 8 },
  colObra: { width: 150, paddingRight: 6 },
  colNum: { width: 60, textAlign: "right" },
  colMonto: { width: 90, textAlign: "right" },
  nota: { marginTop: 10, fontSize: 7.5, color: "#6b7280", lineHeight: 1.3 },
});

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const MESES_LARGOS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
// Guion normal: Helvetica no tiene el signo «−».
const dinero = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fechaCorta = (iso: string) => {
  const [a, m, d] = iso.split("-").map(Number);
  return `${d} ${MESES[m - 1]} ${a}`;
};
const fechaLarga = (iso: string) => {
  const d = new Date(iso);
  return `${d.getDate()} de ${MESES_LARGOS[d.getMonth()]} de ${d.getFullYear()}`;
};

export function EstadoCuentaClienteDocumento({
  estado,
  razonSocial,
  logoBuffer,
}: {
  estado: EstadoCuentaCliente;
  razonSocial: string;
  logoBuffer: Buffer | null;
}) {
  const t = estado.totales;
  const puesto = [
    ...estado.aportaciones.map((a) => ({ fecha: a.fecha, texto: a.nota?.split("\n")[0] || "Aportación de fondo", obra: a.obra, monto: a.monto })),
    ...estado.pagosDirectos.map((p) => ({ fecha: p.fecha, texto: "Pago de estimación", obra: p.obra, monto: p.monto })),
  ].sort((a, b) => a.fecha.localeCompare(b.fecha));
  return (
    <Document>
      <Page size="LETTER" style={styles.page}>
        <View style={styles.encabezado}>
          <View style={styles.identidad}>
            {/* eslint-disable-next-line jsx-a11y/alt-text -- @react-pdf/renderer Image, no es <img> HTML */}
            {logoBuffer && <Image src={logoBuffer} style={styles.logo} />}
            <View>
              <Text style={styles.razonSocial}>{razonSocial}</Text>
              <Text style={styles.subtitulo}>Estado de cuenta del cliente</Text>
            </View>
          </View>
          <View>
            <Text style={styles.titulo}>Estado de cuenta</Text>
            <Text style={styles.fecha}>Al {fechaLarga(estado.generadoEn)}</Text>
          </View>
        </View>

        <Text style={styles.cliente}>{estado.cliente.nombre}</Text>
        {estado.cliente.razonSocial && <Text style={styles.subtitulo}>{estado.cliente.razonSocial}</Text>}

        <View style={styles.resumen}>
          <View style={styles.caja}>
            <Text style={styles.cajaEtiqueta}>Fondo y pagos</Text>
            <Text style={styles.cajaValor}>{dinero(t.puesto)}</Text>
          </View>
          <View style={styles.caja}>
            <Text style={styles.cajaEtiqueta}>Estimaciones</Text>
            <Text style={styles.cajaValor}>{dinero(t.cobrado)}</Text>
          </View>
          {t.otrosCargos !== 0 && (
            <View style={styles.caja}>
              <Text style={styles.cajaEtiqueta}>Otros cargos</Text>
              <Text style={styles.cajaValor}>{dinero(t.otrosCargos)}</Text>
            </View>
          )}
          <View style={styles.caja}>
            <Text style={styles.cajaEtiqueta}>{t.saldo < 0 ? "Saldo por cubrir" : "Saldo disponible"}</Text>
            <Text style={styles.cajaValor}>{dinero(Math.abs(t.saldo))}</Text>
          </View>
        </View>

        <View style={styles.seccion}>
          <Text style={styles.seccionTitulo}>Fondo y pagos recibidos</Text>
          <View style={styles.encabezadoTabla}>
            <Text style={styles.colFecha}>Fecha</Text>
            <Text style={styles.colTexto}>Concepto</Text>
            <Text style={styles.colObra}>Obra</Text>
            <Text style={styles.colMonto}>Monto</Text>
          </View>
          {puesto.map((p, i) => (
            <View key={i} style={styles.fila} wrap={false}>
              <Text style={styles.colFecha}>{fechaCorta(p.fecha)}</Text>
              <Text style={styles.colTexto}>{p.texto}</Text>
              <Text style={styles.colObra}>{p.obra}</Text>
              <Text style={styles.colMonto}>{dinero(p.monto)}</Text>
            </View>
          ))}
          <View style={styles.total}>
            <Text style={styles.colTexto}>Total</Text>
            <Text style={styles.colMonto}>{dinero(t.puesto)}</Text>
          </View>
        </View>

        <View style={styles.seccion}>
          <Text style={styles.seccionTitulo}>Estimaciones por obra</Text>
          <View style={styles.encabezadoTabla}>
            <Text style={styles.colTexto}>Obra</Text>
            <Text style={styles.colNum}>Estimaciones</Text>
            <Text style={styles.colMonto}>Importe</Text>
          </View>
          {estado.obras.map((o) => (
            <View key={o.id} style={styles.fila} wrap={false}>
              <Text style={styles.colTexto}>{o.nombre}</Text>
              <Text style={styles.colNum}>{o.estimaciones}</Text>
              <Text style={styles.colMonto}>{dinero(o.cobrado)}</Text>
            </View>
          ))}
          <View style={styles.total}>
            <Text style={styles.colTexto}>Total</Text>
            <Text style={styles.colMonto}>{dinero(t.cobrado)}</Text>
          </View>
        </View>

        {estado.otrosCargos.length > 0 && (
          <View style={styles.seccion}>
            <Text style={styles.seccionTitulo}>Otros cargos</Text>
            {estado.otrosCargos.map((c, i) => (
              <View key={i} style={styles.fila} wrap={false}>
                <Text style={styles.colFecha}>{fechaCorta(c.fecha)}</Text>
                <Text style={styles.colTexto}>{c.concepto}</Text>
                <Text style={styles.colMonto}>{dinero(c.monto)}</Text>
              </View>
            ))}
          </View>
        )}

        <Text style={styles.nota}>
          Saldo = fondo y pagos recibidos, menos las estimaciones emitidas de todas las obras{t.otrosCargos !== 0 ? ", menos otros cargos" : ""}. Las estimaciones incluyen
          administración y gastos cobrables.
        </Text>
      </Page>
    </Document>
  );
}
