// Sesión real (fila Sesion + cookie) para llamar a los handlers de las rutas
// API tal como los invoca Next: verifySession → getUsuarioActual → BD.
// Solo sustituye "next/headers" (cookies, en memoria) y "next/navigation"
// (redirect, que la ruta API no usa) — el resto es el código real.
//
// IMPORTANTE: el gancho debe registrarse ANTES de que se resuelva cualquier
// módulo que importe "next/headers" (lib/server/session.ts). Por eso las
// pruebas importan este archivo primero y cargan las rutas y los servicios
// con import() dinámico después.
import { registerHooks } from "node:module";
import { createHash, randomBytes } from "node:crypto";
import { db } from "@/lib/server/db";
import { SESSION_COOKIE_NAME } from "@/lib/auth-constants";

const stubHeaders = new URL("./next-headers-simulado.mjs", import.meta.url).href;
const stubNavigation = new URL("./next-navigation-simulado.mjs", import.meta.url).href;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "next/headers") return { url: stubHeaders, shortCircuit: true };
    if (specifier === "next/navigation") return { url: stubNavigation, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

const almacen = ((globalThis as { __cookiesDePrueba?: Map<string, string> }).__cookiesDePrueba ??= new Map());

export async function iniciarSesionSimulada(usuarioId: string) {
  const token = randomBytes(32).toString("base64url");
  await db.sesion.create({
    data: { usuarioId, tokenHash: createHash("sha256").update(token).digest("hex"), expiraEn: new Date(Date.now() + 3_600_000) },
  });
  almacen.set(SESSION_COOKIE_NAME, token);
}

export function cerrarSesionSimulada() {
  almacen.delete(SESSION_COOKIE_NAME);
}
