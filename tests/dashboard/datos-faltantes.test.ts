import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { datosFaltantesProyecto, type ProyectoParaRevisar } from "@/lib/control-de-obra/datos-faltantes";

const completo: ProyectoParaRevisar = {
  tipo: "FORMAL",
  esquemaContractual: "ADMINISTRACION",
  porcentajeAdministracionDefault: 15,
  clienteObraId: "c1",
  supervisorUsuarioId: "u1",
  numeroContrato: "01-OC",
  ubicacion: "Monterrey",
  fechaInicio: new Date("2026-12-01"),
};
const campos = (p: Partial<ProyectoParaRevisar>) => datosFaltantesProyecto({ ...completo, ...p }).map((x) => `${x.nivel}:${x.campo}`);

describe("Datos que le faltan a una obra", () => {
  test("obra completa u Oficina: sin aviso", () => {
    assert.deepEqual(campos({}), []);
    assert.deepEqual(campos({ tipo: "OFICINA", esquemaContractual: null, clienteObraId: null }), []);
  });

  test("obra nueva sin nada: primero lo clave", () => {
    const todo = campos({ esquemaContractual: null, porcentajeAdministracionDefault: null, clienteObraId: null, supervisorUsuarioId: null, numeroContrato: " ", ubicacion: null, fechaInicio: null });
    assert.deepEqual(todo, [
      "clave:esquemaContractual",
      "recomendado:clienteObraId",
      "recomendado:supervisorUsuarioId",
      "recomendado:numeroContrato",
      "recomendado:ubicacion",
      "recomendado:fechaInicio",
    ]);
  });

  test("% Administración solo es clave en esquema Administración (0 cuenta como capturado)", () => {
    assert.deepEqual(campos({ porcentajeAdministracionDefault: null }), ["clave:porcentajeAdministracionDefault"]);
    assert.deepEqual(campos({ porcentajeAdministracionDefault: 0 }), []);
    assert.deepEqual(campos({ esquemaContractual: "PRECIO_ALZADO", porcentajeAdministracionDefault: null }), []);
  });
});
