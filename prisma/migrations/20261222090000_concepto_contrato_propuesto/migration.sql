-- Contratista propuesto por el Supervisor en un concepto por aprobar
-- (diciembre 2026). Al aprobarse se vuelve la asignación real.
ALTER TABLE "conceptos" ADD COLUMN "contratoPropuestoId" TEXT;

ALTER TABLE "conceptos" ADD CONSTRAINT "conceptos_contratoPropuestoId_fkey" FOREIGN KEY ("contratoPropuestoId") REFERENCES "contratos_contratista"("id") ON DELETE SET NULL ON UPDATE CASCADE;
