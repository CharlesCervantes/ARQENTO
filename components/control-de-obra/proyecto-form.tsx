"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { FormState } from "@/app/(app)/control-de-obra/actions";
import {
  AdministracionInternaCampos,
  type AdministracionInternaFormulario,
} from "./administracion-interna-campos";

const TIPOS = [
  { value: "FORMAL", label: "Obra formal" },
  { value: "MOMENTANEA", label: "Obra momentánea" },
  { value: "OFICINA", label: "Oficina" },
];

const ESQUEMAS = [
  { value: "", label: "Sin definir" },
  { value: "PRECIO_ALZADO", label: "Precio alzado" },
  { value: "ADMINISTRACION", label: "Administración" },
];

const ESQUEMA_LABEL: Record<string, string> = {
  PRECIO_ALZADO: "Precio alzado",
  ADMINISTRACION: "Administración",
};

const CAMPO_CLASE =
  "w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-sm text-[var(--foreground)] focus:outline-none focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand)]/15";

type ValoresProyecto = {
  nombre: string;
  tipo: string;
  clienteObraId: string | null;
  // Texto libre anterior, solo si la obra todavía no tiene cliente del catálogo.
  clienteTexto?: string | null;
  ubicacion: string | null;
  numeroContrato: string | null;
  descripcion: string | null;
  notas: string | null;
  fechaInicio: string | null;
  fechaEstimadaTermino: string | null;
  esquemaContractual?: string | null;
  porcentajeUtilidadDefault?: string | null;
  porcentajeAdministracionDefault?: string | null;
  porcentajeAdministracionPrivadoDefault?: string | null;
  supervisorUsuarioId?: string | null;
};

// Un solo formulario para Nuevo proyecto y Editar proyecto (diciembre 2026):
// mismas secciones, etiquetas, orden y validaciones. Lo único que cambia por
// modo son las reglas que dependen de datos ya registrados (esquema bloqueado o
// con confirmación) y el esquema obligatorio al crear una obra formal.
export function ProyectoForm({
  action,
  modo,
  valoresIniciales,
  textoBoton,
  esquemaBloqueado = false,
  requiereConfirmacionEsquema = false,
  puedeVerPrivado = false,
  supervisoresDisponibles = [],
  clientesDisponibles = [],
  administracionInterna = null,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  modo: "crear" | "editar";
  valoresIniciales?: ValoresProyecto;
  textoBoton: string;
  // Usuarios activos con rol Supervisor de la empresa. No obligatorio.
  supervisoresDisponibles?: { id: string; nombre: string }[];
  // Catálogo de clientes de obra (diciembre 2026).
  clientesDisponibles?: { id: string; nombre: string; razonSocial: string | null }[];
  // Solo aplica en modo "editar" — el proyecto ya tiene información
  // contractual y ya tenía un esquema definido: no se puede volver a tocar
  // (sección 4 del rediseño, agosto 2026).
  esquemaBloqueado?: boolean;
  // Solo aplica en modo "editar" — el proyecto todavía no tiene esquema pero
  // ya tiene información contractual (ej. Mississippi, Proyecto Prueba 1):
  // asignar uno es la última oportunidad de corregirlo, así que exige
  // confirmación explícita antes de guardar (sección 3 del rediseño).
  requiereConfirmacionEsquema?: boolean;
  // Vista privada (ADMIN/DIRECTOR con Vista Privada activa, nunca
  // Supervisor/Master) — gatea el %Utilidad/%Administración privado, que es
  // información privada. Independiente de esquemaBloqueado.
  puedeVerPrivado?: boolean;
  // null = el usuario no puede consultar ni editar la Administración interna
  // (solo Administrador/Director): la sección no se muestra ni se envía.
  administracionInterna?: AdministracionInternaFormulario | null;
}) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(
    action,
    undefined
  );
  const [tipo, setTipo] = useState(valoresIniciales?.tipo ?? "FORMAL");
  const [esquema, setEsquema] = useState(valoresIniciales?.esquemaContractual ?? "");
  const [confirmado, setConfirmado] = useState(false);

  const esquemaEsObligatorio = modo === "crear" && tipo === "FORMAL";
  const mostrarConfirmacion = requiereConfirmacionEsquema && esquema !== "";
  // Gastos de Empresa (Oficina) no es una obra: sin supervisor ni reparto de
  // administración de estimaciones.
  const esObra = tipo !== "OFICINA";

  return (
    <form action={formAction} className="space-y-6">
      <Seccion titulo="Datos del proyecto" primera>
        <div className="sm:col-span-2 lg:col-span-2">
          <Campo label="Nombre" name="nombre" required defaultValue={valoresIniciales?.nombre} />
        </div>

        <div>
          <Etiqueta>Tipo</Etiqueta>
          <select name="tipo" value={tipo} onChange={(e) => setTipo(e.target.value)} className={CAMPO_CLASE}>
            {TIPOS.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </div>

        <CampoCliente
          clientes={clientesDisponibles}
          clienteObraId={valoresIniciales?.clienteObraId ?? null}
          clienteTexto={valoresIniciales?.clienteTexto ?? null}
        />
        <Campo label="Ubicación" name="ubicacion" defaultValue={valoresIniciales?.ubicacion ?? undefined} />
        <Campo
          label="Número de contrato"
          name="numeroContrato"
          defaultValue={valoresIniciales?.numeroContrato ?? undefined}
        />

        {esObra && (
          <div>
            <Etiqueta>Supervisor responsable</Etiqueta>
            <select
              name="supervisorUsuarioId"
              defaultValue={valoresIniciales?.supervisorUsuarioId ?? ""}
              className={CAMPO_CLASE}
            >
              <option value="">Sin asignar</option>
              {supervisoresDisponibles.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nombre}
                </option>
              ))}
            </select>
            <p className="mt-1.5 text-xs text-[var(--muted)]">
              Aparece en las estimaciones de contratista generadas para este proyecto.
            </p>
          </div>
        )}

        <Campo
          label="Fecha de inicio"
          name="fechaInicio"
          type="date"
          defaultValue={valoresIniciales?.fechaInicio ?? undefined}
        />
        <CampoFechaOpcional
          label="Fecha estimada de término"
          name="fechaEstimadaTermino"
          defaultValue={valoresIniciales?.fechaEstimadaTermino ?? null}
        />
      </Seccion>

      <Seccion titulo="Contrato General">
        <div>
          <Etiqueta>
            Esquema contractual
            {esquemaEsObligatorio && <span className="text-red-600"> *</span>}
          </Etiqueta>

          {esquemaBloqueado ? (
            <>
              <p className="rounded-lg border border-[var(--border)] bg-black/[0.02] px-3.5 py-2.5 text-sm text-[var(--foreground)]">
                {ESQUEMA_LABEL[esquema] ?? "Sin definir"}
              </p>
              <p className="mt-1.5 text-xs text-[var(--muted)]">
                El esquema contractual no puede modificarse porque el proyecto ya tiene información
                contractual registrada.
              </p>
              <input type="hidden" name="esquemaContractual" value={esquema} />
            </>
          ) : (
            <select
              name="esquemaContractual"
              value={esquema}
              required={esquemaEsObligatorio}
              onChange={(e) => {
                setEsquema(e.target.value);
                setConfirmado(false);
              }}
              className={CAMPO_CLASE}
            >
              {ESQUEMAS.map((e) => (
                <option key={e.value} value={e.value}>
                  {e.label}
                </option>
              ))}
            </select>
          )}
        </div>

        {puedeVerPrivado && esquema === "PRECIO_ALZADO" && (
          <Campo
            label="% Utilidad por default"
            name="porcentajeUtilidadDefault"
            type="number"
            defaultValue={valoresIniciales?.porcentajeUtilidadDefault ?? undefined}
          />
        )}
        {/* Sin gate de Vista Privada — el % Administración lo usa también el
            motor operativo (Cliente normal), y el cliente sí puede verlo. */}
        {esquema === "ADMINISTRACION" && (
          <div>
            <Campo
              label="% Administración por default"
              name="porcentajeAdministracionDefault"
              type="number"
              defaultValue={valoresIniciales?.porcentajeAdministracionDefault ?? undefined}
            />
            <p className="mt-1.5 text-xs text-[var(--muted)]">
              Administración del contrato que se cobra en la estimación General.
            </p>
          </div>
        )}
        {puedeVerPrivado && esquema === "ADMINISTRACION" && (
          <div>
            <Campo
              label="% Administración privado"
              name="porcentajeAdministracionPrivadoDefault"
              type="number"
              defaultValue={valoresIniciales?.porcentajeAdministracionPrivadoDefault ?? undefined}
            />
            <p className="mt-1.5 text-xs text-[var(--muted)]">
              Vacío = usa el % Administración por default en Cliente Priv./Contrato General Privado.
            </p>
          </div>
        )}

        {mostrarConfirmacion && (
          <div className="enter rounded-lg border border-amber-200 bg-amber-50 p-3.5 sm:col-span-2 lg:col-span-3">
            <p className="text-sm text-amber-900">
              Este proyecto ya contiene información contractual. Una vez definido el esquema
              contractual no podrá modificarse de forma normal. Verifica que la selección sea
              correcta antes de continuar.
            </p>
            <label className="mt-2.5 flex items-center gap-2 text-sm text-amber-900">
              <input
                type="checkbox"
                name="confirmarEsquemaConDatos"
                required={mostrarConfirmacion}
                checked={confirmado}
                onChange={(e) => setConfirmado(e.target.checked)}
              />
              Confirmo que la selección es correcta.
            </label>
          </div>
        )}
      </Seccion>

      {administracionInterna && esObra && (
        <section className="border-t border-[var(--border)] pt-5">
          <TituloSeccion>Administración interna</TituloSeccion>
          <AdministracionInternaCampos datos={administracionInterna} />
        </section>
      )}

      <Seccion titulo="Descripción y notas">
        <div className="sm:col-span-2 lg:col-span-3">
          <Etiqueta>Descripción</Etiqueta>
          <textarea
            name="descripcion"
            rows={3}
            defaultValue={valoresIniciales?.descripcion ?? undefined}
            className={CAMPO_CLASE}
          />
        </div>
        <div className="sm:col-span-2 lg:col-span-3">
          <Etiqueta>Notas</Etiqueta>
          <textarea name="notas" rows={2} defaultValue={valoresIniciales?.notas ?? undefined} className={CAMPO_CLASE} />
        </div>
      </Seccion>

      {state?.error && (
        <p className="enter rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>
      )}

      <Button type="submit" disabled={pending}>
        {pending ? "Guardando…" : textoBoton}
      </Button>
    </form>
  );
}

function TituloSeccion({ children }: { children: React.ReactNode }) {
  return (
    <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">{children}</p>
  );
}

function Seccion({
  titulo,
  primera = false,
  children,
}: {
  titulo: string;
  primera?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section className={primera ? "" : "border-t border-[var(--border)] pt-5"}>
      <TituloSeccion>{titulo}</TituloSeccion>
      <div className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">{children}</div>
    </section>
  );
}

function Etiqueta({ children }: { children: React.ReactNode }) {
  return <label className="mb-1.5 block text-sm font-medium text-[var(--foreground)]">{children}</label>;
}

// Cliente de obra (diciembre 2026): se elige del catálogo o se da de alta aquí
// mismo con «+ Cliente nuevo». Ya no es texto libre.
const NUEVO_CLIENTE = "__nuevo__";

function CampoCliente({
  clientes,
  clienteObraId,
  clienteTexto,
}: {
  clientes: { id: string; nombre: string; razonSocial: string | null }[];
  clienteObraId: string | null;
  clienteTexto: string | null;
}) {
  const [valor, setValor] = useState(clienteObraId ?? "");
  const esNuevo = valor === NUEVO_CLIENTE;
  return (
    <div>
      <Etiqueta>Cliente</Etiqueta>
      <input type="hidden" name="clienteObraId" value={esNuevo ? "" : valor} />
      <select value={valor} onChange={(e) => setValor(e.target.value)} className={CAMPO_CLASE}>
        <option value="">Sin cliente</option>
        {clientes.map((c) => (
          <option key={c.id} value={c.id}>
            {c.razonSocial ? `${c.nombre} · ${c.razonSocial}` : c.nombre}
          </option>
        ))}
        <option value={NUEVO_CLIENTE}>+ Cliente nuevo…</option>
      </select>
      {esNuevo && (
        <div className="mt-2 space-y-2">
          <Input name="clienteNuevoNombre" placeholder="Nombre (ej. Miguel Pérez)" required autoFocus />
          <Input name="clienteNuevoRazonSocial" placeholder="Empresa o razón social (opcional)" />
        </div>
      )}
      {!valor && clienteTexto && (
        <p className="mt-1.5 text-xs text-[var(--muted)]">
          Antes decía «{clienteTexto}». Elige el cliente del catálogo.
        </p>
      )}
    </div>
  );
}

function Campo({
  label,
  name,
  defaultValue,
  required,
  type = "text",
}: {
  label: string;
  name: string;
  defaultValue?: string;
  required?: boolean;
  type?: string;
}) {
  return (
    <div>
      <Etiqueta>{label}</Etiqueta>
      <Input
        name={name}
        defaultValue={defaultValue}
        required={required}
        type={type}
        step={type === "number" ? "any" : undefined}
      />
    </div>
  );
}

// Por default se ve como "Sin definir" (no un input de fecha vacío) — clic
// para capturar una fecha real; un botón aparte regresa a "Sin definir" sin
// que el texto "Sin definir" se guarde nunca (cuando no está definida se
// manda un campo vacío, que ya se convierte a null en el server action).
function CampoFechaOpcional({
  label,
  name,
  defaultValue,
}: {
  label: string;
  name: string;
  defaultValue: string | null;
}) {
  const [definida, setDefinida] = useState(Boolean(defaultValue));
  const [valor, setValor] = useState(defaultValue ?? "");

  return (
    <div>
      <Etiqueta>{label}</Etiqueta>
      {definida ? (
        <div className="flex items-center gap-2">
          <Input type="date" name={name} value={valor} onChange={(e) => setValor(e.target.value)} className="flex-1" />
          <button
            type="button"
            onClick={() => {
              setDefinida(false);
              setValor("");
            }}
            className="shrink-0 text-xs text-[var(--muted)] transition-colors duration-150 ease-out hover:text-[var(--foreground)] hover:underline"
          >
            Sin definir
          </button>
        </div>
      ) : (
        <>
          <input type="hidden" name={name} value="" />
          <button
            type="button"
            onClick={() => setDefinida(true)}
            className="w-full rounded-lg border border-dashed border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-left text-sm text-[var(--muted)] transition-colors duration-150 ease-out hover:border-[var(--brand)] hover:text-[var(--foreground)]"
          >
            Sin definir
          </button>
        </>
      )}
    </div>
  );
}
