import type { Vec3 } from '../math'
import type { JointDef, JointRef, JointType } from '../document/types'
import { isSimilarity, type Affine } from '../geom/affine'
import { vadd, vcross, vdot, vlen, vnorm, vscale, vsub } from '../geom/vec3'
import { arbitraryAxis } from '../ucs'
import { composeRigid, invertRigid, rigidPoint, rotationAbout, type Rigid } from '../editing/rigid'

/**
 * Solver de uniones de ensamble, puro: recibe la matriz de cada componente (inserción de primer nivel) y las
 * uniones, y devuelve las nuevas matrices y el estado de cada unión. Primero ubica en secuencia (cadenas y árboles,
 * exacto en las uniones de marco y con el mínimo movimiento en las restricciones) y después afina con
 * Levenberg–Marquardt (lazos y varias restricciones por pieza). Una unión que no se cumple está en conflicto; una cuyas
 * ecuaciones no suman rango, redundante.
 */

/** Pose de un componente: rotación propia y traslación, más su forma (escala uniforme `k` y simetría en Z del bloque). */
export interface CompPose {
  pose: Rigid
  k: number
  mirror: boolean
}

/** Valores que reemplazan los guardados en las uniones (un cuadro de una animación), por id de unión. */
export type DriveValues = Record<string, { angle?: number; offset?: number }>

export type JointState = 'ok' | 'redundant' | 'conflict' | 'invalid' | 'suppressed'

export interface JointStatus {
  state: JointState
  /** Mayor residuo (giros en radianes, distancias divididas por el tamaño del ensamble). */
  residual: number
  message?: string
}

export interface SolveInput {
  /** Matriz de cada componente, por id. */
  components: Map<string, Affine>
  joints: JointDef[]
  grounded: string[]
}

export interface SolveResult {
  /** Nuevas matrices de los componentes que se movieron. */
  moved: Map<string, Affine>
  status: Map<string, JointStatus>
  /** Componentes que quedaron fijos (los `grounded` y uno por grupo sin pieza fija). */
  fixed: string[]
}

export const FRAME_JOINTS: ReadonlySet<JointType> = new Set(['rigid', 'revolute', 'slider', 'cylindrical'])

/** Tolerancia de un residuo para dar una unión por cumplida. */
const TOL = 1e-7

const col = (m: Affine, c: number): Vec3 => [m[c], m[4 + c], m[8 + c]]

/** Pose de una matriz de inserción; null si no es una semejanza (escala no uniforme). */
export function poseOfAffine(m: Affine): CompPose | null {
  if (!isSimilarity(m)) return null
  const c0 = col(m, 0)
  const c1 = col(m, 1)
  const c2 = col(m, 2)
  const det = vdot(c0, vcross(c1, c2))
  const k = Math.cbrt(Math.abs(det))
  if (!(k > 1e-12)) return null
  const mirror = det < 0
  return {
    pose: {
      m: [vscale(c0, 1 / k), vscale(c1, 1 / k), vscale(c2, (mirror ? -1 : 1) / k)],
      t: [m[3], m[7], m[11]],
    },
    k,
    mirror,
  }
}

export function affineOfPose(p: CompPose): Affine {
  const cols = [vscale(p.pose.m[0], p.k), vscale(p.pose.m[1], p.k), vscale(p.pose.m[2], p.mirror ? -p.k : p.k)]
  const out: Affine = []
  for (let r = 0; r < 3; r++) out.push(cols[0][r], cols[1][r], cols[2][r], p.pose.t[r])
  return out
}

/** Marco de una referencia antes de la pose del componente (ya con su escala y simetría). */
function localFrame(ref: JointRef, c: CompPose): Rigid {
  const d = (v: Vec3): Vec3 => (c.mirror ? [v[0], v[1], -v[2]] : v)
  const z = vnorm(d(ref.z))
  const x = vnorm(d(arbitraryAxis(ref.z)))
  return { m: [x, vcross(z, x), z], t: vscale(d(ref.o), c.k) }
}

/** Marco de una referencia en el mundo: origen `t` y ejes `m` (X, Y, Z). */
export function worldFrame(ref: JointRef, c: CompPose): Rigid {
  return composeRigid(c.pose, localFrame(ref, c))
}

const translation = (v: Vec3): Rigid => ({
  m: [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
  t: v,
})
const FLIP: Rigid = {
  m: [
    [1, 0, 0],
    [0, -1, 0],
    [0, 0, -1],
  ],
  t: [0, 0, 0],
}
const rotZ = (a: number): Rigid => ({
  m: [
    [Math.cos(a), Math.sin(a), 0],
    [-Math.sin(a), Math.cos(a), 0],
    [0, 0, 1],
  ],
  t: [0, 0, 0],
})

/** Marco que tiene que tener la referencia de A en una unión de marco: `F_B · T(0,0,offset) · Rz(angle) · Rx(π)`. */
function frameTarget(j: JointDef, fb: Rigid): Rigid {
  const local = composeRigid(translation([0, 0, j.offset ?? 0]), composeRigid(rotZ(j.angle ?? 0), j.flip ? translation([0, 0, 0]) : FLIP))
  return composeRigid(fb, local)
}

/** Ángulo y desplazamiento actuales de una unión de marco (lo que hay que guardar para no mover la pieza). */
export function measureFrame(j: Pick<JointDef, 'flip'>, fa: Rigid, fb: Rigid): { angle: number; offset: number } {
  const q = composeRigid(composeRigid(invertRigid(fb), fa), j.flip ? translation([0, 0, 0]) : FLIP)
  return { angle: Math.atan2(q.m[0][1], q.m[0][0]), offset: q.t[2] }
}

type Role = 'plane' | 'line' | 'point' | 'dir'

/** Qué es cada referencia en una restricción (null: no sirve para ese tipo). */
export function roleOf(ref: JointRef, type: JointType): Role | null {
  if (type === 'angle') return ref.kind === 'point' ? null : 'dir'
  if (type === 'concentric') return ref.kind === 'axis' || ref.kind === 'circle' ? 'line' : null
  if (ref.kind === 'plane') return 'plane'
  if (ref.kind === 'axis') return type === 'coincident' ? 'line' : null
  return 'point'
}

const PAIRS: Record<string, ReadonlySet<string>> = {
  coincident: new Set(['plane-plane', 'point-plane', 'plane-point', 'point-point', 'line-line', 'point-line', 'line-point']),
  distance: new Set(['plane-plane', 'point-plane', 'plane-point', 'point-point']),
  concentric: new Set(['line-line']),
  angle: new Set(['dir-dir']),
}

/** Por qué una unión no se puede resolver con esas referencias (null si se puede). */
export function jointProblem(j: Pick<JointDef, 'type' | 'a' | 'b'>): string | null {
  if (FRAME_JOINTS.has(j.type)) return null
  const ra = roleOf(j.a.ref, j.type)
  const rb = roleOf(j.b.ref, j.type)
  if (ra && rb && PAIRS[j.type].has(`${ra}-${rb}`)) return null
  return `a ${j.type} constraint cannot join a ${j.a.ref.kind} and a ${j.b.ref.kind}`
}

/** Dos direcciones unitarias perpendiculares a `n`. */
function perp(n: Vec3): [Vec3, Vec3] {
  const u = arbitraryAxis(n)
  return [u, vcross(n, u)]
}

/** Giro mínimo (alrededor de `pivot`) que lleva la dirección `u` a `v`. */
function rotBetween(u: Vec3, v: Vec3, pivot: Vec3): Rigid {
  const c = Math.max(-1, Math.min(1, vdot(u, v)))
  const ax = vcross(u, v)
  if (vlen(ax) < 1e-14) return c > 0 ? translation([0, 0, 0]) : rotationAbout(pivot, perp(u)[0], Math.PI)
  return rotationAbout(pivot, ax, Math.acos(c))
}

const along = (v: Vec3, n: Vec3): Vec3 => vscale(n, vdot(v, n))
const across = (v: Vec3, n: Vec3): Vec3 => vsub(v, along(v, n))

/** Corrección rígida (en el mundo) que, aplicada a A, cumple la unión con B quieto, moviendo A lo mínimo. */
export function correction(j: JointDef, fa: Rigid, fb: Rigid): Rigid {
  if (FRAME_JOINTS.has(j.type)) return composeRigid(frameTarget(j, fb), invertRigid(fa))
  const ra = roleOf(j.a.ref, j.type)
  const rb = roleOf(j.b.ref, j.type)
  const [pa, za, pb, zb] = [fa.t, fa.m[2], fb.t, fb.m[2]]
  const off = j.type === 'distance' ? (j.offset ?? 0) : 0
  if (j.type === 'angle') {
    const cur = Math.acos(Math.max(-1, Math.min(1, vdot(za, zb))))
    const ax = vcross(za, zb)
    return rotationAbout(pa, vlen(ax) > 1e-14 ? ax : perp(za)[0], cur - (j.angle ?? 0))
  }
  if (ra === 'plane' && rb === 'plane') {
    const r = rotBetween(za, vscale(zb, j.flip ? 1 : -1), pa)
    const p = rigidPoint(r, pa)
    return composeRigid(translation(vscale(zb, off - vdot(vsub(p, pb), zb))), r)
  }
  if (ra === 'line' && rb === 'line') {
    const r = rotBetween(za, vscale(zb, j.flip ? -1 : 1), pa)
    return composeRigid(translation(vscale(across(vsub(rigidPoint(r, pa), pb), zb), -1)), r)
  }
  if (ra === 'point' && rb === 'plane') return translation(vscale(zb, off - vdot(vsub(pa, pb), zb)))
  if (ra === 'plane' && rb === 'point') return translation(vscale(za, vdot(vsub(pb, pa), za) - off))
  if (ra === 'point' && rb === 'line') return translation(vscale(across(vsub(pa, pb), zb), -1))
  if (ra === 'line' && rb === 'point') return translation(across(vsub(pb, pa), za))
  // Punto–punto: juntos, o a `offset` sobre la recta que los une.
  const d = vsub(pa, pb)
  const dir = vlen(d) > 1e-14 ? vnorm(d) : ([1, 0, 0] as Vec3)
  return translation(vsub(vadd(pb, vscale(dir, off)), pa))
}

/** Residuos de una unión (tantos como grados de libertad quita), con las distancias divididas por `L`. */
export function residuals(j: JointDef, fa: Rigid, fb: Rigid, L: number): number[] {
  if (FRAME_JOINTS.has(j.type)) {
    const t = frameTarget(j, fb)
    const rot = [0, 1, 2].map((i) => vcross(fa.m[i], t.m[i])).reduce(vadd)
    return [...vscale(rot, 0.5), ...vscale(vsub(fa.t, t.t), 1 / L)]
  }
  const ra = roleOf(j.a.ref, j.type)
  const rb = roleOf(j.b.ref, j.type)
  const [pa, za, pb, zb] = [fa.t, fa.m[2], fb.t, fb.m[2]]
  const off = j.type === 'distance' ? (j.offset ?? 0) : 0
  if (j.type === 'angle') return [vdot(za, zb) - Math.cos(j.angle ?? 0)]
  const [ub, vb] = perp(zb)
  if (ra === 'plane' && rb === 'plane') {
    const s = j.flip ? 1 : -1
    const dz = vsub(za, vscale(zb, s))
    return [vdot(dz, ub), vdot(dz, vb), (vdot(vsub(pa, pb), zb) - off) / L]
  }
  if (ra === 'line' && rb === 'line') {
    const dz = vsub(za, vscale(zb, j.flip ? -1 : 1))
    const dp = vsub(pa, pb)
    return [vdot(dz, ub), vdot(dz, vb), vdot(dp, ub) / L, vdot(dp, vb) / L]
  }
  if (ra === 'point' && rb === 'plane') return [(vdot(vsub(pa, pb), zb) - off) / L]
  if (ra === 'plane' && rb === 'point') return [(vdot(vsub(pb, pa), za) - off) / L]
  if (ra === 'point' && rb === 'line') return [vdot(vsub(pa, pb), ub) / L, vdot(vsub(pa, pb), vb) / L]
  if (ra === 'line' && rb === 'point') {
    const [ua, va] = perp(za)
    return [vdot(vsub(pb, pa), ua) / L, vdot(vsub(pb, pa), va) / L]
  }
  if (j.type === 'distance') return [(vlen(vsub(pa, pb)) - off) / L]
  return vscale(vsub(pa, pb), 1 / L)
}

/** Grupos conexos de componentes por las uniones (union-find). */
function groupsOf(joints: JointDef[]): Map<string, string> {
  const parent = new Map<string, string>()
  const find = (x: string): string => {
    let r = x
    while (parent.get(r) !== r) r = parent.get(r)!
    parent.set(x, r)
    return r
  }
  for (const j of joints) {
    for (const id of [j.a.id, j.b.id]) if (!parent.has(id)) parent.set(id, id)
    parent.set(find(j.a.id), find(j.b.id))
  }
  const root = new Map<string, string>()
  for (const id of parent.keys()) root.set(id, find(id))
  return root
}

/** Rotación de un vector de giro (Rodrigues) aplicada a una pose alrededor de `pivot`, más una traslación. */
function moved(p: Rigid, w: Vec3, d: Vec3, pivot: Vec3): Rigid {
  const a = vlen(w)
  const r = a > 0 ? rotationAbout(pivot, w, a) : translation([0, 0, 0])
  return composeRigid(translation(d), composeRigid(r, p))
}

/** Resuelve A·x = b (Gauss con pivoteo parcial); null si es singular. */
function solveLinear(A: number[][], b: number[]): number[] | null {
  const n = b.length
  const M = A.map((row, i) => [...row, b[i]])
  for (let c = 0; c < n; c++) {
    let p = c
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r
    if (Math.abs(M[p][c]) < 1e-300) return null
    ;[M[c], M[p]] = [M[p], M[c]]
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c]
      if (f) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]
    }
  }
  const x = new Array<number>(n).fill(0)
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n]
    for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k]
    x[r] = s / M[r][r]
  }
  return x
}

interface Work {
  joints: JointDef[]
  poses: Map<string, CompPose>
  free: string[]
  pivots: Map<string, Vec3>
  L: number
}

const frameOf = (w: Work, end: JointDef['a']): Rigid => worldFrame(end.ref, w.poses.get(end.id)!)

function allResiduals(w: Work): number[][] {
  return w.joints.map((j) => residuals(j, frameOf(w, j.a), frameOf(w, j.b), w.L))
}

/** Poses con el paso `x` (6 por componente libre: giro y traslación en unidades de `L`). */
function stepped(w: Work, x: number[]): Map<string, CompPose> {
  const out = new Map(w.poses)
  w.free.forEach((id, i) => {
    const c = w.poses.get(id)!
    const s = x.slice(6 * i, 6 * i + 6)
    out.set(id, {
      ...c,
      pose: moved(c.pose, [s[0], s[1], s[2]], vscale([s[3], s[4], s[5]], w.L), w.pivots.get(id)!),
    })
  })
  return out
}

function jacobian(w: Work): number[][] {
  const base = allResiduals(w).flat()
  const n = 6 * w.free.length
  const J = base.map(() => new Array<number>(n).fill(0))
  const h = 1e-7
  for (let c = 0; c < n; c++) {
    const x = new Array<number>(n).fill(0)
    x[c] = h
    const r = allResiduals({ ...w, poses: stepped(w, x) }).flat()
    for (let i = 0; i < r.length; i++) J[i][c] = (r[i] - base[i]) / h
  }
  return J
}

const sq = (r: number[]): number => r.reduce((s, v) => s + v * v, 0)

/** Levenberg–Marquardt sobre los componentes libres, desde la ubicación secuencial. */
function refine(w: Work): void {
  if (!w.free.length) return
  let f = sq(allResiduals(w).flat())
  let lambda = 1e-3
  for (let it = 0; it < 100 && f > 1e-28; it++) {
    const r = allResiduals(w).flat()
    const J = jacobian(w)
    const n = 6 * w.free.length
    const JtJ = Array.from({ length: n }, (_, a) => Array.from({ length: n }, (_, b) => J.reduce((s, row) => s + row[a] * row[b], 0)))
    const g = Array.from({ length: n }, (_, a) => J.reduce((s, row, i) => s + row[a] * r[i], 0))
    let accepted = false
    while (lambda < 1e12) {
      const A = JtJ.map((row, a) => row.map((v, b) => (a === b ? v * (1 + lambda) + 1e-15 : v)))
      const dx = solveLinear(
        A,
        g.map((v) => -v),
      )
      if (dx) {
        const trial = stepped(w, dx)
        const ft = sq(allResiduals({ ...w, poses: trial }).flat())
        if (ft < f) {
          w.poses = trial
          f = ft
          lambda = Math.max(lambda / 4, 1e-12)
          accepted = true
          break
        }
      }
      lambda *= 8
    }
    if (!accepted) break
  }
}

/**
 * Estado de cada unión: conflicto si no se cumple; redundante si sus filas del jacobiano no suman ningún rango (una que se
 * superpone en parte, como concéntrica + apoyo plano en un perno, es normal y queda `ok`).
 */
function diagnose(w: Work, status: Map<string, JointStatus>): void {
  const res = allResiduals(w)
  const J = w.free.length ? jacobian(w) : res.flat().map(() => [] as number[])
  const basis: number[][] = []
  let row = 0
  w.joints.forEach((j, i) => {
    const r = res[i]
    let rank = 0
    for (let k = 0; k < r.length; k++, row++) {
      const v = [...J[row]]
      const norm0 = Math.sqrt(sq(v))
      for (const b of basis) {
        const d = v.reduce((s, x, c) => s + x * b[c], 0)
        for (let c = 0; c < v.length; c++) v[c] -= d * b[c]
      }
      const norm = Math.sqrt(sq(v))
      if (norm > 1e-5 * Math.max(1, norm0)) {
        basis.push(v.map((x) => x / norm))
        rank++
      }
    }
    const residual = Math.max(0, ...r.map(Math.abs))
    if (residual > TOL)
      status.set(j.id, {
        state: 'conflict',
        residual,
        message: 'cannot be met together with the other joints',
      })
    else if (rank === 0)
      status.set(j.id, {
        state: 'redundant',
        residual,
        message: 'repeats what other joints already fix',
      })
    else status.set(j.id, { state: 'ok', residual })
  })
}

/** Ubicación secuencial: desde los fijos, cada unión ubica al componente que falta (y lo acomoda a las demás ya ubicadas). */
function placeSequential(w: Work, fixed: Set<string>): void {
  const placed = new Set(fixed)
  const apply = (j: JointDef, moveA: boolean) => {
    const d = correction(j, frameOf(w, j.a), frameOf(w, j.b))
    const id = moveA ? j.a.id : j.b.id
    const c = w.poses.get(id)!
    w.poses.set(id, {
      ...c,
      pose: composeRigid(moveA ? d : invertRigid(d), c.pose),
    })
  }
  for (let progress = true; progress; ) {
    progress = false
    for (const j of w.joints) {
      const hasA = placed.has(j.a.id)
      const hasB = placed.has(j.b.id)
      if (hasA === hasB) continue
      apply(j, hasB)
      const id = hasB ? j.a.id : j.b.id
      placed.add(id)
      progress = true
      // Las restricciones con otras piezas ya ubicadas, con el mínimo movimiento (las uniones de marco las deja al afinado).
      for (const k of w.joints) {
        if (k === j || FRAME_JOINTS.has(k.type)) continue
        if (k.a.id === id && placed.has(k.b.id) && k.b.id !== id) apply(k, true)
        else if (k.b.id === id && placed.has(k.a.id) && k.a.id !== id) apply(k, false)
      }
    }
  }
}

/** Tamaño del ensamble (para que las distancias pesen como los giros). */
function sizeOf(w: Work): number {
  const pts = w.joints.flatMap((j) => [frameOf(w, j.a).t, frameOf(w, j.b).t])
  if (!pts.length) return 1
  const lo = [0, 1, 2].map((i) => Math.min(...pts.map((p) => p[i])))
  const hi = [0, 1, 2].map((i) => Math.max(...pts.map((p) => p[i])))
  const d = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2])
  return d > 1e-9 ? d : 1
}

/** Valores libres de una unión reemplazados por los de `values`. */
const withValues = (j: JointDef, values?: DriveValues): JointDef => (values?.[j.id] ? { ...j, ...values[j.id] } : j)

/**
 * Resuelve el ensamble: nuevas matrices de los componentes movidos y estado de cada unión. `values` reemplaza ángulos y
 * desplazamientos guardados (sin escribirlos): es lo que va a usar una animación para cada cuadro.
 */
export function solveJoints(input: SolveInput, values?: DriveValues): SolveResult {
  const status = new Map<string, JointStatus>()
  const poses = new Map<string, CompPose>()
  const active: JointDef[] = []
  for (const j0 of input.joints) {
    const j = withValues(j0, values)
    if (j.suppressed) {
      status.set(j.id, { state: 'suppressed', residual: 0 })
      continue
    }
    const problem = j.a.id === j.b.id ? 'joins a component to itself' : jointProblem(j)
    const ma = input.components.get(j.a.id)
    const mb = input.components.get(j.b.id)
    const pa = ma && poseOfAffine(ma)
    const pb = mb && poseOfAffine(mb)
    if (problem || !pa || !pb) {
      status.set(j.id, {
        state: 'invalid',
        residual: 0,
        message: problem ?? (!ma || !mb ? 'a component is missing' : 'a component has a non-uniform scale'),
      })
      continue
    }
    poses.set(j.a.id, pa)
    poses.set(j.b.id, pb)
    active.push(j)
  }
  const root = groupsOf(active)
  const grounded = new Set(input.grounded.filter((id) => poses.has(id)))
  const fixed = new Set(grounded)
  const anchored = new Set([...grounded].map((id) => root.get(id)))
  for (const j of active) {
    const g = root.get(j.b.id)
    if (anchored.has(g)) continue
    anchored.add(g)
    fixed.add(j.b.id)
  }
  const w: Work = {
    joints: active,
    poses,
    free: [...poses.keys()].filter((id) => !fixed.has(id)),
    pivots: new Map(),
    L: 1,
  }
  placeSequential(w, fixed)
  w.L = sizeOf(w)
  for (const id of w.free) {
    const own = active.flatMap((j) => [j.a, j.b]).filter((e) => e.id === id)
    w.pivots.set(id, vscale(own.map((e) => frameOf(w, e).t).reduce(vadd, [0, 0, 0] as Vec3), 1 / own.length))
  }
  refine(w)
  diagnose(w, status)
  const moved = new Map<string, Affine>()
  for (const id of w.free) {
    const m = affineOfPose(w.poses.get(id)!)
    const before = input.components.get(id)!
    if (m.some((v, i) => Math.abs(v - before[i]) > 1e-12 * (1 + Math.abs(before[i])))) moved.set(id, m)
  }
  return { moved, status, fixed: [...fixed] }
}

/** Marco de una referencia de un componente dado por su matriz (null si no es una semejanza). */
export function frameOfAffine(ref: JointRef, m: Affine): Rigid | null {
  const p = poseOfAffine(m)
  return p ? worldFrame(ref, p) : null
}

/**
 * Valores de una unión nueva medidos de la posición actual, para mover la pieza lo mínimo: el giro (y en las
 * correderas el desplazamiento) de las uniones de marco, la distancia o el ángulo de esas restricciones, y el sentido
 * de dos ejes concéntricos.
 */
export function measureJoint(j: JointDef, fa: Rigid, fb: Rigid): Pick<JointDef, 'angle' | 'offset' | 'flip'> {
  const [pa, za, pb, zb] = [fa.t, fa.m[2], fb.t, fb.m[2]]
  if (FRAME_JOINTS.has(j.type)) {
    const m = measureFrame(j, fa, fb)
    return {
      angle: m.angle,
      offset: j.type === 'slider' || j.type === 'cylindrical' ? m.offset : 0,
      flip: j.flip,
    }
  }
  if (j.type === 'angle') return { angle: Math.acos(Math.max(-1, Math.min(1, vdot(za, zb)))) }
  const ra = roleOf(j.a.ref, j.type)
  const rb = roleOf(j.b.ref, j.type)
  if (ra === 'line' && rb === 'line') return { flip: vdot(za, zb) < 0 }
  if (j.type !== 'distance') return {}
  if (rb === 'plane') return { offset: vdot(vsub(pa, pb), zb) }
  if (ra === 'plane') return { offset: vdot(vsub(pb, pa), za) }
  return { offset: vlen(vsub(pa, pb)) }
}
