/** Une filas iguales (redondeadas a `step`): devuelve el número de cada fila y cuántas distintas hay. */
export function weldRows(rows: number, cols: number, at: (row: number, col: number) => number): { ids: Uint32Array; first: Uint32Array; count: number } {
  let cap = 16
  while (cap < rows * 2) cap *= 2
  const table = new Int32Array(cap).fill(-1)
  const ids = new Uint32Array(rows)
  const first = new Uint32Array(rows)
  const q = new Int32Array(rows * cols)
  let count = 0
  for (let r = 0; r < rows; r++) {
    let h = 2166136261
    for (let c = 0; c < cols; c++) {
      const v = Math.round(at(r, c)) | 0
      q[r * cols + c] = v
      h = Math.imul(h ^ v, 16777619)
      h ^= h >>> 15
    }
    let slot = (h >>> 0) & (cap - 1)
    for (;;) {
      const id = table[slot]
      if (id < 0) {
        table[slot] = count
        first[count] = r
        ids[r] = count++
        break
      }
      const o = first[id] * cols
      let same = true
      for (let c = 0; c < cols && same; c++) same = q[o + c] === q[r * cols + c]
      if (same) {
        ids[r] = id
        break
      }
      slot = (slot + 1) & (cap - 1)
    }
  }
  return { ids, first: first.slice(0, count), count }
}
