-- Clientes de obra (diciembre 2026): catálogo de clientes; cada obra apunta a
-- su cliente (proyectos.clienteObraId) y la parte tipo CLIENTE de Préstamos se
-- liga a su cliente. proyectos.cliente (texto) se conserva como copia del
-- nombre. Solo agrega tabla y columnas; los datos se cargan aparte.

-- CreateTable
CREATE TABLE "clientes_obra" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "razonSocial" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "clientes_obra_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "proyectos" ADD COLUMN     "clienteObraId" TEXT;

-- AlterTable
ALTER TABLE "partes_prestamo" ADD COLUMN     "clienteObraId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "clientes_obra_empresaId_nombre_key" ON "clientes_obra"("empresaId", "nombre");

-- CreateIndex
CREATE INDEX "proyectos_clienteObraId_idx" ON "proyectos"("clienteObraId");

-- CreateIndex
CREATE UNIQUE INDEX "partes_prestamo_clienteObraId_key" ON "partes_prestamo"("clienteObraId");

-- AddForeignKey
ALTER TABLE "clientes_obra" ADD CONSTRAINT "clientes_obra_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "proyectos" ADD CONSTRAINT "proyectos_clienteObraId_fkey" FOREIGN KEY ("clienteObraId") REFERENCES "clientes_obra"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partes_prestamo" ADD CONSTRAINT "partes_prestamo_clienteObraId_fkey" FOREIGN KEY ("clienteObraId") REFERENCES "clientes_obra"("id") ON DELETE SET NULL ON UPDATE CASCADE;
