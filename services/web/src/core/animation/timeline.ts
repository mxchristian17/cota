import type { AnimationDef, AnimEasing, AnimKey, AnimRepeat, AnimTrack, CameraTrack, JointDef, SunTrack, ViewsTrack } from '../document/types'
import type { SceneCamera } from '../render/setup'
import type { Shot } from '../render/lens'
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
  /** Cámara del recorrido entre cámaras del render (null: ninguna pista). */
  shot: Shot | null
  /** Dónde está el sol del render, en grados (null: donde lo dejó la escena). */
  sun: { azimuth: number; elevation: number } | null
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

/**
 * Varios valores a la vez en `t`, entre cuadros clave ordenados. `smooth` es una sola curva por todos ellos, que
 * arranca y termina quieta y no frena en los del medio; `linear`, tramos rectos.
 */
export function samplePath(keys: Array<{ t: number; v: number[] }>, t: number, easing?: AnimEasing, repeat?: AnimRepeat): number[] {
  if (keys.length === 1) return keys[0].v
  const last = keys.length - 1
  const tt = wrapTime(t, keys[0].t, keys[last].t, repeat)
  const i = segmentOf(keys.map((k) => k.t), tt)
  const [a, b] = [keys[i], keys[i + 1]]
  const span = b.t - a.t
  if (!(span > 0)) return b.v
  const u = (tt - a.t) / span
  if (easing !== 'smooth') return a.v.map((v, c) => lerp(v, b.v[c], u))
  const slope = (k: number, c: number): number => {
    const dt = k > 0 && k < last ? keys[k + 1].t - keys[k - 1].t : 0
    return dt > 0 ? (keys[k + 1].v[c] - keys[k - 1].v[c]) / dt : 0
  }
  const [u2, u3] = [u * u, u * u * u]
  return a.v.map((v, c) => (2 * u3 - 3 * u2 + 1) * v + (u3 - 2 * u2 + u) * span * slope(i, c) + (3 * u2 - 2 * u3) * b.v[c] + (u3 - u2) * span * slope(i + 1, c))
}

/** Cada ángulo a partir del anterior por el camino corto, para que la curva no dé una vuelta de más. */
function unwound(keys: Array<{ t: number; v: number[] }>, channel: number, turn: number): void {
  for (let i = 1; i < keys.length; i++) {
    const d = keys[i].v[channel] - keys[i - 1].v[channel]
    keys[i].v[channel] -= Math.round(d / turn) * turn
  }
}

/**
 * Cámara del recorrido en `t`. Gira alrededor de lo que mira en vez de cortar camino: entre dos cámaras a los lados de
 * un mueble pasa por delante, no a través de él.
 */
export function sampleCameras(track: CameraTrack, t: number, cameras: readonly SceneCamera[]): Shot | null {
  const ks = track.cameras
    .map((k) => ({ t: k.t, c: cameras.find((x) => x.id === k.camera) }))
    .filter((k): k is { t: number; c: SceneCamera } => !!k.c && Number.isFinite(k.t))
    .sort((a, b) => a.t - b.t)
  if (!ks.length) return null
  // Si alguna enfoca un punto, las otras enfocan lo que miran. La apertura va como 1/f: 0 es todo en foco.
  const focused = ks.some((k) => k.c.focus)
  const keys = ks.map(({ t: at, c }) => {
    const d = [0, 1, 2].map((i) => c.position[i] - c.target[i])
    const dist = Math.hypot(...d) || 1e-3
    return { t: at, v: [...c.target, Math.atan2(d[1], d[0]), Math.asin(clamp(d[2] / dist, -1, 1)), Math.log(dist), Math.log(c.focalLength), c.fStop > 0 ? 1 / c.fStop : 0, c.exposure, ...(focused ? (c.focus ?? c.target) : [])] }
  })
  unwound(keys, 3, TAU)
  const v = samplePath(keys, t, track.easing, track.repeat)
  const [target, az, el, dist] = [[v[0], v[1], v[2]] as [number, number, number], v[3], v[4], Math.exp(v[5])]
  const near = ks.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a)).c
  return {
    position: [target[0] + dist * Math.cos(el) * Math.cos(az), target[1] + dist * Math.cos(el) * Math.sin(az), target[2] + dist * Math.sin(el)],
    target,
    focalLength: Math.exp(v[6]),
    fStop: v[7] > 1 / 64 ? 1 / v[7] : 0,
    exposure: v[8],
    straightVerticals: near.straightVerticals,
    ...(focused ? { focus: [v[9], v[10], v[11]] as [number, number, number] } : {}),
  }
}

export function sampleSun(track: SunTrack, t: number): { azimuth: number; elevation: number } | null {
  const keys = track.sun.filter((k) => [k.t, k.azimuth, k.elevation].every(Number.isFinite)).sort((a, b) => a.t - b.t).map((k) => ({ t: k.t, v: [k.azimuth, k.elevation] }))
  if (!keys.length) return null
  unwound(keys, 0, 360)
  const [az, el] = samplePath(keys, t, track.easing, track.repeat)
  return { azimuth: ((az % 360) + 360) % 360, elevation: clamp(el, -5, 90) }
}

/** Suma lo que aporta una pista al cuadro. */
function applyTrack(f: AnimFrame, tr: AnimTrack, views: NamedView[], cameras: readonly SceneCamera[]): void {
  if (tr.kind === 'sun') {
    f.sun = sampleSun(tr, f.t) ?? f.sun
    return
  }
  if (tr.kind === 'camera') {
    f.shot = sampleCameras(tr, f.t, cameras) ?? f.shot
    f.camera ||= !!f.shot
    return
  }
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
 * giro de la cámara (las órbitas se suman), vista interpolada, cámara y sol del render, y factor de explosión (se suman).
 */
export function evaluateAnimation(anim: AnimationDef, t: number, views: NamedView[] = [], cameras: readonly SceneCamera[] = []): AnimFrame {
  const f: AnimFrame = { t, values: {}, joints: false, orbit: 0, view: null, shot: null, sun: null, camera: false, explode: 0 }
  for (const tr of anim.tracks) applyTrack(f, tr, views, cameras)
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
    tracks: a.tracks.map((tr) => (KEYED.has(tr.kind) ? withKeys(tr, trackKeys(tr)) : { ...tr, keys: sortedKeys((tr as Extract<AnimTrack, { keys: AnimKey[] }>).keys) })),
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
export function defaultTrack(kind: AnimTrack['kind'], anim: AnimationDef, opts: { joint?: JointDef; dof?: 'angle' | 'offset'; views?: NamedView[]; cameras?: readonly SceneCamera[]; sun?: { azimuth: number; elevation: number } } = {}): AnimTrack | null {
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
  const spread = <T,>(list: readonly T[]): Array<{ t: number; item: T }> => list.map((item, i) => ({ t: list.length > 1 ? (d * i) / (list.length - 1) : 0, item }))
  if (kind === 'camera') return { kind: 'camera', cameras: spread(opts.cameras ?? []).map(({ t, item }) => ({ t, camera: item.id })), easing: 'smooth' }
  if (kind === 'sun') {
    // Cuatro horas de tarde a partir de donde está: 15° por hora, bajando.
    const { azimuth, elevation } = opts.sun ?? { azimuth: 135, elevation: 38 }
    return { kind: 'sun', sun: [{ t: 0, azimuth, elevation }, { t: d, azimuth: (azimuth + 60) % 360, elevation: Math.max(4, elevation - 30) }], easing: 'linear' }
  }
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

/** Cuadros de un recorrido como texto `t:CÁMARA, …`, con los nombres de las cámaras (o su id si ya no está). */
export function formatCameras(keys: CameraTrack['cameras'], cameras: readonly SceneCamera[]): string {
  return keys.map((k) => `${num(k.t)}:${cameras.find((c) => c.id === k.camera)?.name ?? k.camera}`).join(', ')
}
/** Lee `t:CÁMARA, …` (nombre o id); null si algo no se entiende o no hay una cámara así. */
export function parseCameras(text: string, cameras: readonly SceneCamera[]): CameraTrack['cameras'] | null {
  const out: CameraTrack['cameras'] = []
  for (const { t, view } of parseViews(text) ?? []) {
    const c = cameras.find((x) => x.id === view) ?? cameras.find((x) => x.name.toLowerCase() === view.toLowerCase())
    if (!c) return null
    out.push({ t, camera: c.id })
  }
  return out.length ? out : null
}
/** Cuadros del sol como texto `t:rumbo/altura, …`, en grados. */
export const formatSun = (keys: SunTrack['sun']): string => keys.map((k) => `${num(k.t)}:${num(k.azimuth)}/${num(k.elevation)}`).join(', ')
export function parseSun(text: string): SunTrack['sun'] | null {
  const out: SunTrack['sun'] = []
  for (const p of text.split(/[,;\s]+/).filter(Boolean)) {
    const m = /^(\d*\.?\d+):([-+]?\d*\.?\d+)\/([-+]?\d*\.?\d+)$/.exec(p)
    if (!m) return null
    out.push({ t: Number(m[1]), azimuth: Number(m[2]), elevation: clamp(Number(m[3]), -5, 90) })
  }
  return out.length ? out.sort((a, b) => a.t - b.t) : null
}

/** Por qué una pista no hace nada (null si está bien): la unión ya no está, no tiene ese valor, faltan vistas o cámaras. */
export function trackProblem(tr: AnimTrack, joints: JointDef[], views: NamedView[], cameras: readonly SceneCamera[] = []): string | null {
  if (tr.kind === 'camera') {
    const missing = tr.cameras.filter((k) => !cameras.some((c) => c.id === k.camera)).map((k) => k.camera)
    if (missing.length) return `camera(s) not found: ${missing.join(', ')}`
    return tr.cameras.length >= 2 ? null : 'needs two cameras'
  }
  if (tr.kind === 'sun') return tr.sun.length ? null : 'no keyframes'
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
  if (tr.kind === 'camera') return 'Camera path'
  if (tr.kind === 'sun') return 'Sun'
  return 'Explode'
}

/** Cuadros clave de cualquier pista, como texto. */
export function formatTrack(tr: AnimTrack, cameras: readonly SceneCamera[] = []): string {
  if (tr.kind === 'views') return formatViews(tr.views)
  if (tr.kind === 'camera') return formatCameras(tr.cameras, cameras)
  return tr.kind === 'sun' ? formatSun(tr.sun) : formatKeys(tr.keys, trackScale(tr))
}

/** Cambia todos los cuadros clave por los de un texto (el de `formatTrack`); un string dice qué se esperaba. */
export function parseTrack(tr: AnimTrack, text: string, cameras: readonly SceneCamera[] = []): AnimTrack | string {
  if (tr.kind === 'views') {
    const views = parseViews(text)
    return views ? { ...tr, views } : 'Write time:view pairs, e.g. 0:Front, 4:Iso.'
  }
  if (tr.kind === 'camera') {
    const keys = parseCameras(text, cameras)
    return keys ? { ...tr, cameras: keys } : 'Write time:camera pairs with cameras of the render, e.g. 0:Camera 1, 4:Camera 2.'
  }
  if (tr.kind === 'sun') {
    const sun = parseSun(text)
    return sun ? { ...tr, sun } : 'Write time:direction/height in degrees, e.g. 0:90/10, 4:180/50.'
  }
  const keys = parseKeys(text, trackScale(tr))
  return keys ? { ...tr, keys } : 'Write time:value pairs, e.g. 0:0, 2:90.'
}

/** Pistas cuyos cuadros no son un número. */
const KEYED: ReadonlySet<AnimTrack['kind']> = new Set(['views', 'camera', 'sun'])
type TrackKey = AnimKey | ViewsTrack['views'][number] | CameraTrack['cameras'][number] | SunTrack['sun'][number]
/** Cuadros clave de cualquier pista. */
export const trackKeys = (tr: AnimTrack): TrackKey[] => (tr.kind === 'views' ? tr.views : tr.kind === 'camera' ? tr.cameras : tr.kind === 'sun' ? tr.sun : tr.keys)
const withKeys = (tr: AnimTrack, keys: TrackKey[]): AnimTrack => {
  const field = tr.kind === 'views' ? 'views' : tr.kind === 'camera' ? 'cameras' : tr.kind === 'sun' ? 'sun' : 'keys'
  return { ...tr, [field]: [...keys].sort((a, b) => a.t - b.t) } as AnimTrack
}
/** Cambia el cuadro clave `i`: su instante o su valor. */
export const patchKey = (tr: AnimTrack, i: number, p: Partial<TrackKey>): AnimTrack => withKeys(tr, trackKeys(tr).map((k, j) => (j === i ? ({ ...k, ...p } as TrackKey) : k)))
/** Quita el cuadro clave `i`. */
export const dropKey = (tr: AnimTrack, i: number): AnimTrack => withKeys(tr, trackKeys(tr).filter((_, j) => j !== i))
/** El cuadro clave que cae en `t`, o -1. */
export const keyAt = (tr: AnimTrack, t: number, fps: number): number => trackKeys(tr).findIndex((k) => Math.abs(k.t - t) < 0.5 / fps)
/** Pone un cuadro clave en `t`; si ya hay uno ahí, le cambia el valor. */
export function putKey(tr: AnimTrack, key: TrackKey, fps: number): AnimTrack {
  const i = keyAt(tr, key.t, fps)
  return i < 0 ? withKeys(tr, [...trackKeys(tr), key]) : patchKey(tr, i, { ...key, t: trackKeys(tr)[i].t })
}

/** Descripción para listar: «Revolute1 angle 0:0, 4:90 (smooth, loop)». */
export function trackText(tr: AnimTrack, joints: JointDef[], cameras: readonly SceneCamera[] = []): string {
  const values = formatTrack(tr, cameras)
  const opts = [tr.easing ?? 'linear', tr.repeat && tr.repeat !== 'none' ? tr.repeat : ''].filter(Boolean).join(', ')
  return `${trackLabel(tr, joints)} ${values} (${opts})`
}
