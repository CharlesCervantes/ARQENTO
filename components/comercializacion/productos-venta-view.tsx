"use client";

import { useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, Thead, Th, Tr, Td } from "@/components/ui/table";
import { precioEnLista, type ListaPrecio } from "@/lib/comercializacion/listas-precio";
import type { ProductoParaVenta } from "@/lib/server/comercializacion/productos";
import { coincideBusqueda } from "./productos-comun";
import { PrecioLista } from "./precios-lista";

// Vista del vendedor: solo productos activos con sus precios de venta en las
// tres listas. El tipo ProductoParaVenta no tiene campos privados — el
// servidor no los envía.
export function ProductosVentaView({ productos, listas }: { productos: ProductoParaVenta[]; listas: ListaPrecio[] }) {
  const [busqueda, setBusqueda] = useState("");
  const visibles = useMemo(() => productos.filter((p) => coincideBusqueda(p, busqueda)), [productos, busqueda]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold text-[var(--foreground)]">Productos</h1>
        <p className="mt-1 text-sm text-[var(--muted)]">
          Catálogo de venta autorizado por administración. Precios sin IVA; en cada cotización eliges la lista de precio y si lleva IVA.
        </p>
      </div>

      <Input
        type="search"
        placeholder="Buscar por código o descripción"
        value={busqueda}
        onChange={(e) => setBusqueda(e.target.value)}
        className="sm:max-w-sm"
        aria-label="Buscar productos"
      />

      {productos.length === 0 ? (
        <Card className="p-6 text-sm text-[var(--muted)]">Todavía no hay productos activos en el catálogo.</Card>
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
            </tr>
          </Thead>
          <tbody>
            {visibles.map((p) => (
              <Tr key={p.id}>
                <Td className="font-medium whitespace-nowrap">{p.codigo}</Td>
                <Td>{p.descripcion}</Td>
                <Td className="whitespace-nowrap">{p.unidad}</Td>
                {listas.map((l) => (
                  <Td key={l.posicion} className="text-right whitespace-nowrap">
                    <PrecioLista precio={precioEnLista(p, l.posicion)} />
                  </Td>
                ))}
              </Tr>
            ))}
          </tbody>
        </Table>
      )}
    </div>
  );
}
