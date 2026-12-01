// Sustituto de "next/cache" para llamar Server Actions reales fuera de una
// petición de Next: revalidar no aplica en las pruebas.
export const revalidatePath = () => {};
export const revalidateTag = () => {};
export const updateTag = () => {};
export const refresh = () => {};
