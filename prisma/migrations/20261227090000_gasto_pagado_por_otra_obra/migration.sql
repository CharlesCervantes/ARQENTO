-- Gasto pagado por otra obra (diciembre 2026): el gasto guarda la obra que
-- lo pagó y, al aprobarse, se crea el préstamo de esa obra a la del gasto
-- (MovimientoPrestamo.gastoObraId, origen GASTO). Solo agrega columnas.

-- AlterEnum
ALTER TYPE "OrigenMovimientoPrestamo" ADD VALUE 'GASTO';

-- AlterTable
ALTER TABLE "gastos_obra" ADD COLUMN     "obraPrestamistaId" TEXT;

-- AlterTable
ALTER TABLE "movimientos_prestamo" ADD COLUMN     "gastoObraId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "movimientos_prestamo_gastoObraId_key" ON "movimientos_prestamo"("gastoObraId");

-- AddForeignKey
ALTER TABLE "gastos_obra" ADD CONSTRAINT "gastos_obra_obraPrestamistaId_fkey" FOREIGN KEY ("obraPrestamistaId") REFERENCES "proyectos"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movimientos_prestamo" ADD CONSTRAINT "movimientos_prestamo_gastoObraId_fkey" FOREIGN KEY ("gastoObraId") REFERENCES "gastos_obra"("id") ON DELETE SET NULL ON UPDATE CASCADE;

