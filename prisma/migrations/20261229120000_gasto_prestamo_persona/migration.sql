-- Gasto pagado por una persona u otra parte de Préstamos que no es obra (Javi,
-- Sergio…), diciembre 2026: al aprobarse se registra el préstamo de esa parte
-- a la obra del gasto. Columna nueva, nullable; no cambia datos existentes.
ALTER TABLE "gastos_obra" ADD COLUMN     "partePrestamistaId" TEXT;

ALTER TABLE "gastos_obra" ADD CONSTRAINT "gastos_obra_partePrestamistaId_fkey" FOREIGN KEY ("partePrestamistaId") REFERENCES "partes_prestamo"("id") ON DELETE SET NULL ON UPDATE CASCADE;
