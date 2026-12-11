-- Recibo del pago de un saldo trasladado (diciembre 2026). Solo agrega una
-- columna opcional; los recibos existentes quedan como recibos de corte (NULL).
ALTER TABLE "recibos_pago" ADD COLUMN "movimientoSaldoId" TEXT;

CREATE INDEX "recibos_pago_movimientoSaldoId_idx" ON "recibos_pago"("movimientoSaldoId");

ALTER TABLE "recibos_pago" ADD CONSTRAINT "recibos_pago_movimientoSaldoId_fkey" FOREIGN KEY ("movimientoSaldoId") REFERENCES "movimientos_semanales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
