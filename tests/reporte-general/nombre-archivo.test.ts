// Nombres de los descargables (diciembre 2026): los recibos llevan el nombre
// del contratista y de la obra, sin acentos ni caracteres que rompan el
// encabezado de descarga. Nombres ficticios.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { nombreArchivoPdf } from "@/lib/pdf/nombre-archivo";

describe("nombreArchivoPdf", () => {
  test("folio, contratista y obra, sin acentos ni espacios", () => {
    assert.equal(nombreArchivoPdf("REC-000123", "IRIS AIMEÉ TREVIÑO", "MISSISSIPPI"), "REC-000123_IRIS-AIMEE-TREVINO_MISSISSIPPI.pdf");
  });

  test("omite partes vacías y quita caracteres raros", () => {
    assert.equal(nombreArchivoPdf("Recibos", "Semana 50-2026", null, "Villas La Herradura / Etapa \"2\""), "Recibos_Semana-50-2026_Villas-La-Herradura-Etapa-2.pdf");
    assert.equal(nombreArchivoPdf("REC-1", "", undefined), "REC-1.pdf");
  });
});
