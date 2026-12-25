import { solidMesh } from '../render/csg'
import type { SolidProps } from '../core/document/types'

/** Volumen de un sólido por su malla (la suma de tetraedros con el origen). */
export function solidVolume(p: SolidProps): number {
  const { vertices, faces } = solidMesh(p)
  let v = 0
  for (const f of faces)
    for (let i = 1; i + 1 < f.length; i++) {
      const [a, b, c] = [vertices[f[0]], vertices[f[i]], vertices[f[i + 1]]]
      v += a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])
    }
  return Math.abs(v / 6)
}
