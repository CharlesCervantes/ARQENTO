import { requireSession } from "@/lib/server/auth/dal";
import {
  empresaTieneModulo,
  puedeAdministrarProyectos,
  puedeAprobarGastos,
  puedeAsignarObras,
  puedeEliminarProyectos,
  puedeEmitirEstimacionCliente,
  puedeVerContabilidad,
  puedeVerInformacionPrivada,
  puedeVerInicio,
} from "@/lib/server/permisos";
import { listarProyectos } from "@/lib/server/control-de-obra/proyectos";
import { semanasConCierrePendiente } from "@/lib/server/control-de-obra/cierres-pendientes";
import { actividadRecientePorProyecto } from "@/lib/server/control-de-obra/actividad-obras";
import { db } from "@/lib/server/db";
import { contarPendientesPorProyecto } from "@/lib/server/control-de-obra/avance";
import { contarGastosPendientesRevisionPorProyecto } from "@/lib/server/control-de-obra/gastos";
import { semanasPorEmitirPorProyecto, type SemanaPorEmitir } from "@/lib/server/control-de-obra/estimacion-cliente";
import { obtenerResumenEjecutivo, type FilaProyectoDashboard } from "@/lib/server/dashboard";
import {
  aBusqueda,
  aFiltroProyectos,
  aVistaProyectos,
  coincideBusqueda,
  contarPorFiltro,
  cumpleFiltro,
  ordenarProyectos,
} from "@/lib/control-de-obra/listado-proyectos";
import { Card } from "@/components/ui/card";
import { ProyectosView, type ProyectoListado } from "@/components/control-de-obra/proyectos-view";

// Proyectos (diseño de tarjetas, noviembre 2026). Filtros por estatus
// (?estatus=), vista tarjetas/lista (?vista=) y búsqueda (?q=) viajan en la
// URL: la página es de servidor y no guarda estado en el navegador.
export default async function ControlDeObraPage({
  searchParams,
}: {
  searchParams: Promise<{ estatus?: string; vista?: string; q?: string }>;
}) {
  const usuario = await requireSession();

  if (!usuario.empresa) {
    return (
      <Card className="p-6 text-sm text-[var(--muted)]">
        Tu cuenta no tiene una empresa asignada.
      </Card>
    );
  }

  if (!empresaTieneModulo(usuario, "control_de_obra")) {
    return (
      <Card className="p-6 text-sm text-[var(--muted)]">
        Tu plan no incluye el módulo de Control de Obra.
      </Card>
    );
  }

  const parametros = await searchParams;
  const filtro = aFiltroProyectos(parametros.estatus);
  // Sin ?vista= en la URL, la última que eligió el usuario (diciembre 2026).
  const guardada = parametros.vista
    ? null
    : (await db.usuario.findUnique({ where: { id: usuario.id }, select: { vistaProyectos: true } }))?.vistaProyectos ?? null;
  const vista = aVistaProyectos(parametros.vista ?? guardada ?? undefined);
  const busqueda = aBusqueda(parametros.q);

  const puedeAdministrar = puedeAdministrarProyectos(usuario);
  // Mismo corte que Inicio: sin permiso de Contabilidad (Supervisor) no hay
  // montos ni porcentajes financieros, y la salud no se muestra.
  const esSupervisor = !puedeVerContabilidad(usuario);

  const [proyectos, pendientesPorProyecto, resumen] = await Promise.all([
    listarProyectos(usuario),
    // Solo quien puede aprobar necesita ver el aviso — nadie más puede actuar
    // sobre él (mismo criterio que P.U./Monto en Avance de obra).
    puedeAdministrar ? contarPendientesPorProyecto(usuario.empresa.id) : Promise.resolve(new Map<string, number>()),
    // Cifras por obra: exactamente las de Inicio, en vista General (nunca
    // información privada). Sin el módulo Inicio, las tarjetas se muestran
    // sin cifras.
    puedeVerInicio(usuario) ? obtenerResumenEjecutivo(usuario, "general", "semana") : Promise.resolve(null),
  ]);

  // Obras con avance aprobado en una semana que aún no se cierra (lo ve
  // también el Supervisor: solo de las obras que él ve).
  const proyectoIds = proyectos.map((p) => p.id);
  const [cierresPendientes, gastosPorAprobar, porEmitir, actividad] = await Promise.all([
    semanasConCierrePendiente(usuario.empresa.id, proyectoIds),
    // «Gastos por aprobar» y «Por emitir» (diciembre 2026): solo a quien puede
    // actuar sobre ellos (Administrador/Director). La Privada solo entra con
    // Vista privada activa.
    puedeAprobarGastos(usuario) ? contarGastosPendientesRevisionPorProyecto(usuario.empresa.id) : Promise.resolve(new Map<string, number>()),
    puedeEmitirEstimacionCliente(usuario)
      ? semanasPorEmitirPorProyecto(usuario.empresa.id, proyectoIds, puedeVerInformacionPrivada(usuario))
      : Promise.resolve(new Map<string, SemanaPorEmitir[]>()),
    // Orden: lo que más se mueve arriba (diciembre 2026).
    actividadRecientePorProyecto(usuario.empresa.id, proyectoIds),
  ]);
  const filas = new Map<string, FilaProyectoDashboard>((resumen?.proyectos ?? []).map((f) => [f.id, f]));
  const todos: (ProyectoListado & { actividad: number })[] = proyectos.map((p) => {
    const fila = filas.get(p.id) ?? null;
    return {
      id: p.id,
      nombre: p.nombre,
      tipo: p.tipo,
      cliente: p.cliente,
      estatus: p.estatus,
      pendientesAprobar: pendientesPorProyecto.get(p.id) ?? 0,
      cierrePendiente: cierresPendientes.get(p.id) ?? [],
      gastosPorAprobar: gastosPorAprobar.get(p.id) ?? 0,
      porEmitir: porEmitir.get(p.id) ?? [],
      fila,
      actividad: actividad.get(p.id) ?? 0,
    };
  });

  const visibles = ordenarProyectos(
    todos.filter((p) => cumpleFiltro(p.estatus, filtro) && coincideBusqueda(p, busqueda))
  );

  return (
    <ProyectosView
      proyectos={visibles}
      conteos={contarPorFiltro(todos)}
      filtro={filtro}
      vista={vista}
      busqueda={busqueda}
      esSupervisor={esSupervisor}
      puedeAdministrar={puedeAdministrar}
      puedeEliminar={puedeEliminarProyectos(usuario)}
      puedeAsignar={puedeAsignarObras(usuario)}
    />
  );
}
