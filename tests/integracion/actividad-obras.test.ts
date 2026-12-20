// Orden de Proyectos por actividad reciente (diciembre 2026), contra PostgreSQL REAL. Datos ficticios.
import { after, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/server/db";
import { actividadRecientePorProyecto } from "@/lib/server/control-de-obra/actividad-obras";
import { BENEFICIARIO, EMPRESA, PROYECTO, PROYECTO_AJENO, SEMANA, admin, baseLimpiaConDatos, crearGasto } from "./apoyo/base";

after(() => db.$disconnect());
beforeEach(() => baseLimpiaConDatos());

// La semana de prueba empieza el 5-oct-2026.
const DENTRO = new Date(Date.UTC(2026, 9, 20));
const FUERA = new Date(Date.UTC(2027, 0, 20));

describe("Actividad reciente por obra", () => {
  test("cuenta gastos y pagos no cancelados de las últimas 8 semanas, solo de la empresa", async () => {
    await crearGasto("g1", "100.00");
    await crearGasto("g2", "100.00");
    await db.gastoObra.update({ where: { id: "g2" }, data: { estatus: "CANCELADO" } });
    await crearGasto("g3", "100.00", { empresaId: "empresa-ajena" });
    const bp = await db.beneficiarioProyecto.create({ data: { beneficiarioId: BENEFICIARIO, proyectoId: PROYECTO, concepto: "Obra civil" } });
    await db.movimientoSemanal.create({ data: { beneficiarioProyectoId: bp.id, semanaId: SEMANA, enviadoPorId: admin.id, estatusAprobacion: "APROBADO", origen: "CORTE_CONTRATISTA", montoFinSemana: 500 } });

    const actividad = await actividadRecientePorProyecto(EMPRESA, [PROYECTO, PROYECTO_AJENO], DENTRO);
    assert.equal(actividad.get(PROYECTO), 2);
    assert.equal(actividad.has(PROYECTO_AJENO), false);
    assert.equal((await actividadRecientePorProyecto(EMPRESA, [PROYECTO], FUERA)).size, 0, "fuera de la ventana no cuenta");
  });
});
