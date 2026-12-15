/**
 * Forma de los tramos del redibujo por tramos: cuántos objetos expandidos lleva cada uno (`size`) y, si la
 * huella se toma sobre los objetos del dibujo, cada cuántos de ellos se corta (`step`). Tramos de una potencia de 2 de
 * objetos, como mínimo `CHUNK_MIN`, para que haya unos `CHUNK_COUNT`. Con histéresis: el tamaño y el paso anteriores se
 * mantienen mientras sigan dando una cantidad razonable de tramos, para que agregar o borrar objetos (copiar miles de
 * inserciones, deshacerlo) no cambie todos los tramos y obligue a rehacer el dibujo entero.
 */
export const CHUNK_MIN = 4096
export const CHUNK_COUNT = 32

export interface ChunkShape {
  size: number
  step: number
  /** true si `step` cuenta objetos del dibujo (inserciones), no expandidos. */
  own: boolean
}

/**
 * `n`: objetos expandidos; `srcLength`: objetos del dibujo si la huella va sobre ellos, o null si va sobre los
 * expandidos; `prev`: la forma anterior (o null).
 */
export function chunkShape(n: number, srcLength: number | null, prev: ChunkShape | null): ChunkShape {
  // Tamaño: el anterior mientras deje entre CHUNK_COUNT/4 y 2·CHUNK_COUNT tramos (o sea el mínimo).
  const prevCount = prev ? Math.ceil(n / prev.size) : 0
  const keepSize = !!prev && prevCount <= CHUNK_COUNT * 2 && (prev.size === CHUNK_MIN || prevCount >= CHUNK_COUNT / 4)
  const size = keepSize ? prev.size : Math.max(CHUNK_MIN, 2 ** Math.ceil(Math.log2(Math.ceil(n / CHUNK_COUNT))))
  if (srcLength === null || srcLength <= 0) return { size, step: size, own: false }
  // Paso sobre los objetos del dibujo: el anterior mientras dé entre un cuarto y 4 veces `size` objetos expandidos.
  const q = keepSize && prev.own ? prev.step : 0
  const per = (q * n) / srcLength
  const keepStep = q > 0 && Math.ceil(srcLength / q) <= CHUNK_COUNT * 2 && per >= size / 4 && per <= size * 4
  const step = keepStep ? q : Math.max(1, 2 ** Math.round(Math.log2((size * srcLength) / n)))
  return { size, step, own: true }
}
