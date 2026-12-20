// Datos que le faltan a una obra (diciembre 2026): aviso en Resumen. Lógica
// pura. «Clave» = sin eso el sistema no calcula bien; «recomendado» = se usa
// en documentos o vistas y conviene tenerlo. Gastos de Empresa (Oficina) no
// es una obra: no lleva aviso.

export type DatoFaltante = { campo: string; etiqueta: string; motivo: string; nivel: "clave" | "recomendado" };

export type ProyectoParaRevisar = {
  tipo: string;
  esquemaContractual: string | null;
  porcentajeAdministracionDefault: unknown;
  clienteObraId: string | null;
  supervisorUsuarioId: string | null;
  numeroContrato: string | null;
  ubicacion: string | null;
  fechaInicio: Date | null;
};

const vacio = (v: string | null) => !v || !v.trim();

export function datosFaltantesProyecto(p: ProyectoParaRevisar): DatoFaltante[] {
  if (p.tipo === "OFICINA") return [];
  const faltan: DatoFaltante[] = [];
  if (!p.esquemaContractual) {
    faltan.push({ campo: "esquemaContractual", etiqueta: "Esquema contractual", nivel: "clave", motivo: "Sin esquema (Precio alzado o Administración) no se calculan precios ni estimaciones al cliente." });
  } else if (p.esquemaContractual === "ADMINISTRACION" && (p.porcentajeAdministracionDefault === null || p.porcentajeAdministracionDefault === undefined)) {
    faltan.push({ campo: "porcentajeAdministracionDefault", etiqueta: "% Administración", nivel: "clave", motivo: "La estimación al cliente sale sin el renglón de Administración." });
  }
  if (!p.clienteObraId) {
    faltan.push({ campo: "clienteObraId", etiqueta: "Cliente", nivel: "recomendado", motivo: "No aparece con su cliente en Préstamos por cliente ni en Catálogos → Clientes." });
  }
  if (!p.supervisorUsuarioId) {
    faltan.push({ campo: "supervisorUsuarioId", etiqueta: "Supervisor responsable", nivel: "recomendado", motivo: "Nadie queda como responsable de la obra." });
  }
  if (vacio(p.numeroContrato)) {
    faltan.push({ campo: "numeroContrato", etiqueta: "Número de contrato", nivel: "recomendado", motivo: "Sale vacío en los recibos." });
  }
  if (vacio(p.ubicacion)) faltan.push({ campo: "ubicacion", etiqueta: "Ubicación", nivel: "recomendado", motivo: "Sin dirección de la obra." });
  if (!p.fechaInicio) faltan.push({ campo: "fechaInicio", etiqueta: "Fecha de inicio", nivel: "recomendado", motivo: "Sin fecha de arranque de la obra." });
  return faltan;
}
