import type { EdgeRef, SolidProps } from '../document/types'
import type { Vec3 } from '../math'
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

/** Cómo se lee y se escribe un parámetro numérico, y qué valores acepta. */
interface ParamSpec {
  get(p: SolidProps): number
  set(p: SolidProps, v: number): void
  /** `pos` > 0, `nonneg` ≥ 0, `nonzero` ≠ 0, `int3` entero ≥ 3, `angle` en grados (0, 360]; sin él, cualquiera. */
  rule?: 'pos' | 'nonneg' | 'nonzero' | 'int3' | 'angle'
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

/** Parámetros editables de cada operación (las demás, como SWEEP, LOFT, BREP o las booleanas, no tienen). */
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

/** Nombres de los parámetros editables de un nodo. */
export function paramNames(p: SolidProps): string[] {
  return Object.keys(PARAMS[p.op] ?? {})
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
  const spec = PARAMS[node.op]?.[param]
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
  r.spec.set(target, value)
  const refs = reanchorAbove(root, next, r.nodePath)
  return { ok: true, props: next, before, after: r.spec.get(target), refs }
}

/** Rutas de los ancestros de un nodo, del más profundo a la raíz (`0.1.2` → `0.1`, `0`, `''`). */
function ancestors(path: string): string[] {
  const parts = path === '' ? [] : path.split('.')
  const out: string[] = []
  for (let k = parts.length - 1; k >= 0; k--) out.push(parts.slice(0, k).join('.'))
  return out
}

/** Vuelve a anclar las aristas de los empalmes y chaflanes que están encima de `changed` (de abajo hacia arriba). */
function reanchorAbove(oldRoot: SolidProps, newRoot: SolidProps, changed: string): RefReport {
  const report: RefReport = { kept: 0, lost: 0 }
  for (const path of ancestors(changed)) {
    const was = nodeAt(oldRoot, path)
    const now = nodeAt(newRoot, path)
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
