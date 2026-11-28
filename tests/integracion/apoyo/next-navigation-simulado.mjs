// Sustituto de "next/navigation" para cargar lib/server/auth/dal.ts fuera del
// empaquetador de Next (que en producción la resuelve a su variante de
// servidor). Las rutas API probadas no navegan; si algo lo intentara, falla.
export function redirect(destino) {
  throw new Error(`redirect(${destino}) no esperado en una ruta API`);
}
export function permanentRedirect(destino) {
  throw new Error(`permanentRedirect(${destino}) no esperado en una ruta API`);
}
export function notFound() {
  throw new Error("notFound() no esperado en una ruta API");
}
