// Lógica pura del corte semanal de gastos (lib/control-de-obra/corte-gastos.ts).
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  asignacionPorCorte,
  avisoGastoRegistrado,
  corteDesdeEmpresa,
  describirCorte,
  describirSemana,
  horaATexto,
  semanaFueraDeCorte,
  semanaDeFecha,
  semanaISO,
  textoAHora,
  zonaEfectiva,
} from "@/lib/control-de-obra/corte-gastos";

const JUEVES_16 = { dia: 4, minuto: 16 * 60, zona: "America/Monterrey" };
// Monterrey = UTC−6 todo el año (México quitó el horario de verano en 2022).
const mty = (mes: number, dia: number, h: number, m = 0, s = 0) => new Date(Date.UTC(2026, mes - 1, dia, h + 6, m, s));

describe("asignacionPorCorte", () => {
  test("jueves 16:00: 15:59 y 16:00 (hasta 16:00:59) antes del corte; 16:01 después", () => {
    const casos: [Date, boolean][] = [
      [mty(10, 8, 15, 59), false],
      [mty(10, 8, 16, 0, 0), false],
      [mty(10, 8, 16, 0, 59), false],
      [mty(10, 8, 16, 1), true],
      [mty(10, 9, 9, 0), true], // viernes
      [mty(10, 11, 23, 59), true], // domingo
      [mty(10, 12, 0, 0), false], // lunes de la semana siguiente: antes de su propio corte
    ];
    for (const [instante, despues] of casos) assert.equal(asignacionPorCorte(instante, JUEVES_16).despuesDelCorte, despues, instante.toISOString());
  });

  test("después del corte la semana asignable es la siguiente; antes, la actual", () => {
    const antes = asignacionPorCorte(mty(10, 8, 15, 0), JUEVES_16);
    assert.deepEqual([antes.semanaActual.numero, antes.semanaAsignable.numero], [41, 41]);
    const despues = asignacionPorCorte(mty(10, 8, 16, 1), JUEVES_16);
    assert.deepEqual([despues.semanaActual.numero, despues.semanaAsignable.numero], [41, 42]);
    assert.deepEqual(despues.semanaAsignable.inicio, { anio: 2026, mes: 10, dia: 12 });
    assert.deepEqual(despues.semanaAsignable.fin, { anio: 2026, mes: 10, dia: 17 });
  });

  test("usa la zona de la empresa, no la del servidor: 22:01 UTC es 16:01 en Monterrey pero 15:01 en Tijuana (horario de verano)", () => {
    const instante = new Date(Date.UTC(2026, 9, 8, 22, 1));
    assert.equal(asignacionPorCorte(instante, JUEVES_16).despuesDelCorte, true);
    assert.equal(asignacionPorCorte(instante, { ...JUEVES_16, zona: "America/Tijuana" }).despuesDelCorte, false);
  });

  test("domingo después del corte en la última semana del año pasa a la semana 1 del año siguiente", () => {
    // 2026 tiene 53 semanas ISO: la 53 va del lunes 28 dic 2026 al domingo 3 ene 2027.
    const a = asignacionPorCorte(new Date(Date.UTC(2027, 0, 3, 18, 0)), JUEVES_16);
    assert.deepEqual([a.semanaActual.anio, a.semanaActual.numero, a.despuesDelCorte], [2026, 53, true]);
    assert.deepEqual([a.semanaAsignable.anio, a.semanaAsignable.numero], [2027, 1]);
  });
});

describe("semanas ISO (mismo calendario que lib/server/semanas.ts)", () => {
  test("números conocidos", () => {
    const casos: [number, number, number, number, number][] = [
      [2026, 8, 17, 2026, 34], [2026, 11, 23, 2026, 48], [2026, 11, 30, 2026, 49], [2026, 12, 31, 2026, 53], [2027, 1, 3, 2026, 53],
      [2027, 1, 4, 2027, 1], [2021, 1, 3, 2020, 53], [2024, 12, 30, 2025, 1],
    ];
    for (const [anio, mes, dia, anioISO, numero] of casos) {
      const s = semanaDeFecha({ anio, mes, dia });
      assert.deepEqual([s.anio, s.numero], [anioISO, numero], `${anio}-${mes}-${dia}`);
    }
  });

  test("semanaISO es la inversa de semanaDeFecha durante tres años", () => {
    for (let d = 0; d < 3 * 366; d += 1) {
      const fecha = new Date(Date.UTC(2025, 0, 1 + d));
      const s = semanaDeFecha({ anio: fecha.getUTCFullYear(), mes: fecha.getUTCMonth() + 1, dia: fecha.getUTCDate() });
      assert.deepEqual(semanaISO(s.anio, s.numero), s);
    }
  });
});

describe("formatos y configuración", () => {
  test("hora y textos", () => {
    assert.equal(textoAHora("16:00"), 960);
    assert.equal(textoAHora("7:05"), 425);
    assert.equal(textoAHora("24:00"), null);
    assert.equal(textoAHora("16:60"), null);
    assert.equal(horaATexto(425), "07:05");
    assert.equal(describirCorte(JUEVES_16), "jueves a las 16:00");
    assert.equal(describirSemana(semanaISO(2026, 49)), "Semana 49 · 30 nov – 5 dic 2026");
    assert.match(avisoGastoRegistrado({ movidoPorCorte: true, semanaAsignada: "Semana 42 · 12 oct – 17 oct 2026" }), /después del corte.*pendiente de aprobación.*Semana 42/);
  });

  test("sin día u hora = sin configurar; zona vacía o inválida = America/Monterrey", () => {
    assert.equal(corteDesdeEmpresa({ corteGastosDia: null, corteGastosMinuto: null, zonaHoraria: null }), null);
    assert.equal(corteDesdeEmpresa({ corteGastosDia: 4, corteGastosMinuto: null, zonaHoraria: null }), null);
    assert.deepEqual(corteDesdeEmpresa({ corteGastosDia: 4, corteGastosMinuto: 960, zonaHoraria: null }), JUEVES_16);
    assert.equal(zonaEfectiva("Zona/Inexistente"), "America/Monterrey");
    assert.equal(zonaEfectiva("America/Mexico_City"), "America/Mexico_City");
  });
});

describe("semanaFueraDeCorte (excepción de Administrador/Director)", () => {
  test("después del corte, la semana actual; antes del corte, la semana pasada (también cruzando el año)", () => {
    assert.equal(semanaFueraDeCorte(mty(10, 9, 9, 0), JUEVES_16).numero, 41); // viernes S41
    assert.equal(semanaFueraDeCorte(mty(10, 12, 9, 0), JUEVES_16).numero, 41); // lunes S42
    assert.equal(semanaFueraDeCorte(mty(10, 15, 16, 0), JUEVES_16).numero, 41); // jueves S42 en el minuto del corte
    assert.equal(semanaFueraDeCorte(mty(10, 15, 16, 1), JUEVES_16).numero, 42); // pasado el corte de S42
    const enero = semanaFueraDeCorte(new Date(Date.UTC(2027, 0, 5, 15)), JUEVES_16); // martes S1 de 2027
    assert.deepEqual([enero.numero, enero.anio], [53, 2026]);
  });

  test("el aviso de confirmación dice que fue fuera de corte", () => {
    assert.equal(avisoGastoRegistrado({ movidoPorCorte: false, fueraDeCorte: true, semanaAsignada: "Semana 41" }), "Gasto registrado fuera de corte en la Semana 41.");
  });
});
