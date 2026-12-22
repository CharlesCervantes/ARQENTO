-- Fondo por cliente (diciembre 2026): el fondo de un cliente paga las
-- estimaciones de todas sus obras. Columnas nuevas, sin tocar datos.
ALTER TABLE "clientes_obra" ADD COLUMN "fondoCompartido" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "clientes_obra" ADD COLUMN "obraFondoId" TEXT;

ALTER TABLE "clientes_obra" ADD CONSTRAINT "clientes_obra_obraFondoId_fkey" FOREIGN KEY ("obraFondoId") REFERENCES "proyectos"("id") ON DELETE SET NULL ON UPDATE CASCADE;
