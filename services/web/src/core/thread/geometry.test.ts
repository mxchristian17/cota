import { describe, expect, it } from 'vitest'
import { buildTopology } from '../editing/topology'
import { cylinderOfFace } from './geometry'

/** La pared de un agujero como la entrega el núcleo exacto: coordenadas de 32 bits, `n` tramos y dos alturas. */
function wall(cx: number, cy: number, r: number, n: number): Float32Array {
  const at = (i: number, z: number): number[] => [cx + r * Math.cos((2 * Math.PI * i) / n), cy + r * Math.sin((2 * Math.PI * i) / n), z]
  const out: number[] = []
  for (let i = 0; i < n; i++) out.push(...at(i, 0), ...at(i, 20), ...at(i + 1, 0), ...at(i + 1, 0), ...at(i, 20), ...at(i + 1, 20))
  return new Float32Array(out)
}

describe('la cara cilíndrica de una malla de 32 bits', () => {
  it('se reconoce en cualquier lugar y con cualquier radio', () => {
    const lost: string[] = []
    for (const [x, y] of [[35, -15], [0, 10], [-35, -15], [1234.5, 876.25]])
      for (let r = 1; r < 14; r += 0.45) {
        const topo = buildTopology(wall(x, y, r, 63), new Uint32Array(126))
        const c = topo.faceCount === 1 ? cylinderOfFace(topo, 0) : null
        const ok = c && Math.abs(c.radius - r) < 2e-4 * r && Math.hypot(c.a[0] - x, c.a[1] - y) < 2e-4 * r
        if (!ok) lost.push(`${x},${y} r${r.toFixed(2)}: ${topo.faceCount} caras, ${JSON.stringify(c)}`)
      }
    expect(lost).toEqual([])
  })
})
