-- Partidas solo privadas (diciembre 2026). Aditiva: una columna nueva con
-- default false; ninguna partida existente cambia. Ver
-- docs/negocio/02-control-de-obra.md, «Conceptos solo privados».
ALTER TABLE "partidas" ADD COLUMN "soloPrivado" BOOLEAN NOT NULL DEFAULT false;
