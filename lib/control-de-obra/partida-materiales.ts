// Partida de materiales y gastos («OTROS // MATERIALES», diciembre 2026): sus
// conceptos son materiales y gastos de la obra, no trabajo de un contratista,
// así que nunca se asignan a uno. Se reconoce por el nombre porque la partida
// no tiene otra marca: todas sus palabras deben ser de este grupo y al menos
// una debe ser «material(es)». Así entran «OTROS // MATERIALES»,
// «Materiales», «Material y gastos» u «Otros - Materiales y gastos», y no
// entra «ELECTRICIDAD MANO DE OBRA Y MATERIAL», que sí es de un contratista.

const PALABRAS = new Set(["OTRO", "OTROS", "MATERIAL", "MATERIALES", "Y", "GASTO", "GASTOS"]);

export function esPartidaMateriales(nombre: string): boolean {
  const palabras = nombre
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .split(/[^A-Z]+/)
    .filter(Boolean);
  return (
    palabras.length > 0 &&
    palabras.every((p) => PALABRAS.has(p)) &&
    palabras.some((p) => p === "MATERIAL" || p === "MATERIALES")
  );
}
