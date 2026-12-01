"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { FileText, Upload } from "lucide-react";
import { cn } from "@/lib/cn";
import { subirDocumentosAction } from "@/app/(app)/personal-obra/actions";
import { ANILLO_FOCO } from "@/components/dashboard/inicio/comun";
import { ETIQUETA_DOCUMENTO, MAX_BYTES_DOCUMENTO, type TipoDocumento } from "@/lib/personal-obra/reglas";
import { BOTON_BORDE, BOTON_OSCURO, BOTON_PILDORA, Mensaje } from "./comun";
import { useAccion } from "./usar-accion";

// Documentos del expediente. La INE de frente se recorta en el navegador
// para obtener la foto (avatar); se suben juntas pero se guardan por
// separado. Las imágenes se reducen antes de subir (máx. 2000 px, JPEG) para
// caber en el límite de 4 MB por carga sin perder legibilidad.

const LADO_MAXIMO = 2000;
const LADO_FOTO = 480;

type Recorte = { x: number; y: number; lado: number };

function cargarImagen(archivo: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(archivo);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("No se pudo leer la imagen. Usa una foto JPG o PNG."));
    };
    img.src = url;
  });
}

function aJpeg(canvas: HTMLCanvasElement, calidad: number): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("No se pudo procesar la imagen."))), "image/jpeg", calidad));
}

async function reducir(img: HTMLImageElement): Promise<Blob> {
  const escala = Math.min(1, LADO_MAXIMO / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.naturalWidth * escala);
  canvas.height = Math.round(img.naturalHeight * escala);
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return aJpeg(canvas, 0.86);
}

async function recortar(img: HTMLImageElement, r: Recorte): Promise<Blob> {
  const canvas = document.createElement("canvas");
  const lado = Math.min(LADO_FOTO, Math.round(r.lado));
  canvas.width = lado;
  canvas.height = lado;
  canvas.getContext("2d")!.drawImage(img, r.x, r.y, r.lado, r.lado, 0, 0, lado, lado);
  return aJpeg(canvas, 0.9);
}

function nombreJpg(nombre: string): string {
  return `${nombre.replace(/\.[A-Za-z0-9]{1,5}$/, "") || "documento"}.jpg`;
}

export function Documentos({
  trabajadorId,
  cargados,
  nombres,
}: {
  trabajadorId: string;
  cargados: Record<TipoDocumento, boolean>;
  nombres: Partial<Record<TipoDocumento, string | null>>;
}) {
  return (
    <div className="flex flex-col gap-3">
      <FilaIneFrente trabajadorId={trabajadorId} cargado={cargados["ine-frente"]} nombre={nombres["ine-frente"] ?? null} tieneFoto={cargados.foto} />
      <FilaDocumento trabajadorId={trabajadorId} tipo="ine-reverso" cargado={cargados["ine-reverso"]} nombre={nombres["ine-reverso"] ?? null} />
      <FilaDocumento trabajadorId={trabajadorId} tipo="contrato" cargado={cargados.contrato} nombre={nombres.contrato ?? null} />
    </div>
  );
}

function Encabezado({ trabajadorId, tipo, cargado, nombre, detalle }: { trabajadorId: string; tipo: TipoDocumento; cargado: boolean; nombre: string | null; detalle?: string }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[var(--i-suave)] text-[var(--i-tinta-2)]">
        <FileText size={18} aria-hidden />
      </span>
      <div className="min-w-0">
        <div className="text-sm font-bold">{ETIQUETA_DOCUMENTO[tipo]}</div>
        {cargado ? (
          <a
            href={`/api/personal-obra/${trabajadorId}/archivo/${tipo}`}
            target="_blank"
            rel="noopener"
            className={cn("block truncate text-[13px] text-[var(--i-tinta-2)] underline-offset-2 hover:underline", ANILLO_FOCO)}
          >
            Ver {nombre ?? "documento"}
          </a>
        ) : (
          <div className="text-[13px] text-[var(--i-tinta-3)]">Sin cargar</div>
        )}
        {detalle && <div className="text-xs text-[var(--i-tinta-3)]">{detalle}</div>}
      </div>
    </div>
  );
}

function FilaDocumento({ trabajadorId, tipo, cargado, nombre }: { trabajadorId: string; tipo: TipoDocumento; cargado: boolean; nombre: string | null }) {
  const { estado, pendiente, enviar } = useAccion(subirDocumentosAction);
  const [aviso, setAviso] = useState<string | null>(null);
  const entrada = useRef<HTMLInputElement>(null);

  async function elegir(archivo: File | undefined) {
    if (!archivo) return;
    setAviso(null);
    try {
      let envio: File = archivo;
      if (archivo.type.startsWith("image/")) {
        envio = new File([await reducir(await cargarImagen(archivo))], nombreJpg(archivo.name), { type: "image/jpeg" });
      } else if (archivo.type !== "application/pdf") {
        setAviso("Sube una imagen JPG o PNG, o un PDF.");
        return;
      }
      if (envio.size > MAX_BYTES_DOCUMENTO) {
        setAviso("El archivo pesa más de 4 MB. Usa un PDF comprimido o una foto.");
        return;
      }
      const fd = new FormData();
      fd.set("trabajadorId", trabajadorId);
      fd.set(tipo, envio);
      enviar(fd);
    } catch (e) {
      setAviso(e instanceof Error ? e.message : "No se pudo leer el archivo.");
    } finally {
      if (entrada.current) entrada.current.value = "";
    }
  }

  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-[var(--i-linea)] p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Encabezado trabajadorId={trabajadorId} tipo={tipo} cargado={cargado} nombre={nombre} detalle="Imagen o PDF, hasta 4 MB" />
        <label className={cn("inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl px-3.5 text-[13px] font-bold has-[:disabled]:opacity-60", BOTON_BORDE, "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--marca-tinta)]")}>
          <Upload size={15} aria-hidden />
          {pendiente ? "Subiendo…" : cargado ? "Reemplazar" : "Cargar"}
          <input ref={entrada} type="file" accept="image/jpeg,image/png,application/pdf" disabled={pendiente} className="sr-only" onChange={(e) => elegir(e.target.files?.[0])} />
        </label>
      </div>
      {aviso ? <Mensaje estado={{ error: aviso }} /> : <Mensaje estado={estado} />}
    </div>
  );
}

function FilaIneFrente({ trabajadorId, cargado, nombre, tieneFoto }: { trabajadorId: string; cargado: boolean; nombre: string | null; tieneFoto: boolean }) {
  const { estado, pendiente, enviar } = useAccion(subirDocumentosAction);
  const [imagen, setImagen] = useState<{ img: HTMLImageElement; archivo: File } | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const entrada = useRef<HTMLInputElement>(null);

  useEffect(() => () => {
    if (imagen) URL.revokeObjectURL(imagen.img.src);
  }, [imagen]);

  async function elegir(archivo: File | undefined) {
    if (!archivo) return;
    setAviso(null);
    if (!archivo.type.startsWith("image/")) {
      setAviso("La INE de frente debe ser una foto (JPG o PNG) para poder recortar la foto del trabajador.");
      return;
    }
    try {
      setImagen({ img: await cargarImagen(archivo), archivo });
    } catch (e) {
      setAviso(e instanceof Error ? e.message : "No se pudo leer la imagen.");
    } finally {
      if (entrada.current) entrada.current.value = "";
    }
  }

  async function guardar(r: Recorte) {
    if (!imagen) return;
    try {
      const [completa, foto] = await Promise.all([reducir(imagen.img), recortar(imagen.img, r)]);
      if (completa.size + foto.size > MAX_BYTES_DOCUMENTO) {
        setAviso("La imagen sigue pesando más de 4 MB. Usa una foto en menor resolución.");
        return;
      }
      const fd = new FormData();
      fd.set("trabajadorId", trabajadorId);
      fd.set("ine-frente", new File([completa], nombreJpg(imagen.archivo.name), { type: "image/jpeg" }));
      fd.set("foto", new File([foto], "foto.jpg", { type: "image/jpeg" }));
      enviar(fd);
      setImagen(null);
    } catch (e) {
      setAviso(e instanceof Error ? e.message : "No se pudo procesar la imagen.");
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-[var(--i-linea)] p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Encabezado
          trabajadorId={trabajadorId}
          tipo="ine-frente"
          cargado={cargado}
          nombre={nombre}
          detalle={tieneFoto ? "Foto del trabajador tomada de la INE" : "Foto JPG o PNG; al cargarla eliges la foto del trabajador"}
        />
        {!imagen && (
          <label className={cn("inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl px-3.5 text-[13px] font-bold has-[:disabled]:opacity-60", BOTON_BORDE, "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--marca-tinta)]")}>
            <Upload size={15} aria-hidden />
            {pendiente ? "Subiendo…" : cargado ? "Reemplazar" : "Cargar"}
            <input ref={entrada} type="file" accept="image/jpeg,image/png" disabled={pendiente} className="sr-only" onChange={(e) => elegir(e.target.files?.[0])} />
          </label>
        )}
      </div>
      {imagen && <SelectorFoto img={imagen.img} onCancelar={() => setImagen(null)} onGuardar={guardar} />}
      {aviso ? <Mensaje estado={{ error: aviso }} /> : <Mensaje estado={estado} />}
    </div>
  );
}

/**
 * Recuadro para elegir la foto dentro de la INE: se arrastra con el dedo o el
 * ratón (o con las flechas) y el control deslizante cambia su tamaño. La
 * vista previa muestra cómo quedará el avatar.
 */
function SelectorFoto({ img, onCancelar, onGuardar }: { img: HTMLImageElement; onCancelar: () => void; onGuardar: (r: Recorte) => void }) {
  const W = img.naturalWidth;
  const H = img.naturalHeight;
  const minimo = Math.max(40, Math.round(Math.min(W, H) * 0.12));
  const maximo = Math.min(W, H);
  // En la INE vigente la foto está a la izquierda: se propone ahí.
  const [r, setR] = useState<Recorte>(() => {
    const lado = Math.round(Math.min(maximo, H * 0.5));
    return { x: Math.round(W * 0.04), y: Math.round(Math.max(0, H * 0.28)), lado };
  });
  const contenedor = useRef<HTMLDivElement>(null);
  const arrastre = useRef<{ px: number; py: number; x: number; y: number } | null>(null);
  const vista = useRef<HTMLCanvasElement>(null);

  const acotar = (n: Recorte): Recorte => {
    const lado = Math.min(maximo, Math.max(minimo, n.lado));
    return { lado, x: Math.min(W - lado, Math.max(0, n.x)), y: Math.min(H - lado, Math.max(0, n.y)) };
  };

  useEffect(() => {
    const c = vista.current;
    if (!c) return;
    c.getContext("2d")!.drawImage(img, r.x, r.y, r.lado, r.lado, 0, 0, c.width, c.height);
  }, [img, r]);

  function escala() {
    return (contenedor.current?.clientWidth ?? W) / W;
  }
  function abajo(e: PointerEvent<HTMLDivElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    arrastre.current = { px: e.clientX, py: e.clientY, x: r.x, y: r.y };
  }
  function mover(e: PointerEvent<HTMLDivElement>) {
    const a = arrastre.current;
    if (!a) return;
    const s = escala();
    setR((prev) => acotar({ ...prev, x: a.x + (e.clientX - a.px) / s, y: a.y + (e.clientY - a.py) / s }));
  }
  function teclado(e: KeyboardEvent<HTMLDivElement>) {
    const paso = Math.max(4, Math.round(r.lado * 0.05));
    const d: Record<string, [number, number]> = { ArrowLeft: [-paso, 0], ArrowRight: [paso, 0], ArrowUp: [0, -paso], ArrowDown: [0, paso] };
    if (!d[e.key]) return;
    e.preventDefault();
    setR((prev) => acotar({ ...prev, x: prev.x + d[e.key][0], y: prev.y + d[e.key][1] }));
  }

  const pct = (n: number, total: number) => `${(n / total) * 100}%`;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-[13px] text-[var(--i-tinta-2)]">Mueve el recuadro sobre la foto del trabajador y ajusta su tamaño.</p>
      <div className="flex flex-wrap items-start gap-4">
        <div ref={contenedor} className="relative w-full max-w-[520px] touch-none overflow-hidden rounded-xl bg-[var(--i-suave)] select-none">
          {/* eslint-disable-next-line @next/next/no-img-element -- vista local de la imagen elegida, aún no subida */}
          <img src={img.src} alt="INE de frente" draggable={false} className="block h-auto w-full" />
          <div
            role="slider"
            tabIndex={0}
            aria-label="Recuadro de la foto. Usa las flechas para moverlo."
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round((r.x / W) * 100)}
            aria-valuetext={`Posición ${Math.round((r.x / W) * 100)} %, ${Math.round((r.y / H) * 100)} %`}
            onPointerDown={abajo}
            onPointerMove={mover}
            onPointerUp={() => (arrastre.current = null)}
            onPointerCancel={() => (arrastre.current = null)}
            onKeyDown={teclado}
            style={{ left: pct(r.x, W), top: pct(r.y, H), width: pct(r.lado, W), height: pct(r.lado, H) }}
            className={cn("absolute cursor-move rounded-md border-2 border-white shadow-[0_0_0_9999px_rgba(0,0,0,0.45)] outline-none focus-visible:border-[var(--marca-tinta)]")}
          />
        </div>
        <div className="flex flex-col items-center gap-2">
          <canvas ref={vista} width={120} height={120} className="h-[120px] w-[120px] rounded-full bg-[var(--i-suave)]" aria-label="Vista previa de la foto" />
          <span className="text-xs text-[var(--i-tinta-3)]">Vista previa</span>
        </div>
      </div>
      <label className="flex max-w-[520px] items-center gap-3 text-[13px] font-semibold text-[var(--i-tinta-2)]">
        Tamaño
        <input
          type="range"
          min={minimo}
          max={maximo}
          value={r.lado}
          onChange={(e) => {
            const lado = Number(e.target.value);
            setR((prev) => acotar({ lado, x: prev.x + (prev.lado - lado) / 2, y: prev.y + (prev.lado - lado) / 2 }));
          }}
          className="flex-1 accent-[var(--i-grafito)]"
        />
      </label>
      <div className="flex flex-wrap gap-2.5">
        <button type="button" onClick={() => onGuardar(r)} className={cn(BOTON_PILDORA, BOTON_OSCURO, ANILLO_FOCO)}>Guardar INE y foto</button>
        <button type="button" onClick={onCancelar} className={cn(BOTON_PILDORA, BOTON_BORDE, ANILLO_FOCO)}>Cancelar</button>
      </div>
    </div>
  );
}
