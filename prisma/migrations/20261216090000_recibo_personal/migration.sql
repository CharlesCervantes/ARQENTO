-- CreateTable
CREATE TABLE "recibos_personal" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "beneficiarioId" TEXT NOT NULL,
    "semanaId" TEXT NOT NULL,
    "numeroFolio" INTEGER NOT NULL,
    "folio" TEXT NOT NULL,
    "estatus" "EstatusReciboPago" NOT NULL DEFAULT 'VIGENTE',
    "configuracionSnapshot" JSONB NOT NULL,
    "lineas" JSONB NOT NULL,
    "total" DECIMAL(14,2) NOT NULL,
    "generadoPorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recibos_personal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "recibos_personal_beneficiarioId_semanaId_idx" ON "recibos_personal"("beneficiarioId", "semanaId");

-- CreateIndex
CREATE UNIQUE INDEX "recibos_personal_empresaId_folio_key" ON "recibos_personal"("empresaId", "folio");

-- AddForeignKey
ALTER TABLE "recibos_personal" ADD CONSTRAINT "recibos_personal_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recibos_personal" ADD CONSTRAINT "recibos_personal_beneficiarioId_fkey" FOREIGN KEY ("beneficiarioId") REFERENCES "beneficiarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recibos_personal" ADD CONSTRAINT "recibos_personal_semanaId_fkey" FOREIGN KEY ("semanaId") REFERENCES "semanas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recibos_personal" ADD CONSTRAINT "recibos_personal_generadoPorId_fkey" FOREIGN KEY ("generadoPorId") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

