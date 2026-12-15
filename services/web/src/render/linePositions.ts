/**
 * Posiciones de un lote de líneas ya relativas al origen de lo dibujado, en un `Float32Array` que crece.
 * Antes se juntaban en un `number[]` (8 bytes por número, copiado al crecer) y al final se pasaban a `Float32Array`
 * restando el origen: con cientos de miles de objetos eran cientos de MB de basura por redibujo. La resta es la misma
 * (en doble, guardada en simple): el resultado es idéntico.
 */
export class LinePositions {
  private a: Float32Array
  /** Cantidad de números (3 por vértice). */
  length = 0

  constructor(
    private readonly ox: number,
    private readonly oy: number,
    private readonly oz: number,
    capacity = 1536,
  ) {
    this.a = new Float32Array(capacity)
  }

  private room(k: number): void {
    if (this.length + k <= this.a.length) return
    let m = this.a.length * 2
    while (m < this.length + k) m *= 2
    const b = new Float32Array(m)
    b.set(this.a.subarray(0, this.length))
    this.a = b
  }

  /** Agrega coordenadas del dibujo (x, y, z seguidas; siempre de a vértices enteros). */
  push(...v: number[]): void {
    this.room(v.length)
    const a = this.a
    let j = this.length
    for (let i = 0; i < v.length; i++, j++) {
      const c = j % 3
      a[j] = v[i] - (c === 0 ? this.ox : c === 1 ? this.oy : this.oz)
    }
    this.length = j
  }

  /** Los tramos de un recorrido de `n` puntos (x, y, z seguidos en `q`): cada punto con el siguiente. */
  path(q: ArrayLike<number>, n: number): void {
    if (n < 2) return
    this.room((n - 1) * 6)
    const a = this.a
    const { ox, oy, oz } = this
    let j = this.length
    for (let i = 0; i + 1 < n; i++) {
      const k = 3 * i
      a[j] = q[k] - ox
      a[j + 1] = q[k + 1] - oy
      a[j + 2] = q[k + 2] - oz
      a[j + 3] = q[k + 3] - ox
      a[j + 4] = q[k + 4] - oy
      a[j + 5] = q[k + 5] - oz
      j += 6
    }
    this.length = j
  }

  /** Las posiciones (sin el lugar libre del final si sobra más de un cuarto: no queda memoria de más en la placa). */
  view(): Float32Array {
    return this.a.length > this.length * 1.25 ? this.a.slice(0, this.length) : this.a.subarray(0, this.length)
  }
}
