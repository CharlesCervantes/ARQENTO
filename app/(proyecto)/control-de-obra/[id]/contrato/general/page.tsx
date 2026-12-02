import { redirect } from "next/navigation";

// Contrato Generalgeneral vive ahora en Avance de obra (diciembre 2026):
// la ruta vieja se conserva solo para no romper enlaces guardados.
export default async function ContratoGeneralPage({
  params,
}: PageProps<"/control-de-obra/[id]/contrato/general">) {
  const { id } = await params;
  redirect(`/control-de-obra/${id}/ejecucion/avance`);
}
