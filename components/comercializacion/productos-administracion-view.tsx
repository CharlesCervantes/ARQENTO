"use client";

import { useActionState, useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, Thead, Th, Tr, Td } from "@/components/ui/table";
import { ETIQUETA_TRATAMIENTO, formatearImporte, normalizarImporte, type TratamientoImpuesto } from "@/lib/comercializacion/importes";
import type { EntradaHistorialProducto, ProductoAdministracion } from "@/lib/server/comercializacion/productos";
import {
  cambiarEstatusProductoAction,
  crearProductoAction,
  editarProductoAction,
  guardarNombresListasAction,
  historialProductoAction,
  type ProductoFormState,
} from "@/app/(app)/comercializacion/actions";
import { MAX_NOMBRE_LISTA, precioConPorcentaje, precioEnLista, type ListaPrecio } from "@/lib/comercializacion/listas-precio";
import { coincideBusqueda } from "./productos-comun";
import { PrecioLista } from "./precios-lista";

const claseEnlace = "text-sm font-medium text-[var(--brand)] hover:underline";
const claseSecundaria = "text-sm text-[var(--muted)] hover:text-[var(--foreground)]";

// Vista de administración (Administrador/Director): catálogo completo con
// costo de referencia privado, alta, edición, desactivación/reactivación e
// historial. Los productos nunca se borran.
export function ProductosAdministracionView({ productos, listas }: { productos: ProductoAdministracion[]; listas: ListaPrecio[] }) {
  const [busqueda, setBusqueda] = useState("");
  const [mostrarInactivos, setMostrarInactivos] = useState(false);
  const [creando, setCreando] = useState(false);
  const [renombrando, setRenombrando] = useState(false);
  const [editando, setEditando] = useState<string | null>(null);
  const [desactivando, setDesactivando] = useState<string | null>(null);
  const [historialDe, setHistorialDe] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendiente, startTransition] = useTransition();

  const inactivos = productos.filter((p) => !p.activo).length;
  // Productos activos con alguna lista sin precio (aviso para completar el catálogo).
  const conPendientes = productos.filter((p) => p.activo && (p.precioLista2 === null || p.precioLista3 === null)).length;
  const visibles = useMemo(
    () => productos.filter((p) => (mostrarInactivos || p.activo) && coincideBusqueda(p, busqueda)),
    [productos, busqueda, mostrarInactivos]
  );

  function reactivar(id: string) {
    setError(null);
    startTransition(async () => {
      const r = await cambiarEstatusProductoAction(id, true);
      if (r.error) setError(r.error);
    });
  }

  const productoEditando = productos.find((p) => p.id === editando) ?? null;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-[var(--foreground)]">Productos</h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Catálogo de venta de tu empresa con tres listas de precio ({listas.map((l) => l.nombre).join(", ")}). Precios sin IVA; el IVA y la lista se eligen en cada cotización. El
            costo de referencia es privado: el vendedor no lo ve.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2 whitespace-nowrap">
          {!renombrando && (
            <Button type="button" variant="outline" onClick={() => setRenombrando(true)}>
              Nombres de las listas
            </Button>
          )}
          {!creando && (
            <Button type="button" onClick={() => { setCreando(true); setEditando(null); }}>
              + Nuevo producto
            </Button>
          )}
        </div>
      </div>

      {renombrando && (
        <Card className="enter p-5">
          <h2 className="mb-1 text-base font-semibold text-[var(--foreground)]">Nombres de las listas de precio</h2>
          <p className="mb-3 text-sm text-[var(--muted)]">
            Ponles el nombre que uses al vender: «Precio A», «Casa», «Edificio», «Mayoreo»… Las cotizaciones ya guardadas conservan el nombre con el que se hicieron.
          </p>
          <FormularioNombresListas listas={listas} onListo={() => setRenombrando(false)} />
        </Card>
      )}

      {creando && (
        <Card className="enter p-5">
          <h2 className="mb-3 text-base font-semibold text-[var(--foreground)]">Nuevo producto</h2>
          <FormularioProducto listas={listas} onListo={() => setCreando(false)} />
        </Card>
      )}

      {productoEditando && (
        <Card className="enter p-5">
          <h2 className="mb-3 text-base font-semibold text-[var(--foreground)]">Editar {productoEditando.codigo}</h2>
          <FormularioProducto key={productoEditando.id} listas={listas} producto={productoEditando} onListo={() => setEditando(null)} />
        </Card>
      )}

      {conPendientes > 0 && (
        <p className="rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900">
          {conPendientes} {conPendientes === 1 ? "producto activo tiene" : "productos activos tienen"} alguna lista con precio pendiente. Esos productos no se pueden cotizar en esa
          lista hasta capturar su precio.
        </p>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <Input
          type="search"
          placeholder="Buscar por código o descripción"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          className="sm:max-w-sm"
          aria-label="Buscar productos"
        />
        {inactivos > 0 && (
          <label className="flex items-center gap-2 text-sm text-[var(--muted)]">
            <input type="checkbox" checked={mostrarInactivos} onChange={(e) => setMostrarInactivos(e.target.checked)} />
            Mostrar inactivos ({inactivos})
          </label>
        )}
      </div>

      {error && <p className="text-sm text-red-700">{error}</p>}

      {productos.length === 0 ? (
        <Card className="p-6 text-sm text-[var(--muted)]">
          Todavía no hay productos. Agrega el primero con «Nuevo producto». La carga masiva desde archivo llegará
          cuando se defina el formato del catálogo inicial.
        </Card>
      ) : visibles.length === 0 ? (
        <Card className="p-6 text-sm text-[var(--muted)]">Ningún producto coincide con la búsqueda.</Card>
      ) : (
        <Table>
          <Thead>
            <tr>
              <Th>Código</Th>
              <Th>Descripción</Th>
              <Th>Unidad</Th>
              {listas.map((l) => (
                <Th key={l.posicion} className="text-right">
                  {l.nombre}
                </Th>
              ))}
              <Th className="text-right">Costo ref.</Th>
              <Th>Estado</Th>
              <Th className="text-right">Acciones</Th>
            </tr>
          </Thead>
          <tbody>
            {visibles.map((p) => (
              <FilaProducto
                key={p.id}
                producto={p}
                listas={listas}
                pendiente={pendiente}
                onEditar={() => { setEditando(p.id); setCreando(false); }}
                onDesactivar={() => setDesactivando(desactivando === p.id ? null : p.id)}
                onReactivar={() => reactivar(p.id)}
                onHistorial={() => setHistorialDe(historialDe === p.id ? null : p.id)}
                desactivando={desactivando === p.id}
                onCerrarDesactivar={() => setDesactivando(null)}
                historialAbierto={historialDe === p.id}
              />
            ))}
          </tbody>
        </Table>
      )}
    </div>
  );
}

function FilaProducto({
  producto: p,
  listas,
  pendiente,
  onEditar,
  onDesactivar,
  onReactivar,
  onHistorial,
  desactivando,
  onCerrarDesactivar,
  historialAbierto,
}: {
  producto: ProductoAdministracion;
  listas: ListaPrecio[];
  pendiente: boolean;
  onEditar: () => void;
  onDesactivar: () => void;
  onReactivar: () => void;
  onHistorial: () => void;
  desactivando: boolean;
  onCerrarDesactivar: () => void;
  historialAbierto: boolean;
}) {
  return (
    <>
      <Tr className={p.activo ? undefined : "opacity-60"}>
        <Td className="font-medium whitespace-nowrap">{p.codigo}</Td>
        <Td>{p.descripcion}</Td>
        <Td className="whitespace-nowrap">{p.unidad}</Td>
        {listas.map((l) => (
          <Td key={l.posicion} className="text-right whitespace-nowrap">
            <PrecioLista precio={precioEnLista(p, l.posicion)} />
          </Td>
        ))}
        <Td className="text-right tabular-nums whitespace-nowrap">{formatearImporte(p.costoReferencia)}</Td>
        <Td className="whitespace-nowrap">
          {p.activo ? (
            "Activo"
          ) : (
            <span className="rounded-full bg-black/[0.06] px-2 py-0.5 text-[11px] font-medium text-[var(--muted)]">Inactivo</span>
          )}
        </Td>
        <Td className="text-right whitespace-nowrap">
          <div className="flex justify-end gap-3">
            <button type="button" onClick={onEditar} className={claseEnlace}>
              Editar
            </button>
            {p.activo ? (
              <button type="button" onClick={onDesactivar} className={claseSecundaria}>
                Desactivar
              </button>
            ) : (
              <button type="button" onClick={onReactivar} disabled={pendiente} className={claseSecundaria}>
                Reactivar
              </button>
            )}
            <button type="button" onClick={onHistorial} className={claseSecundaria} aria-expanded={historialAbierto}>
              Historial
            </button>
          </div>
        </Td>
      </Tr>
      {desactivando && (
        <tr>
          <td colSpan={10} className="border-b border-[var(--border)] bg-black/[0.015] px-3.5 py-3">
            <FormularioDesactivar productoId={p.id} codigo={p.codigo} onListo={onCerrarDesactivar} />
          </td>
        </tr>
      )}
      {historialAbierto && (
        <tr>
          <td colSpan={10} className="border-b border-[var(--border)] bg-black/[0.015] px-3.5 py-3">
            <HistorialProducto productoId={p.id} listas={listas} />
          </td>
        </tr>
      )}
    </>
  );
}

function FormularioDesactivar({ productoId, codigo, onListo }: { productoId: string; codigo: string; onListo: () => void }) {
  const [motivo, setMotivo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pendiente, startTransition] = useTransition();

  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
      <span className="text-sm text-[var(--foreground)]">
        Desactivar <strong>{codigo}</strong>: deja de ofrecerse para nuevas ventas y conserva su historial.
      </span>
      <Input
        value={motivo}
        onChange={(e) => setMotivo(e.target.value)}
        placeholder="Motivo (opcional)"
        maxLength={300}
        className="sm:max-w-xs"
      />
      <Button
        type="button"
        variant="outline"
        disabled={pendiente}
        onClick={() =>
          startTransition(async () => {
            const r = await cambiarEstatusProductoAction(productoId, false, motivo.trim());
            if (r.error) setError(r.error);
            else onListo();
          })
        }
      >
        {pendiente ? "Desactivando…" : "Confirmar"}
      </Button>
      <button type="button" onClick={onListo} className={claseSecundaria}>
        Cancelar
      </button>
      {error && <p className="text-sm text-red-700">{error}</p>}
    </div>
  );
}

const ETIQUETA_CAMPO: Record<string, string> = {
  codigo: "Código",
  descripcion: "Descripción",
  unidad: "Unidad",
  precioVenta: "Precio de venta sin IVA",
  costoReferencia: "Costo de referencia",
  // Solo para entradas anteriores a nov-2026 (el producto ya no captura impuesto).
  tratamientoImpuesto: "Impuesto",
  tasaIva: "Tasa IVA",
  activo: "Estado",
};

const ETIQUETA_ACCION: Record<EntradaHistorialProducto["accion"], string> = {
  CREAR: "Alta",
  EDITAR: "Edición",
  ACTIVAR: "Reactivación",
  DESACTIVAR: "Desactivación",
};

const CAMPO_DE_LISTA: Record<string, 1 | 2 | 3> = { precioVenta: 1, precioLista2: 2, precioLista3: 3 };

/** Etiqueta del campo; los precios de lista llevan el nombre vigente de la lista. */
function etiquetaCampo(campo: string, listas: ListaPrecio[]): string {
  const posicion = CAMPO_DE_LISTA[campo];
  if (posicion) return `Precio ${listas.find((l) => l.posicion === posicion)?.nombre ?? `lista ${posicion}`} sin IVA`;
  return ETIQUETA_CAMPO[campo] ?? campo;
}

function valorLegible(campo: string, valor: string | null): string {
  if (valor === null) return CAMPO_DE_LISTA[campo] ? "Pendiente" : "—";
  if (CAMPO_DE_LISTA[campo] || campo === "costoReferencia") return formatearImporte(valor);
  if (campo === "tasaIva") return `${Number(valor)} %`;
  if (campo === "tratamientoImpuesto") return ETIQUETA_TRATAMIENTO[valor as TratamientoImpuesto] ?? valor;
  if (campo === "activo") return valor === "true" ? "Activo" : "Inactivo";
  return valor;
}

const formatoFecha = new Intl.DateTimeFormat("es-MX", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Monterrey" });

function HistorialProducto({ productoId, listas }: { productoId: string; listas: ListaPrecio[] }) {
  const [estado, setEstado] = useState<{ cargando: boolean; error?: string; historial?: EntradaHistorialProducto[] }>({
    cargando: true,
  });
  useEffect(() => {
    let vigente = true;
    historialProductoAction(productoId).then((r) => {
      if (vigente) setEstado({ cargando: false, ...r });
    });
    return () => {
      vigente = false;
    };
  }, [productoId]);

  if (estado.cargando) return <p className="text-sm text-[var(--muted)]">Cargando historial…</p>;
  if (estado.error) return <p className="text-sm text-red-700">{estado.error}</p>;
  if (!estado.historial?.length) return <p className="text-sm text-[var(--muted)]">Sin movimientos registrados.</p>;

  return (
    <ul className="space-y-2 text-sm">
      {estado.historial.map((h) => (
        <li key={h.id}>
          <span className="font-medium text-[var(--foreground)]">{ETIQUETA_ACCION[h.accion]}</span>
          <span className="text-[var(--muted)]">
            {" "}
            · {formatoFecha.format(new Date(h.fecha))} · {h.usuarioNombre ?? "Sistema"}
          </span>
          {h.accion === "EDITAR" && (
            <ul className="mt-0.5 ml-4 list-disc text-[var(--muted)]">
              {h.cambios.map((c) => (
                <li key={c.campo}>
                  {etiquetaCampo(c.campo, listas)}: {valorLegible(c.campo, c.anterior)} → {valorLegible(c.campo, c.nuevo)}
                </li>
              ))}
            </ul>
          )}
          {h.accion === "CREAR" && (
            <p className="ml-4 text-[var(--muted)]">
              {listas
                .filter((l) => l.posicion === 1 || h.cambios.some((c) => c.campo === `precioLista${l.posicion}`))
                .map((l) => {
                  const campo = l.posicion === 1 ? "precioVenta" : `precioLista${l.posicion}`;
                  return `${l.nombre} ${valorLegible(campo, h.cambios.find((c) => c.campo === campo)?.nuevo ?? null)}`;
                })
                .join(" · ")}
              {" · "}Costo {valorLegible("costoReferencia", h.cambios.find((c) => c.campo === "costoReferencia")?.nuevo ?? null)}
            </p>
          )}
          {h.motivo && <p className="ml-4 text-[var(--muted)]">Motivo: {h.motivo}</p>}
        </li>
      ))}
    </ul>
  );
}

function FormularioNombresListas({ listas, onListo }: { listas: ListaPrecio[]; onListo: () => void }) {
  const router = useRouter();
  const [nombres, setNombres] = useState<Record<1 | 2 | 3, string>>({ 1: listas[0]!.nombre, 2: listas[1]!.nombre, 3: listas[2]!.nombre });
  const [error, setError] = useState<string | null>(null);
  const [pendiente, startTransition] = useTransition();

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        startTransition(async () => {
          const r = await guardarNombresListasAction(nombres);
          if (r.error) setError(r.error);
          else {
            router.refresh();
            onListo();
          }
        });
      }}
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {listas.map((l) => (
          <Campo key={l.posicion} etiqueta={`Lista ${l.posicion}${l.posicion === 1 ? " (principal)" : ""}`}>
            <Input
              required
              maxLength={MAX_NOMBRE_LISTA}
              value={nombres[l.posicion]}
              onChange={(e) => setNombres((n) => ({ ...n, [l.posicion]: e.target.value }))}
            />
          </Campo>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pendiente}>
          {pendiente ? "Guardando…" : "Guardar nombres"}
        </Button>
        <button type="button" onClick={onListo} className={claseSecundaria}>
          Cancelar
        </button>
        {error && <p className="text-sm text-red-700">{error}</p>}
      </div>
    </form>
  );
}

function FormularioProducto({ producto, listas, onListo }: { producto?: ProductoAdministracion; listas: ListaPrecio[]; onListo: () => void }) {
  const action = producto ? editarProductoAction.bind(null, producto.id) : crearProductoAction;
  const [state, formAction, pending] = useActionState<ProductoFormState, FormData>(action, undefined);
  // Cerrar el formulario al guardar, en un efecto: llamar onListo() durante el
  // render actualizaba el estado del padre mientras se dibujaba este
  // componente y React lo marcaba como error (verificación en navegador, B3).
  // (onListo desmonta este formulario, así que el efecto no se repite.)
  useEffect(() => {
    if (state?.guardado) onListo();
  }, [state, onListo]);

  // Todos los campos CONTROLADOS: React 19 limpia los campos no controlados
  // de un <form action> después de cada envío, también cuando el servidor
  // responde con un error de validación — el usuario perdía lo capturado
  // (encontrado en la verificación en navegador de B1/B2).
  const [codigo, setCodigo] = useState(producto?.codigo ?? "");
  const [descripcion, setDescripcion] = useState(producto?.descripcion ?? "");
  const [unidad, setUnidad] = useState(producto?.unidad ?? "");
  const [costo, setCosto] = useState(producto?.costoReferencia ?? "");
  const [precio, setPrecio] = useState(producto?.precioVenta ?? "");
  const [precio2, setPrecio2] = useState(producto?.precioLista2 ?? "");
  const [precio3, setPrecio3] = useState(producto?.precioLista3 ?? "");
  // «Calcular con %»: ayuda de captura; el resultado queda como precio fijo
  // (editable) y el porcentaje no se guarda.
  const [pct2, setPct2] = useState("");
  const [pct3, setPct3] = useState("");
  const [avisoPct, setAvisoPct] = useState<string | null>(null);
  // Solo para el aviso de captura — el servidor vuelve a validar.
  const precioValido = normalizarImporte(precio, { permitirCero: false }) !== null;
  const nombre = (p: 1 | 2 | 3) => listas.find((l) => l.posicion === p)?.nombre ?? `Lista ${p}`;

  function calcular() {
    setAvisoPct(null);
    if (!precioValido) return setAvisoPct(`Primero captura el precio ${nombre(1)}.`);
    if (!pct2.trim() && !pct3.trim()) return setAvisoPct("Escribe al menos un porcentaje (por ejemplo 10 o -5).");
    const r2 = pct2.trim() ? precioConPorcentaje(precio, pct2) : undefined;
    const r3 = pct3.trim() ? precioConPorcentaje(precio, pct3) : undefined;
    if (r2 === null || r3 === null) return setAvisoPct("Porcentaje inválido: usa un número entre -99.99 y 999.99, por ejemplo 10 o -5.");
    if (r2) setPrecio2(r2);
    if (r3) setPrecio3(r3);
  }

  return (
    <form action={formAction} className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Campo etiqueta="Código">
          <Input name="codigo" required maxLength={40} value={codigo} onChange={(e) => setCodigo(e.target.value)} autoComplete="off" />
        </Campo>
        <div className="sm:col-span-2">
          <Campo etiqueta="Descripción">
            <Input name="descripcion" required maxLength={300} value={descripcion} onChange={(e) => setDescripcion(e.target.value)} />
          </Campo>
        </div>
        <Campo etiqueta="Unidad">
          <Input name="unidad" required maxLength={20} placeholder="pza, m², ton…" value={unidad} onChange={(e) => setUnidad(e.target.value)} />
        </Campo>
        <Campo etiqueta="Costo de referencia (privado, opcional)">
          <Input
            name="costoReferencia"
            inputMode="decimal"
            placeholder="0.00"
            value={costo}
            onChange={(e) => setCosto(e.target.value)}
          />
        </Campo>
      </div>

      <fieldset className="space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--c-suave)] p-4">
        <legend className="px-1 text-sm font-semibold text-[var(--foreground)]">Precios de venta sin IVA</legend>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Campo etiqueta={`${nombre(1)} (obligatorio)`}>
            <Input name="precioVenta" required inputMode="decimal" placeholder="0.00" value={precio} onChange={(e) => setPrecio(e.target.value)} />
          </Campo>
          <Campo etiqueta={nombre(2)}>
            <Input name="precioLista2" inputMode="decimal" placeholder="Pendiente" value={precio2} onChange={(e) => setPrecio2(e.target.value)} />
          </Campo>
          <Campo etiqueta={nombre(3)}>
            <Input name="precioLista3" inputMode="decimal" placeholder="Pendiente" value={precio3} onChange={(e) => setPrecio3(e.target.value)} />
          </Campo>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <p className="w-full text-xs text-[var(--muted)]">
            ¿Prefieres calcularlos? Escribe un porcentaje sobre {nombre(1)}: positivo para arriba (10), negativo para abajo (-5). Después puedes ajustar el resultado.
          </p>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-[var(--muted)]">% para {nombre(2)}</span>
            <Input inputMode="decimal" placeholder="10" value={pct2} onChange={(e) => setPct2(e.target.value)} className="w-28" aria-label={`Porcentaje para ${nombre(2)}`} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-[var(--muted)]">% para {nombre(3)}</span>
            <Input inputMode="decimal" placeholder="-5" value={pct3} onChange={(e) => setPct3(e.target.value)} className="w-28" aria-label={`Porcentaje para ${nombre(3)}`} />
          </label>
          <Button type="button" variant="outline" onClick={calcular}>
            Calcular con %
          </Button>
          {avisoPct && <p className="w-full text-xs text-red-700">{avisoPct}</p>}
        </div>
      </fieldset>
      <p className="text-xs text-[var(--muted)]">
        {precioValido
          ? `Precios en MXN, sin IVA. ${nombre(2)} y ${nombre(3)} pueden quedar vacíos (pendientes): el producto no se podrá cotizar en esa lista hasta capturarlos.`
          : `Captura el precio ${nombre(1)} mayor que 0 con máximo 2 decimales.`}
        {producto && " Cambiar precios aquí no modifica cotizaciones ya guardadas."}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Guardando…" : producto ? "Guardar cambios" : "Guardar producto"}
        </Button>
        <button type="button" onClick={onListo} className={claseSecundaria}>
          Cancelar
        </button>
        {state?.error && <p className="text-sm text-red-700">{state.error}</p>}
      </div>
    </form>
  );
}

function Campo({ etiqueta, children }: { etiqueta: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-[var(--foreground)]">{etiqueta}</span>
      {children}
    </label>
  );
}
