import { requireSession } from "@/lib/server/auth/dal";
import { obtenerConfiguracionCorteGastos } from "@/lib/server/configuracion/corte-gastos";
import { SeccionConfiguracion } from "@/components/configuracion/seccion-configuracion";
import { CorteGastosCard } from "@/components/configuracion/corte-gastos-card";

// Configuración de la Empresa (noviembre 2026). Una sección por área y una
// tarjeta por opción; hoy: Gastos → Corte semanal de gastos. Todo usuario de
// la Empresa la consulta; editar lo decide cada servicio en el servidor.
export default async function ConfiguracionPage() {
  const usuario = await requireSession();
  if (!usuario.empresa) {
    return <p className="text-sm text-[var(--muted)]">Tu cuenta no tiene una empresa asignada.</p>;
  }
  const corte = await obtenerConfiguracionCorteGastos(usuario);

  return (
    <div className="max-w-3xl space-y-8">
      <div>
        <h1 className="text-2xl font-semibold text-[var(--foreground)]">Configuración</h1>
        <p className="mt-1 text-sm text-[var(--muted)]">Ajustes de {usuario.empresa.nombre} que aplican a todos sus usuarios.</p>
      </div>

      <SeccionConfiguracion titulo="Gastos" descripcion="Cómo se asignan los gastos a las semanas del calendario.">
        <CorteGastosCard corte={corte.corte} zona={corte.zona} puedeEditar={corte.puedeEditar} />
      </SeccionConfiguracion>
    </div>
  );
}
