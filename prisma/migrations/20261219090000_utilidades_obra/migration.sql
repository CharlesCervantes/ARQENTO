-- Utilidades por obra (diciembre 2026): retiros de utilidad y saldo inicial
-- de obras migradas. Ver docs/negocio/09-utilidades.md.

-- CreateTable
CREATE TABLE "retiros_utilidad" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "proyectoId" TEXT NOT NULL,
    "fecha" DATE NOT NULL,
    "monto" DECIMAL(14,2) NOT NULL,
    "metodoPago" "MetodoPagoGasto" NOT NULL,
    "notas" TEXT,
    "estatus" "EstatusRegistroContable" NOT NULL DEFAULT 'VIGENTE',
    "motivoCancelacion" TEXT,
    "canceladoPorId" TEXT,
    "canceladoEn" TIMESTAMP(3),
    "registradoPorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "retiros_utilidad_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "saldos_iniciales_utilidad" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "proyectoId" TEXT NOT NULL,
    "cobradoSinIva" DECIMAL(14,2) NOT NULL,
    "pagado" DECIMAL(14,2) NOT NULL,
    "fechaCorte" DATE NOT NULL,
    "notas" TEXT,
    "actualizadoPorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "saldos_iniciales_utilidad_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "retiros_utilidad_empresaId_proyectoId_idx" ON "retiros_utilidad"("empresaId", "proyectoId");

-- CreateIndex
CREATE UNIQUE INDEX "saldos_iniciales_utilidad_proyectoId_key" ON "saldos_iniciales_utilidad"("proyectoId");

-- AddForeignKey
ALTER TABLE "retiros_utilidad" ADD CONSTRAINT "retiros_utilidad_proyectoId_fkey" FOREIGN KEY ("proyectoId") REFERENCES "proyectos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "retiros_utilidad" ADD CONSTRAINT "retiros_utilidad_canceladoPorId_fkey" FOREIGN KEY ("canceladoPorId") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "retiros_utilidad" ADD CONSTRAINT "retiros_utilidad_registradoPorId_fkey" FOREIGN KEY ("registradoPorId") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saldos_iniciales_utilidad" ADD CONSTRAINT "saldos_iniciales_utilidad_proyectoId_fkey" FOREIGN KEY ("proyectoId") REFERENCES "proyectos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saldos_iniciales_utilidad" ADD CONSTRAINT "saldos_iniciales_utilidad_actualizadoPorId_fkey" FOREIGN KEY ("actualizadoPorId") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Montos válidos.
ALTER TABLE "retiros_utilidad" ADD CONSTRAINT "retiros_utilidad_monto_positivo" CHECK ("monto" > 0);
ALTER TABLE "saldos_iniciales_utilidad" ADD CONSTRAINT "saldos_iniciales_utilidad_montos_no_negativos" CHECK ("cobradoSinIva" >= 0 AND "pagado" >= 0);

-- Módulo «Utilidades»: se agrega al catálogo y se habilita solo para Grupo
-- Conkuali (id = 'conkuali'), mismo patrón que Personal de obra. Para otra
-- Empresa se habilita desde Portal Master. Dentro, solo Director y
-- Administrador.
INSERT INTO "modulos" ("id", "clave", "nombre")
VALUES ('modulo_utilidades', 'utilidades', 'Utilidades')
ON CONFLICT ("clave") DO NOTHING;

INSERT INTO "empresa_modulos" ("empresaId", "moduloId", "habilitado")
SELECT 'conkuali', m."id", true
FROM "modulos" m
WHERE m."clave" = 'utilidades'
  AND EXISTS (SELECT 1 FROM "empresas" WHERE "id" = 'conkuali')
ON CONFLICT ("empresaId", "moduloId") DO UPDATE SET "habilitado" = true;
