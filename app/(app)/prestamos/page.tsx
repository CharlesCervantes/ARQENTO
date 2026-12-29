import { redirect } from "next/navigation";

// Préstamos entre obras vive ahora al final del Reporte General (rediseño tipo
// Excel, diciembre 2026). Se conserva la ruta para enlaces y marcadores viejos.
export default function PrestamosPage() {
  redirect("/reporte-general#prestamos");
}
