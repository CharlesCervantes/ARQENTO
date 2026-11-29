-- Configuración por empresa: corte semanal de gastos (noviembre 2026).
-- Aditiva: dos columnas opcionales; null en ambas = sin configurar (las
-- empresas existentes siguen operando igual). Día ISO 1–7, minuto 0–1439.
ALTER TABLE "empresas" ADD COLUMN "corteGastosDia" INTEGER;
ALTER TABLE "empresas" ADD COLUMN "corteGastosMinuto" INTEGER;

ALTER TABLE "empresas" ADD CONSTRAINT "empresas_corte_gastos_valido" CHECK (
  ("corteGastosDia" IS NULL AND "corteGastosMinuto" IS NULL)
  OR ("corteGastosDia" BETWEEN 1 AND 7 AND "corteGastosMinuto" BETWEEN 0 AND 1439)
);
