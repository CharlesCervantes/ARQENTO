-- Conceptos y partidas que agrega el Supervisor desde Avance de obra
-- (diciembre 2026). Aditiva: columnas nuevas; todo lo existente queda
-- APROBADO por default y nada cambia. Ver docs/negocio/02-control-de-obra.md,
-- «Conceptos nuevos del Supervisor».
CREATE TYPE "EstatusAprobacionContrato" AS ENUM ('APROBADO', 'PENDIENTE', 'RECHAZADO');

ALTER TABLE "conceptos" ADD COLUMN "aprobacion" "EstatusAprobacionContrato" NOT NULL DEFAULT 'APROBADO',
ADD COLUMN "creadoPorId" TEXT,
ADD COLUMN "motivoRechazo" TEXT,
ADD COLUMN "resueltoEn" TIMESTAMP(3),
ADD COLUMN "resueltoPorId" TEXT;

ALTER TABLE "partidas" ADD COLUMN "aprobacion" "EstatusAprobacionContrato" NOT NULL DEFAULT 'APROBADO',
ADD COLUMN "creadoPorId" TEXT,
ADD COLUMN "motivoRechazo" TEXT,
ADD COLUMN "resueltoEn" TIMESTAMP(3),
ADD COLUMN "resueltoPorId" TEXT;

ALTER TABLE "partidas" ADD CONSTRAINT "partidas_creadoPorId_fkey" FOREIGN KEY ("creadoPorId") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "partidas" ADD CONSTRAINT "partidas_resueltoPorId_fkey" FOREIGN KEY ("resueltoPorId") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "conceptos" ADD CONSTRAINT "conceptos_creadoPorId_fkey" FOREIGN KEY ("creadoPorId") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "conceptos" ADD CONSTRAINT "conceptos_resueltoPorId_fkey" FOREIGN KEY ("resueltoPorId") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Lo pendiente se busca seguido (aviso del menú, cierre de semana).
CREATE INDEX "conceptos_pendientes_aprobacion" ON "conceptos" ("partidaId") WHERE "aprobacion" = 'PENDIENTE';
CREATE INDEX "partidas_pendientes_aprobacion" ON "partidas" ("proyectoId") WHERE "aprobacion" = 'PENDIENTE';
