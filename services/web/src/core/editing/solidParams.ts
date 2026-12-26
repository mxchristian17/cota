import type { EdgeRef, SolidProps } from '../document/types'
import type { Vec3 } from '../math'
import { vadd, vcross, vdot, vnorm, vscale, vsub } from '../geom/vec3'
import { profileNormal } from './extrude'
import { translateSolid } from './solid'
import { isWhole } from './solidActive'
import { followLooks } from './faceLooks'
import { become, findArcs, loftShape, resizeRect, ringShape, scaleRing, taperedTop } from './solidShape'
import { reanchorEdge, solidTopology } from './topology'

/**
 * Parámetros de un árbol de sólido por ruta: lo que usan `SOLIDPARAM` y las herramientas del agente
 * (`describe_object`, `set_params`). Un nodo se nombra por los índices de sus hijos desde la raíz (`''` = la raíz,
 * `0.1` = el segundo operando del primer hijo) y un parámetro por su nombre en ese nodo: `0.1.radius`, `0.0.origin.x`.
 */

/** Nodo del árbol con su ruta y su profundidad. */
export interface SolidNode {
  path: string
  node: SolidProps
  depth: number
}

/** Hijos de un nodo: operandos de una booleana o el sólido de un vaciado, empalme o chaflán. */
export function solidChildren(p: SolidProps): SolidProps[] {
  if ('operands' in p) return p.operands
  if (p.op === 'SHELL' || p.op === 'FILLETEDGE' || p.op === 'CHAMFEREDGE') return [p.solid]
  return []
}

const join = (path: string, i: number): string => (path === '' ? String(i) : `${path}.${i}`)

/** Nodos del árbol en preorden (la raíz primero), hasta `max`. */
export function solidNodes(p: SolidProps, max = Infinity): SolidNode[] {
  const out: SolidNode[] = []
  const walk = (node: SolidProps, path: string, depth: number): void => {
    if (out.length >= max) return
    out.push({ path, node, depth })
    solidChildren(node).forEach((c, i) => walk(c, join(path, i), depth + 1))
  }
  walk(p, '', 0)
  return out
}

/** Nodo en `path` (índices separados por puntos); null si no existe. */
export function nodeAt(p: SolidProps, path: string): SolidProps | null {
  let node: SolidProps | undefined = p
  for (const s of path === '' ? [] : path.split('.')) {
    if (!node || !/^\d+$/.test(s)) return null
    node = solidChildren(node)[Number(s)]
  }
  return node ?? null
}

export type ParamRule = 'pos' | 'nonneg' | 'nonzero' | 'int3' | 'angle' | 'taper'

/** Cómo se lee y se escribe un parámetro numérico, y qué valores acepta. */
interface ParamSpec {
  get(p: SolidProps): number
  /** Lo escribe en el nodo; un texto = por qué no se pudo (la forma no lo permite). */
  set(p: SolidProps, v: number): void | string
  /** `pos` > 0, `nonneg` ≥ 0, `nonzero` ≠ 0, `int3` entero ≥ 3, `angle` en grados (0, 360], `taper` grados entre −90 y 90; sin él, cualquiera. */
  rule?: ParamRule
}

const D2R = Math.PI / 180
type Rec = Record<string, unknown>
const num = (key: string, rule?: ParamSpec['rule']): ParamSpec => ({
  get: (p) => Number((p as never as Rec)[key] ?? 0),
  set: (p, v) => void ((p as never as Rec)[key] = v),
  rule,
})
const comps = (key: string): Record<string, ParamSpec> =>
  Object.fromEntries(
    ['x', 'y', 'z'].map((c, k) => [
      `${key}.${c}`,
      { get: (p: SolidProps) => ((p as never as Rec)[key] as Vec3)[k], set: (p: SolidProps, v: number) => void (((p as never as Rec)[key] as Vec3)[k] = v) },
    ]),
  )
const deg = (key: string, fallback: number, rule?: ParamSpec['rule']): ParamSpec => ({
  get: (p) => Number((p as never as Rec)[key] ?? fallback) / D2R,
  set: (p, v) => void ((p as never as Rec)[key] = v * D2R),
  rule,
})

/** Parámetros fijos de cada operación; los que dependen de la forma los suma `shapeSpecs`. */
const PARAMS: Partial<Record<SolidProps['op'], Record<string, ParamSpec>>> = {
  BOX: { ...comps('origin'), width: num('width', 'pos'), depth: num('depth', 'pos'), height: num('height', 'pos') },
  CYLINDER: { ...comps('base'), radius: num('radius', 'pos'), height: num('height', 'pos'), segments: num('segments', 'int3') },
  CONE: { ...comps('base'), radius: num('radius', 'pos'), radiusTop: num('radiusTop', 'nonneg'), height: num('height', 'pos'), segments: num('segments', 'int3') },
  SPHERE: { ...comps('center'), radius: num('radius', 'pos'), segments: num('segments', 'int3') },
  PRISM: { ...comps('center'), radius: num('radius', 'pos'), sides: num('sides', 'int3'), height: num('height', 'pos'), rotation: deg('rotation', 0) },
  TORUS: { ...comps('center'), radius: num('radius', 'pos'), tube: num('tube', 'pos'), segments: num('segments', 'int3') },
  EXTRUDE: { height: num('height', 'nonzero') },
  REVOLVE: { ...comps('base'), angle: deg('angle', 2 * Math.PI, 'angle'), segments: num('segments', 'int3') },
  SHELL: { thickness: num('thickness', 'pos') },
  FILLETEDGE: { radius: num('radius', 'pos') },
  CHAMFEREDGE: { d1: num('d1', 'pos'), d2: num('d2', 'pos') },
}

type Specs = Record<string, ParamSpec>

/** Punto por el que se ubica una operación que no tiene un origen propio: el centro de un perfil redondo o su primer vértice. */
function anchorOf(p: SolidProps): Vec3 | null {
  switch (p.op) {
    case 'EXTRUDE': {
      const s = ringShape(p.profile)
      return s?.kind === 'circle' ? s.center : (p.profile[0] ?? null)
    }
    case 'SWEEP':
      return p.path[0] ?? null
    case 'LOFT':
      return p.sections[0]?.[0] ?? null
    case 'BREP':
      return p.m ? [p.m[3], p.m[7], p.m[11]] : [0, 0, 0]
    case 'REVOLVE':
      return p.base
    default:
      return isWhole(p) ? anchorOf(leavesOf(p)[0].leaf) : null
  }
}

/** Mueve la operación entera hasta que su ancla quede donde se pide. */
const POSITION: Specs = Object.fromEntries(
  ['x', 'y', 'z'].map((c, k) => [
    `position.${c}`,
    {
      get: (p: SolidProps) => anchorOf(p)?.[k] ?? 0,
      set: (p: SolidProps, v: number) => {
        const d: Vec3 = [0, 0, 0]
        d[k] = v - (anchorOf(p)?.[k] ?? 0)
        translateSolid(p, d[0], d[1], d[2])
      },
    },
  ]),
)

/** Medidas de un contorno rectangular (`width`, `depth`) o redondo (`radius`), que se lee con `get` y se escribe con `put`. */
function ringSpecs(ring: Vec3[], get: (p: SolidProps) => Vec3[], put: (p: SolidProps, ring: Vec3[]) => void | string): Specs {
  const shape = ringShape(ring)
  if (!shape) return {}
  const measure = (p: SolidProps, k: 'width' | 'depth' | 'radius'): number => (ringShape(get(p)) as Record<string, number> | null)?.[k] ?? 0
  if (shape.kind === 'rect') {
    const side = (k: 'width' | 'depth', i: 0 | 1): ParamSpec => ({ get: (p) => measure(p, k), set: (p, v) => put(p, resizeRect(get(p), i, v)), rule: 'pos' })
    return { width: side('width', 0), depth: side('depth', 1) }
  }
  return {
    radius: {
      get: (p) => measure(p, 'radius'),
      set: (p, v) => {
        const s = ringShape(get(p))
        if (s?.kind === 'circle') return put(p, scaleRing(get(p), s.center, v / s.radius))
      },
      rule: 'pos',
    },
  }
}

const VANISH = 'the taper angle is too large for that height: the profile would vanish'

/** Extrusión inclinada (o recta, con 0°) de un contorno, en el nodo `p`. */
function putTapered(p: SolidProps, ring: Vec3[], axis: Vec3, height: number, deg: number): void | string {
  if (Math.abs(deg) < 1e-9) {
    const arcs = findArcs(ring)
    become(p, { op: 'EXTRUDE', profile: ring, height, axis, ...(arcs.length ? { arcs } : {}) })
    return
  }
  const top = taperedTop(ring, axis, height, deg)
  if (!top) return VANISH
  become(p, { op: 'LOFT', sections: [ring, top] })
}

/** Hojas de una operación con varios contornos; `hole` = es un agujero (la inclinación va al revés). */
function leavesOf(p: SolidProps, hole = false): Array<{ leaf: SolidProps; hole: boolean }> {
  if (!('operands' in p)) return [{ leaf: p, hole }]
  return p.operands.flatMap((o, i) => leavesOf(o, p.op === 'SUBTRACT' && i > 0 ? !hole : hole))
}

/** Un parámetro que tienen todas las hojas de una operación con varios contornos: se lee de la primera y se escribe en todas. */
const shared = (name: string, rule: ParamRule | undefined): ParamSpec => ({
  get: (p) => specsOf(leavesOf(p)[0].leaf)[name].get(leavesOf(p)[0].leaf),
  set: (p, v) => {
    for (const { leaf, hole } of leavesOf(p)) {
      const bad = specsOf(leaf)[name]?.set(leaf, name === 'taper' && hole ? -v : v)
      if (bad) return bad
    }
  },
  rule,
})

/** Plano de un corte (SLICE): su distancia al origen del dibujo sobre la normal, hacia el lado que se saca. */
const SLICE_OFFSET: ParamSpec = {
  get: (p) => {
    const b = cutter(p)
    return b ? vdot(b.origin, vcross(b.basis!.x, b.basis!.y)) : 0
  },
  set: (p, v) => {
    const b = cutter(p)
    if (!b) return
    const n = vcross(b.basis!.x, b.basis!.y)
    b.origin = vadd(b.origin, vscale(n, v - vdot(b.origin, n)))
  },
}
const cutter = (p: SolidProps) => {
  const t = 'operands' in p ? p.operands[1] : null
  return t?.op === 'BOX' && t.basis ? t : null
}

/** Los parámetros que salen de la forma guardada: medidas del perfil, inclinación, dirección y posición. */
function shapeSpecs(p: SolidProps): Specs {
  if ('operands' in p) {
    if (p.from === 'SLICE') return cutter(p) ? { offset: SLICE_OFFSET } : {}
    if (!isWhole(p)) return {}
    const own = specsOf(leavesOf(p)[0].leaf)
    const common = ['height', 'taper', 'angle', 'segments'].filter((k) => own[k] && leavesOf(p).every(({ leaf }) => specsOf(leaf)[k]))
    return { ...Object.fromEntries(common.map((k) => [k, shared(k, own[k].rule)])), ...POSITION }
  }
  switch (p.op) {
    case 'EXTRUDE': {
      const get = (q: SolidProps): Vec3[] => (q as typeof p).profile
      const axis = (q: SolidProps): Vec3 => vnorm((q as typeof p).axis ?? [0, 0, 1])
      const straight = Math.abs(vdot(axis(p), profileNormal(p.profile))) > 1 - 1e-6
      const taper: ParamSpec = { get: () => 0, set: (q, v) => putTapered(q, get(q), vscale(axis(q), Math.sign((q as typeof p).height) || 1), Math.abs((q as typeof p).height), v), rule: 'taper' }
      return { ...ringSpecs(p.profile, get, (q, ring) => void ((q as typeof p).profile = ring)), ...(straight ? { taper } : {}), ...POSITION }
    }
    case 'LOFT': {
      const s = loftShape(p)
      const base = (q: SolidProps): Vec3[] => (q as typeof p).sections[0]
      if (s?.kind === 'taper') {
        const now = (q: SolidProps) => loftShape(q as typeof p) as typeof s
        const rebuild = (q: SolidProps, ring: Vec3[], height: number, deg: number): void | string => putTapered(q, ring, now(q).axis, height, deg)
        return {
          ...ringSpecs(p.sections[0], base, (q, ring) => rebuild(q, ring, now(q).height, now(q).deg)),
          height: { get: (q) => now(q).height, set: (q, v) => rebuild(q, base(q), v, now(q).deg), rule: 'pos' },
          taper: { get: (q) => now(q).deg, set: (q, v) => rebuild(q, base(q), now(q).height, v), rule: 'taper' },
          ...POSITION,
        }
      }
      if (s?.kind !== 'direction') return POSITION
      const dir = (k: number): ParamSpec => ({
        get: (q) => vsub((q as typeof p).sections[1][0], base(q)[0])[k],
        set: (q, v) => {
          const d = vsub((q as typeof p).sections[1][0], base(q)[0])
          d[k] = v
          if (Math.abs(vdot(d, profileNormal(base(q)))) < 1e-9) return 'the direction cannot lie in the plane of the profile'
          ;(q as typeof p).sections = [base(q), base(q).map((x) => vadd(x, d))]
        },
      })
      const put = (q: SolidProps, ring: Vec3[]): void => {
        const d = vsub((q as typeof p).sections[1][0], base(q)[0])
        ;(q as typeof p).sections = [ring, ring.map((x) => vadd(x, d))]
      }
      return { ...ringSpecs(p.sections[0], base, put), 'direction.x': dir(0), 'direction.y': dir(1), 'direction.z': dir(2), ...POSITION }
    }
    case 'SWEEP': {
      const get = (q: SolidProps): Vec3[] => (q as typeof p).profile.map(([x, y]) => [x, y, 0])
      // El perfil de un barrido está centrado en el recorrido: el rectángulo cambia para los dos lados.
      const put = (q: SolidProps, ring: Vec3[]): void => {
        const was = get(q)
        const mid = (r: Vec3[]): Vec3 => vscale(vadd(r[0], r[2]), 0.5)
        const d: Vec3 = ring.length === 4 ? vsub(mid(was), mid(ring)) : [0, 0, 0]
        ;(q as typeof p).profile = ring.map((v) => [v[0] + d[0], v[1] + d[1]])
      }
      return { ...ringSpecs(get(p), get, put), ...POSITION }
    }
    case 'BREP':
      return POSITION
    default:
      return {}
  }
}

/** Los parámetros de un nodo. */
const specsOf = (p: SolidProps): Specs => ({ ...PARAMS[p.op], ...shapeSpecs(p) })

/** Nombres de los parámetros editables de un nodo. */
export function paramNames(p: SolidProps): string[] {
  return Object.keys(specsOf(p))
}

/** Ruta completa de un parámetro de un nodo. */
export const paramPath = (node: string, param: string): string => (node === '' ? param : `${node}.${param}`)

/** Rutas de todos los parámetros editables del árbol (para los mensajes de error). */
export function paramPaths(p: SolidProps): string[] {
  return solidNodes(p).flatMap((n) => paramNames(n.node).map((k) => paramPath(n.path, k)))
}

/** Separa una ruta en la del nodo (los índices del principio) y el nombre del parámetro. */
export function splitParamPath(full: string): { node: string; param: string } {
  const parts = full.trim().split('.')
  let k = 0
  while (k < parts.length - 1 && /^\d+$/.test(parts[k])) k++
  return { node: parts.slice(0, k).join('.'), param: parts.slice(k).join('.') }
}

type Resolved = { ok: true; node: SolidProps; spec: ParamSpec; nodePath: string } | { ok: false; error: string }

/** Nodo y parámetro de una ruta, o por qué no existe (con las rutas válidas, cortas). */
export function resolveParam(root: SolidProps, full: string): Resolved {
  const { node: nodePath, param } = splitParamPath(full)
  const node = nodeAt(root, nodePath)
  const valid = (): string => {
    const all = paramPaths(root)
    return all.length ? `Valid paths: ${all.slice(0, 40).join(', ')}${all.length > 40 ? ', …' : ''}.` : 'This solid has no numeric parameters (move, rotate or scale it instead).'
  }
  if (!node) return { ok: false, error: `No node "${nodePath}" in this solid. ${valid()}` }
  const spec = specsOf(node)[param]
  if (!spec) return { ok: false, error: `${node.op}${nodePath ? ` at ${nodePath}` : ''} has no parameter "${param}". ${valid()}` }
  return { ok: true, node, spec, nodePath }
}

/** Valor actual de un parámetro; null si la ruta no existe. */
export function getParam(root: SolidProps, full: string): number | null {
  const r = resolveParam(root, full)
  return r.ok ? r.spec.get(r.node) : null
}

/** Por qué un valor no sirve para la regla del parámetro; null si sirve. */
function ruleError(rule: ParamSpec['rule'], v: number): string | null {
  if (!Number.isFinite(v)) return 'must be a finite number'
  switch (rule) {
    case 'pos':
      return v > 0 ? null : 'must be greater than 0'
    case 'nonneg':
      return v >= 0 ? null : 'must be 0 or more'
    case 'nonzero':
      return v === 0 ? 'must not be 0' : null
    case 'int3':
      return Number.isInteger(v) && v >= 3 ? null : 'must be a whole number, 3 or more'
    case 'angle':
      return v !== 0 && Math.abs(v) <= 360 ? null : 'must be an angle in degrees, not 0, at most 360'
    case 'taper':
      return Math.abs(v) < 90 ? null : 'must be between -90 and 90 degrees'
    default:
      return null
  }
}

/** Por qué no se puede poner `value` en la ruta (no existe o el valor no sirve); null si se puede. */
export function paramError(root: SolidProps, full: string, value: number): string | null {
  const r = resolveParam(root, full)
  if (!r.ok) return r.error
  const bad = ruleError(r.spec.rule, value)
  return bad ? `${full.trim()} ${bad}.` : null
}

/** Cómo quedaron las referencias de arista de los empalmes y chaflanes que están encima del nodo cambiado. */
export interface RefReport {
  kept: number
  lost: number
}

export type ParamEdit = { ok: true; props: SolidProps; before: number; after: number; refs: RefReport } | { ok: false; error: string }

const clone = (p: SolidProps): SolidProps => structuredClone(p)

/**
 * Cambia un parámetro y devuelve el árbol nuevo (el original no se toca). Los empalmes y chaflanes que están encima del
 * nodo cambiado vuelven a anclar sus aristas sobre el sólido recalculado (`reanchorEdge`): las que no se encuentran se
 * cuentan como perdidas y quedan como estaban (la evaluación las saltea).
 */
export function setParam(root: SolidProps, full: string, value: number): ParamEdit {
  const r = resolveParam(root, full)
  if (!r.ok) return r
  const bad = paramError(root, full, value)
  if (bad) return { ok: false, error: bad }
  const next = clone(root)
  const target = nodeAt(next, r.nodePath) as SolidProps
  const before = r.spec.get(target)
  const refused = r.spec.set(target, value)
  if (refused) return { ok: false, error: `${full.trim()}: ${refused}.` }
  const refs = reanchorAbove(root, next, r.nodePath)
  return { ok: true, props: next, before, after: getParam(next, full) ?? value, refs }
}

/** Reemplaza un nodo del árbol por otro (su boceto o su herramienta editados), con su nombre y sus marcas, y vuelve a anclar las aristas de encima. */
export function replaceNode(root: SolidProps, path: string, node: SolidProps): { props: SolidProps; refs: RefReport } | null {
  const next = clone(root)
  const target = nodeAt(next, path)
  if (!target) return null
  become(target, clone(node))
  return { props: next, refs: reanchorAbove(root, next, path) }
}

/** Rutas de los ancestros de un nodo, del más profundo a la raíz (`0.1.2` → `0.1`, `0`, `''`). */
function ancestors(path: string): string[] {
  const parts = path === '' ? [] : path.split('.')
  const out: string[] = []
  for (let k = parts.length - 1; k >= 0; k--) out.push(parts.slice(0, k).join('.'))
  return out
}

/** Qué pasó con las aristas de los empalmes y chaflanes de encima (nada si no hay). */
export function refsNote({ kept, lost }: RefReport): string {
  if (!kept && !lost) return ''
  return ` Edge references: ${kept} followed the change${lost ? `, ${lost} lost (pick those edges again)` : ''}.`
}

/** Vuelve a anclar las caras pintadas y las aristas de los empalmes y chaflanes que están encima de `changed` (de abajo hacia arriba). */
export function reanchorAbove(oldRoot: SolidProps, newRoot: SolidProps, changed: string): RefReport {
  const report: RefReport = { kept: 0, lost: 0 }
  const [inner, outer] = [nodeAt(oldRoot, changed), nodeAt(newRoot, changed)]
  if (inner && outer) followLooks(inner, outer)
  for (const path of ancestors(changed)) {
    const was = nodeAt(oldRoot, path)
    const now = nodeAt(newRoot, path)
    if (was && now && inner && outer) followLooks(was, now, { was: inner, now: outer })
    if (!was || !now || (now.op !== 'FILLETEDGE' && now.op !== 'CHAMFEREDGE') || (was.op !== 'FILLETEDGE' && was.op !== 'CHAMFEREDGE')) continue
    const from = solidTopology(was.solid)
    const to = solidTopology(now.solid)
    if (!from || !to) continue
    now.edges = now.edges.map((ref: EdgeRef) => {
      const moved = reanchorEdge(from, to, ref)
      report[moved ? 'kept' : 'lost']++
      return moved ?? ref
    })
  }
  return report
}

/** Número corto para mensajes y scripts. */
export const short = (v: number): string => String(Number(v.toFixed(4)))
