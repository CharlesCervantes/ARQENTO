-- Conceptos solo privados (diciembre 2026). Aditiva: una columna nueva con
-- default false, así que todos los conceptos existentes siguen igual. No
-- marca ningún concepto: cuáles son solo privados lo decide el usuario.
-- Ver docs/negocio/02-control-de-obra.md, «Conceptos solo privados».
ALTER TABLE "conceptos" ADD COLUMN "soloPrivado" BOOLEAN NOT NULL DEFAULT false;
