-- Personal de obra (diciembre 2026): directorio de trabajadores con
-- expediente, asignaciones por obra y seguimiento de bajas IMSS. Aditiva:
-- solo tablas nuevas y el alta del módulo. Ver docs/negocio/08-personal-de-obra.md.


-- CreateEnum
CREATE TYPE "EstatusBajaImss" AS ENUM ('PENDIENTE', 'CONFIRMADA', 'CANCELADA');

-- DropForeignKey

-- DropIndex

-- CreateTable
CREATE TABLE "trabajadores" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "puesto" TEXT,
    "telefono" TEXT,
    "nss" TEXT,
    "curp" TEXT,
    "fotoRef" TEXT,
    "ineFrenteRef" TEXT,
    "ineFrenteNombre" TEXT,
    "ineReversoRef" TEXT,
    "ineReversoNombre" TEXT,
    "contratoRef" TEXT,
    "contratoNombre" TEXT,
    "creadoPorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "trabajadores_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asignaciones_trabajador_obra" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "trabajadorId" TEXT NOT NULL,
    "proyectoId" TEXT NOT NULL,
    "activa" BOOLEAN NOT NULL DEFAULT true,
    "asignadaEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "asignadaPorId" TEXT NOT NULL,
    "retiradaEn" TIMESTAMP(3),
    "retiradaPorId" TEXT,
    "motivoRetiro" TEXT,

    CONSTRAINT "asignaciones_trabajador_obra_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bajas_imss" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "trabajadorId" TEXT NOT NULL,
    "asignacionId" TEXT,
    "estatus" "EstatusBajaImss" NOT NULL DEFAULT 'PENDIENTE',
    "creadaEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "creadaPorId" TEXT NOT NULL,
    "fechaEfectiva" DATE,
    "confirmadaEn" TIMESTAMP(3),
    "confirmadaPorId" TEXT,
    "canceladaEn" TIMESTAMP(3),
    "canceladaPorId" TEXT,
    "motivoCancelacion" TEXT,

    CONSTRAINT "bajas_imss_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "trabajadores_empresaId_idx" ON "trabajadores"("empresaId");

-- CreateIndex
CREATE INDEX "asignaciones_trabajador_obra_proyectoId_activa_idx" ON "asignaciones_trabajador_obra"("proyectoId", "activa");

-- CreateIndex
CREATE INDEX "asignaciones_trabajador_obra_trabajadorId_idx" ON "asignaciones_trabajador_obra"("trabajadorId");

-- CreateIndex
CREATE INDEX "bajas_imss_empresaId_estatus_idx" ON "bajas_imss"("empresaId", "estatus");

-- CreateIndex
CREATE INDEX "bajas_imss_trabajadorId_idx" ON "bajas_imss"("trabajadorId");

-- AddForeignKey

-- AddForeignKey
ALTER TABLE "trabajadores" ADD CONSTRAINT "trabajadores_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trabajadores" ADD CONSTRAINT "trabajadores_creadoPorId_fkey" FOREIGN KEY ("creadoPorId") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asignaciones_trabajador_obra" ADD CONSTRAINT "asignaciones_trabajador_obra_trabajadorId_fkey" FOREIGN KEY ("trabajadorId") REFERENCES "trabajadores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asignaciones_trabajador_obra" ADD CONSTRAINT "asignaciones_trabajador_obra_proyectoId_fkey" FOREIGN KEY ("proyectoId") REFERENCES "proyectos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asignaciones_trabajador_obra" ADD CONSTRAINT "asignaciones_trabajador_obra_asignadaPorId_fkey" FOREIGN KEY ("asignadaPorId") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asignaciones_trabajador_obra" ADD CONSTRAINT "asignaciones_trabajador_obra_retiradaPorId_fkey" FOREIGN KEY ("retiradaPorId") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bajas_imss" ADD CONSTRAINT "bajas_imss_trabajadorId_fkey" FOREIGN KEY ("trabajadorId") REFERENCES "trabajadores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bajas_imss" ADD CONSTRAINT "bajas_imss_asignacionId_fkey" FOREIGN KEY ("asignacionId") REFERENCES "asignaciones_trabajador_obra"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bajas_imss" ADD CONSTRAINT "bajas_imss_creadaPorId_fkey" FOREIGN KEY ("creadaPorId") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bajas_imss" ADD CONSTRAINT "bajas_imss_confirmadaPorId_fkey" FOREIGN KEY ("confirmadaPorId") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bajas_imss" ADD CONSTRAINT "bajas_imss_canceladaPorId_fkey" FOREIGN KEY ("canceladaPorId") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Un solo expediente por persona y empresa: CURP y NSS no se repiten dentro
-- de la misma empresa cuando se capturan.
CREATE UNIQUE INDEX "trabajadores_empresa_curp_unica" ON "trabajadores" ("empresaId", "curp") WHERE "curp" IS NOT NULL;
CREATE UNIQUE INDEX "trabajadores_empresa_nss_unico" ON "trabajadores" ("empresaId", "nss") WHERE "nss" IS NOT NULL;

-- A lo más una asignación activa por trabajador y obra.
CREATE UNIQUE INDEX "asignaciones_trabajador_obra_activa_unica" ON "asignaciones_trabajador_obra" ("trabajadorId", "proyectoId") WHERE "activa";
ALTER TABLE "asignaciones_trabajador_obra" ADD CONSTRAINT "asignaciones_trabajador_obra_retiro_valido"
  CHECK ("activa" OR ("retiradaEn" IS NOT NULL AND "retiradaPorId" IS NOT NULL));

-- A lo más una baja IMSS pendiente por trabajador; una confirmada siempre
-- tiene fecha efectiva y quién la confirmó, y una cancelada quién y cuándo.
CREATE UNIQUE INDEX "bajas_imss_pendiente_unica" ON "bajas_imss" ("trabajadorId") WHERE "estatus" = 'PENDIENTE';
ALTER TABLE "bajas_imss" ADD CONSTRAINT "bajas_imss_estatus_valido" CHECK (
  ("estatus" <> 'CONFIRMADA' OR ("fechaEfectiva" IS NOT NULL AND "confirmadaPorId" IS NOT NULL AND "confirmadaEn" IS NOT NULL))
  AND ("estatus" <> 'CANCELADA' OR ("canceladaPorId" IS NOT NULL AND "canceladaEn" IS NOT NULL))
);

-- Módulo «Personal de obra»: se agrega al catálogo y se habilita solo para
-- Grupo Conkuali (id = 'conkuali'), mismo patrón que Compras. Para otra
-- Empresa se habilita desde Portal Master.
INSERT INTO "modulos" ("id", "clave", "nombre")
VALUES ('modulo_personal_obra', 'personal_obra', 'Personal de obra')
ON CONFLICT ("clave") DO NOTHING;

INSERT INTO "empresa_modulos" ("empresaId", "moduloId", "habilitado")
SELECT 'conkuali', m."id", true
FROM "modulos" m
WHERE m."clave" = 'personal_obra'
  AND EXISTS (SELECT 1 FROM "empresas" WHERE "id" = 'conkuali')
ON CONFLICT ("empresaId", "moduloId") DO UPDATE SET "habilitado" = true;
