-- Contrato de contratista solo privado (diciembre 2026).
ALTER TABLE "contratos_contratista" ADD COLUMN "soloPrivado" BOOLEAN NOT NULL DEFAULT false;
