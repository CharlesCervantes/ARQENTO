// Diciembre 2026, contra PostgreSQL REAL de pruebas:
// - Reporte General: un pago de una semana anterior que sigue sin hacerse
//   (pendiente o con puente) se ve en la semana actual con su semana de
//   origen, sin moverlo y sin sumar en los totales de esta semana.
// - Resumen de la semana: contratistas que participan y cuánto recibirían.
// - Proyectos: semanas con avance aprobado que aún no se cierran.
// Cifras ficticias.
import { cerrarSesionSimulada } from "./apoyo/sesion-simulada"; // primero: registra next/headers simulado
import { after, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/server/db";
import { obtenerReporteSemana } from "@/lib/server/reporte-general/queries";
import { obtenerResumenCierreSemana } from "@/lib/server/control-de-obra/cierre-semana";
import { semanasConCierrePendiente } from "@/lib/server/control-de-obra/cierres-pendientes";
import { guardarAvanceSemanal, cambiarEstatusAprobacionAvance } from "@/lib/server/control-de-obra/avance";
import { asignarConcepto, crearContratoContratista } from "@/lib/server/control-de-obra/estructura-contractual";
import { liquidarMovimiento } from "@/lib/server/reporte-general/liquidar";
import { EMPRESA, PROYECTO, SEMANA, admin, baseLimpiaConDatos, supervisor } from "./apoyo/base";

const S42 = "semana-pend-42";
const LUNES_42 = new Date(Date.UTC(2026, 9, 12)); // semana 41 empieza el 5-oct
const DENTRO_42 = new Date(Date.UTC(2026, 9, 14, 18));

after(() => db.$disconnect());

beforeEach(async () => {
  cerrarSesionSimulada();
  await baseLimpiaConDatos();
  await db.semana.create({ data: { id: S42, empresaId: EMPRESA, numero: 42, anio: 2026, fechaInicio: LUNES_42, fechaFin: new Date(Date.UTC(2026, 9, 18)) } });
});

// Uno por beneficiario: la base admite un solo movimiento de cada origen por
// beneficiario y semana.
let n = 0;
const movimiento = async (semanaId: string, monto: number, estatusPago: "PENDIENTE_PAGO" | "PAGADO_PUENTE" | "LIQUIDADO" | "SIN_MOVIMIENTO", estatusAprobacion: "APROBADO" | "PENDIENTE_VALIDACION" = "APROBADO") => {
  n += 1;
  const b = await db.beneficiario.create({ data: { empresaId: EMPRESA, tipo: "ADMINISTRACION", nombre: `Persona ficticia ${n}` } });
  const p = await db.beneficiarioProyecto.create({ data: { beneficiarioId: b.id, proyectoId: PROYECTO } });
  return db.movimientoSemanal.create({
    data: { beneficiarioProyectoId: p.id, semanaId, origen: "MANUAL", montoFinSemana: monto, estatusAprobacion, estatusPago, enviadoPorId: admin.id },
  });
};
const obra = async (semanaId: string, hoy: Date) => (await obtenerReporteSemana(EMPRESA, semanaId, hoy)).find((o) => o.proyecto.id === PROYECTO)!;
const filas = (o: Awaited<ReturnType<typeof obra>>) => [...o.contratistas, ...o.proveedores, ...o.administracion].filter((f) => f.movimientoId);

describe("Pagos pendientes de semanas anteriores en Reporte General", () => {
  test("se ven en la semana actual con su semana, sin sumar en sus totales", async () => {
    const rojo = await movimiento(SEMANA, 1000, "PENDIENTE_PAGO");
    const naranja = await movimiento(SEMANA, 300, "PAGADO_PUENTE");
    await movimiento(SEMANA, 50, "LIQUIDADO");
    await movimiento(SEMANA, 70, "SIN_MOVIMIENTO", "PENDIENTE_VALIDACION");
    await movimiento(S42, 200, "PENDIENTE_PAGO");

    const actual = await obra(S42, DENTRO_42);
    const deAntes = filas(actual).filter((f) => f.deSemana !== null);
    assert.deepEqual(deAntes.map((f) => f.movimientoId).sort(), [rojo.id, naranja.id].sort(), "solo rojo y naranja; ni liquidado ni sin validar");
    assert.ok(deAntes.every((f) => f.deSemana === "Semana 41 · 2026"));
    assert.equal(actual.totalSemana, 200, "los arrastrados no suman en esta semana");
    assert.equal(actual.pendienteSemana, 200);
    assert.equal(actual.pendienteAnteriores, 1300);

    // La semana 41 los sigue teniendo como suyos; no se movieron.
    const s41 = await obra(SEMANA, DENTRO_42);
    assert.equal(filas(s41).filter((f) => f.deSemana !== null).length, 0);
    assert.ok(filas(s41).some((f) => f.movimientoId === rojo.id));

    // Si la semana consultada no es la actual, no se arrastra nada.
    const fueraDeFecha = await obra(S42, new Date(Date.UTC(2026, 10, 30)));
    assert.equal(fueraDeFecha.pendienteAnteriores, 0);

    // Al liquidarlo desde la semana actual deja de aparecer.
    await liquidarMovimiento(admin, rojo.id, { fechaPago: DENTRO_42.toISOString(), metodoPago: "TRANSFERENCIA" });
    const despues = await obra(S42, DENTRO_42);
    assert.equal(despues.pendienteAnteriores, 300);
    assert.equal((await db.movimientoSemanal.findUniqueOrThrow({ where: { id: rojo.id } })).semanaId, SEMANA, "sigue en su semana");
  });
});

describe("Resumen de la semana y cierres pendientes", () => {
  test("contratistas de la semana con lo aprobado y lo por aprobar; cierre pendiente hasta cerrar", async () => {
    const partida = await db.partida.create({ data: { proyectoId: PROYECTO, nombre: "ALBAÑILERÍA" } });
    await db.concepto.createMany({
      data: [
        { id: "c-muro", partidaId: partida.id, descripcion: "Muro", unidad: "M2", cantidadContratada: 10, precioUnitarioContratista: 100 },
        { id: "c-firme", partidaId: partida.id, descripcion: "Firme", unidad: "M2", cantidadContratada: 10, precioUnitarioContratista: 50 },
      ],
    });
    const contrato = await crearContratoContratista(admin, PROYECTO, { nombreNuevoContratista: "Albañil ficticio", descripcion: "Prueba" });
    await asignarConcepto(admin, contrato.id, { conceptoId: "c-muro" });
    await asignarConcepto(admin, contrato.id, { conceptoId: "c-firme" });
    await guardarAvanceSemanal(supervisor, PROYECTO, {
      semanaId: SEMANA,
      filas: [
        { conceptoId: "c-muro", cantidadEjecutada: 3 },
        { conceptoId: "c-firme", cantidadEjecutada: 2 },
      ],
    });
    assert.equal((await semanasConCierrePendiente(EMPRESA, [PROYECTO])).size, 0, "sin avance aprobado no hay cierre pendiente");
    await cambiarEstatusAprobacionAvance(admin, "c-muro", SEMANA, "APROBADO");

    const resumen = await obtenerResumenCierreSemana(supervisor, PROYECTO, SEMANA);
    assert.deepEqual(
      resumen.contratistasSemana.map((c) => ({ nombre: c.nombre, aprobado: c.aprobado, porAprobar: c.porAprobar })),
      [{ nombre: "Albañil ficticio", aprobado: 300, porAprobar: 100 }]
    );

    assert.deepEqual((await semanasConCierrePendiente(EMPRESA, [PROYECTO])).get(PROYECTO), [{ numero: 41, anio: 2026 }]);
    await db.cierreSemanaProyecto.create({ data: { empresaId: EMPRESA, proyectoId: PROYECTO, semanaId: SEMANA, estatus: "CERRADA", cerradoPorId: admin.id } });
    assert.equal((await semanasConCierrePendiente(EMPRESA, [PROYECTO])).size, 0);
  });
});
