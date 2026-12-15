import "server-only";
import * as z from "zod";
import { db } from "@/lib/server/db";
import { Prisma } from "@/lib/generated/prisma/client";
import type { UsuarioSesion } from "@/lib/server/session";
import { registrarAuditoriaTx } from "@/lib/server/auditoria";
import { ValidacionError } from "@/lib/server/control-de-obra/proyectos";
import { RegistroNoEncontradoError } from "@/lib/server/control-de-obra/estructura-contractual";
import { esAdministradorComercial } from "@/lib/server/permisos";
import { SinPermisoComercialError, requerirUsoComercial } from "@/lib/server/comercializacion/acceso";
import { FILTRO_SIN_VENDEDOR } from "@/lib/comercializacion/vendedor";
import {
  calcularImportePartida,
  calcularTotalesCotizacion,
  normalizarCantidad,
  normalizarImporte,
  impuestoDePartidaVenta,
  type ImpuestoVenta,
  type ModoImpuestoCotizacion,
  type TotalesCotizacion,
  type TratamientoPartidaVenta,
} from "@/lib/comercializacion/importes";
import { dateAFecha, fechaADate, hoyNegocio, normalizarFecha } from "@/lib/comercializacion/fechas";
import { leerDocumentoEmitido, type DocumentoCotizacion } from "@/lib/comercializacion/documento";
import { esPosicionLista, nombreLista, precioEnLista, type PosicionLista } from "@/lib/comercializacion/listas-precio";
import { listasPrecioDeEmpresa } from "@/lib/server/comercializacion/listas-precio";

// Cotizaciones de venta en BORRADOR — B2 (noviembre 2026).
// docs/negocio/comercializacion.md §5.2, §6, §20. Reglas centrales:
// - Alcance: Administrador/Director ven y editan las de su Empresa; el
//   vendedor SOLO las asignadas a él. Fuera de alcance = "no existe".
// - Vendedor: el vendedor siempre es él mismo (no puede cambiarlo);
//   administración asigna un vendedor ELEGIBLE de su Empresa. Creador y
//   vendedor se guardan por separado.
// - Precios: solo administración fija un precio distinto al de catálogo. El
//   vendedor cambia cantidades, nunca precios, impuestos ni importes; un
//   precio que administración ajustó se conserva al editar cantidades.
// - Partidas: copia histórica del producto al agregarse. El catálogo no las
//   modifica después; cambiar su precio no modifica el catálogo. Solo
//   productos ACTIVOS pueden agregarse; un producto desactivado conserva sus
//   partidas existentes.
// - Importes y totales: SIEMPRE calculados aquí (lib/comercializacion/
//   importes.ts); campos de importe/impuesto enviados por el navegador se
//   rechazan.
// - IVA por cotización (nov-2026): la cotización guarda UNA opción («Con IVA»
//   16 % o «Sin IVA») y el servidor fija con ella el impuesto de todas sus
//   partidas, incluidas las que se agreguen después. Las cotizaciones
//   anteriores (impuestoVenta null) conservan el impuesto copiado por partida
//   hasta que alguien elija una de las dos opciones. Ver importes.ts.
// - Folio COT- por Empresa; idempotencia de creación por claveCreacion;
//   conflicto de edición por versión. Un borrador no crea OC, compra, cobro
//   ni deuda.

export const ENTIDAD_COTIZACION = "CotizacionVenta";
const PREFIJO_FOLIO = "COT-";
const MAX_PARTIDAS = 200;

export class ConflictoEdicionError extends ValidacionError {
  constructor() {
    super("Otra persona guardó cambios en esta cotización mientras la editabas. Recarga para ver la versión actual; tus cambios no se guardaron.");
    this.name = "ConflictoEdicionError";
  }
}

const formatoFolio = (n: number) => `${PREFIJO_FOLIO}${String(n).padStart(6, "0")}`;

/** Filtro de alcance: TODA lectura/escritura de cotizaciones pasa por aquí. */
export function alcance(usuario: UsuarioSesion, empresaId: string): Prisma.CotizacionVentaWhereInput {
  return esAdministradorComercial(usuario) ? { empresaId } : { empresaId, vendedorId: usuario.id };
}

// ---------------------------------------------------------------------------
// Vendedores elegibles
// ---------------------------------------------------------------------------

export type OpcionVendedor = { id: string; nombre: string };

/**
 * Elegibles para ser vendedor de una cotización: Supervisores activos con la
 * función Vendedor y Administradores/Directores activos de la Empresa
 * (administración también puede vender directamente). Para un vendedor, la
 * única opción es él mismo.
 */
export async function listarVendedoresElegibles(usuario: UsuarioSesion): Promise<OpcionVendedor[]> {
  const empresaId = requerirUsoComercial(usuario);
  if (!esAdministradorComercial(usuario)) return [{ id: usuario.id, nombre: usuario.nombre }];
  return db.usuario.findMany({
    where: {
      empresaId,
      activo: true,
      OR: [{ rol: { in: ["ADMINISTRADOR", "DIRECTOR"] } }, { rol: "SUPERVISOR", vendedorComercial: true }],
    },
    select: { id: true, nombre: true },
    orderBy: { nombre: "asc" },
  });
}

export async function vendedorEsElegible(tx: Prisma.TransactionClient, empresaId: string, vendedorId: string): Promise<boolean> {
  const u = await tx.usuario.findFirst({
    where: {
      id: vendedorId,
      empresaId,
      activo: true,
      OR: [{ rol: { in: ["ADMINISTRADOR", "DIRECTOR"] } }, { rol: "SUPERVISOR", vendedorComercial: true }],
    },
    select: { id: true },
  });
  return Boolean(u);
}

// ---------------------------------------------------------------------------
// Validación de captura
// ---------------------------------------------------------------------------

const textoOpcional = (max: number, campo: string) =>
  z
    .string({ error: `${campo} inválido.` })
    .trim()
    .max(max, `${campo} admite máximo ${max} caracteres.`)
    .nullish()
    .transform((v) => (v ? v : null));

const idOpcional = z
  .string()
  .nullish()
  .transform((v) => (v ? v : null));

// strictObject: cualquier campo no previsto (importe, subtotal, tasaIva,
// descuento, tratamientoImpuesto, precioBase…) se RECHAZA, no se ignora.
const esquemaPartida = z.strictObject(
  {
    id: idOpcional,
    productoId: z.string({ error: "Partida sin producto." }).min(1, "Partida sin producto."),
    cantidad: z.unknown(),
    precioUnitario: z.unknown().optional(),
  },
  { error: (i) => (i.code === "unrecognized_keys" ? `Campo no permitido en una partida: ${i.keys.join(", ")}.` : undefined) }
);

const esquemaCotizacion = z.strictObject(
  {
    clienteId: idOpcional,
    obraId: idOpcional,
    descripcion: textoOpcional(300, "La descripción"),
    vendedorId: idOpcional,
    fecha: z.unknown(),
    vigenciaHasta: z.unknown().optional(),
    condiciones: textoOpcional(2000, "Las condiciones"),
    observaciones: textoOpcional(2000, "Las observaciones"),
    partidas: z.array(esquemaPartida).max(MAX_PARTIDAS, `Máximo ${MAX_PARTIDAS} partidas por cotización.`),
    // Opción de IVA de toda la venta. Omitida: al crear = «Con IVA»; al
    // editar se conserva la guardada.
    impuestoVenta: z.enum(["CON_IVA", "SIN_IVA"], { error: "Elige «Con IVA» o «Sin IVA»." }).optional(),
    // Lista de precio (1..3). Omitida: al crear = 1; al editar se conserva.
    // La elige también el vendedor: el precio lo pone el servidor desde el
    // catálogo de esa lista, nunca el navegador.
    listaPrecio: z.union([z.literal(1), z.literal(2), z.literal(3)], { error: "Lista de precio inválida." }).optional(),
  },
  { error: (i) => (i.code === "unrecognized_keys" ? `Campo no permitido: ${i.keys.join(", ")}.` : undefined) }
);

type DatosCotizacion = {
  clienteId: string | null;
  obraId: string | null;
  descripcion: string | null;
  // null = «Sin vendedor» (enviado vacío o null); undefined = no se envió.
  vendedorId: string | null | undefined;
  fecha: string;
  vigenciaHasta: string | null;
  condiciones: string | null;
  observaciones: string | null;
  partidas: { id: string | null; productoId: string; cantidad: string; precioUnitario: string | null }[];
  impuestoVenta: ImpuestoVenta | undefined;
  listaPrecio: PosicionLista | undefined;
};

export function validarDatosCotizacion(datosCrudos: unknown): DatosCotizacion {
  const d = esquemaCotizacion.parse(datosCrudos);
  const fecha = normalizarFecha(d.fecha);
  if (!fecha) throw new ValidacionError("La fecha de la cotización es obligatoria (AAAA-MM-DD).");
  let vigenciaHasta: string | null = null;
  if (d.vigenciaHasta !== undefined && d.vigenciaHasta !== null && d.vigenciaHasta !== "") {
    vigenciaHasta = normalizarFecha(d.vigenciaHasta);
    if (!vigenciaHasta) throw new ValidacionError("La vigencia debe ser una fecha válida (AAAA-MM-DD).");
    if (vigenciaHasta < fecha) throw new ValidacionError("La vigencia no puede ser anterior a la fecha de la cotización.");
  }
  if (d.obraId && !d.clienteId) throw new ValidacionError("Selecciona el cliente de la obra.");

  const idsVistos = new Set<string>();
  const partidas = d.partidas.map((p, i) => {
    const n = i + 1;
    const cantidad = normalizarCantidad(p.cantidad);
    if (!cantidad) throw new ValidacionError(`Partida ${n}: la cantidad debe ser mayor que 0 con máximo 3 decimales.`);
    let precioUnitario: string | null = null;
    if (p.precioUnitario !== undefined && p.precioUnitario !== null && p.precioUnitario !== "") {
      precioUnitario = normalizarImporte(p.precioUnitario, { permitirCero: false });
      if (!precioUnitario) throw new ValidacionError(`Partida ${n}: el precio debe ser mayor que 0 con máximo 2 decimales.`);
    }
    if (p.id) {
      if (idsVistos.has(p.id)) throw new ValidacionError(`Partida ${n} repetida.`);
      idsVistos.add(p.id);
    }
    return { id: p.id, productoId: p.productoId, cantidad, precioUnitario };
  });

  // «Sin vendedor» (campo enviado vacío o null) es distinto de no enviarlo:
  // al editar, omitirlo conserva el vendedor guardado.
  const vendedorEnviado = typeof datosCrudos === "object" && datosCrudos !== null && "vendedorId" in datosCrudos;

  // Mínimos de un borrador: folio y fecha los pone el sistema; se
  // exige además AL MENOS un dato que lo identifique para el usuario
  // (cliente, descripción o una partida), para no guardar documentos vacíos.
  if (!d.clienteId && !d.descripcion && partidas.length === 0) {
    throw new ValidacionError("Para guardar el borrador indica al menos un cliente, una descripción o un material.");
  }

  return {
    clienteId: d.clienteId,
    obraId: d.obraId,
    descripcion: d.descripcion,
    vendedorId: vendedorEnviado ? d.vendedorId : undefined,
    fecha,
    vigenciaHasta,
    condiciones: d.condiciones,
    observaciones: d.observaciones,
    partidas,
    impuestoVenta: d.impuestoVenta,
    listaPrecio: d.listaPrecio,
  };
}

// ---------------------------------------------------------------------------
// Resolución de cliente/obra/vendedor/partidas dentro de la transacción
// ---------------------------------------------------------------------------

async function validarClienteObra(tx: Prisma.TransactionClient, empresaId: string, datos: DatosCotizacion) {
  if (datos.clienteId) {
    const cliente = await tx.clienteComercial.findFirst({ where: { id: datos.clienteId, empresaId }, select: { id: true } });
    if (!cliente) throw new RegistroNoEncontradoError("El cliente");
  }
  if (datos.obraId) {
    const obra = await tx.obraComercial.findFirst({ where: { id: datos.obraId, empresaId }, select: { clienteId: true } });
    if (!obra) throw new RegistroNoEncontradoError("La obra");
    if (obra.clienteId !== datos.clienteId) throw new ValidacionError("La obra seleccionada no pertenece al cliente.");
  }
}

/**
 * Vendedor efectivo según quien guarda. `actual` = vendedor ya guardado
 * (edición; null al crear o si está «Sin vendedor»).
 * - Vendedor: siempre él mismo.
 * - Administración/Dirección: el vendedor es OPCIONAL. null = «Sin vendedor»
 *   (la venta la operan ellos; válido hasta la orden de venta). Si el campo
 *   no se envía, al crear queda sin vendedor y al editar se conserva.
 */
async function resolverVendedor(
  tx: Prisma.TransactionClient,
  usuario: UsuarioSesion,
  empresaId: string,
  solicitado: string | null | undefined,
  actual: string | null
): Promise<string | null> {
  if (!esAdministradorComercial(usuario)) {
    if (solicitado && solicitado !== usuario.id) {
      throw new SinPermisoComercialError("Un vendedor no puede asignar la cotización a otra persona.");
    }
    return usuario.id;
  }
  const vendedorId = solicitado === undefined ? actual : solicitado;
  // Solo se valida elegibilidad al ASIGNAR (alta o cambio): conservar al
  // vendedor ya guardado no falla si después perdió la función.
  if (vendedorId && vendedorId !== actual && !(await vendedorEsElegible(tx, empresaId, vendedorId))) {
    throw new ValidacionError("El vendedor seleccionado no es elegible en tu empresa.");
  }
  return vendedorId;
}

type PartidaGuardada = {
  id: string;
  productoId: string;
  codigo: string;
  descripcion: string;
  unidad: string;
  tratamientoImpuesto: TratamientoPartidaVenta;
  tasaIva: Prisma.Decimal | null;
  precioBase: Prisma.Decimal;
  precioUnitario: Prisma.Decimal;
  precioAjustadoPorId: string | null;
  precioAjustadoEn: Date | null;
  cantidad: Prisma.Decimal;
};

type PartidaResuelta = {
  id: string | null;
  orden: number;
  productoId: string;
  codigo: string;
  descripcion: string;
  unidad: string;
  tratamientoImpuesto: TratamientoPartidaVenta;
  tasaIva: string | null;
  precioBase: string;
  precioUnitario: string;
  precioAjustadoPorId: string | null;
  precioAjustadoEn: Date | null;
  cantidad: string;
  importe: string;
};

type ImpuestoPartida = { tratamientoImpuesto: TratamientoPartidaVenta; tasaIva: string | null };

/**
 * Impuesto de cada partida según la opción de la cotización:
 * - CON_IVA / SIN_IVA: el de la opción, para TODAS (existentes y nuevas).
 * - null (anterior) / PENDIENTE: las existentes conservan el suyo; una nueva
 *   solo con `impuestosOrigen` (uso interno de Duplicar); si no, hay que
 *   elegir una de las dos opciones para agregar materiales.
 */
/**
 * Lista de precio (dic-2026): una partida nueva toma el precio de la lista de
 * la cotización; si el producto no tiene precio en esa lista (pendiente), no
 * se puede agregar. `relistar` (la lista cambió al editar): las partidas
 * existentes toman el precio vigente del catálogo en la nueva lista; un
 * precio que administración ajustó se conserva (solo cambia su precio base).
 */
async function resolverPartidas(
  tx: Prisma.TransactionClient,
  usuario: UsuarioSesion,
  empresaId: string,
  entrada: DatosCotizacion["partidas"],
  guardadas: PartidaGuardada[],
  modo: ModoImpuestoCotizacion,
  lista: { posicion: PosicionLista; nombre: string; relistar: boolean },
  impuestosOrigen?: ImpuestoPartida[]
): Promise<PartidaResuelta[]> {
  const deOpcion = modo === "CON_IVA" || modo === "SIN_IVA" ? impuestoDePartidaVenta(modo) : null;
  const esAdmin = esAdministradorComercial(usuario);
  const porId = new Map(guardadas.map((p) => [p.id, p]));
  const nuevasIds = [...new Set(entrada.filter((p) => !p.id).map((p) => p.productoId))];
  const SELECT_CATALOGO = { id: true, codigo: true, descripcion: true, unidad: true, precioVenta: true, precioLista2: true, precioLista3: true } as const;
  // Solo campos de venta del catálogo (nunca costo) y solo productos activos.
  const catalogo = new Map(
    (
      await tx.productoComercial.findMany({
        where: { id: { in: nuevasIds }, empresaId, activo: true },
        select: SELECT_CATALOGO,
      })
    ).map((p) => [p.id, p])
  );
  // Al cambiar de lista, el precio vigente de las partidas ya guardadas (aunque
  // su producto se haya desactivado después: la partida ya existe).
  const catalogoGuardadas = lista.relistar
    ? new Map(
        (
          await tx.productoComercial.findMany({
            where: { id: { in: [...new Set(guardadas.map((g) => g.productoId))] }, empresaId },
            select: SELECT_CATALOGO,
          })
        ).map((p) => [p.id, p])
      )
    : null;
  const precioDeLista = (prod: { codigo: string; precioVenta: Prisma.Decimal; precioLista2: Prisma.Decimal | null; precioLista3: Prisma.Decimal | null }, n: number) => {
    const precio = precioEnLista(
      { precioVenta: prod.precioVenta.toFixed(2), precioLista2: prod.precioLista2?.toFixed(2) ?? null, precioLista3: prod.precioLista3?.toFixed(2) ?? null },
      lista.posicion
    );
    if (!precio) throw new ValidacionError(`Partida ${n}: «${prod.codigo}» no tiene precio en la lista «${lista.nombre}» (pendiente). Elige otra lista o pide a administración que lo capture.`);
    return precio;
  };
  const ahora = new Date();

  return entrada.map((p, orden) => {
    const n = orden + 1;
    let base: Omit<PartidaResuelta, "orden" | "cantidad" | "importe" | "precioUnitario" | "precioAjustadoPorId" | "precioAjustadoEn">;
    let precioVigente: string;
    let ajusteVigente: { por: string | null; en: Date | null };

    if (p.id) {
      const g = porId.get(p.id);
      if (!g) throw new ValidacionError(`Partida ${n}: no pertenece a esta cotización.`);
      if (g.productoId !== p.productoId) throw new ValidacionError(`Partida ${n}: no se puede cambiar el producto de una partida existente.`);
      base = {
        id: g.id,
        productoId: g.productoId,
        codigo: g.codigo,
        descripcion: g.descripcion,
        unidad: g.unidad,
        ...(deOpcion ?? { tratamientoImpuesto: g.tratamientoImpuesto, tasaIva: g.tasaIva === null ? null : g.tasaIva.toFixed(2) }),
        precioBase: g.precioBase.toFixed(2),
      };
      precioVigente = g.precioUnitario.toFixed(2);
      ajusteVigente = { por: g.precioAjustadoPorId, en: g.precioAjustadoEn };
      if (catalogoGuardadas) {
        const prod = catalogoGuardadas.get(g.productoId);
        if (!prod) throw new ValidacionError(`Partida ${n}: el producto ya no existe en el catálogo.`);
        base.precioBase = precioDeLista(prod, n);
        // Sin ajuste de administración, el precio sigue a la lista.
        if (g.precioAjustadoPorId === null) precioVigente = base.precioBase;
        else if (precioVigente === base.precioBase) ajusteVigente = { por: null, en: null };
      }
    } else {
      const prod = catalogo.get(p.productoId);
      if (!prod) throw new ValidacionError(`Partida ${n}: el producto no existe o está inactivo.`);
      const impuesto = deOpcion ?? impuestosOrigen?.[orden];
      if (!impuesto) {
        throw new ValidacionError("Para agregar materiales a esta cotización elige «Con IVA» o «Sin IVA»; el impuesto se aplicará a todas las partidas.");
      }
      base = {
        id: null,
        productoId: prod.id,
        codigo: prod.codigo,
        descripcion: prod.descripcion,
        unidad: prod.unidad,
        ...impuesto,
        precioBase: precioDeLista(prod, n),
      };
      precioVigente = base.precioBase;
      ajusteVigente = { por: null, en: null };
    }

    let precioUnitario = precioVigente;
    let ajuste = ajusteVigente;
    if (p.precioUnitario !== null && p.precioUnitario !== precioVigente) {
      if (!esAdmin) throw new SinPermisoComercialError("El vendedor no puede modificar precios. Solo administración ajusta precios.");
      precioUnitario = p.precioUnitario;
      ajuste = precioUnitario === base.precioBase ? { por: null, en: null } : { por: usuario.id, en: ahora };
    }

    let importe: string;
    try {
      importe = calcularImportePartida(p.cantidad, precioUnitario);
    } catch {
      throw new ValidacionError(`Partida ${n}: el importe excede el máximo permitido.`);
    }
    return { ...base, orden, cantidad: p.cantidad, precioUnitario, precioAjustadoPorId: ajuste.por, precioAjustadoEn: ajuste.en, importe };
  });
}

function totalesDe(partidas: { importe: string; tratamientoImpuesto: TratamientoPartidaVenta; tasaIva: string | null }[]): TotalesCotizacion {
  try {
    return calcularTotalesCotizacion(partidas);
  } catch {
    throw new ValidacionError("El total de la cotización excede el máximo permitido.");
  }
}

const esUnica = (e: unknown) =>
  (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") ||
  /23505|unique constraint/i.test(`${(e as { message?: string })?.message ?? ""} ${(e as { code?: string })?.code ?? ""}`);

// ---------------------------------------------------------------------------
// Crear
// ---------------------------------------------------------------------------

const esquemaClave = z.string().trim().min(8).max(100).nullish();

export async function crearCotizacionVenta(
  usuario: UsuarioSesion,
  datosCrudos: unknown,
  claveCreacionCruda?: unknown,
  // Solo uso interno del servidor (Duplicar, B3): nunca llega del navegador.
  // `impuestosOrigen`: copia de un documento anterior que no se representa
  // con «Con IVA»/«Sin IVA» — queda PENDIENTE con el impuesto de origen por
  // partida hasta que se elija una opción.
  opciones: { origenId?: string; impuestosOrigen?: ImpuestoPartida[] } = {}
): Promise<{ id: string; folio: string; reintento: boolean }> {
  const empresaId = requerirUsoComercial(usuario);
  const datos = validarDatosCotizacion(datosCrudos);
  const claveCreacion = esquemaClave.parse(claveCreacionCruda) ?? null;
  if (datos.partidas.some((p) => p.id)) throw new ValidacionError("Una cotización nueva no puede traer partidas existentes.");

  const previa = async () => {
    if (!claveCreacion) return null;
    const c = await db.cotizacionVenta.findFirst({
      where: { empresaId, claveCreacion },
      select: { id: true, folio: true, creadoPorId: true },
    });
    if (!c) return null;
    // La clave es del formulario de quien creó: otra persona no "recupera"
    // una cotización ajena reutilizando su clave.
    if (c.creadoPorId !== usuario.id) throw new ValidacionError("Clave de creación inválida. Recarga el formulario.");
    return { id: c.id, folio: c.folio, reintento: true };
  };

  const repetida = await previa();
  if (repetida) return repetida;

  try {
    return await db.$transaction(async (tx) => {
      await validarClienteObra(tx, empresaId, datos);
      const vendedorId = await resolverVendedor(tx, usuario, empresaId, datos.vendedorId, null);
      const modo: ModoImpuestoCotizacion = datos.impuestoVenta ?? (opciones.impuestosOrigen ? "PENDIENTE" : "CON_IVA");
      const posicionLista: PosicionLista = datos.listaPrecio ?? 1;
      const lista = { posicion: posicionLista, nombre: nombreLista(await listasPrecioDeEmpresa(tx, empresaId), posicionLista), relistar: false };
      const partidas = await resolverPartidas(tx, usuario, empresaId, datos.partidas, [], modo, lista, opciones.impuestosOrigen);
      const totales = totalesDe(partidas);

      // Consecutivo PROPIO de cotizaciones (no consume ultimoFolioOrdenCompra).
      const { ultimoFolioCotizacionVenta: numero } = await tx.empresa.update({
        where: { id: empresaId },
        data: { ultimoFolioCotizacionVenta: { increment: 1 } },
        select: { ultimoFolioCotizacionVenta: true },
      });
      const folio = formatoFolio(numero);

      const cotizacion = await tx.cotizacionVenta.create({
        data: {
          empresaId,
          folio,
          numeroFolio: numero,
          clienteId: datos.clienteId,
          obraId: datos.obraId,
          descripcion: datos.descripcion,
          vendedorId,
          creadoPorId: usuario.id,
          fecha: fechaADate(datos.fecha),
          vigenciaHasta: datos.vigenciaHasta ? fechaADate(datos.vigenciaHasta) : null,
          condiciones: datos.condiciones,
          observaciones: datos.observaciones,
          impuestoVenta: modo,
          listaPrecio: lista.posicion,
          listaPrecioNombre: lista.nombre,
          subtotal: totales.subtotal,
          iva: totales.iva,
          total: totales.total,
          claveCreacion,
          origenId: opciones.origenId ?? null,
        },
        select: { id: true },
      });
      if (partidas.length > 0) {
        await tx.partidaCotizacionVenta.createMany({
          data: partidas.map((p) => ({
            empresaId,
            cotizacionId: cotizacion.id,
            orden: p.orden,
            productoId: p.productoId,
            codigo: p.codigo,
            descripcion: p.descripcion,
            unidad: p.unidad,
            tratamientoImpuesto: p.tratamientoImpuesto,
            tasaIva: p.tasaIva,
            precioBase: p.precioBase,
            precioUnitario: p.precioUnitario,
            precioAjustadoPorId: p.precioAjustadoPorId,
            precioAjustadoEn: p.precioAjustadoEn,
            cantidad: p.cantidad,
            importe: p.importe,
          })),
        });
      }
      await registrarAuditoriaTx(tx, {
        empresaId,
        usuarioId: usuario.id,
        entidad: ENTIDAD_COTIZACION,
        entidadId: cotizacion.id,
        accion: "CREAR",
        valorNuevo: {
          folio,
          estatus: "BORRADOR",
          ...(opciones.origenId ? { origenId: opciones.origenId } : {}),
          vendedorId,
          clienteId: datos.clienteId,
          obraId: datos.obraId,
          impuestoVenta: modo,
          listaPrecio: `${lista.posicion} · ${lista.nombre}`,
          partidas: partidas.map((p) => ({ codigo: p.codigo, cantidad: p.cantidad, precioUnitario: p.precioUnitario, precioBase: p.precioBase })),
          total: totales.total,
        },
      });
      return { id: cotizacion.id, folio, reintento: false };
    });
  } catch (error) {
    // Dos envíos simultáneos con la misma clave: el índice único deja pasar
    // uno; el otro (y su incremento de folio) se revierte completo.
    if (claveCreacion && esUnica(error)) {
      const ganadora = await previa();
      if (ganadora) return ganadora;
    }
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Actualizar
// ---------------------------------------------------------------------------

const SELECT_PARTIDA_GUARDADA = {
  id: true,
  productoId: true,
  codigo: true,
  descripcion: true,
  unidad: true,
  tratamientoImpuesto: true,
  tasaIva: true,
  precioBase: true,
  precioUnitario: true,
  precioAjustadoPorId: true,
  precioAjustadoEn: true,
  cantidad: true,
} as const;

export async function actualizarCotizacionVenta(
  usuario: UsuarioSesion,
  cotizacionId: string,
  versionLeida: unknown,
  datosCrudos: unknown
): Promise<{ id: string; version: number; sinCambios: boolean }> {
  const empresaId = requerirUsoComercial(usuario);
  const datos = validarDatosCotizacion(datosCrudos);
  const version = z.number({ error: "Versión inválida." }).int().min(1).parse(versionLeida);
  if (typeof cotizacionId !== "string" || !cotizacionId) throw new RegistroNoEncontradoError("La cotización");

  return db.$transaction(async (tx) => {
    // Bloqueo de la fila (y comprobación de alcance) antes de comparar versión.
    const filtro = alcance(usuario, empresaId);
    const veTodaLaEmpresa = esAdministradorComercial(usuario);
    const bloqueada = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM cotizaciones_venta
      WHERE id = ${cotizacionId} AND "empresaId" = ${empresaId}
        AND (${veTodaLaEmpresa}::boolean OR "vendedorId" = ${usuario.id})
      FOR UPDATE`;
    if (bloqueada.length === 0) throw new RegistroNoEncontradoError("La cotización");

    const actual = await tx.cotizacionVenta.findFirstOrThrow({
      where: { id: cotizacionId, ...filtro },
      include: { partidas: { select: SELECT_PARTIDA_GUARDADA, orderBy: { orden: "asc" } } },
    });
    if (actual.version !== version) throw new ConflictoEdicionError();
    if (actual.estatus !== "BORRADOR") throw new ValidacionError("Solo se pueden editar cotizaciones en borrador.");

    await validarClienteObra(tx, empresaId, datos);
    const vendedorId = await resolverVendedor(tx, usuario, empresaId, datos.vendedorId, actual.vendedorId);
    // Sin elección nueva se conserva la guardada (incluida la anterior por
    // partida o PENDIENTE). Elegir «Con IVA»/«Sin IVA» rehace el impuesto de
    // todas las partidas; cantidades y precios negociados no cambian.
    const modo: ModoImpuestoCotizacion = datos.impuestoVenta ?? actual.impuestoVenta;
    // Lista: sin elección se conserva; si cambia, se vuelven a tomar los
    // precios de la nueva lista y se copia su nombre vigente.
    const posicionActual: PosicionLista = esPosicionLista(actual.listaPrecio) ? actual.listaPrecio : 1;
    const posicionLista: PosicionLista = datos.listaPrecio ?? posicionActual;
    const relistar = posicionLista !== posicionActual;
    const lista = {
      posicion: posicionLista,
      nombre: relistar || !actual.listaPrecioNombre ? nombreLista(await listasPrecioDeEmpresa(tx, empresaId), posicionLista) : actual.listaPrecioNombre,
      relistar,
    };
    const partidas = await resolverPartidas(tx, usuario, empresaId, datos.partidas, actual.partidas, modo, lista);
    const totales = totalesDe(partidas);

    // --- Diferencias para bitácora (y para saber si hay algo que guardar) ---
    const encabezadoAntes: Record<string, string | null> = {
      clienteId: actual.clienteId,
      obraId: actual.obraId,
      descripcion: actual.descripcion,
      vendedorId: actual.vendedorId,
      fecha: dateAFecha(actual.fecha),
      vigenciaHasta: actual.vigenciaHasta ? dateAFecha(actual.vigenciaHasta) : null,
      condiciones: actual.condiciones,
      observaciones: actual.observaciones,
      impuestoVenta: actual.impuestoVenta,
      listaPrecio: String(posicionActual),
    };
    const encabezadoDespues: Record<string, string | null> = {
      clienteId: datos.clienteId,
      obraId: datos.obraId,
      descripcion: datos.descripcion,
      vendedorId,
      fecha: datos.fecha,
      vigenciaHasta: datos.vigenciaHasta,
      condiciones: datos.condiciones,
      observaciones: datos.observaciones,
      impuestoVenta: modo,
      listaPrecio: String(posicionLista),
    };
    const camposCambiados = Object.keys(encabezadoDespues).filter((k) => encabezadoAntes[k] !== encabezadoDespues[k]);

    const guardadasPorId = new Map(actual.partidas.map((p) => [p.id, p]));
    const conservadas = new Set(partidas.filter((p) => p.id).map((p) => p.id as string));
    const eliminadas = actual.partidas.filter((p) => !conservadas.has(p.id));
    const agregadas = partidas.filter((p) => !p.id);
    const modificadas = partidas
      .filter((p) => p.id)
      .map((p) => ({ p, g: guardadasPorId.get(p.id as string)! }))
      .filter(({ p, g }) => g.cantidad.toFixed(3) !== p.cantidad || g.precioUnitario.toFixed(2) !== p.precioUnitario);
    const impuestoPartidas = partidas
      .filter((p) => p.id)
      .some((p) => {
        const g = guardadasPorId.get(p.id as string)!;
        return g.tratamientoImpuesto !== p.tratamientoImpuesto || (g.tasaIva === null ? null : g.tasaIva.toFixed(2)) !== p.tasaIva;
      });
    const reordenadas = partidas.some((p, i) => p.id && actual.partidas[i]?.id !== p.id);

    if (camposCambiados.length === 0 && eliminadas.length === 0 && agregadas.length === 0 && modificadas.length === 0 && !reordenadas && !impuestoPartidas) {
      return { id: cotizacionId, version: actual.version, sinCambios: true };
    }

    if (eliminadas.length > 0) {
      await tx.partidaCotizacionVenta.deleteMany({ where: { id: { in: eliminadas.map((p) => p.id) }, cotizacionId, empresaId } });
    }
    for (const p of partidas.filter((x) => x.id)) {
      await tx.partidaCotizacionVenta.update({
        where: { id: p.id as string },
        data: {
          orden: p.orden,
          tratamientoImpuesto: p.tratamientoImpuesto,
          tasaIva: p.tasaIva,
          cantidad: p.cantidad,
          precioBase: p.precioBase,
          precioUnitario: p.precioUnitario,
          precioAjustadoPorId: p.precioAjustadoPorId,
          precioAjustadoEn: p.precioAjustadoEn,
          importe: p.importe,
        },
      });
    }
    if (agregadas.length > 0) {
      await tx.partidaCotizacionVenta.createMany({
        data: agregadas.map((p) => ({
          empresaId,
          cotizacionId,
          orden: p.orden,
          productoId: p.productoId,
          codigo: p.codigo,
          descripcion: p.descripcion,
          unidad: p.unidad,
          tratamientoImpuesto: p.tratamientoImpuesto,
          tasaIva: p.tasaIva,
          precioBase: p.precioBase,
          precioUnitario: p.precioUnitario,
          precioAjustadoPorId: p.precioAjustadoPorId,
          precioAjustadoEn: p.precioAjustadoEn,
          cantidad: p.cantidad,
          importe: p.importe,
        })),
      });
    }

    const nuevaVersion = actual.version + 1;
    await tx.cotizacionVenta.update({
      where: { id: cotizacionId },
      data: {
        clienteId: datos.clienteId,
        obraId: datos.obraId,
        descripcion: datos.descripcion,
        vendedorId,
        fecha: fechaADate(datos.fecha),
        vigenciaHasta: datos.vigenciaHasta ? fechaADate(datos.vigenciaHasta) : null,
        condiciones: datos.condiciones,
        observaciones: datos.observaciones,
        impuestoVenta: modo,
        listaPrecio: lista.posicion,
        listaPrecioNombre: lista.nombre,
        subtotal: totales.subtotal,
        iva: totales.iva,
        total: totales.total,
        version: nuevaVersion,
        actualizadoPorId: usuario.id,
      },
    });

    await registrarAuditoriaTx(tx, {
      empresaId,
      usuarioId: usuario.id,
      entidad: ENTIDAD_COTIZACION,
      entidadId: cotizacionId,
      accion: "EDITAR",
      valorAnterior: {
        ...Object.fromEntries(camposCambiados.map((k) => [k, encabezadoAntes[k]])),
        subtotal: actual.subtotal.toFixed(2),
        iva: actual.iva.toFixed(2),
        total: actual.total.toFixed(2),
        version: actual.version,
      },
      valorNuevo: {
        ...Object.fromEntries(camposCambiados.map((k) => [k, encabezadoDespues[k]])),
        subtotal: totales.subtotal,
        iva: totales.iva,
        total: totales.total,
        version: nuevaVersion,
        partidasAgregadas: agregadas.map((p) => ({ codigo: p.codigo, cantidad: p.cantidad, precioUnitario: p.precioUnitario })),
        partidasEliminadas: eliminadas.map((p) => ({ codigo: p.codigo, cantidad: p.cantidad.toFixed(3), precioUnitario: p.precioUnitario.toFixed(2) })),
        partidasModificadas: modificadas.map(({ p, g }) => ({
          codigo: p.codigo,
          cantidad: [g.cantidad.toFixed(3), p.cantidad],
          precioUnitario: [g.precioUnitario.toFixed(2), p.precioUnitario],
        })),
      },
    });

    return { id: cotizacionId, version: nuevaVersion, sinCambios: false };
  });
}

// ---------------------------------------------------------------------------
// Lectura
// ---------------------------------------------------------------------------

export type EstatusCotizacion = "BORRADOR" | "EMITIDA" | "ACEPTADA" | "RECHAZADA" | "CANCELADA";
const ESTATUS: readonly EstatusCotizacion[] = ["BORRADOR", "EMITIDA", "ACEPTADA", "RECHAZADA", "CANCELADA"];

export type FiltrosCotizaciones = { busqueda?: string; clienteId?: string; obraId?: string; vendedorId?: string; estatus?: string };

export type FilaCotizacion = {
  id: string;
  folio: string;
  estatus: EstatusCotizacion;
  // Una cotización aceptada se muestra como su orden (OV) — una sola fila
  // por operación, con la referencia COT visible.
  ordenFolio: string | null;
  ordenCancelada: boolean; // B8B
  vencida: boolean;
  descripcion: string | null;
  clienteNombre: string | null;
  obraNombre: string | null;
  vendedorNombre: string | null; // null = «Sin vendedor»
  fecha: string;
  vigenciaHasta: string | null;
  total: string;
  partidas: number;
};

/** Vencida = emitida (no aceptada) con vigencia anterior a hoy (America/Monterrey). */
export function estaVencida(estatus: EstatusCotizacion, vigenciaHasta: string | null, hoy: string = hoyNegocio()): boolean {
  return estatus === "EMITIDA" && vigenciaHasta !== null && vigenciaHasta < hoy;
}

// Filtros del listado dentro del alcance del usuario. `conEstatus: false`
// ignora el filtro de estado (conteos por estado de la pantalla principal).
function whereListado(usuario: UsuarioSesion, empresaId: string, filtros: FiltrosCotizaciones, conEstatus = true): Prisma.CotizacionVentaWhereInput {
  const busqueda = filtros.busqueda?.trim().slice(0, 100);
  const estatus = conEstatus ? ESTATUS.find((e) => e === filtros.estatus) : undefined;
  return {
    ...alcance(usuario, empresaId),
    ...(filtros.clienteId ? { clienteId: filtros.clienteId } : {}),
    ...(filtros.obraId ? { obraId: filtros.obraId } : {}),
    ...(estatus ? { estatus } : {}),
    // Un vendedor no puede ampliar su alcance con este filtro: alcance() ya
    // fijó vendedorId y aquí solo se aplica para administración.
    // FILTRO_SIN_VENDEDOR = ventas sin vendedor asignado.
    ...(filtros.vendedorId && esAdministradorComercial(usuario)
      ? { vendedorId: filtros.vendedorId === FILTRO_SIN_VENDEDOR ? null : filtros.vendedorId }
      : {}),
    ...(busqueda
      ? {
          OR: [
            { folio: { contains: busqueda, mode: "insensitive" } },
            { ordenVenta: { folio: { contains: busqueda, mode: "insensitive" } } },
            { ordenVenta: { referenciaOcCliente: { contains: busqueda, mode: "insensitive" } } },
            { descripcion: { contains: busqueda, mode: "insensitive" } },
            { cliente: { nombre: { contains: busqueda, mode: "insensitive" } } },
            { obra: { nombre: { contains: busqueda, mode: "insensitive" } } },
          ],
        }
      : {}),
  };
}

/** Operaciones por estado con los mismos filtros (sin el de estado) y el mismo alcance. */
export async function contarCotizacionesPorEstatus(usuario: UsuarioSesion, filtros: FiltrosCotizaciones = {}): Promise<Record<EstatusCotizacion, number>> {
  const empresaId = requerirUsoComercial(usuario);
  const grupos = await db.cotizacionVenta.groupBy({ by: ["estatus"], where: whereListado(usuario, empresaId, filtros, false), _count: { _all: true } });
  const conteo = Object.fromEntries(ESTATUS.map((e) => [e, 0])) as Record<EstatusCotizacion, number>;
  for (const g of grupos) conteo[g.estatus] = g._count._all;
  return conteo;
}

export async function listarCotizacionesVenta(usuario: UsuarioSesion, filtros: FiltrosCotizaciones = {}): Promise<FilaCotizacion[]> {
  const empresaId = requerirUsoComercial(usuario);
  const filas = await db.cotizacionVenta.findMany({
    where: whereListado(usuario, empresaId, filtros),
    orderBy: { numeroFolio: "desc" },
    take: 300,
    select: {
      id: true,
      folio: true,
      estatus: true,
      descripcion: true,
      fecha: true,
      vigenciaHasta: true,
      total: true,
      cliente: { select: { nombre: true } },
      obra: { select: { nombre: true } },
      vendedor: { select: { nombre: true } },
      ordenVenta: { select: { folio: true, estatus: true } },
      _count: { select: { partidas: true } },
    },
  });
  const hoy = hoyNegocio();
  return filas.map((c) => {
    const vigenciaHasta = c.vigenciaHasta ? dateAFecha(c.vigenciaHasta) : null;
    return {
      id: c.id,
      folio: c.folio,
      estatus: c.estatus,
      ordenFolio: c.ordenVenta?.folio ?? null,
      ordenCancelada: c.ordenVenta?.estatus === "CANCELADA",
      vencida: estaVencida(c.estatus, vigenciaHasta, hoy),
      descripcion: c.descripcion,
      clienteNombre: c.cliente?.nombre ?? null,
      obraNombre: c.obra?.nombre ?? null,
      vendedorNombre: c.vendedor?.nombre ?? null,
      fecha: dateAFecha(c.fecha),
      vigenciaHasta,
      total: c.total.toFixed(2),
      partidas: c._count.partidas,
    };
  });
}

/** Vendedores con cotizaciones en la Empresa — opciones del filtro de administración. */
export async function listarVendedoresConCotizaciones(usuario: UsuarioSesion): Promise<OpcionVendedor[]> {
  const empresaId = requerirUsoComercial(usuario);
  if (!esAdministradorComercial(usuario)) return [];
  return db.usuario.findMany({
    where: { empresaId, cotizacionesVentaVendidas: { some: { empresaId } } },
    select: { id: true, nombre: true },
    orderBy: { nombre: "asc" },
  });
}

export type PartidaDetalle = {
  id: string;
  productoId: string;
  codigo: string;
  descripcion: string;
  unidad: string;
  tratamientoImpuesto: TratamientoPartidaVenta;
  tasaIva: string | null;
  cantidad: string;
  precioBase: string;
  precioUnitario: string;
  precioAjustado: boolean;
  importe: string;
  productoActivo: boolean;
};

export type OrdenVentaResumen = {
  id: string;
  folio: string;
  fechaAceptacion: string;
  referenciaOcCliente: string | null;
  evidenciaNombre: string;
  registradaPorNombre: string;
  registradaEn: string;
  // B8B — cancelación básica (definitiva).
  estatus: "VIGENTE" | "CANCELADA";
  cancelacion: { en: string; porNombre: string; motivo: string } | null;
};

export type CotizacionDetalle = {
  id: string;
  folio: string;
  estatus: EstatusCotizacion;
  version: number;
  clienteId: string | null;
  obraId: string | null;
  descripcion: string | null;
  vendedor: OpcionVendedor | null; // null = «Sin vendedor»
  creadoPorNombre: string;
  fecha: string;
  vigenciaHasta: string | null;
  condiciones: string | null;
  observaciones: string | null;
  // Opción de IVA (null = esquema anterior por partida; ver importes.ts).
  impuestoVenta: ModoImpuestoCotizacion;
  // Lista de precio (dic-2026). Nombre: copia guardada (null en anteriores).
  listaPrecio: PosicionLista;
  listaPrecioNombre: string | null;
  partidas: PartidaDetalle[];
  totales: TotalesCotizacion;
  actualizadoEn: string;
  // B3
  vencida: boolean;
  emision: { emitidaEn: string; emitidaPorNombre: string; documento: DocumentoCotizacion } | null;
  orden: OrdenVentaResumen | null;
  origen: { id: string; folio: string } | null;
  // B8B — rechazo o cancelación de la cotización.
  cierre: { en: string; porNombre: string; motivo: string } | null;
};

export async function obtenerCotizacionVenta(usuario: UsuarioSesion, cotizacionId: string): Promise<CotizacionDetalle> {
  const empresaId = requerirUsoComercial(usuario);
  if (typeof cotizacionId !== "string" || !cotizacionId) throw new RegistroNoEncontradoError("La cotización");
  const c = await db.cotizacionVenta.findFirst({
    where: { id: cotizacionId, ...alcance(usuario, empresaId) },
    select: {
      id: true,
      folio: true,
      estatus: true,
      version: true,
      clienteId: true,
      obraId: true,
      descripcion: true,
      fecha: true,
      vigenciaHasta: true,
      condiciones: true,
      observaciones: true,
      impuestoVenta: true,
      listaPrecio: true,
      listaPrecioNombre: true,
      updatedAt: true,
      emitidaEn: true,
      documentoEmitido: true,
      emitidaPor: { select: { nombre: true } },
      origen: { select: { id: true, folio: true } },
      cerradaEn: true,
      motivoCierre: true,
      cerradaPor: { select: { nombre: true } },
      ordenVenta: {
        select: {
          id: true,
          estatus: true,
          canceladaEn: true,
          motivoCancelacion: true,
          canceladaPor: { select: { nombre: true } },
          folio: true,
          fechaAceptacion: true,
          referenciaOcCliente: true,
          evidenciaNombre: true,
          createdAt: true,
          registradaPor: { select: { nombre: true } },
        },
      },
      vendedor: { select: { id: true, nombre: true } },
      creadoPor: { select: { nombre: true } },
      partidas: {
        orderBy: { orden: "asc" },
        // Sin costo de referencia: la partida no lo guarda y del producto
        // solo se lee si sigue activo.
        select: { ...SELECT_PARTIDA_GUARDADA, importe: true, producto: { select: { activo: true } } },
      },
    },
  });
  if (!c) throw new RegistroNoEncontradoError("La cotización");

  const partidas: PartidaDetalle[] = c.partidas.map((p) => ({
    id: p.id,
    productoId: p.productoId,
    codigo: p.codigo,
    descripcion: p.descripcion,
    unidad: p.unidad,
    tratamientoImpuesto: p.tratamientoImpuesto,
    tasaIva: p.tasaIva === null ? null : p.tasaIva.toFixed(2),
    cantidad: p.cantidad.toFixed(3),
    precioBase: p.precioBase.toFixed(2),
    precioUnitario: p.precioUnitario.toFixed(2),
    precioAjustado: p.precioAjustadoPorId !== null,
    importe: p.importe.toFixed(2),
    productoActivo: p.producto.activo,
  }));
  const vigenciaHasta = c.vigenciaHasta ? dateAFecha(c.vigenciaHasta) : null;

  return {
    id: c.id,
    folio: c.folio,
    estatus: c.estatus,
    version: c.version,
    clienteId: c.clienteId,
    obraId: c.obraId,
    descripcion: c.descripcion,
    vendedor: c.vendedor,
    creadoPorNombre: c.creadoPor.nombre,
    fecha: dateAFecha(c.fecha),
    vigenciaHasta,
    condiciones: c.condiciones,
    observaciones: c.observaciones,
    impuestoVenta: c.impuestoVenta,
    listaPrecio: esPosicionLista(c.listaPrecio) ? c.listaPrecio : 1,
    listaPrecioNombre: c.listaPrecioNombre,
    partidas,
    totales: calcularTotalesCotizacion(partidas),
    actualizadoEn: c.updatedAt.toISOString(),
    vencida: estaVencida(c.estatus, vigenciaHasta),
    emision:
      c.emitidaEn && c.documentoEmitido
        ? {
            emitidaEn: c.emitidaEn.toISOString(),
            emitidaPorNombre: c.emitidaPor?.nombre ?? "—",
            documento: leerDocumentoEmitido(c.documentoEmitido),
          }
        : null,
    orden: c.ordenVenta
      ? {
          id: c.ordenVenta.id,
          folio: c.ordenVenta.folio,
          fechaAceptacion: dateAFecha(c.ordenVenta.fechaAceptacion),
          referenciaOcCliente: c.ordenVenta.referenciaOcCliente,
          evidenciaNombre: c.ordenVenta.evidenciaNombre,
          registradaPorNombre: c.ordenVenta.registradaPor.nombre,
          registradaEn: c.ordenVenta.createdAt.toISOString(),
          estatus: c.ordenVenta.estatus,
          cancelacion: c.ordenVenta.canceladaEn
            ? { en: c.ordenVenta.canceladaEn.toISOString(), porNombre: c.ordenVenta.canceladaPor?.nombre ?? "—", motivo: c.ordenVenta.motivoCancelacion ?? "" }
            : null,
        }
      : null,
    origen: c.origen,
    cierre: c.cerradaEn ? { en: c.cerradaEn.toISOString(), porNombre: c.cerradaPor?.nombre ?? "—", motivo: c.motivoCierre ?? "" } : null,
  };
}
