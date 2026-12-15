/**
 * Posiciones de un lote de líneas ya relativas al origen de lo dibujado, en un `Float32Array` que crece.
 * Antes se juntaban en un `number[]` (8 bytes por número, copiado al crecer) y al final se pasaban a `Float32Array`
 * restando el origen: con cientos de miles de objetos eran cientos de MB de basura por redibujo. La resta es la misma
 * (en doble, guardada en simple): el resultado es idéntico.
 */
export class LinePositions {
  /** Trozo en curso: crece al doble hasta `chunk`; lleno, pasa a `full` y empieza otro. */
  private a: Float32Array
  /** Cantidad de números del trozo en curso. */
  private n = 0
  /** Trozos llenos (exactos). Sin copiarlos al crecer: con 100 mil objetos elegidos doblar costaba 200 ms. */
  private readonly full: Float32Array[] = []
  private before = 0

  constructor(
    private readonly ox: number,
    private readonly oy: number,
    private readonly oz: number,
    capacity = 1536,
    private readonly chunk = 1 << 20,
  ) {
    this.a = new Float32Array(Math.min(capacity, chunk))
  }

  /** Cantidad de números (3 por vértice). */
  get length(): number {
    return this.before + this.n
  }

  /** Lugar para `k` números seguidos en el trozo en curso. */
  private room(k: number): void {
    if (this.n + k <= this.a.length) return
    if (this.a.length < this.chunk || this.n === 0) {
      let m = this.a.length * 2
      while (m < this.n + k) m *= 2
      const b = new Float32Array(Math.max(Math.min(m, this.chunk), this.n + k))
      b.set(this.a.subarray(0, this.n))
      this.a = b
      return
    }
    this.full.push(this.a.subarray(0, this.n))
    this.before += this.n
    this.n = 0
    this.a = new Float32Array(Math.max(this.chunk, k))
  }

  /** Agrega coordenadas del dibujo (x, y, z seguidas; siempre de a vértices enteros). */
  push(...v: number[]): void {
    this.room(v.length)
    const a = this.a
    let j = this.n
    for (let i = 0; i < v.length; i++, j++) {
      const c = (this.before + j) % 3 // x, y o z según la posición en todo el lote (un trozo puede cortar un vértice)
      a[j] = v[i] - (c === 0 ? this.ox : c === 1 ? this.oy : this.oz)
    }
    this.n = j
  }

  /** Agrega coordenadas del dibujo ya juntas (x, y, z seguidas), como `push` sin pasarlas como argumentos sueltos. */
  flat(q: ArrayLike<number>): void {
    const k = q.length
    if (!k) return
    this.room(k)
    const a = this.a
    const o = [this.ox, this.oy, this.oz]
    const c0 = (this.before + this.n) % 3
    let j = this.n
    for (let i = 0; i < k; i++, j++) a[j] = q[i] - o[(c0 + i) % 3]
    this.n = j
  }

  /** Agrega posiciones ya relativas al origen (lo armado de un tramo que se conserva), tal cual. */
  raw(src: Float32Array): void {
    if (!src.length) return
    this.room(src.length)
    this.a.set(src, this.n)
    this.n += src.length
  }

  /** Los tramos de un recorrido de `n` puntos (x, y, z seguidos en `q`): cada punto con el siguiente. */
  path(q: ArrayLike<number>, n: number): void {
    if (n < 2) return
    this.room((n - 1) * 6)
    const a = this.a
    const { ox, oy, oz } = this
    let j = this.n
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
    this.n = j
  }

  /**
   * Las posiciones, seguidas: con un solo trozo, sin el lugar libre del final si sobra más de un cuarto (no queda
   * memoria de más en la placa); con varios, una copia exacta.
   */
  view(): Float32Array {
    if (!this.full.length) return this.a.length > this.n * 1.25 ? this.a.slice(0, this.n) : this.a.subarray(0, this.n)
    const out = new Float32Array(this.length)
    let o = 0
    for (const f of this.full) {
      out.set(f, o)
      o += f.length
    }
    out.set(this.a.subarray(0, this.n), o)
    return out
  }
}
