import { NextResponse } from "next/server";
import * as z from "zod";
import { verifySession } from "@/lib/server/auth/dal";
import {
  obtenerProyectoParaRespuesta,
  editarProyecto,
  SinPermisoError,
  ProyectoNoEncontradoError,
} from "@/lib/server/control-de-obra/proyectos";

export async function GET(
  _request: Request,
  ctx: RouteContext<"/api/control-de-obra/proyectos/[id]">
) {
  const usuario = await verifySession();
  if (!usuario) {
    return NextResponse.json({ error: "No autenticado." }, { status: 401 });
  }
  const { id } = await ctx.params;

  // Proyección explícita: los campos de la capa privada solo llegan con
  // puedeVerContratoGeneralPrivado (ver obtenerProyectoParaRespuesta).
  try {
    const proyecto = await obtenerProyectoParaRespuesta(usuario, id);
    return NextResponse.json({ proyecto });
  } catch (error) {
    if (error instanceof ProyectoNoEncontradoError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    throw error;
  }
}

export async function PATCH(
  request: Request,
  ctx: RouteContext<"/api/control-de-obra/proyectos/[id]">
) {
  const usuario = await verifySession();
  if (!usuario) {
    return NextResponse.json({ error: "No autenticado." }, { status: 401 });
  }
  const { id } = await ctx.params;
  const body = await request.json().catch(() => null);

  try {
    await editarProyecto(usuario, id, body);
    // Misma proyección que GET: editarProyecto devuelve la fila completa.
    const proyecto = await obtenerProyectoParaRespuesta(usuario, id);
    return NextResponse.json({ proyecto });
  } catch (error) {
    if (error instanceof SinPermisoError) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    if (error instanceof ProyectoNoEncontradoError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.issues[0]?.message ?? "Datos inválidos." },
        { status: 400 }
      );
    }
    throw error;
  }
}
