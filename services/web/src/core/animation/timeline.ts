import type { AnimationDef, AnimEasing, AnimKey, AnimRepeat, AnimTrack, JointDef, ViewsTrack } from '../document/types'
import type { DriveValues } from '../assembly/jointSolver'
import { jointValues } from '../assembly/joints'
import type { NamedView, ViewState } from '../view'

/**
 * Animaciones, parte pura: qué valen las pistas en un instante (valores de las uniones, giro y vista de la
 * cámara, separación de la vista explosionada), los instantes de los cuadros de un video y las utilidades del panel y
 * del comando (nombres, valores por defecto, cuadros clave como texto).
 */

export const DEFAULT_DURATION = 4
export const DEFAULT_FPS = 24
export const MIN_DURATION = 0.1
export const MAX_DURATION = 600
export const MIN_FPS = 1
export const MAX_FPS = 60

const DEG = 180 / Math.PI
const TAU = 2 * Math.PI
/** Recorrido por defecto de una pista nueva de desplazamiento (unidades del dibujo). */
const DEFAULT_OFFSET_SPAN = 10

/** Lo que vale una animación en un instante. */
export interface AnimFrame {
  t: number
  /** Valores de las uniones con pista (reemplazan los guardados al resolver). */
  values: DriveValues
  /** ¿Hay alguna pista de unión que valga en este instante? */
  joints: boolean
  /** Giro de la cámara alrededor del Z del mundo (radianes), sumado a la vista. */
  orbit: number
  /** Vista interpolada entre vistas guardadas (null: la cámara de partida). */
  view: ViewState | null
  /** ¿Alguna pista mueve la cámara? */
  camera: boolean
  /** Factor de separación de la vista explosionada (0 = armado). */
  explode: number
}

/** Suavizado de un tramo: `linear` = u, `smooth` = 3u² − 2u³ (arranca y frena despacio). */
export function ease(kind: AnimEasing | undefined, u: number): number {
  const x = Math.min(1, Math.max(0, u))
  return kind === 'smooth' ? x * x * (3 - 2 * x) : x
}

/** Lleva `t` al intervalo [t0, t1] de los cuadros clave: lo limita, lo repite o lo refleja (ida y vuelta). */
export function wrapTime(t: number, t0: number, t1: number, repeat: AnimRepeat = 'none'): number {
  const span = t1 - t0
  if (t <= t1 || repeat === 'none' || !(span > 0)) return Math.min(t1, Math.max(t0, t))
  if (repeat === 'loop') {
    const r = (t - t0) % span
    return r === 0 ? t1 : t0 + r // al terminar una vuelta se ve el último cuadro clave, no el primero
  }
  const r = (t - t0) % (2 * span)
  return r <= span ? t0 + r : t1 - (r - span)
}

/** Cuadros clave válidos ordenados por tiempo (los de igual tiempo quedan en su orden: un salto). */
export function sortedKeys(keys: AnimKey[]): AnimKey[] {
  return keys.filter((k) => Number.isFinite(k.t) && Number.isFinite(k.v)).sort((a, b) => a.t - b.t)
}

/** Tramo [i, i+1] de una lista ordenada de instantes que contiene `t` (ya dentro del intervalo). */
function segmentOf(times: number[], t: number): number {
  let i = 0
  while (i < times.length - 2 && t > times[i + 1]) i++
  return i
}

/** Valor de una pista numérica en `t` (null si no tiene cuadros clave). */
export function sampleKeys(keys: AnimKey[], t: number, easing?: AnimEasing, repeat?: AnimRepeat): number | null {
  const ks = sortedKeys(keys)
  if (!ks.length) return null
  if (ks.length === 1) return ks[0].v
  const tt = wrapTime(t, ks[0].t, ks[ks.length - 1].t, repeat)
  const i = segmentOf(
    ks.map((k) => k.t),
    tt,
  )
  const [a, b] = [ks[i], ks[i + 1]]
  const span = b.t - a.t
  if (!(span > 0)) return b.v
  return a.v + (b.v - a.v) * ease(easing, (tt - a.t) / span)
}

/** Diferencia angular más corta de `a` a `b` (en (−π, π]). */
function angleDelta(a: number, b: number): number {
  const d = (b - a) % TAU
  if (d > Math.PI) return d - TAU
  if (d <= -Math.PI) return d + TAU
  return d
}

const lerp = (a: number, b: number, u: number): number => a + (b - a) * u

/**
 * Vista intermedia: objetivo en línea recta, azimut por el camino corto, elevación lineal, alto visible geométrico (el
 * zoom se ve parejo) y la proyección de la vista más cercana. El «arriba» fijo de una vista en planta de una UCS sólo
 * en los extremos.
 */
export function lerpView(a: ViewState, b: ViewState, u: number): ViewState {
  if (u <= 0) return structuredClone(a)
  if (u >= 1) return structuredClone(b)
  const radius = a.radius > 0 && b.radius > 0 ? a.radius * (b.radius / a.radius) ** u : lerp(a.radius, b.radius, u)
  const out: ViewState = {
    target: [lerp(a.target[0], b.target[0], u), lerp(a.target[1], b.target[1], u), lerp(a.target[2], b.target[2], u)],
    az: a.az + angleDelta(a.az, b.az) * u,
    el: lerp(a.el, b.el, u),
    radius,
  }
  const mode = u < 0.5 ? a.mode : b.mode
  if (mode) out.mode = mode
  return out
}

const findView = (views: NamedView[], name: string): NamedView | undefined => views.find((v) => v.name.toUpperCase() === name.trim().toUpperCase())

/** Vista de una pista de vistas en `t` (null si no encuentra ninguna de sus vistas guardadas). */
export function sampleViews(track: ViewsTrack, t: number, views: NamedView[]): ViewState | null {
  const ks = track.views
    .map((k) => ({ t: k.t, view: findView(views, k.view)?.view }))
    .filter((k): k is { t: number; view: ViewState } => !!k.view && Number.isFinite(k.t))
    .sort((a, b) => a.t - b.t)
  if (!ks.length) return null
  if (ks.length === 1) return structuredClone(ks[0].view)
  const tt = wrapTime(t, ks[0].t, ks[ks.length - 1].t, track.repeat)
  const i = segmentOf(
    ks.map((k) => k.t),
    tt,
  )
  const [a, b] = [ks[i], ks[i + 1]]
  const span = b.t - a.t
  return lerpView(a.view, b.view, span > 0 ? ease(track.easing, (tt - a.t) / span) : 1)
}

/** Suma lo que aporta una pista al cuadro. */
function applyTrack(f: AnimFrame, tr: AnimTrack, views: NamedView[]): void {
  if (tr.kind === 'views') {
    const v = sampleViews(tr, f.t, views)
    if (v) {
      f.view = v
      f.camera = true
    }
    return
  }
  const v = sampleKeys(tr.keys, f.t, tr.easing, tr.repeat)
  if (v === null) return
  if (tr.kind === 'joint') {
    f.values[tr.joint] = { ...f.values[tr.joint], [tr.dof]: v }
    f.joints = true
  } else if (tr.kind === 'orbit') {
    f.orbit += v
    f.camera = true
  } else f.explode += v
}

/**
 * Lo que vale la animación en `t` (segundos): valores de las uniones (si dos pistas mueven el mismo grado, la última),
 * giro de la cámara (las órbitas se suman), vista interpolada y factor de explosión (se suman).
 */
export function evaluateAnimation(anim: AnimationDef, t: number, views: NamedView[] = []): AnimFrame {
  const f: AnimFrame = { t, values: {}, joints: false, orbit: 0, view: null, camera: false, explode: 0 }
  for (const tr of anim.tracks) applyTrack(f, tr, views)
  return f
}

/** Cámara de un cuadro: la vista interpolada (o la de partida) con la órbita sumada al azimut. */
export function cameraAt(frame: AnimFrame, start: ViewState): ViewState {
  const base = structuredClone(frame.view ?? start)
  if (!frame.orbit) return base
  delete base.up // girar alrededor del Z del mundo no respeta el «arriba» de una planta de UCS
  base.az += frame.orbit
  return base
}

/** Cantidad de cuadros de un video: uno cada `1/fps` desde 0 y el último en la duración exacta. */
export function frameCount(anim: Pick<AnimationDef, 'duration' | 'fps'>): number {
  return Math.max(1, Math.round(anim.duration * anim.fps)) + 1
}

/** Instante del cuadro `i` (el último, la duración). */
export function frameTime(anim: Pick<AnimationDef, 'duration' | 'fps'>, i: number): number {
  return i >= frameCount(anim) - 1 ? anim.duration : i / anim.fps
}

/** Instantes de todos los cuadros. */
export function frameTimes(anim: Pick<AnimationDef, 'duration' | 'fps'>): number[] {
  return Array.from({ length: frameCount(anim) }, (_, i) => frameTime(anim, i))
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

/** Duración y fps dentro de los límites, cuadros clave ordenados. */
export function normalizeAnimation(a: AnimationDef): AnimationDef {
  return {
    ...a,
    duration: clamp(Number.isFinite(a.duration) ? a.duration : DEFAULT_DURATION, MIN_DURATION, MAX_DURATION),
    fps: Math.round(clamp(Number.isFinite(a.fps) ? a.fps : DEFAULT_FPS, MIN_FPS, MAX_FPS)),
    tracks: a.tracks.map((tr) => (tr.kind === 'views' ? { ...tr, views: [...tr.views].sort((x, y) => x.t - y.t) } : { ...tr, keys: sortedKeys(tr.keys) })),
  }
}

/** Nombre libre para una animación nueva: `Animation1`, `Animation2`… */
export function nextAnimationName(list: AnimationDef[]): string {
  const used = new Set(list.map((a) => a.name.toLowerCase()))
  let n = 1
  while (used.has(`animation${n}`)) n++
  return `Animation${n}`
}

/** Id libre para una animación nueva. */
export function nextAnimationId(list: AnimationDef[]): string {
  const used = new Set(list.map((a) => a.id))
  let n = list.length + 1
  while (used.has(`A${n}`)) n++
  return `A${n}`
}

/** Animación vacía con los valores por defecto. */
export function newAnimation(list: AnimationDef[], name = nextAnimationName(list), duration = DEFAULT_DURATION, fps = DEFAULT_FPS): AnimationDef {
  return normalizeAnimation({ id: nextAnimationId(list), name, duration, fps, tracks: [] })
}

export const findAnimation = (list: AnimationDef[], name: string): AnimationDef | undefined => list.find((a) => a.name.toLowerCase() === name.trim().toLowerCase())

/** Factor de la pista para mostrarla: grados para ángulos y órbitas, el valor tal cual para el resto. */
export function trackScale(tr: AnimTrack): number {
  return (tr.kind === 'joint' && tr.dof === 'angle') || tr.kind === 'orbit' ? DEG : 1
}

/** Pista nueva con valores razonables: un cuarto de vuelta, 10 unidades, una vuelta de cámara, armado → separado. */
export function defaultTrack(kind: AnimTrack['kind'], anim: AnimationDef, opts: { joint?: JointDef; dof?: 'angle' | 'offset'; views?: NamedView[] } = {}): AnimTrack | null {
  const d = anim.duration
  if (kind === 'joint') {
    const j = opts.joint
    if (!j) return null
    const dof = opts.dof ?? jointValues(j.type)[0]
    if (!dof) return null
    const v0 = (dof === 'angle' ? j.angle : j.offset) ?? 0
    const span = dof === 'angle' ? Math.PI / 2 : DEFAULT_OFFSET_SPAN
    return { kind: 'joint', joint: j.id, dof, keys: [{ t: 0, v: v0 }, { t: d, v: v0 + span }], easing: 'smooth' }
  }
  if (kind === 'orbit') return { kind: 'orbit', keys: [{ t: 0, v: 0 }, { t: d, v: TAU }], easing: 'linear' }
  if (kind === 'explode') return { kind: 'explode', keys: [{ t: 0, v: 0 }, { t: d, v: 1 }], easing: 'smooth' }
  const names = (opts.views ?? []).map((v) => v.name)
  if (names.length < 2) return null
  return { kind: 'views', views: names.map((view, i) => ({ t: (d * i) / (names.length - 1), view })), easing: 'smooth' }
}

const num = (v: number): string => String(Math.round(v * 1e4) / 1e4)

/** Cuadros clave como texto `t:v, t:v` (valor por `scale`: grados para ángulos). */
export function formatKeys(keys: AnimKey[], scale = 1): string {
  return keys.map((k) => `${num(k.t)}:${num(k.v * scale)}`).join(', ')
}

/** Lee `t:v, t:v` (o separados por `;` o espacios); null si algo no se entiende o no hay ninguno. */
export function parseKeys(text: string, scale = 1): AnimKey[] | null {
  const parts = text
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter(Boolean)
  if (!parts.length) return null
  const out: AnimKey[] = []
  for (const p of parts) {
    const m = /^([-+]?\d*\.?\d+(?:e[-+]?\d+)?):([-+]?\d*\.?\d+(?:e[-+]?\d+)?)$/i.exec(p)
    if (!m) return null
    const t = Number(m[1])
    if (t < 0) return null
    out.push({ t, v: Number(m[2]) / scale })
  }
  return sortedKeys(out)
}

/** Vistas de una pista como texto `t:NOMBRE, …`. */
export function formatViews(views: ViewsTrack['views']): string {
  return views.map((k) => `${num(k.t)}:${k.view}`).join(', ')
}

/** Lee `t:NOMBRE, …`; null si algo no se entiende. */
export function parseViews(text: string): ViewsTrack['views'] | null {
  const parts = text
    .split(/[,;]+/)
    .map((s) => s.trim())
    .filter(Boolean)
  if (!parts.length) return null
  const out: ViewsTrack['views'] = []
  for (const p of parts) {
    const m = /^(\d*\.?\d+):(.+)$/.exec(p)
    if (!m) return null
    out.push({ t: Number(m[1]), view: m[2].trim() })
  }
  return out.sort((a, b) => a.t - b.t)
}

/** Por qué una pista no hace nada (null si está bien): la unión ya no está, no tiene ese valor, faltan vistas. */
export function trackProblem(tr: AnimTrack, joints: JointDef[], views: NamedView[]): string | null {
  if (tr.kind === 'joint') {
    const j = joints.find((x) => x.id === tr.joint)
    if (!j) return 'the joint is missing'
    if (!jointValues(j.type).includes(tr.dof)) return `${j.name} has no ${tr.dof}`
    return tr.keys.length ? null : 'no keyframes'
  }
  if (tr.kind === 'views') {
    const missing = tr.views.filter((k) => !findView(views, k.view)).map((k) => k.view)
    if (missing.length) return `view(s) not found: ${missing.join(', ')}`
    return tr.views.length >= 2 ? null : 'needs two views'
  }
  return tr.keys.length ? null : 'no keyframes'
}

/** Texto corto de una pista: «Revolute1 angle», «Camera orbit», «Views», «Explode». */
export function trackLabel(tr: AnimTrack, joints: JointDef[]): string {
  if (tr.kind === 'joint') return `${joints.find((x) => x.id === tr.joint)?.name ?? '?'} ${tr.dof}`
  if (tr.kind === 'orbit') return 'Camera orbit'
  if (tr.kind === 'views') return 'Views'
  return 'Explode'
}

/** Descripción para listar: «Revolute1 angle 0:0, 4:90 (smooth, loop)». */
export function trackText(tr: AnimTrack, joints: JointDef[]): string {
  const values = tr.kind === 'views' ? formatViews(tr.views) : formatKeys(tr.keys, trackScale(tr))
  const opts = [tr.easing ?? 'linear', tr.repeat && tr.repeat !== 'none' ? tr.repeat : ''].filter(Boolean).join(', ')
  return `${trackLabel(tr, joints)} ${values} (${opts})`
}
