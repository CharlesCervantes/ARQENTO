-- Préstamos entre obras: una liquidación puede abonar a un préstamo en particular.
ALTER TABLE "movimientos_prestamo" ADD COLUMN "prestamoLiquidadoId" TEXT;

CREATE INDEX "movimientos_prestamo_prestamoLiquidadoId_idx" ON "movimientos_prestamo"("prestamoLiquidadoId");

ALTER TABLE "movimientos_prestamo" ADD CONSTRAINT "movimientos_prestamo_prestamoLiquidadoId_fkey" FOREIGN KEY ("prestamoLiquidadoId") REFERENCES "movimientos_prestamo"("id") ON DELETE SET NULL ON UPDATE CASCADE;
