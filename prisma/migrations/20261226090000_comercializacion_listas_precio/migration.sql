-- Comercialización — listas de precio (dic-2026). docs/negocio/comercializacion.md §6.
-- Aditiva: no cambia datos existentes. Productos actuales: su precio queda como
-- lista 1; listas 2 y 3 pendientes (null). Cotizaciones actuales: lista 1.

-- Listas 2 y 3 del producto (opcionales, > 0 cuando existen).
ALTER TABLE "productos_comerciales" ADD COLUMN "precioLista2" DECIMAL(14,2);
ALTER TABLE "productos_comerciales" ADD COLUMN "precioLista3" DECIMAL(14,2);
ALTER TABLE "productos_comerciales" ADD CONSTRAINT "productos_comerciales_precio_lista2_positivo" CHECK ("precioLista2" IS NULL OR "precioLista2" > 0);
ALTER TABLE "productos_comerciales" ADD CONSTRAINT "productos_comerciales_precio_lista3_positivo" CHECK ("precioLista3" IS NULL OR "precioLista3" > 0);

-- Lista elegida en la cotización y copia de su nombre.
ALTER TABLE "cotizaciones_venta" ADD COLUMN "listaPrecio" SMALLINT NOT NULL DEFAULT 1;
ALTER TABLE "cotizaciones_venta" ADD COLUMN "listaPrecioNombre" TEXT;
ALTER TABLE "cotizaciones_venta" ADD CONSTRAINT "cotizaciones_venta_lista_precio_valida" CHECK ("listaPrecio" BETWEEN 1 AND 3);

-- Nombres de las listas por Empresa.
CREATE TABLE "listas_precio_comerciales" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "posicion" SMALLINT NOT NULL,
    "nombre" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "listas_precio_comerciales_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "listas_precio_comerciales_posicion_valida" CHECK ("posicion" BETWEEN 1 AND 3),
    CONSTRAINT "listas_precio_comerciales_nombre_valido" CHECK (length(btrim("nombre")) BETWEEN 1 AND 40)
);

CREATE UNIQUE INDEX "listas_precio_comerciales_empresaId_posicion_key" ON "listas_precio_comerciales"("empresaId", "posicion");

ALTER TABLE "listas_precio_comerciales" ADD CONSTRAINT "listas_precio_comerciales_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
