-- Préstamos entre obras (diciembre 2026). Ver docs/negocio/10-prestamos-entre-obras.md.

-- CreateEnum
CREATE TYPE "TipoPartePrestamo" AS ENUM ('OBRA', 'PERSONA', 'CLIENTE', 'OBRA_EXTERNA');

-- CreateEnum
CREATE TYPE "TipoMovimientoPrestamo" AS ENUM ('PRESTAMO', 'LIQUIDACION');

-- CreateEnum
CREATE TYPE "OrigenMovimientoPrestamo" AS ENUM ('MANUAL', 'REPORTE_GENERAL', 'SALDO_INICIAL');

-- CreateEnum
CREATE TYPE "FormaLiquidacionPrestamo" AS ENUM ('TRANSFERENCIA', 'EFECTIVO', 'COMPENSACION');

-- CreateTable
CREATE TABLE "partes_prestamo" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "tipo" "TipoPartePrestamo" NOT NULL,
    "nombre" TEXT,
    "proyectoId" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "partes_prestamo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "movimientos_prestamo" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "tipo" "TipoMovimientoPrestamo" NOT NULL,
    "origen" "OrigenMovimientoPrestamo" NOT NULL DEFAULT 'MANUAL',
    "fecha" DATE NOT NULL,
    "monto" DECIMAL(14,2) NOT NULL,
    "concepto" TEXT NOT NULL,
    "acreedorId" TEXT NOT NULL,
    "deudorId" TEXT NOT NULL,
    "formaLiquidacion" "FormaLiquidacionPrestamo",
    "semanaId" TEXT,
    "estatus" "EstatusRegistroContable" NOT NULL DEFAULT 'VIGENTE',
    "motivoCancelacion" TEXT,
    "canceladoPorId" TEXT,
    "canceladoEn" TIMESTAMP(3),
    "registradoPorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "movimientos_prestamo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prestamos_pagos_reporte" (
    "id" TEXT NOT NULL,
    "movimientoPrestamoId" TEXT NOT NULL,
    "movimientoSemanalId" TEXT NOT NULL,
    "monto" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "prestamos_pagos_reporte_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "partes_prestamo_proyectoId_key" ON "partes_prestamo"("proyectoId");

-- CreateIndex
CREATE INDEX "partes_prestamo_empresaId_idx" ON "partes_prestamo"("empresaId");

-- CreateIndex
CREATE UNIQUE INDEX "partes_prestamo_empresaId_nombre_key" ON "partes_prestamo"("empresaId", "nombre");

-- CreateIndex
CREATE INDEX "movimientos_prestamo_empresaId_estatus_idx" ON "movimientos_prestamo"("empresaId", "estatus");

-- CreateIndex
CREATE INDEX "movimientos_prestamo_deudorId_semanaId_idx" ON "movimientos_prestamo"("deudorId", "semanaId");

-- CreateIndex
CREATE INDEX "prestamos_pagos_reporte_movimientoSemanalId_idx" ON "prestamos_pagos_reporte"("movimientoSemanalId");

-- CreateIndex
CREATE UNIQUE INDEX "prestamos_pagos_reporte_movimientoPrestamoId_movimientoSema_key" ON "prestamos_pagos_reporte"("movimientoPrestamoId", "movimientoSemanalId");

-- AddForeignKey
ALTER TABLE "partes_prestamo" ADD CONSTRAINT "partes_prestamo_proyectoId_fkey" FOREIGN KEY ("proyectoId") REFERENCES "proyectos"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_prestamo" ADD CONSTRAINT "movimientos_prestamo_acreedorId_fkey" FOREIGN KEY ("acreedorId") REFERENCES "partes_prestamo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_prestamo" ADD CONSTRAINT "movimientos_prestamo_deudorId_fkey" FOREIGN KEY ("deudorId") REFERENCES "partes_prestamo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_prestamo" ADD CONSTRAINT "movimientos_prestamo_semanaId_fkey" FOREIGN KEY ("semanaId") REFERENCES "semanas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_prestamo" ADD CONSTRAINT "movimientos_prestamo_canceladoPorId_fkey" FOREIGN KEY ("canceladoPorId") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_prestamo" ADD CONSTRAINT "movimientos_prestamo_registradoPorId_fkey" FOREIGN KEY ("registradoPorId") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prestamos_pagos_reporte" ADD CONSTRAINT "prestamos_pagos_reporte_movimientoPrestamoId_fkey" FOREIGN KEY ("movimientoPrestamoId") REFERENCES "movimientos_prestamo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prestamos_pagos_reporte" ADD CONSTRAINT "prestamos_pagos_reporte_movimientoSemanalId_fkey" FOREIGN KEY ("movimientoSemanalId") REFERENCES "movimientos_semanales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Reglas de integridad.
ALTER TABLE "movimientos_prestamo" ADD CONSTRAINT "movimientos_prestamo_monto_positivo" CHECK ("monto" > 0);
ALTER TABLE "movimientos_prestamo" ADD CONSTRAINT "movimientos_prestamo_partes_distintas" CHECK ("acreedorId" <> "deudorId");
ALTER TABLE "movimientos_prestamo" ADD CONSTRAINT "movimientos_prestamo_forma_solo_liquidacion" CHECK (("tipo" = 'LIQUIDACION') = ("formaLiquidacion" IS NOT NULL));
ALTER TABLE "prestamos_pagos_reporte" ADD CONSTRAINT "prestamos_pagos_reporte_monto_positivo" CHECK ("monto" > 0);
ALTER TABLE "partes_prestamo" ADD CONSTRAINT "partes_prestamo_obra_o_nombre" CHECK (("tipo" = 'OBRA') = ("proyectoId" IS NOT NULL) AND ("tipo" = 'OBRA' OR "nombre" IS NOT NULL));

-- Módulo: el catálogo ya tenía «Control de Préstamos» sin pantalla. Se
-- renombra y se habilita para Grupo Conkuali (id = 'conkuali'); para otra
-- Empresa se habilita desde Portal Master. Dentro, solo Director y
-- Administrador.
UPDATE "modulos" SET "nombre" = 'Préstamos entre obras' WHERE "clave" = 'control_prestamos';

INSERT INTO "modulos" ("id", "clave", "nombre")
VALUES ('modulo_control_prestamos', 'control_prestamos', 'Préstamos entre obras')
ON CONFLICT ("clave") DO NOTHING;

INSERT INTO "empresa_modulos" ("empresaId", "moduloId", "habilitado")
SELECT 'conkuali', m."id", true
FROM "modulos" m
WHERE m."clave" = 'control_prestamos'
  AND EXISTS (SELECT 1 FROM "empresas" WHERE "id" = 'conkuali')
ON CONFLICT ("empresaId", "moduloId") DO UPDATE SET "habilitado" = true;
