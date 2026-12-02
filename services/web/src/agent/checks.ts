import type { DocumentModel } from '../core/document/DocumentModel'
import type { Entity, MeshProps, SolidProps } from '../core/document/types'
import type { Vec3 } from '../core/math'
import { curveOf, type Curve } from '../core/geom/curve'
import { curveArea } from '../core/geom/area'
import { hatchArea } from '../core/hatch/geometry'
import { meshProperties } from '../core/commands/impl/inquiry'
import { exactSolidVolume, solidMesh } from '../render/csg'
import { kernelVerdict, type KernelVerdict } from '../render/occtKernel'
import { box3, n, p3 } from './describe'

/**
 * Chequeos de la geometría que deja el agente. Después de cada lote se revisa lo creado o cambiado y las
 * advertencias vuelven al modelo (en el resultado de la herramienta) y al panel; `check_geometry` y `measure` le dan al
 * agente lo mismo a pedido. Las medidas también las usa la evaluación (`eval/assert.ts`).
 */

export type CheckRule = 'not_finite' | 'degenerate' | 'invalid_solid' | 'empty_solid' | 'duplicate' | 'scale' | 'hidden_layer' | 'zero_text'

export interface GeometryWarning {
  id: string
  type: string
  rule: CheckRule
  /** Frase corta en inglés (la lee el modelo): empieza por el verbo, el id y el tipo van aparte. */
  message: string
}

export interface CheckOptions {
  /** Veredicto del núcleo exacto sobre un sólido (por defecto el del navegador; los tests lo simulan). */
  kernel?: (props: SolidProps) => KernelVerdict | null
}

type Box = [Vec3, Vec3]
type Issue = Omit<GeometryWarning, 'id' | 'type'>

/** Largo, radio o área por debajo de esto (en unidades del dibujo) es cero. */
const EPS = 1e-6
/** Sin nada con qué comparar, un objeto que llega más lejos del origen que esto está fuera de escala. */
const FAR = 1e7
/** Más grande o más lejos del resto del dibujo que tantas veces su tamaño: fuera de escala. */
const SCALE_RATIO = 100
/** Superficie abierta: suma de normales por área, sobre el área total (0 en una superficie cerrada). */
const OPEN_RATIO = 1e-3

// ---------------------------------------------------------------------------------------------------------------
// Medidas (las de `measure` y las de la evaluación)

/** Largo de una curva (línea, arco, polilínea…); null si no es una curva. */
export const lengthOf = (e: Entity): number | null => curveOf(e)?.length() ?? null

/** Área de un objeto cerrado (curva o sombreado); null si no encierra nada. */
export function areaOf(e: Entity): number | null {
  if (e.type === 'HATCH') return hatchArea(e.props)
  const c = curveOf(e)
  return c?.closed ? Math.abs(curveArea(c)) : null
}

/** Volumen de un sólido: el exacto si se conoce (primitivas, núcleo), si no el de su malla. */
export function volumeOf(e: Entity): number | null {
  if (e.type !== 'SOLID3D') return null
  return exactSolidVolume(e.props) ?? meshProperties(solidMesh(e.props)).volume
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const diag = (b: Box): number => Math.hypot(...sub(b[1], b[0]))
const finiteBox = (b: Box): boolean => [...b[0], ...b[1]].every(Number.isFinite)

/** Área encerrada por una curva cerrada en el plano que sea (Newell sobre puntos de la curva; vale en 3D). */
function enclosedArea(c: Curve): number {
  const steps = 16 * Math.max(1, c.n)
  const sum: Vec3 = [0, 0, 0]
  let q = c.pointAt(0)
  for (let j = 1; j <= steps; j++) {
    const r = c.pointAt((j / steps) * c.n)
    const k = cross(q, r)
    for (let i = 0; i < 3; i++) sum[i] += k[i]
    q = r
  }
  return Math.hypot(...sum) / 2
}

/** Cuánto le falta a una malla para cerrar: |Σ n·A| / Σ A (las juntas en T de las booleanas no la afectan). */
export function meshOpenness(m: MeshProps): number {
  const net: Vec3 = [0, 0, 0]
  let total = 0
  for (const f of m.faces) {
    for (let i = 1; i + 1 < f.length; i++) {
      const a = m.vertices[f[0]]
      const k = cross(sub(m.vertices[f[i]], a), sub(m.vertices[f[i + 1]], a))
      for (let j = 0; j < 3; j++) net[j] += k[j]
      total += Math.hypot(...k)
    }
  }
  return total > 0 ? Math.hypot(...net) / total : 1
}

// ---------------------------------------------------------------------------------------------------------------
// Reglas por objeto

function hasNonFinite(v: unknown, depth = 0): boolean {
  if (typeof v === 'number') return !Number.isFinite(v)
  if (depth > 16 || !v || typeof v !== 'object') return false
  return Object.values(v).some((x) => hasNonFinite(x, depth + 1))
}

/** Curvas, círculos y sombreados sin largo, radio o área. */
function degenerate(e: Entity): string | null {
  switch (e.type) {
    case 'LINE':
      return diag([e.props.start, e.props.end]) < EPS ? 'has zero length (both ends are the same point)' : null
    case 'CIRCLE':
    case 'ARC':
      return e.props.radius > EPS ? null : `has radius ${n(e.props.radius)}`
    case 'HATCH':
      return hatchArea(e.props) > EPS * EPS ? null : 'encloses no area'
    case 'ELLIPSE':
      if (Math.hypot(...e.props.major) < EPS || e.props.ratio <= EPS) return 'is flat: one of its axes is zero'
      break
    case 'POLYLINE':
    case 'RECTANGLE':
    case 'SPLINE':
      break
    default:
      return null
  }
  const c = curveOf(e)
  if (!c) return null
  const len = c.length()
  if (len < EPS) return 'has zero length'
  return c.closed && enclosedArea(c) < EPS * len * len ? 'is closed but encloses no area (its sides overlap)' : null
}

/** Sólido válido (según el núcleo exacto si ya lo evaluó; si no, malla cerrada) y no vacío. */
function solidIssue(e: Entity, kernel: NonNullable<CheckOptions['kernel']>): Issue | null {
  if (e.type !== 'SOLID3D') return null
  const v = kernel(e.props)
  if (v && !v.ok) return { rule: 'invalid_solid', message: `is not a valid solid: the exact kernel could not build it (${v.message})` }
  if (v) return v.volume > 0 ? null : { rule: 'empty_solid', message: 'has no volume: the operation left nothing or only a sheet' }
  const m = solidMesh(e.props)
  if (!m.faces.length) return { rule: 'empty_solid', message: 'is empty: the operation left no material (do the operands overlap?)' }
  if (!m.vertices.every((p) => p.every(Number.isFinite))) return { rule: 'invalid_solid', message: 'has vertices with invalid coordinates' }
  const props = meshProperties(m)
  const volume = exactSolidVolume(e.props) ?? props.volume
  if (volume <= EPS * Math.max(1, diag([props.min, props.max]) ** 3)) return { rule: 'empty_solid', message: 'has no volume: the operation left nothing or only a sheet' }
  return meshOpenness(m) > OPEN_RATIO ? { rule: 'invalid_solid', message: 'is not a closed solid: its surface has gaps' } : null
}

function zeroText(e: Entity): string | null {
  if (e.type !== 'TEXT' && e.type !== 'ATTDEF') return null
  return e.props.height > EPS ? null : `has text height ${n(e.props.height)}: it cannot be seen`
}

function hiddenLayer(doc: DocumentModel, e: Entity): string | null {
  const l = doc.layers.find((x) => x.id === e.layer)
  if (!l) return null
  if (l.frozen) return `is on layer ${l.name}, which is frozen: it is not shown`
  return l.visible === false ? `is on layer ${l.name}, which is off: it is not shown` : null
}

// ---------------------------------------------------------------------------------------------------------------
// Reglas que miran el resto del espacio (duplicados y escala)

/** Números a 6 decimales (el ruido de las cuentas no separa dos copias) y sin los píxeles de las imágenes. */
const keyReplacer = (k: string, v: unknown): unknown => (typeof v === 'number' ? Number(v.toFixed(6)) : k === 'data' && typeof v === 'string' && v.startsWith('data:') ? v.length : v)
const dupKey = (e: Entity): string => `${e.type}|${JSON.stringify(e.props, keyReplacer)}`

/** Caja de un objeto para la escala; null si es infinito (línea constructiva, rayo) o no tiene caja finita. */
function scaleBox(e: Entity): Box | null {
  if (e.type === 'LINE' && e.props.extend) return null
  const b: Box = e.type === 'POINT' ? [e.props.position, e.props.position] : box3(e)
  return finiteBox(b) ? b : null
}

function union(a: Box | null, b: Box | null): Box | null {
  if (!a || !b) return a ?? b
  return [[0, 1, 2].map((k) => Math.min(a[0][k], b[0][k])) as Vec3, [0, 1, 2].map((k) => Math.max(a[1][k], b[1][k])) as Vec3]
}

/** Distancia entre dos cajas (0 si se tocan). */
const gap = (a: Box, b: Box): number => Math.hypot(...[0, 1, 2].map((k) => Math.max(0, a[0][k] - b[1][k], b[0][k] - a[1][k])))

function scaleIssue(b: Box, ref: Box | null): string | null {
  if (!ref) {
    const far = Math.max(...[...b[0], ...b[1]].map(Math.abs))
    return far > FAR ? `is out of scale: it reaches ${n(far)} units from the origin (check the units and the values)` : null
  }
  const rs = Math.max(diag(ref), 1)
  const size = diag(b)
  if (size > SCALE_RATIO * rs) return `is out of scale: ${n(size / rs)} times the size of the rest of the drawing (${n(size)} vs ${n(rs)}); check the units and the values`
  const d = gap(b, ref)
  return d > SCALE_RATIO * rs ? `lies far from the rest of the drawing: ${n(d)} units away (the rest spans ${n(rs)}); check the coordinates` : null
}

/** Un espacio (modelo, papel de un layout o bloque en edición) con lo que se calcula una sola vez por chequeo. */
class Space {
  private index: Map<string, string[]> | null = null
  private boxes: (Box | null)[] | null = null
  private prefix: (Box | null)[] = []
  private suffix: (Box | null)[] = []
  private refUnchecked: Box | null = null
  private readonly pos = new Map<string, number>()

  constructor(
    readonly list: Entity[],
    private readonly checked: ReadonlySet<string>,
  ) {
    list.forEach((e, i) => this.pos.set(e.id, i))
  }

  /** El objeto de ese id, si está en este espacio. */
  get(id: string): Entity | undefined {
    const i = this.pos.get(id)
    return i === undefined ? undefined : this.list[i]
  }

  /** El primero de los otros objetos con el mismo tipo y la misma geometría. */
  duplicateOf(e: Entity): string | null {
    if (!this.index) {
      this.index = new Map()
      for (const x of this.list) {
        const k = dupKey(x)
        this.index.set(k, [...(this.index.get(k) ?? []), x.id])
      }
    }
    return this.index.get(dupKey(e))?.find((id) => id !== e.id) ?? null
  }

  /**
   * Con qué se compara la escala de un objeto: lo que no se está chequeando (lo que ya había antes del lote); si se
   * chequea todo, el resto de los objetos (uniones por prefijo y sufijo: lineal).
   */
  reference(e: Entity): Box | null {
    if (!this.boxes) {
      this.boxes = this.list.map(scaleBox)
      this.boxes.forEach((b, i) => {
        if (!this.checked.has(this.list[i].id)) this.refUnchecked = union(this.refUnchecked, b)
      })
      if (!this.refUnchecked) {
        const k = this.boxes.length
        this.prefix = [null]
        for (let i = 0; i < k; i++) this.prefix.push(union(this.prefix[i], this.boxes[i]))
        this.suffix = Array<Box | null>(k + 1).fill(null)
        for (let i = k - 1; i >= 0; i--) this.suffix[i] = union(this.suffix[i + 1], this.boxes[i])
      }
    }
    if (this.refUnchecked) return this.refUnchecked
    const i = this.pos.get(e.id) ?? -1
    return i < 0 ? null : union(this.prefix[i], this.suffix[i + 1])
  }
}

/** Listas de objetos del dibujo: el modelo, el papel de cada layout y lo que se está editando (bloque). */
const spaceLists = (doc: DocumentModel): Entity[][] => [...new Set([doc.modelEntities, ...doc.layouts.map((l) => l.entities), doc.entities])]

// ---------------------------------------------------------------------------------------------------------------
// API

/**
 * Chequea esos objetos (los que no existen se ignoran) y devuelve las advertencias, en el orden de los ids. Un par de
 * duplicados se informa una sola vez.
 */
export function checkEntities(doc: DocumentModel, ids: Iterable<string>, o: CheckOptions = {}): GeometryWarning[] {
  const kernel = o.kernel ?? kernelVerdict
  const want = new Set(ids)
  const spaces = new Map<string, Space>()
  for (const list of spaceLists(doc)) {
    const space = new Space(list, want)
    for (const e of list) if (want.has(e.id) && !spaces.has(e.id)) spaces.set(e.id, space)
  }
  const out: GeometryWarning[] = []
  const pairs = new Set<string>()
  for (const id of want) {
    const space = spaces.get(id)
    const e = space?.get(id)
    if (!space || !e) continue
    const add = (rule: CheckRule, message: string | null): void => {
      if (message) out.push({ id, type: e.type, rule, message })
    }
    if (hasNonFinite(e.props)) {
      add('not_finite', 'has coordinates or sizes that are not finite numbers (NaN or infinite)')
      continue
    }
    add('degenerate', degenerate(e))
    const solid = solidIssue(e, kernel)
    if (solid) add(solid.rule, solid.message)
    add('zero_text', zeroText(e))
    add('hidden_layer', hiddenLayer(doc, e))
    const dup = space.duplicateOf(e)
    const pair = dup ? [id, dup].sort().join('|') : ''
    if (dup && !pairs.has(pair)) {
      pairs.add(pair)
      add('duplicate', `is an exact duplicate of ${dup} (same type and geometry): erase one of them`)
    }
    const b = scaleBox(e)
    if (b) add('scale', scaleIssue(b, space.reference(e)))
  }
  return out
}

/** Ids de todos los objetos del espacio actual (lo que chequea `check_geometry` sin ids). */
export const currentSpaceIds = (doc: DocumentModel): string[] => doc.entities.map((e) => e.id)

/** Una línea por advertencia, para el modelo y el panel (con tope). */
export function warningLines(ws: GeometryWarning[], max = 20): string[] {
  const lines = ws.slice(0, max).map((w) => `${w.id} ${w.type} ${w.message}`)
  return ws.length > max ? [...lines, `…and ${ws.length - max} more (call check_geometry with the ids to see them)`] : lines
}

/** Medidas de un objeto para `measure`: caja y tamaño, largo, área, superficie y volumen según corresponda. */
function measureOne(e: Entity): { line: string; box: Box | null; length: number; area: number; volume: number } {
  const b = scaleBox(e)
  const parts = [`${e.id} ${e.type}`]
  if (b) {
    const s = sub(b[1], b[0])
    parts.push(`box ${p3(b[0])} .. ${p3(b[1])} (size ${n(s[0])} × ${n(s[1])} × ${n(s[2])})`)
  } else parts.push('infinite (construction line or ray)')
  const length = b ? (lengthOf(e) ?? 0) : 0
  if (length) parts.push(`length ${n(length)}`)
  const area = areaOf(e) ?? 0
  if (area) parts.push(`area ${n(area)}`)
  let volume = 0
  if (e.type === 'SOLID3D' || e.type === 'MESH3D') {
    const m = e.type === 'MESH3D' ? e.props : solidMesh(e.props)
    const mp = meshProperties(m)
    parts.push(`surface ${n(mp.surface)}`)
    if (e.type === 'SOLID3D') {
      const exact = exactSolidVolume(e.props)
      volume = exact ?? mp.volume
      parts.push(`volume ${exact === null ? '≈' : ''}${n(volume)}${exact === null ? ' (from its mesh)' : ''}`)
    }
  }
  return { line: parts.join(' | '), box: b, length, area, volume }
}

/** Texto de `measure`: una línea por objeto y, con varios, los totales y la caja de todos. */
export function measureText(doc: DocumentModel, ids: string[]): string {
  const lines: string[] = []
  const found: ReturnType<typeof measureOne>[] = []
  for (const id of ids) {
    const e = doc.getEntity(id)
    if (!e) {
      lines.push(`${id}: not found`)
      continue
    }
    const m = measureOne(e)
    found.push(m)
    lines.push(m.line)
  }
  if (found.length > 1) {
    const sum = (k: 'length' | 'area' | 'volume') => found.reduce((s, m) => s + m[k], 0)
    const all = found.reduce<Box | null>((acc, m) => union(acc, m.box), null)
    const totals = [all ? `box ${p3(all[0])} .. ${p3(all[1])}` : '', sum('length') ? `length ${n(sum('length'))}` : '', sum('area') ? `area ${n(sum('area'))}` : '', sum('volume') ? `volume ${n(sum('volume'))}` : '']
    lines.push(`Total of ${found.length} objects: ${totals.filter(Boolean).join(' | ')}`)
  }
  return lines.length ? lines.join('\n') : 'No ids given.'
}
