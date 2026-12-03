// Arranque de «la administración interna se paga desde el cierre de la semana»
// (diciembre 2026): genera, para una semana, los pagos preliminares de
// administración interna de las obras con reparto configurado que YA cerraron
// esa semana sin emitir la estimación General. Usa la misma sincronización
// que el cierre (idempotente: correrlo dos veces no duplica nada).
//
// Uso (PowerShell), primero en vista previa (no escribe nada):
//   $env:DATABASE_URL = "<conexión>"
//   $env:EMPRESA_ID = "conkuali"
//   $env:SEMANA = "49"; $env:ANIO = "2026"
//   $env:USUARIO_ID = "<id del Administrador que autoriza>"
//   node --conditions=react-server --import tsx --import ./scripts/mantenimiento/sin-iconos.mjs scripts/mantenimiento/administracion-interna-al-cierre.ts
// Para aplicar: agregar $env:APLICAR = "1" y volver a correr.
import "dotenv/config";
import { db } from "@/lib/server/db";
import { sincronizarAdministracionInternaSemanaTx } from "@/lib/server/reporte-general/administracion-interna";

function requerido(nombre: string): string {
  const v = process.env[nombre]?.trim();
  if (!v) throw new Error(`Falta la variable ${nombre}.`);
  return v;
}

class Simulacion extends Error {}

async function main() {
  const empresaId = requerido("EMPRESA_ID");
  const numero = Number(requerido("SEMANA"));
  const anio = Number(requerido("ANIO"));
  const usuarioId = requerido("USUARIO_ID");
  const aplicar = process.env.APLICAR === "1";

  const semana = await db.semana.findFirstOrThrow({ where: { empresaId, numero, anio }, select: { id: true } });
  const usuario = await db.usuario.findFirstOrThrow({ where: { id: usuarioId, empresaId, activo: true }, select: { nombre: true, rol: true } });
  if (usuario.rol !== "ADMINISTRADOR" && usuario.rol !== "DIRECTOR") throw new Error("El usuario debe ser Administrador o Director.");

  const obras = await db.proyecto.findMany({
    where: {
      empresaId,
      administracionInterna: { some: {} },
      cierresSemana: { some: { semanaId: semana.id, estatus: "CERRADA", historicoImportado: false } },
    },
    select: { id: true, nombre: true },
    orderBy: { nombre: "asc" },
  });
  console.log(`${aplicar ? "APLICAR" : "SIMULAR"} · semana ${numero}/${anio} · ${obras.length} obra(s) con reparto y semana cerrada`);

  for (const obra of obras) {
    try {
      await db.$transaction(
        async (tx) => {
          const r = await sincronizarAdministracionInternaSemanaTx(tx, { empresaId, usuarioId }, obra.id, semana.id);
          const pagos = await tx.movimientoSemanal.findMany({
            where: { semanaId: semana.id, origen: "ADMINISTRACION_INTERNA", beneficiarioProyecto: { proyectoId: obra.id }, estatusAprobacion: { not: "CANCELADO" } },
            select: { montoEntreSemana: true, montoFinSemana: true, estatusPago: true, beneficiarioProyecto: { select: { beneficiario: { select: { nombre: true } } } } },
          });
          console.log(
            `  ${obra.nombre}: base $${r.base.toFixed(2)} · creados ${r.creados}, actualizados ${r.actualizados}, cancelados ${r.cancelados}, con diferencia ${r.conDiferencia}` +
              pagos.map((p) => `\n    - ${p.beneficiarioProyecto.beneficiario.nombre}: $${(Number(p.montoEntreSemana) + Number(p.montoFinSemana)).toFixed(2)} (${p.estatusPago})`).join("")
          );
          if (!aplicar) throw new Simulacion();
        },
        { timeout: 30000 }
      );
    } catch (e) {
      if (!(e instanceof Simulacion)) throw e;
    }
  }
  console.log(aplicar ? "Listo: aplicado." : "Vista previa: no se escribió nada (rollback).");
}

main()
  .catch((e) => {
    console.error("FALLO:", e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
