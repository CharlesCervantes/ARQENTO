// Diciembre 2026 (decisión de Charles): el Supervisor gestiona los
// contratistas de sus obras (agregar, asignar conceptos, recibos), pero no
// edita la información general del proyecto. El alcance a sus obras se prueba
// en tests/integracion (supervisor-asigna-conceptos, recibos-supervisor).
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  puedeAdministrarProyectos,
  puedeAsignarConceptos,
  puedeGestionarContratistas,
  puedeGestionarRecibos,
  puedeVerRecibosFinancieros,
} from "@/lib/server/permisos";
import { usuarioDePrueba } from "../helpers/usuarios";

const roles = ["SUPERVISOR", "ADMINISTRADOR", "DIRECTOR", "MASTER"] as const;
const matriz = (f: (u: ReturnType<typeof usuarioDePrueba>) => boolean) =>
  Object.fromEntries(roles.map((rol) => [rol, f(usuarioDePrueba({ rol }))]));

describe("Permisos del Supervisor en Contratistas", () => {
  test("no edita la información general del proyecto", () => {
    assert.deepEqual(matriz(puedeAdministrarProyectos), { SUPERVISOR: false, ADMINISTRADOR: true, DIRECTOR: true, MASTER: true });
  });
  test("agrega contratistas y asigna conceptos", () => {
    assert.deepEqual(matriz(puedeGestionarContratistas), { SUPERVISOR: true, ADMINISTRADOR: true, DIRECTOR: true, MASTER: true });
    assert.deepEqual(matriz(puedeAsignarConceptos), { SUPERVISOR: true, ADMINISTRADOR: true, DIRECTOR: true, MASTER: true });
  });
  test("ve, genera y sube el firmado de los recibos; Master no", () => {
    assert.deepEqual(matriz(puedeVerRecibosFinancieros), { SUPERVISOR: true, ADMINISTRADOR: true, DIRECTOR: true, MASTER: false });
    assert.deepEqual(matriz(puedeGestionarRecibos), { SUPERVISOR: true, ADMINISTRADOR: true, DIRECTOR: true, MASTER: false });
  });
});
