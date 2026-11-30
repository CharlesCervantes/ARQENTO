-- Administración interna por obra y monto real al liquidar (diciembre 2026).
-- Aditiva: columnas opcionales y tablas nuevas. Los movimientos existentes
-- quedan con montoPagado null (se pagaron por su importe) y conservan
-- exactamente su comportamiento actual.

-- Nuevos orígenes de MovimientoSemanal. No se usan en ninguna otra
-- sentencia de esta migración (PostgreSQL no permite usar un valor de enum
-- en la misma transacción en la que se agrega).
ALTER TYPE "OrigenMovimientoSemanal" ADD VALUE 'ADMINISTRACION_INTERNA';
ALTER TYPE "OrigenMovimientoSemanal" ADD VALUE 'SALDO_TRASLADADO';

CREATE TYPE "ResultadoLiquidacion" AS ENUM ('EXACTO', 'MAYOR', 'MENOR_CERRADO', 'MENOR_TRASLADADO');

ALTER TABLE "movimientos_semanales" ADD COLUMN "administracionInternaVersionId" TEXT,
ADD COLUMN "baseAdministracion" DECIMAL(14,2),
ADD COLUMN "coincidenciaRevisada" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "estimacionesOrigen" JSONB,
ADD COLUMN "importeRecalculado" DECIMAL(14,2),
ADD COLUMN "montoPagado" DECIMAL(14,2),
ADD COLUMN "movimientoOrigenSaldoId" TEXT,
ADD COLUMN "pagoManualCoincidenteId" TEXT,
ADD COLUMN "porcentajeAdministracionInterna" DECIMAL(7,4),
ADD COLUMN "posibleDuplicado" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "resultadoLiquidacion" "ResultadoLiquidacion",
ADD COLUMN "saldoTrasladado" DECIMAL(14,2);

ALTER TABLE "movimientos_semanales" ADD CONSTRAINT "movimientos_semanales_monto_pagado_valido" CHECK (
  ("montoPagado" IS NULL OR "montoPagado" > 0)
  AND ("saldoTrasladado" IS NULL OR "saldoTrasladado" > 0)
);

CREATE TABLE "administracion_interna_versiones" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "proyectoId" TEXT NOT NULL,
    "semanaDesdeId" TEXT NOT NULL,
    "fechaDesde" TIMESTAMP(3) NOT NULL,
    "creadoPorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "administracion_interna_versiones_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "administracion_interna_participantes" (
    "id" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "beneficiarioId" TEXT NOT NULL,
    "porcentaje" DECIMAL(7,4) NOT NULL,

    CONSTRAINT "administracion_interna_participantes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "administracion_interna_participantes_porcentaje_valido" CHECK ("porcentaje" > 0 AND "porcentaje" <= 100)
);

CREATE INDEX "administracion_interna_versiones_proyectoId_fechaDesde_idx" ON "administracion_interna_versiones"("proyectoId", "fechaDesde");
CREATE UNIQUE INDEX "administracion_interna_versiones_proyectoId_semanaDesdeId_key" ON "administracion_interna_versiones"("proyectoId", "semanaDesdeId");
CREATE UNIQUE INDEX "administracion_interna_participantes_versionId_beneficiario_key" ON "administracion_interna_participantes"("versionId", "beneficiarioId");
CREATE INDEX "movimientos_semanales_movimientoOrigenSaldoId_idx" ON "movimientos_semanales"("movimientoOrigenSaldoId");
CREATE INDEX "movimientos_semanales_pagoManualCoincidenteId_idx" ON "movimientos_semanales"("pagoManualCoincidenteId");

ALTER TABLE "movimientos_semanales" ADD CONSTRAINT "movimientos_semanales_movimientoOrigenSaldoId_fkey" FOREIGN KEY ("movimientoOrigenSaldoId") REFERENCES "movimientos_semanales"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "movimientos_semanales" ADD CONSTRAINT "movimientos_semanales_pagoManualCoincidenteId_fkey" FOREIGN KEY ("pagoManualCoincidenteId") REFERENCES "movimientos_semanales"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "movimientos_semanales" ADD CONSTRAINT "movimientos_semanales_administracionInternaVersionId_fkey" FOREIGN KEY ("administracionInternaVersionId") REFERENCES "administracion_interna_versiones"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "administracion_interna_versiones" ADD CONSTRAINT "administracion_interna_versiones_proyectoId_fkey" FOREIGN KEY ("proyectoId") REFERENCES "proyectos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "administracion_interna_versiones" ADD CONSTRAINT "administracion_interna_versiones_semanaDesdeId_fkey" FOREIGN KEY ("semanaDesdeId") REFERENCES "semanas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "administracion_interna_versiones" ADD CONSTRAINT "administracion_interna_versiones_creadoPorId_fkey" FOREIGN KEY ("creadoPorId") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "administracion_interna_participantes" ADD CONSTRAINT "administracion_interna_participantes_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "administracion_interna_versiones"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "administracion_interna_participantes" ADD CONSTRAINT "administracion_interna_participantes_beneficiarioId_fkey" FOREIGN KEY ("beneficiarioId") REFERENCES "beneficiarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Un saldo trasladado (movimientoOrigenSaldoId lleno) no es una obligación
-- nueva: puede convivir con el movimiento propio de la semana siguiente y
-- con otro saldo trasladado de otra obligación. Todo lo demás conserva la
-- unicidad de siempre (a lo más uno por beneficiario + semana + origen,
-- salvo reposiciones).
DROP INDEX "movimientos_semanales_no_reposicion_unica";
CREATE UNIQUE INDEX "movimientos_semanales_no_reposicion_unica"
  ON "movimientos_semanales" ("beneficiarioProyectoId", "semanaId", "origen")
  WHERE "origen" != 'REPOSICION_GASTOS' AND "movimientoOrigenSaldoId" IS NULL;
