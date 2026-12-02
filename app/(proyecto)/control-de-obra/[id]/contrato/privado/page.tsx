import { redirect } from "next/navigation";

// Contrato General Priv. vive ahora en Avance de obra (diciembre 2026):
// la ruta vieja se conserva solo para no romper enlaces guardados.
export default async function ContratoPrivadoPage({
  params,
}: PageProps<"/control-de-obra/[id]/contrato/privado">) {
  const { id } = await params;
  redirect(`/control-de-obra/${id}/ejecucion/avance`);
}
