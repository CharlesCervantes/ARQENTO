import type {
  FilaAdministracion,
  FilaContratista,
  FilaProveedor,
  ReporteObra,
} from "@/lib/server/reporte-general/queries";

// Agrupación del Reporte General por tipo de pago (rediseño, diciembre 2026).
// Solo presentación: reparte las filas que ya trae obtenerReporteSemana, sin
// recalcular nada. Los grupos de ESTA semana son una partición exacta de lo
// que suma totalSemana (mismas filas, misma regla: solo lo APROBADO), así las
// columnas Contratistas + Administración + Gastos cuadran con el total.

export type FilaPago =
  | ({ seccion: "contratistas" } & FilaContratista)
  | ({ seccion: "proveedores" } & FilaProveedor)
  | ({ seccion: "administracion" } & FilaAdministracion);

export type GruposObra = {
  contratistas: FilaContratista[];
  // Reparto de la administración de la obra (Andrés, Charles…).
  administracionInterna: FilaAdministracion[];
  // Otros pagos de Administración: supervisión, sueldos, pagos manuales.
  administracionOtros: FilaAdministracion[];
  // Reposiciones de gastos (de cualquier persona) y proveedores.
  gastos: FilaPago[];
  // Pagos de semanas anteriores sin hacer, mostrados en esta semana.
  anteriores: FilaPago[];
};

export const importeFila = (f: { montoEntreSemana: number; montoFinSemana: number }) =>
  f.montoEntreSemana + f.montoFinSemana;

export function filasPago(obra: ReporteObra): FilaPago[] {
  return [
    ...obra.contratistas.map((f) => ({ ...f, seccion: "contratistas" as const })),
    ...obra.proveedores.map((f) => ({ ...f, seccion: "proveedores" as const })),
    ...obra.administracion.map((f) => ({ ...f, seccion: "administracion" as const })),
  ];
}

// Al abrir una obra solo se listan las personas con pago esta semana (o
// arrastrado): quien está en $0 y sin pagar no aparece (diciembre 2026, a
// petición de Administración). Un pago ya hecho se sigue viendo para su
// recibo y para poder cancelar la liquidación. Mismo criterio que la vista
// «Por persona». No cambia ningún total: esas filas suman cero.
export const conMovimiento = (f: { montoEntreSemana: number; montoFinSemana: number; estatusPago: string | null }) =>
  importeFila(f) !== 0 || f.estatusPago === "LIQUIDADO" || f.estatusPago === "PAGADO_PUENTE";

export function agruparObra(obra: ReporteObra): GruposObra {
  const propia = (f: { deSemana: string | null }) => f.deSemana === null;
  const contratistas = obra.contratistas.filter(conMovimiento);
  const administracion = obra.administracion.filter(conMovimiento);
  const todas = filasPago(obra).filter(conMovimiento);
  return {
    contratistas: contratistas.filter((f) => propia(f) && f.reposicion === null),
    administracionInterna: administracion.filter((f) => propia(f) && f.origen === "ADMINISTRACION_INTERNA"),
    administracionOtros: administracion.filter(
      (f) => propia(f) && f.origen !== "ADMINISTRACION_INTERNA" && f.reposicion === null
    ),
    gastos: todas.filter((f) => propia(f) && (f.seccion === "proveedores" || f.reposicion !== null)),
    anteriores: todas.filter((f) => !propia(f)),
  };
}

// Lo que cuenta en los totales: solo lo APROBADO (igual que totalSemana).
export function sumaAprobada(filas: { montoEntreSemana: number; montoFinSemana: number; estatusAprobacion: string | null }[]) {
  return filas.filter((f) => f.estatusAprobacion === "APROBADO").reduce((t, f) => t + importeFila(f), 0);
}

export type DesgloseObra = {
  contratistas: number;
  administracionInterna: number;
  administracionOtros: number;
  gastos: number;
};

export function desgloseObra(obra: ReporteObra): DesgloseObra {
  const g = agruparObra(obra);
  return {
    contratistas: sumaAprobada(g.contratistas),
    administracionInterna: sumaAprobada(g.administracionInterna),
    administracionOtros: sumaAprobada(g.administracionOtros),
    gastos: sumaAprobada(g.gastos),
  };
}

export function sumarDesgloses(desgloses: DesgloseObra[]): DesgloseObra {
  return desgloses.reduce(
    (t, d) => ({
      contratistas: t.contratistas + d.contratistas,
      administracionInterna: t.administracionInterna + d.administracionInterna,
      administracionOtros: t.administracionOtros + d.administracionOtros,
      gastos: t.gastos + d.gastos,
    }),
    { contratistas: 0, administracionInterna: 0, administracionOtros: 0, gastos: 0 }
  );
}

// Vista «Por persona»: todos los pagos de la semana (y los arrastrados) de una
// misma persona, sumando todas sus obras.
export type PagoPersona = FilaPago & { obra: { id: string; nombre: string } };
export type GrupoPersona = {
  nombre: string;
  pagos: PagoPersona[];
  total: number;
  pendiente: number;
  // Personal / Administración (recibo propio, diciembre 2026): beneficiario de
  // tipo Administración de la persona; va hasta arriba de la lista.
  esPersonal: boolean;
  beneficiarioPersonalId: string | null;
  // Pagos ya liquidados (o con fondo puente) que entrarían al recibo.
  pagados: number;
};

const normalizar = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();

// Búsqueda sin depender de acentos ni mayúsculas.
export const coincideTexto = (texto: string, q: string) => normalizar(texto).includes(normalizar(q));

export function agruparPorPersona(obras: ReporteObra[]): GrupoPersona[] {
  const porNombre = new Map<string, GrupoPersona>();
  for (const obra of obras) {
    for (const f of filasPago(obra)) {
      if (!conMovimiento(f)) continue;
      const clave = normalizar(f.nombre);
      const grupo = porNombre.get(clave) ?? { nombre: f.nombre, pagos: [], total: 0, pendiente: 0, esPersonal: false, beneficiarioPersonalId: null, pagados: 0 };
      if (f.tipoBeneficiario === "ADMINISTRACION" && !grupo.esPersonal) {
        grupo.esPersonal = true;
        grupo.beneficiarioPersonalId = f.beneficiarioId;
      }
      if (f.estatusPago === "LIQUIDADO" || f.estatusPago === "PAGADO_PUENTE") grupo.pagados++;
      grupo.pagos.push({ ...f, obra: { id: obra.proyecto.id, nombre: obra.proyecto.nombre } });
      if (f.estatusAprobacion === "APROBADO") {
        grupo.total += importeFila(f);
        if (f.estatusPago === "PENDIENTE_PAGO") grupo.pendiente += importeFila(f);
      }
      porNombre.set(clave, grupo);
    }
  }
  // Personal / Administración primero; luego por monto.
  return [...porNombre.values()].sort(
    (a, b) => Number(b.esPersonal) - Number(a.esPersonal) || b.total - a.total || a.nombre.localeCompare(b.nombre, "es")
  );
}
