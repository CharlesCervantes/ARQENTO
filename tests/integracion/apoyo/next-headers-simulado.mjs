// Sustituto de "next/headers" para probar los handlers reales de las rutas
// (app/api/**/route.ts) fuera de una petición de Next. Lo registra
// sesion-simulada.ts. Las cookies viven en memoria del proceso de la prueba.
const almacen = (globalThis.__cookiesDePrueba ??= new Map());

export async function cookies() {
  return {
    get: (nombre) => (almacen.has(nombre) ? { name: nombre, value: almacen.get(nombre) } : undefined),
    set: (nombre, valor) => void almacen.set(nombre, valor),
    delete: (nombre) => void almacen.delete(nombre),
    has: (nombre) => almacen.has(nombre),
  };
}

export async function headers() {
  return new Headers();
}
