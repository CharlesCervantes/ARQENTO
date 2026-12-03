// Cargador para scripts de mantenimiento que importan servicios del servidor
// fuera de Next: con la condición react-server, lucide-react (íconos que se
// arrastran de forma transitiva desde catálogos) truena al importarse. Se
// sustituye por el mismo stub de las pruebas. Uso: --import ./scripts/mantenimiento/sin-iconos.mjs
import { registerHooks } from "node:module";

const stubLucide = new URL("../../tests/setup/lucide-stub.cjs", import.meta.url).href;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "lucide-react") return { url: stubLucide, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});
