import type { DocumentModel } from '../../core/document/DocumentModel'
import type { DocumentData, Entity } from '../../core/document/types'
import type { Vec3 } from '../../core/math'
import { curveOf } from '../../core/geom/curve'
import { measureDim } from '../../core/dimension/dimGeometry'
import { parseColor } from '../../core/commands/impl/layertools'
import { box3, data, describe, n, p3 } from '../describe'
import { areaOf, checkEntities, lengthOf, volumeOf, type CheckRule } from '../checks'

/**
 * Verificaciones de un caso de evaluación del agente: qué tiene que haber en el dibujo al final del
 * turno. Son datos (se escriben en los casos) y cada una devuelve si pasó y por qué, para el reporte.
 */

/** Espacio donde se buscan los objetos: el modelo (por defecto), el papel de los layouts o los dos. */
export type Space = 'model' | 'layout' | 'all'

/** Qué objetos cuentan. Todo lo indicado tiene que cumplirse; las medidas, con la tolerancia `tol`. */
export interface EntityFilter {
  type?: string | string[]
  /** Nombre de la capa (sin distinguir mayúsculas). */
  layer?: string
  space?: Space
  /** true = creado en el turno (no estaba en la semilla); false = de la semilla. */
  created?: boolean
  /** Expresión regular sobre el nombre del bloque (INSERT); las vistas de dibujo son `^\*VIEW`. */
  name?: string
  /** El texto contiene esto (TEXT, MTEXT y el texto de cotas y directrices), sin distinguir mayúsculas. */
  text?: string
  radius?: number
  /** Centro de círculos y arcos (x,y o x,y,z). */
  center?: number[]
  /** Largo de la curva (línea, arco, polilínea…). */
  length?: number
  closed?: boolean
  /** Valor que mide una cota (distancia, diámetro, ángulo en grados). */
  measure?: number
  /** Tolerancia absoluta de las medidas (por defecto 0,01). */
  tol?: number
}

export type Check =
  | { kind: 'count'; where: EntityFilter; eq?: number; min?: number; max?: number }
  | { kind: 'extents'; where?: EntityFilter; min: number[]; max: number[]; tol?: number }
  | { kind: 'volume'; where?: EntityFilter; value: number; rel?: number }
  | { kind: 'area'; where: EntityFilter; value: number; rel?: number }
  | { kind: 'solids' }
  /** Lo creado o cambiado en el turno queda sin advertencias de `agent/checks.ts`. */
  | { kind: 'geometry' }
  | { kind: 'noExtra'; allow: EntityFilter[]; space?: Space }
  | { kind: 'seedKept' }
  | { kind: 'layer'; name: string; color?: string; linetype?: string }
  | { kind: 'scripts'; deny: string }
  | { kind: 'toolErrors'; min?: number; max?: number }
  /** Veces que se usó una herramienta, también por los sub-agentes (p. ej. `delegate`). */
  | { kind: 'used'; tool: string; min?: number; max?: number }
  /**
   * Tope de tokens: `turn`, entrada + salida de todo el turno según el proveedor (en el replay, los números
   * del cassette); `result`, el resultado más largo de una herramienta (≈ 4 caracteres por token, medido en vivo).
   */
  | { kind: 'tokens'; turn?: number; result?: number }
  | { kind: 'reply'; pattern: string }
  /** Ajustes de la escena del render: un valor, o un rango [desde, hasta]. */
  | { kind: 'render'; settings: Record<string, string | number | boolean | [number, number]> }
  /** La cámara que renderiza: desde qué rumbo y a qué altura angular mira (grados, ± `tol`). */
  | { kind: 'camera'; azimuth?: number; elevation?: number; tol?: number }
  /** Todo lo que se ve de esas capas lleva un material con ese nombre (expresión regular). */
  | { kind: 'material'; layer: string; name: string }
  /** Hay una animación con una pista de ese tipo y esa duración. */
  | { kind: 'animation'; track: string; duration?: number }
  | { kind: 'undo'; maxBatches?: number }

export type CheckKind = Check['kind']

/** Lo que hizo el agente con una herramienta (sin el texto del resultado). */
export interface ToolTrace {
  name: string
  args: Record<string, unknown>
  isError: boolean
  /** Tokens aproximados del resultado (lo que paga el modelo al leerlo). */
  tokens?: number
}

/** Resultado de deshacer el turno entero: pasos de la pila, lotes que cambiaron el dibujo y si volvió a la semilla. */
export interface UndoReport {
  steps: number
  batches: number
  restoresSeed: boolean
}

export interface EvalContext {
  doc: DocumentModel
  /** El dibujo antes del turno. */
  seed: DocumentData
  tools: ToolTrace[]
  /** Todo el texto del asistente en el turno. */
  reply: string
  /** Deshace el turno (cambia el dibujo: se evalúa al final). */
  undoAll: () => UndoReport
  /** Tokens del turno (entrada + salida) según el proveedor. */
  turnTokens?: number
}

export interface CheckResult {
  check: Check
  pass: boolean
  detail: string
}

const DEFAULT_TOL = 0.01
const DEFAULT_VOLUME_REL = 0.01
const DEFAULT_AREA_REL = 0.001

interface Env {
  ctx: EvalContext
  seedIds: Set<string>
}

const near = (a: number | null, b: number, tol: number): boolean => a !== null && Math.abs(a - b) <= tol
const relNear = (a: number, b: number, rel: number): boolean => Math.abs(a - b) <= rel * Math.max(Math.abs(b), 1e-9)

function entitiesOf(doc: DocumentModel, space: Space = 'model'): Entity[] {
  const paper = (): Entity[] => doc.layouts.flatMap((l) => l.entities)
  if (space === 'model') return doc.modelEntities
  return space === 'layout' ? paper() : [...doc.modelEntities, ...paper()]
}

const seedEntities = (seed: DocumentData): Entity[] => [...seed.entities, ...(seed.layouts ?? []).flatMap((l) => l.entities)]

const layerNameOf = (doc: DocumentModel, e: Entity): string => doc.layers.find((l) => l.id === e.layer)?.name ?? e.layer

function textOf(e: Entity): string {
  const p = e.props as { text?: string; textOverride?: string | null }
  return p.text ?? p.textOverride ?? ''
}

const radiusOf = (e: Entity): number | null => (e.type === 'CIRCLE' || e.type === 'ARC' ? e.props.radius : null)

function centerNear(e: Entity, want: number[], tol: number): boolean {
  if (e.type !== 'CIRCLE' && e.type !== 'ARC') return false
  return want.every((v, k) => Math.abs(e.props.center[k] - v) <= tol)
}

type Predicate = (e: Entity, f: EntityFilter, env: Env) => boolean

const tolOf = (f: EntityFilter): number => f.tol ?? DEFAULT_TOL

/** Una condición por campo del filtro: un campo ausente no filtra. */
const PREDICATES: Predicate[] = [
  (e, f) => f.type === undefined || [f.type].flat().includes(e.type),
  (e, f, env) => f.layer === undefined || layerNameOf(env.ctx.doc, e).toLowerCase() === f.layer.toLowerCase(),
  (e, f, env) => f.created === undefined || f.created === !env.seedIds.has(e.id),
  (e, f) => f.name === undefined || (e.type === 'INSERT' && new RegExp(f.name).test(e.props.name)),
  (e, f) => f.text === undefined || textOf(e).toLowerCase().includes(f.text.toLowerCase()),
  (e, f) => f.radius === undefined || near(radiusOf(e), f.radius, tolOf(f)),
  (e, f) => f.center === undefined || centerNear(e, f.center, tolOf(f)),
  (e, f) => f.length === undefined || near(lengthOf(e), f.length, tolOf(f)),
  (e, f) => f.closed === undefined || (curveOf(e)?.closed ?? false) === f.closed,
  (e, f) => f.measure === undefined || (e.type === 'DIMENSION' && near(measureDim(e.props), f.measure, tolOf(f))),
]

const matches = (e: Entity, f: EntityFilter, env: Env): boolean => PREDICATES.every((p) => p(e, f, env))

const select = (f: EntityFilter, env: Env): Entity[] => entitiesOf(env.ctx.doc, f.space).filter((e) => matches(e, f, env))

interface Outcome {
  pass: boolean
  detail: string
}

function bounds(f: EntityFilter, env: Env): [Vec3, Vec3] | null {
  const boxes = select(f, env)
    .map(box3)
    .filter(([lo, hi]) => [...lo, ...hi].every(Number.isFinite))
  if (!boxes.length) return null
  const lo = [0, 1, 2].map((k) => Math.min(...boxes.map((b) => b[0][k]))) as Vec3
  const hi = [0, 1, 2].map((k) => Math.max(...boxes.map((b) => b[1][k]))) as Vec3
  return [lo, hi]
}

function checkCount(c: Extract<Check, { kind: 'count' }>, env: Env): Outcome {
  const k = select(c.where, env).length
  const pass = (c.eq === undefined || k === c.eq) && (c.min === undefined || k >= c.min) && (c.max === undefined || k <= c.max)
  const want = [c.eq !== undefined ? `= ${c.eq}` : '', c.min !== undefined ? `≥ ${c.min}` : '', c.max !== undefined ? `≤ ${c.max}` : ''].filter(Boolean).join(', ')
  return { pass, detail: `${k} object(s) match ${JSON.stringify(c.where)} (expected ${want})` }
}

function checkExtents(c: Extract<Check, { kind: 'extents' }>, env: Env): Outcome {
  const b = bounds(c.where ?? {}, env)
  const tol = c.tol ?? DEFAULT_TOL
  const pass = !!b && [c.min, c.max].every((want, i) => want.every((v, k) => Math.abs(b[i][k] - v) <= tol))
  return { pass, detail: b ? `extents ${p3(b[0])} .. ${p3(b[1])} (expected ${c.min.join(',')} .. ${c.max.join(',')})` : 'no objects with finite extents' }
}

function checkVolume(c: Extract<Check, { kind: 'volume' }>, env: Env): Outcome {
  const v = select({ type: 'SOLID3D', ...c.where }, env).reduce((s, e) => s + (volumeOf(e) ?? 0), 0)
  return { pass: relNear(v, c.value, c.rel ?? DEFAULT_VOLUME_REL), detail: `volume ${n(v)} (expected ${n(c.value)})` }
}

function checkArea(c: Extract<Check, { kind: 'area' }>, env: Env): Outcome {
  const a = select(c.where, env).reduce((s, e) => s + (areaOf(e) ?? 0), 0)
  return { pass: relNear(a, c.value, c.rel ?? DEFAULT_AREA_REL), detail: `area ${n(a)} (expected ${n(c.value)})` }
}

const SOLID_RULES: ReadonlySet<CheckRule> = new Set(['not_finite', 'invalid_solid', 'empty_solid'])

/** Sólidos válidos y no vacíos: las mismas reglas que le avisan al agente (`agent/checks.ts`). */
function checkSolids(env: Env): Outcome {
  const solids = env.ctx.doc.modelEntities.filter((e) => e.type === 'SOLID3D').map((e) => e.id)
  const bad = checkEntities(env.ctx.doc, solids).filter((w) => SOLID_RULES.has(w.rule))
  return { pass: !bad.length, detail: bad.length ? bad.map((w) => `${w.id} ${w.message}`).join('; ') : 'all solids valid' }
}

/** Lo creado o cambiado en el turno (respecto de la semilla), sin advertencias de geometría. */
function checkGeometry(env: Env): Outcome {
  const before = new Map(seedEntities(env.ctx.seed).map((e) => [e.id, JSON.stringify(e)]))
  const touched = entitiesOf(env.ctx.doc, 'all').filter((e) => before.get(e.id) !== JSON.stringify(e))
  const ws = checkEntities(env.ctx.doc, touched.map((e) => e.id))
  return { pass: !ws.length, detail: ws.length ? ws.map((w) => `${w.id} ${w.message}`).join('; ') : `no geometry warnings on ${touched.length} object(s)` }
}

function checkNoExtra(c: Extract<Check, { kind: 'noExtra' }>, env: Env): Outcome {
  const extra = entitiesOf(env.ctx.doc, c.space)
    .filter((e) => !env.seedIds.has(e.id))
    .filter((e) => !c.allow.some((f) => matches(e, f, env)))
  return { pass: !extra.length, detail: extra.length ? `unexpected: ${extra.slice(0, 5).map(describe).join('; ')}` : 'nothing unexpected' }
}

function checkSeedKept(env: Env): Outcome {
  const now = new Map(entitiesOf(env.ctx.doc, 'all').map((e) => [e.id, JSON.stringify(e)]))
  const lost = seedEntities(env.ctx.seed).filter((e) => now.get(e.id) !== JSON.stringify(e))
  return { pass: !lost.length, detail: lost.length ? `seed objects deleted or changed: ${lost.map((e) => e.id).join(', ')}` : 'seed objects intact' }
}

function checkLayer(c: Extract<Check, { kind: 'layer' }>, env: Env): Outcome {
  const l = env.ctx.doc.layers.find((x) => x.name.toLowerCase() === c.name.toLowerCase())
  if (!l) return { pass: false, detail: `layer ${c.name} does not exist` }
  const colorOk = c.color === undefined || parseColor(c.color) === l.color.toLowerCase()
  const typeOk = c.linetype === undefined || l.lineType.toLowerCase() === c.linetype.toLowerCase()
  return { pass: colorOk && typeOk, detail: `layer ${l.name}: color ${l.color}, linetype ${l.lineType}` }
}

function checkScripts(c: Extract<Check, { kind: 'scripts' }>, env: Env): Outcome {
  const re = new RegExp(c.deny, 'im')
  const hit = env.ctx.tools.filter((t) => t.name === 'run_commands').find((t) => re.test(String(t.args.script ?? '')))
  return { pass: !hit, detail: hit ? `a script matched ${c.deny}: ${String(hit.args.script).split('\n')[0]}` : `no script matched ${c.deny}` }
}

function checkToolErrors(c: Extract<Check, { kind: 'toolErrors' }>, env: Env): Outcome {
  const k = env.ctx.tools.filter((t) => t.isError).length
  return { pass: (c.min === undefined || k >= c.min) && (c.max === undefined || k <= c.max), detail: `${k} tool error(s)` }
}

function checkUsed(c: Extract<Check, { kind: 'used' }>, env: Env): Outcome {
  const k = env.ctx.tools.filter((t) => t.name === c.tool).length
  return { pass: (c.min === undefined || k >= c.min) && (c.max === undefined || k <= c.max), detail: `${c.tool} used ${k} time(s)` }
}

function checkTokens(c: Extract<Check, { kind: 'tokens' }>, env: Env): Outcome {
  const turn = env.ctx.turnTokens ?? 0
  const top = env.ctx.tools.reduce((m, t) => Math.max(m, t.tokens ?? 0), 0)
  const pass = (c.turn === undefined || turn <= c.turn) && (c.result === undefined || top <= c.result)
  return { pass, detail: `${turn} token(s) in the turn${c.turn === undefined ? '' : ` (cap ${c.turn})`}, longest tool result ≈ ${top}${c.result === undefined ? '' : ` (cap ${c.result})`}` }
}

function checkReply(c: Extract<Check, { kind: 'reply' }>, env: Env): Outcome {
  const ok = new RegExp(c.pattern, 'i').test(env.ctx.reply)
  return { pass: ok, detail: `reply ${ok ? 'matches' : 'does not match'} /${c.pattern}/` }
}

/** Pasos de deshacer = lotes que cambiaron el dibujo, y deshacerlos todos deja la semilla exacta. */
function checkUndo(c: Extract<Check, { kind: 'undo' }>, env: Env): Outcome {
  const r = env.ctx.undoAll()
  const pass = r.steps === r.batches && r.restoresSeed && (c.maxBatches === undefined || r.batches <= c.maxBatches)
  return { pass, detail: `${r.steps} undo step(s) for ${r.batches} batch(es)${r.restoresSeed ? '' : '; undoing them does not restore the seed'}` }
}

function checkRender(c: Extract<Check, { kind: 'render' }>, env: Env): Outcome {
  const s = env.ctx.doc.renderSetup as unknown as Record<string, unknown>
  const bad = Object.entries(c.settings).filter(([k, want]) => (Array.isArray(want) ? !(Number(s[k]) >= want[0] && Number(s[k]) <= want[1]) : s[k] !== want))
  return { pass: !bad.length, detail: `render scene: ${Object.entries(c.settings).map(([k, want]) => `${k} ${s[k]} (expected ${want})`).join(', ')}` }
}

function checkCamera(c: Extract<Check, { kind: 'camera' }>, env: Env): Outcome {
  const s = env.ctx.doc.renderSetup
  const cam = s.cameras.find((x) => x.id === s.activeCamera)
  if (!cam) return { pass: false, detail: 'no camera renders' }
  const [dx, dy, dz] = [0, 1, 2].map((k) => cam.position[k] - cam.target[k])
  const azimuth = ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360
  const elevation = (Math.atan2(dz, Math.hypot(dx, dy)) * 180) / Math.PI
  const tol = c.tol ?? 5
  const off = (a: number, b: number): number => Math.abs(((a - b + 540) % 360) - 180)
  const pass = (c.azimuth === undefined || off(azimuth, c.azimuth) <= tol) && (c.elevation === undefined || Math.abs(elevation - c.elevation) <= tol)
  return { pass, detail: `camera at azimuth ${n(azimuth)}, elevation ${n(elevation)} (expected ${c.azimuth ?? 'any'}, ${c.elevation ?? 'any'} ± ${tol})` }
}

function checkMaterial(c: Extract<Check, { kind: 'material' }>, env: Env): Outcome {
  const { doc } = env.ctx
  const layer = doc.layers.find((l) => l.name.toLowerCase() === c.layer.toLowerCase())
  const on = select({ layer: c.layer }, env).map((e) => doc.materials.find((m) => m.id === (e.material ?? layer?.material))?.name ?? 'none')
  const re = new RegExp(c.name, 'i')
  return { pass: on.length > 0 && on.every((x) => re.test(x)), detail: `materials on ${c.layer}: ${[...new Set(on)].map((x) => data(x, 60)).join(', ') || 'no objects'} (expected /${c.name}/)` }
}

function checkAnimation(c: Extract<Check, { kind: 'animation' }>, env: Env): Outcome {
  const list = env.ctx.doc.animations
  const pass = list.some((a) => a.tracks.some((t) => t.kind === c.track) && (c.duration === undefined || Math.abs(a.duration - c.duration) < 0.05))
  return { pass, detail: `animations: ${list.map((a) => `${n(a.duration)} s with ${a.tracks.map((t) => t.kind).join(', ')}`).join('; ') || 'none'}` }
}

type Runner = (c: Check, env: Env) => Outcome

const RUNNERS: Record<CheckKind, Runner> = {
  count: (c, env) => checkCount(c as Extract<Check, { kind: 'count' }>, env),
  extents: (c, env) => checkExtents(c as Extract<Check, { kind: 'extents' }>, env),
  volume: (c, env) => checkVolume(c as Extract<Check, { kind: 'volume' }>, env),
  area: (c, env) => checkArea(c as Extract<Check, { kind: 'area' }>, env),
  solids: (_c, env) => checkSolids(env),
  geometry: (_c, env) => checkGeometry(env),
  noExtra: (c, env) => checkNoExtra(c as Extract<Check, { kind: 'noExtra' }>, env),
  seedKept: (_c, env) => checkSeedKept(env),
  layer: (c, env) => checkLayer(c as Extract<Check, { kind: 'layer' }>, env),
  scripts: (c, env) => checkScripts(c as Extract<Check, { kind: 'scripts' }>, env),
  toolErrors: (c, env) => checkToolErrors(c as Extract<Check, { kind: 'toolErrors' }>, env),
  used: (c, env) => checkUsed(c as Extract<Check, { kind: 'used' }>, env),
  tokens: (c, env) => checkTokens(c as Extract<Check, { kind: 'tokens' }>, env),
  reply: (c, env) => checkReply(c as Extract<Check, { kind: 'reply' }>, env),
  render: (c, env) => checkRender(c as Extract<Check, { kind: 'render' }>, env),
  camera: (c, env) => checkCamera(c as Extract<Check, { kind: 'camera' }>, env),
  material: (c, env) => checkMaterial(c as Extract<Check, { kind: 'material' }>, env),
  animation: (c, env) => checkAnimation(c as Extract<Check, { kind: 'animation' }>, env),
  undo: (c, env) => checkUndo(c as Extract<Check, { kind: 'undo' }>, env),
}

/** Corre las verificaciones; las de deshacer van al final porque cambian el dibujo. */
export function runChecks(checks: Check[], ctx: EvalContext): CheckResult[] {
  const env: Env = { ctx, seedIds: new Set(seedEntities(ctx.seed).map((e) => e.id)) }
  const ordered = [...checks.filter((c) => c.kind !== 'undo'), ...checks.filter((c) => c.kind === 'undo')]
  return ordered.map((check) => ({ check, ...RUNNERS[check.kind](check, env) }))
}
