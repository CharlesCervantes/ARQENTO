-- Fondo del cliente recibido antes de ARQENTO (diciembre 2026).
-- Aditiva: columnas opcionales; los movimientos existentes quedan en null y
-- conservan exactamente su comportamiento actual.
--   modalidadHistorica  solo en APORTACION_FONDO (fondo total histórico o saldo al corte).
--   estimacionExternaId solo en APLICACION_ESTIMACION, y nunca junto con una
--                       estimación de ARQENTO: aplicación del fondo total a
--                       una estimación privada emitida antes de ARQENTO.
CREATE TYPE "ModalidadFondoHistorico" AS ENUM ('FONDO_TOTAL_HISTORICO', 'SALDO_AL_CORTE');

ALTER TABLE "movimientos_financieros_cliente" ADD COLUMN "estimacionExternaId" TEXT,
ADD COLUMN "modalidadHistorica" "ModalidadFondoHistorico";

CREATE INDEX "movimientos_financieros_cliente_estimacionExternaId_idx" ON "movimientos_financieros_cliente"("estimacionExternaId");

ALTER TABLE "movimientos_financieros_cliente" ADD CONSTRAINT "movimientos_financieros_cliente_estimacionExternaId_fkey" FOREIGN KEY ("estimacionExternaId") REFERENCES "estimaciones_externas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "movimientos_financieros_cliente" ADD CONSTRAINT "movimientos_financieros_cliente_fondo_historico_valido" CHECK (
  ("modalidadHistorica" IS NULL OR "tipo" = 'APORTACION_FONDO')
  AND (
    "estimacionExternaId" IS NULL
    OR ("tipo" = 'APLICACION_ESTIMACION' AND "estimacionClienteCapaId" IS NULL AND "estimacionClienteId" IS NULL)
  )
);
