// Esquema contractual en el PDF de estimación: Precio alzado → «Por contrato».
import { test } from "node:test";
import assert from "node:assert/strict";
import { etiquetaEsquemaContractual } from "@/lib/control-de-obra/etiqueta-esquema";

test("Precio alzado se muestra como «Por contrato»; los demás como antes", () => {
  assert.equal(etiquetaEsquemaContractual("PRECIO_ALZADO"), "Por contrato");
  assert.equal(etiquetaEsquemaContractual("ADMINISTRACION"), "ADMINISTRACION");
  assert.equal(etiquetaEsquemaContractual(null), "Sin definir");
});
