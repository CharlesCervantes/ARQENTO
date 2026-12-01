-- Personal de obra: expediente completo (diciembre 2026). Aditiva: solo
-- columnas nuevas y opcionales en "trabajadores". Fecha de ingreso a la
-- empresa, Constancia de Situación Fiscal y comprobante de domicilio.
-- Ver docs/negocio/08-personal-de-obra.md.

ALTER TABLE "trabajadores"
  ADD COLUMN "fechaIngreso" DATE,
  ADD COLUMN "csfRef" TEXT,
  ADD COLUMN "csfNombre" TEXT,
  ADD COLUMN "comprobanteDomicilioRef" TEXT,
  ADD COLUMN "comprobanteDomicilioNombre" TEXT;
