// Renderiza el PDF real de los recibos en un proceso aparte: las pruebas corren
// con la condición "react-server", incompatible con @react-pdf/renderer (mismo
// motivo que tests/integracion/apoyo/renderizar-pdf-cotizacion.ts). Entrada:
// JSON de recibos por stdin. Salida: PDF en base64. Solo datos ficticios.
import { renderToBuffer } from "@react-pdf/renderer";
import { ReciboPagoDocumento } from "@/lib/pdf/recibo-pago";

let entrada = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (c) => (entrada += c));
process.stdin.on("end", async () => {
  const buffer = await renderToBuffer(ReciboPagoDocumento({ recibos: JSON.parse(entrada) }));
  process.stdout.write(Buffer.from(buffer).toString("base64"));
});
