// Esquema contractual en los documentos de estimación (diciembre 2026):
// Precio alzado se presenta al cliente como «Por contrato». Los demás
// esquemas se muestran como hasta ahora.
export function etiquetaEsquemaContractual(esquema: string | null): string {
  if (esquema === null) return "Sin definir";
  return esquema === "PRECIO_ALZADO" ? "Por contrato" : esquema;
}
