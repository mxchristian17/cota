/**
 * Puntos (x, y, z seguidos) en un `Float64Array` que se reusa y crece: el recorrido de cada objeto al armar los lotes
 * del dibujo, sin un arreglo ni un objeto por punto.
 */
export class Coords {
  a = new Float64Array(768)
  /** Cantidad de números (3 por punto). */
  n = 0

  /** Vacía sin soltar la memoria. */
  clear(): void {
    this.n = 0
  }

  push3(x: number, y: number, z: number): void {
    if (this.n + 3 > this.a.length) {
      const b = new Float64Array(this.a.length * 2)
      b.set(this.a)
      this.a = b
    }
    const a = this.a
    const i = this.n
    a[i] = x
    a[i + 1] = y
    a[i + 2] = z
    this.n = i + 3
  }

  /** Cantidad de puntos. */
  get points(): number {
    return this.n / 3
  }
}
