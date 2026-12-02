/**
 * Valores recordados de los prompts numéricos, como el CAD clásico: cada comando ofrece entre
 * `< >` el último valor usado en la sesión y Enter lo repite. La clave identifica comando y prompt
 * (`EXTRUDE.height`) o usa el nombre de la variable del CAD clásico cuando existe (`CIRCLERAD`). Vive en la
 * sesión (no se guarda en el dibujo); `TEXTSIZE` es la excepción y vive en el documento.
 */
const memory = new Map<string, number>()

export function recall(key: string): number | undefined {
  return memory.get(key)
}

export function remember(key: string, value: number): void {
  if (Number.isFinite(value)) memory.set(key, value)
}

/** Copia de los valores recordados (la vista previa del agente los devuelve como estaban). */
export function memorySnapshot(): Map<string, number> {
  return new Map(memory)
}

/** Vuelve a los valores de una copia de `memorySnapshot`. */
export function restoreMemory(saved: Map<string, number>): void {
  memory.clear()
  for (const [k, v] of saved) memory.set(k, v)
}

/** Olvida todo (tests). */
export function resetMemory(): void {
  memory.clear()
}
