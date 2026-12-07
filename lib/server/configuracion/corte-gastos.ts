import "server-only";
import * as z from "zod";
import { db } from "@/lib/server/db";
import { registrarAuditoria } from "@/lib/server/auditoria";
import { puedeEditarConfiguracionEmpresa } from "@/lib/server/permisos";
import type { UsuarioSesion } from "@/lib/server/session";
import { obtenerOCrearSemana } from "@/lib/server/semanas";
import { SinPermisoError, ValidacionError } from "@/lib/server/control-de-obra/proyectos";
import {
  asignacionPorCorte,
  corteDesdeEmpresa,
  describirCorte,
  describirSemana,
  semanaFueraDeCorte,
  semanaISO,
  textoAHora,
  zonaEfectiva,
  type AsignacionPorCorte,
  type CorteGastos,
  type SemanaCalendario,
} from "@/lib/control-de-obra/corte-gastos";

// Configuración → Gastos → Corte semanal de gastos (noviembre 2026).
// La empresa SIEMPRE se toma de la sesión; nunca de un id del cliente.

function empresaDeSesion(usuario: UsuarioSesion): string {
  if (!usuario.empresa) throw new SinPermisoError();
  return usuario.empresa.id;
}

async function leerEmpresa(empresaId: string) {
  return db.empresa.findUniqueOrThrow({
    where: { id: empresaId },
    select: { corteGastosDia: true, corteGastosMinuto: true, zonaHoraria: true },
  });
}

export type ConfiguracionCorteGastos = {
  corte: CorteGastos | null; // null = Sin configurar
  zona: string;
  puedeEditar: boolean;
};

// Consulta: cualquier usuario de la empresa.
export async function obtenerConfiguracionCorteGastos(usuario: UsuarioSesion): Promise<ConfiguracionCorteGastos> {
  const empresaId = empresaDeSesion(usuario);
  const empresa = await leerEmpresa(empresaId);
  return { corte: corteDesdeEmpresa(empresa), zona: zonaEfectiva(empresa.zonaHoraria), puedeEditar: puedeEditarConfiguracionEmpresa(usuario) };
}

const DatosCorteSchema = z.discriminatedUnion("configurado", [
  z.object({
    configurado: z.literal(true),
    dia: z.coerce.number().int().min(1, "Elige un día.").max(7, "Elige un día."),
    hora: z.string().trim().refine((h) => textoAHora(h) !== null, "Escribe una hora válida (HH:MM)."),
  }),
  z.object({ configurado: z.literal(false) }),
]);

// Edición: solo Administrador y Director, validado aquí (no solo en la UI).
// Aplica a registros nuevos; los gastos ya capturados conservan su semana.
export async function guardarCorteGastos(usuario: UsuarioSesion, datosCrudos: unknown) {
  const empresaId = empresaDeSesion(usuario);
  if (!puedeEditarConfiguracionEmpresa(usuario)) throw new SinPermisoError();
  const datos = DatosCorteSchema.parse(datosCrudos);
  const nuevo = datos.configurado
    ? { corteGastosDia: datos.dia, corteGastosMinuto: textoAHora(datos.hora)! }
    : { corteGastosDia: null, corteGastosMinuto: null };

  const anterior = await leerEmpresa(empresaId);
  await db.empresa.update({ where: { id: empresaId }, data: nuevo });
  await registrarAuditoria({
    empresaId,
    usuarioId: usuario.id,
    entidad: "Empresa",
    entidadId: empresaId,
    accion: "EDITAR",
    valorAnterior: { corteGastosDia: anterior.corteGastosDia, corteGastosMinuto: anterior.corteGastosMinuto },
    valorNuevo: { ...nuevo, motivo: "Configuración → Corte semanal de gastos" },
  });
  return obtenerConfiguracionCorteGastos(usuario);
}

// Fecha que, con la hora LOCAL del servidor, cae dentro de la semana dada —
// así obtenerOCrearSemana (que usa getters locales) resuelve la misma semana
// sin importar si el proceso corre en UTC (Vercel) o en otra zona.
function referenciaLocal(s: SemanaCalendario): Date {
  return new Date(s.inicio.anio, s.inicio.mes - 1, s.inicio.dia + 2, 12);
}

const ordenSemana = (s: { anio: number; numero: number }) => s.anio * 100 + s.numero;

export type ResultadoCorteRegistro = {
  semanaId: string;
  // El gasto se pidió para la semana actual, ya pasó su corte y se asignó a
  // la siguiente.
  movidoPorCorte: boolean;
  // Registrado por Administrador/Director con la casilla «fuera de corte».
  fueraDeCorte?: boolean;
  semana: { numero: number; anio: number; fechaInicio: Date; fechaFin: Date };
};

// Regla al registrar un gasto (llamada desde crearGasto, punto único de alta
// para Gastos, Proyecto → Gastos y Contabilidad). `semanaSolicitada` es la que
// trae el flujo vigente (la actual, o la que se está viendo en el proyecto).
// - Sin corte configurado: no cambia nada.
// - Semana anterior a la actual: se rechaza (su corte ya pasó).
// - Semana actual después del corte: se asigna a la siguiente (se crea si no
//   existe, con el mismo obtenerOCrearSemana del calendario).
// - Semana actual antes del corte (o en el minuto exacto), o semana futura:
//   se respeta.
export async function aplicarCorteAlRegistrarGasto(
  empresaId: string,
  semanaSolicitada: { id: string; numero: number; anio: number; fechaInicio: Date; fechaFin: Date },
  ahora: Date,
  // Casilla «fuera de corte» (el permiso lo valida crearGasto). Pedida desde
  // la semana actual (módulo Gastos) o desde la propia semana de excepción
  // (Proyecto → Gastos), el gasto va a la semana de excepción; desde otra
  // semana no cambia nada y aplica la regla normal.
  opciones: { fueraDeCorte?: boolean } = {}
): Promise<ResultadoCorteRegistro> {
  const corte = corteDesdeEmpresa(await leerEmpresa(empresaId));
  if (!corte) return { semanaId: semanaSolicitada.id, movidoPorCorte: false, semana: semanaSolicitada };

  const a = asignacionPorCorte(ahora, corte);
  const pedida = ordenSemana(semanaSolicitada);
  const actual = ordenSemana(a.semanaActual);
  if (opciones.fueraDeCorte) {
    const excepcion = semanaFueraDeCorte(ahora, corte);
    if (pedida === ordenSemana(excepcion)) {
      return { semanaId: semanaSolicitada.id, movidoPorCorte: false, fueraDeCorte: true, semana: semanaSolicitada };
    }
    if (pedida === actual) {
      const destino = await obtenerOCrearSemana(empresaId, referenciaLocal(excepcion));
      return { semanaId: destino.id, movidoPorCorte: false, fueraDeCorte: true, semana: destino };
    }
  }
  if (pedida < actual) {
    throw new ValidacionError(
      `La semana ${semanaSolicitada.numero} ya pasó su corte de gastos (${describirCorte(corte)}). ` +
        `Registra el gasto en ${describirSemana(a.semanaAsignable)} o una posterior.`
    );
  }
  if (pedida === actual && a.despuesDelCorte) {
    const siguiente = await obtenerOCrearSemana(empresaId, referenciaLocal(a.semanaAsignable));
    return { semanaId: siguiente.id, movidoPorCorte: true, semana: siguiente };
  }
  return { semanaId: semanaSolicitada.id, movidoPorCorte: false, semana: semanaSolicitada };
}

export type VistaPreviaCorte = {
  corte: CorteGastos | null;
  zona: string;
  asignacion: AsignacionPorCorte | null;
};

// Para mostrar el horario vigente junto al registro de gastos. El formulario
// recalcula en el navegador con asignacionPorCorte (misma lógica pura), así
// el aviso sigue siendo correcto aunque la página quede abierta y pase el corte.
export async function vistaPreviaCorteGastos(empresaId: string, ahora = new Date()): Promise<VistaPreviaCorte> {
  const empresa = await leerEmpresa(empresaId);
  const corte = corteDesdeEmpresa(empresa);
  return { corte, zona: zonaEfectiva(empresa.zonaHoraria), asignacion: corte ? asignacionPorCorte(ahora, corte) : null };
}

// Texto para confirmar al terminar: "Semana 49 · 30 nov – 5 dic 2026". Se
// calcula del número/año ISO, no de fechaInicio (cuya hora depende de la zona
// del servidor que creó la semana).
export function describirSemanaGuardada(s: { numero: number; anio: number }): string {
  return describirSemana(semanaISO(s.anio, s.numero));
}
