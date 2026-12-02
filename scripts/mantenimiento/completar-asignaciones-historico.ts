// Ajuste único (diciembre 2026): asignaciones de obras migradas a la regla
// nueva de cantidad completa.
//
// Antes, al asignar un concepto en una obra con semanas históricas
// importadas, la cantidad del contrato era la contratada MENOS lo ejecutado
// en el histórico. Desde diciembre 2026 el contrato lleva la cantidad
// completa y el histórico cuenta como estimado y pagado fuera de ARQENTO
// (ver importeHistoricoPorBeneficiario en lib/server/control-de-obra/avance-calculo.ts).
//
// Qué hace: por cada asignación (ContratoConcepto) de un concepto ACTIVO con
// histórico importado, si cantidad + histórico = cantidad contratada (es
// decir, se creó con el descuento y nadie la cambió a mano), la sube a la
// cantidad contratada. Cualquier otra combinación solo se lista para
// revisarla a mano. No toca P.U., conceptos, avances, cortes, recibos,
// movimientos ni estimaciones. Cada cambio queda en la bitácora.
//
// Uso (PowerShell). Primero en vista previa, que no escribe nada:
//   $env:DATABASE_URL = "<conexión>"
//   node --conditions=react-server --import tsx scripts/mantenimiento/completar-asignaciones-historico.ts
// Para aplicar: agregar $env:APLICAR = "1" y
// $env:USUARIO_EMAIL = "<email del Administrador/Director que autoriza>", y
// volver a correr. Es idempotente:
// una segunda corrida ya no encuentra nada que ajustar.
import "dotenv/config";
import { db } from "@/lib/server/db";
import { registrarAuditoriaTx } from "@/lib/server/auditoria";
import { Prisma } from "@/lib/generated/prisma/client";
import { sumaHistoricaImportadaPorConcepto } from "@/lib/server/control-de-obra/avance-calculo";

const d = (v: Prisma.Decimal | number) => new Prisma.Decimal(v).toDecimalPlaces(3);

type Fila = {
  asignacionId: string;
  empresaId: string;
  proyecto: string;
  contratista: string;
  concepto: string;
  contratada: Prisma.Decimal;
  historico: Prisma.Decimal;
  actual: Prisma.Decimal;
};

async function main() {
  const aplicar = process.env.APLICAR === "1";
  const email = process.env.USUARIO_EMAIL?.trim();
  if (aplicar && !email) throw new Error("Falta la variable USUARIO_EMAIL.");

  const host = (process.env.DATABASE_URL ?? "").replace(/^.*@/, "").replace(/[/?].*$/, "");
  console.log(`Base: ${host}`);
  console.log(aplicar ? "Modo: APLICAR" : "Modo: vista previa (no escribe nada)");

  const proyectos = await db.proyecto.findMany({
    where: { cierresSemana: { some: { historicoImportado: true } } },
    select: { id: true, nombre: true, empresaId: true },
    orderBy: { nombre: "asc" },
  });

  const ajustar: Fila[] = [];
  const revisar: Fila[] = [];
  for (const proyecto of proyectos) {
    const asignaciones = await db.contratoConcepto.findMany({
      where: { concepto: { estatus: "ACTIVO", partida: { proyectoId: proyecto.id } } },
      select: {
        id: true,
        cantidad: true,
        conceptoId: true,
        concepto: { select: { descripcion: true, cantidadContratada: true } },
        contratoContratista: { select: { beneficiarioProyecto: { select: { beneficiario: { select: { nombre: true } } } } } },
      },
    });
    const historicos = await sumaHistoricaImportadaPorConcepto(proyecto.id, asignaciones.map((a) => a.conceptoId));
    for (const a of asignaciones) {
      const historico = d(historicos.get(a.conceptoId) ?? 0);
      if (historico.lte(0)) continue;
      const fila: Fila = {
        asignacionId: a.id,
        empresaId: proyecto.empresaId,
        proyecto: proyecto.nombre,
        contratista: a.contratoContratista.beneficiarioProyecto.beneficiario.nombre,
        concepto: a.concepto.descripcion,
        contratada: d(a.concepto.cantidadContratada),
        historico,
        actual: d(a.cantidad),
      };
      if (fila.actual.equals(fila.contratada)) continue;
      if (d(fila.actual.plus(historico)).equals(fila.contratada)) ajustar.push(fila);
      else revisar.push(fila);
    }
  }

  console.log(`\nObras con histórico importado: ${proyectos.map((p) => p.nombre).join(", ") || "ninguna"}`);
  console.log(`\nA ajustar (cantidad actual + histórico = contratada): ${ajustar.length}`);
  for (const f of ajustar)
    console.log(`  ${f.proyecto} | ${f.contratista} | ${f.concepto.slice(0, 60)} | ${f.actual} → ${f.contratada} (histórico ${f.historico})`);
  console.log(`\nPara revisar a mano (no se tocan): ${revisar.length}`);
  for (const f of revisar)
    console.log(`  ${f.proyecto} | ${f.contratista} | ${f.concepto.slice(0, 60)} | actual ${f.actual}, contratada ${f.contratada}, histórico ${f.historico}`);

  if (!aplicar || ajustar.length === 0) return;

  const empresas = [...new Set(ajustar.map((f) => f.empresaId))];
  const usuarios = new Map<string, string>();
  for (const empresaId of empresas) {
    const u = await db.usuario.findFirst({
      where: { email, empresaId, activo: true, rol: { in: ["ADMINISTRADOR", "DIRECTOR"] } },
      select: { id: true },
    });
    if (!u) throw new Error("No hay un Administrador/Director activo con ese email en la empresa de la obra.");
    usuarios.set(empresaId, u.id);
  }

  await db.$transaction(async (tx) => {
    for (const f of ajustar) {
      // Se vuelve a comprobar dentro de la transacción: si cambió, se aborta todo.
      const vigente = await tx.contratoConcepto.findUniqueOrThrow({ where: { id: f.asignacionId }, select: { cantidad: true } });
      if (!d(vigente.cantidad).equals(f.actual)) throw new Error(`La asignación ${f.asignacionId} cambió; no se aplicó nada.`);
      await tx.contratoConcepto.update({ where: { id: f.asignacionId }, data: { cantidad: f.contratada } });
      await registrarAuditoriaTx(tx, {
        empresaId: f.empresaId,
        usuarioId: usuarios.get(f.empresaId)!,
        entidad: "ContratoConcepto",
        entidadId: f.asignacionId,
        accion: "EDITAR",
        valorAnterior: { cantidad: f.actual.toNumber() },
        valorNuevo: {
          cantidad: f.contratada.toNumber(),
          motivo: "Obra migrada: el contrato lleva la cantidad completa; el histórico importado cuenta como estimado y pagado fuera de ARQENTO",
        },
      });
    }
  });
  console.log(`\nAplicado: ${ajustar.length} asignaciones.`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
