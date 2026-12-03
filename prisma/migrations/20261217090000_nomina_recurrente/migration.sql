-- AlterEnum
ALTER TYPE "OrigenMovimientoSemanal" ADD VALUE 'NOMINA';

-- AlterTable
ALTER TABLE "movimientos_semanales" ADD COLUMN     "gastoRecurrenteId" TEXT;

-- AlterTable
ALTER TABLE "gastos_recurrentes" ADD COLUMN     "personaBeneficiarioId" TEXT;

-- CreateIndex
CREATE INDEX "gastos_recurrentes_personaBeneficiarioId_idx" ON "gastos_recurrentes"("personaBeneficiarioId");

-- AddForeignKey
ALTER TABLE "movimientos_semanales" ADD CONSTRAINT "movimientos_semanales_gastoRecurrenteId_fkey" FOREIGN KEY ("gastoRecurrenteId") REFERENCES "gastos_recurrentes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gastos_recurrentes" ADD CONSTRAINT "gastos_recurrentes_personaBeneficiarioId_fkey" FOREIGN KEY ("personaBeneficiarioId") REFERENCES "beneficiarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;

