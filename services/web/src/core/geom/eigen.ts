/** Autovalores y autovectores de una matriz simétrica de cualquier tamaño (Jacobi). `vectors[i]` es el de `values[i]`. */
export function symEigen(a: readonly (readonly number[])[]): { values: number[]; vectors: number[][] } {
  const n = a.length
  const m = a.map((r) => [...r])
  const v = m.map((_, i) => m.map((__, j) => (i === j ? 1 : 0)))
  /** Gira las columnas `p` y `q`. */
  const turn = (x: number[][], p: number, q: number, cs: number, sn: number): void => {
    for (const row of x) [row[p], row[q]] = [cs * row[p] - sn * row[q], sn * row[p] + cs * row[q]]
  }
  for (let sweep = 0; sweep < 50; sweep++) {
    let [off, size] = [0, 1e-300]
    for (let i = 0; i < n; i++) for (let j = i; j < n; j++) {
      if (i === j) size += Math.abs(m[i][i])
      else off += Math.abs(m[i][j])
    }
    if (off < 1e-14 * size) break
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
      if (Math.abs(m[p][q]) < 1e-300) continue
      const th = (m[q][q] - m[p][p]) / (2 * m[p][q])
      const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1))
      const cs = 1 / Math.sqrt(t * t + 1)
      const sn = t * cs
      turn(m, p, q, cs, sn)
      const [mp, mq] = [m[p], m[q]]
      m[p] = mp.map((x, k) => cs * x - sn * mq[k])
      m[q] = mp.map((x, k) => sn * x + cs * mq[k])
      turn(v, p, q, cs, sn)
    }
  }
  return { values: m.map((r, i) => r[i]), vectors: m.map((_, j) => v.map((r) => r[j])) }
}
