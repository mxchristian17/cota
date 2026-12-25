import type { Vec3 } from '../math'
import { symEigen } from './eigen'
import { vadd, vcross, vdot, vlen, vnorm, vscale, vsub } from './vec3'

/** Una superficie de revolución: su eje y un punto de él; en una esfera, el centro. */
export interface RoundFit {
  axis: Vec3
  at: Vec3
  sphere: boolean
}

/**
 * El eje de una cara de revolución. En una superficie así todas las rectas normales cortan al eje: de ahí sale, sin tener
 * que probar por separado cada tipo de superficie.
 */
export function fitRound(p: readonly Vec3[], normals: readonly Vec3[]): RoundFit | null {
  const n = p.length
  const mean = vscale(p.reduce(vadd, [0, 0, 0]), 1 / n)
  const scale = Math.max(...p.map((q) => vlen(vsub(q, mean))))
  if (!(scale > 0)) return null
  const P = p.map((q) => vscale(vsub(q, mean), 1 / scale))
  const back = (axis: Vec3, at: Vec3, sphere = false): RoundFit => ({ axis: upright(axis), at: vadd(mean, vscale(at, scale)), sphere })

  const c = nearest(P, normals)
  if (c && same(P.map((q) => vlen(vsub(q, c))), 0.005) && normals.every((v, i) => Math.abs(vdot(v, vnorm(vsub(P[i], c)))) > 0.998)) return back(ballAxis(normals), c, true)

  const flat = smallest(normals)
  if (flat.value < 1e-5) {
    // Las normales no salen de un plano: un cilindro, o el costado de un perfil cualquiera.
    const a = flat.vector as Vec3
    return c && same(P.map((q) => rhoOf(q, c, a)), 0.005) ? back(a, c) : null
  }
  const x = smallest(P.map((q, i) => [...vcross(q, normals[i]), ...normals[i]])).vector
  const [a, m] = [x.slice(0, 3) as Vec3, x.slice(3) as Vec3]
  const l = vlen(a)
  if (l < 1e-3) return null
  const axis = vscale(a, 1 / l)
  if (Math.abs(vdot(axis, m)) / l > 0.02) return null // avanza al girar: una rosca
  const at = vscale(vcross(a, m), 1 / (l * l))
  const far = Math.max(...P.map((q) => rhoOf(q, at, axis)))
  const off = P.filter((q, i) => Math.abs(vdot(normals[i], vcross(axis, vsub(q, at)))) > 0.03 * far).length
  return off <= 0.03 * n && far < 50 ? back(axis, at) : null
}

/** Un cilindro por sus facetas: todas miran perpendicular al eje, y sus vértices caen en un círculo. Sirve aunque la malla sea irregular. */
export function fitCylinder(p: readonly Vec3[], facets: readonly Vec3[]): RoundFit | null {
  const { value, vector } = smallest(facets)
  if (value > 1e-6) return null
  const axis = vector as Vec3
  const mean = vscale(p.reduce(vadd, [0, 0, 0]), 1 / p.length)
  const u = vnorm(vcross(axis, Math.abs(axis[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]))
  const v = vcross(axis, u)
  // El círculo que mejor pasa por los puntos, vistos desde el eje: x² + y² = 2·cx·x + 2·cy·y + k, desde su promedio.
  const q = p.map((w) => [vdot(vsub(w, mean), u), vdot(vsub(w, mean), v)])
  let [xx, xy, yy, xz, yz, zz] = [0, 0, 0, 0, 0, 0]
  for (const [x, y] of q) {
    const z = x * x + y * y
    ;[xx, xy, yy, xz, yz, zz] = [xx + x * x, xy + x * y, yy + y * y, xz + x * z, yz + y * z, zz + z]
  }
  const det = xx * yy - xy * xy
  if (!(det > 1e-12 * zz * zz)) return null
  const c = [(xz * yy - yz * xy) / (2 * det), (yz * xx - xz * xy) / (2 * det)]
  const at = vadd(mean, vadd(vscale(u, c[0]), vscale(v, c[1])))
  return same(p.map((w) => rhoOf(w, at, axis)), 0.01) ? { axis: upright(axis), at, sphere: false } : null
}

/** El punto más cercano a todas las rectas normales: el centro de una esfera, o un punto del eje de un cilindro. */
export function nearest(P: readonly Vec3[], N: readonly Vec3[]): Vec3 | null {
  const A = [0, 0, 0].map(() => [0, 0, 0])
  const b = [0, 0, 0]
  P.forEach((p, i) => {
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
      const v = (r === c ? 1 : 0) - N[i][r] * N[i][c]
      A[r][c] += v / P.length
      b[r] += (v * p[c]) / P.length
    }
  })
  const { values, vectors } = symEigen(A)
  if (Math.min(...values) < 1e-6) return null // todas las normales iguales
  return vectors.reduce<Vec3>((s, v, i) => vadd(s, vscale(v as Vec3, vdot(v as Vec3, b as Vec3) / values[i])), [0, 0, 0])
}

/** Autovector del menor autovalor de Σ w·wᵀ. */
function smallest(rows: readonly (readonly number[])[]): { value: number; vector: number[] } {
  const k = rows[0].length
  const M = Array.from({ length: k }, () => new Array<number>(k).fill(0))
  for (const w of rows) for (let r = 0; r < k; r++) for (let c = 0; c < k; c++) M[r][c] += (w[r] * w[c]) / rows.length
  const { values, vectors } = symEigen(M)
  const i = values.indexOf(Math.min(...values))
  return { value: values[i], vector: vectors[i] }
}

export const same = (v: readonly number[], tol: number): boolean => {
  const [lo, hi] = [Math.min(...v), Math.max(...v)]
  return hi - lo <= tol * hi
}
export const rhoOf = (p: Vec3, at: Vec3, axis: Vec3): number => vlen(vcross(axis, vsub(p, at)))

/** Media esfera (la punta de un perno) gira sobre el eje que pasa por su polo; una entera, sobre el vertical. */
function ballAxis(N: readonly Vec3[]): Vec3 {
  const m = vscale(N.reduce(vadd, [0, 0, 0]), 1 / N.length)
  return vlen(m) > 0.1 ? vnorm(m) : [0, 1, 0]
}

/** Un eje apunta para el lado positivo, y si está casi derecho, derecho del todo: las piezas a escuadra dan números redondos. */
export function upright(a: Vec3): Vec3 {
  const k = [0, 1, 2].reduce((m, i) => (Math.abs(a[i]) > Math.abs(a[m]) + 1e-9 ? i : m), 0)
  if (Math.abs(a[k]) > 0.999999) return [0, 1, 2].map((i) => (i === k ? 1 : 0)) as Vec3
  return a[k] < 0 ? vscale(a, -1) : a
}
