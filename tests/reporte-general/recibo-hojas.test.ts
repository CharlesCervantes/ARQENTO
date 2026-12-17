import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { PDFParse } from "pdf-parse";
import type { DatosPdfRecibo } from "@/lib/server/control-de-obra/recibos";

// Los recibos se imprimen en carta: una hoja, máximo dos (17-dic-2026).
const PARRAFO = "EL CONTRATISTA reconoce que los trabajos descritos corresponden a trabajos ejecutados en el periodo. ".repeat(4).trim();
const recibo = (conceptos: number, largo = 190): DatosPdfRecibo => ({
  folio: "REC-PRUEBA", numeroEstimacion: "EST-001", proyectoNombre: "OBRA DE PRUEBA", proyectoNumeroContrato: "01-OC",
  contratistaNombre: "CONTRATISTA DE PRUEBA", especialidadContratista: "Obra civil", supervisorNombre: "Supervisor",
  semanaNumero: 50, semanaAnio: 2026, semanaFechaInicio: "2026-12-07T06:00:00Z", semanaFechaFin: "2026-12-12T06:00:00Z",
  fechaCorte: "2026-12-10T18:00:00Z", fechaGeneracion: "2026-12-10T18:00:00Z", numeroCorte: 1,
  resumenContractual: { montoContrato: 1000000, estimadoAnterior: 0, estaEstimacion: 1000, estimadoAcumulado: 1000, saldoContractual: 999000, porcentajeAvance: 0.1 } as DatosPdfRecibo["resumenContractual"],
  pago: null,
  configuracion: { titulo: "ESTIMACIÓN", leyenda: Array(6).fill(PARRAFO).join("\n\n"), razonSocial: "Empresa de prueba", mostrarDetalle: true, mostrarPU: true, mostrarLeyenda: true, tituloLeyenda: "DECLARACIONES" },
  logoBuffer: null,
  detalle: Array.from({ length: conceptos }, () => ({
    descripcion: "CONSTRUCCIÓN DE MURO DE BLOCK CON MORTERO ".repeat(10).slice(0, largo), unidad: "M2",
    cantidadContratada: 1000, cantidad: 10, cantidadAcumulada: 20, precioUnitario: 100, importe: 1000,
  })) as DatosPdfRecibo["detalle"],
  total: 1000,
});

async function leer(recibos: DatosPdfRecibo[]) {
  const p = spawnSync(process.execPath, ["--import", "tsx", "tests/reporte-general/apoyo/renderizar-recibos.ts"], {
    input: JSON.stringify(recibos), encoding: "utf8", maxBuffer: 32 * 1024 * 1024, env: { ...process.env, NODE_OPTIONS: "" },
  });
  assert.equal(p.status, 0, p.stderr);
  const buffer = Buffer.from(p.stdout, "base64");
  const r = await new PDFParse({ data: new Uint8Array(buffer) }).getText();
  return r.pages.map((p) => p.text);
}

test("recibo normal con parte legal y firmas: una sola hoja, sin pie", async () => {
  for (const n of [1, 6]) {
    const hojas = await leer([recibo(n)]);
    assert.equal(hojas.length, 1);
    assert.match(hojas[0], /DECLARACIONES[\s\S]*Supervisor/);
    assert.doesNotMatch(hojas[0], /Hoja 1 de/);
  }
});

test("recibo de 20 conceptos largos: dos hojas; parte legal y firmas juntas, identificadas al pie", async () => {
  const hojas = await leer([recibo(20)]);
  assert.equal(hojas.length, 2);
  assert.match(hojas[1], /DECLARACIONES/);
  assert.match(hojas[1], /Supervisor/);
  assert.match(hojas[1], /REC-PRUEBA · CONTRATISTA DE PRUEBA · Total \$1,000\.00 · Hoja 2 de 2/);
});

test("todos los de la semana: cada recibo empieza en su hoja y numera las suyas", async () => {
  const hojas = await leer([recibo(1), recibo(20)]);
  assert.equal(hojas.length, 3);
  assert.doesNotMatch(hojas[0], /Hoja \d/);
  assert.match(hojas[2], /Hoja 2 de 2/);
});

test("una leyenda muy larga no se recorta", async () => {
  const r = recibo(1);
  r.configuracion.leyenda = `${Array(40).fill(PARRAFO).join("\n\n")}\n\nFIN DEL TEXTO LEGAL`;
  assert.match((await leer([r])).join("\n"), /FIN DEL TEXTO LEGAL[\s\S]*Supervisor/);
});
