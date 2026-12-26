import { lightAzimuth, turnFor, type EnvironmentImage } from '../../core/render/environments'
import type { Vec3 } from '../../core/math'
import { eyeOfView, viewOfCamera, type Shot } from '../../core/render/lens'
import type { RenderLight, RenderSetup, SceneCamera } from '../../core/render/setup'
import { frameOf as mapFrame, type Mapping } from '../../core/materials/mapping'
import type { Placing, RenderEditKind, ScenePick } from '../../store/render'
import type { CameraState, SurfaceHit, Viewport } from '../Viewport'
import { add, alongAxis, cone, dragCamera, dragLight, dragPoint, focusDistance, found, frameOf, frustum, gate, len, lensFor, panel, rayPlane, riseOf, sub, sunDirection, sunUnder, unit, type HandleRole, type Ray, type SceneBox } from './handles'
import { dragGrip, gizmoGrips, gizmoShape, grab, gripId, dragRegion, turnRing, type GizmoMode, type Grip, type GripStart } from './mapGizmo'

/** Lo que la capa le pide a la vista de Render. */
export interface SceneHost {
  setup(): RenderSetup
  /** El HDRI con que se ilumina, si hay. */
  photo(): EnvironmentImage | undefined
  /** Milímetros por unidad del dibujo. */
  mm(): number
  pick(): ScenePick
  setPick(p: ScenePick): void
  /** Guarda un cambio de la escena: un paso de deshacer. */
  save(kind: RenderEditKind, patch: Partial<RenderSetup>): void
  placing(): Placing | null
  /** Ya se eligió dónde va: falta a dónde apunta. */
  aiming(on: boolean): void
  place(kind: Placing, position: Vec3, target: Vec3): void
  focusing(): boolean
  focus(p: Vec3): void
  /** ¿Un clic elige la cara tocada, y no la pieza? */
  picksFaces(): boolean
  pickFace(h: SurfaceHit | null, remove: boolean): void
  looking(): string | null
  /** La cámara de una animación que se está mostrando: el visor mira por ella. */
  shot(): Shot | null
  /** Por dónde pasa la cámara de la animación elegida. */
  route(): readonly Vec3[] | null
  look(id: string | null): void
  /** El mapeo de lo elegido, si se lo está acomodando. */
  mapping(): { map: Mapping; mode: GizmoMode } | null
  /** Lo que un clic en el modelo le va a dar al mapeo: hacia dónde mirar, el de otra pieza o un rectángulo. */
  mapPick(): 'normal' | 'copy' | 'region' | null
  mapPicked(h: SurfaceHit | null): void
  /** El mapeo mientras se lo arrastra; `last`, al soltarlo. */
  remap(m: Mapping, last: boolean): void
  /** Se dejó a medias: vuelve a como estaba. */
  unmap(): void
}

interface Handle {
  role: HandleRole
  kind: 'camera' | 'light' | 'sun' | 'map'
  id: string
  at: Vec3
  px: [number, number]
}
interface Drag {
  h: Handle
  /** De dónde a dónde: el punto agarrado y lo corrido que estaba el cursor de él. */
  off: Vec3
  setup: RenderSetup
  moved: boolean
}

/** Un manejador del mapeo que se está arrastrando. */
interface MapDrag {
  start: GripStart
  now: Mapping
  value: number
  moved: boolean
}

const REACH = { mouse: 13, touch: 24 }
const ARROW_PX = 46
const INK = { camera: '#7db4ff', picked: '#ff8a3d', focus: '#5fe0b7', halo: 'rgba(10, 12, 16, 0.6)', plate: 'rgba(22, 24, 29, 0.92)', text: '#f2f3f5' }
const UP: Vec3 = [0, 0, 1]
const AXIS_INK = ['#ff6b6b', '#7ddc7a', '#6fa8ff']
/** Lo que mide una flecha del mapeo, en la pantalla. */
const MAP_ARROW_PX = 64
/** Cada cuánto, a lo sumo, se rehace el modelo mientras se arrastra un mapeo: lo que tarda, por esto. */
const REST = 2

/**
 * Cámaras, luces y sol encima del visor del modelo: se ven, se eligen y se arrastran ahí mismo. Un canvas
 * aparte, así moverlos no redibuja el modelo ni entra en sus lotes.
 */
export class SceneLayer {
  private readonly canvas = document.createElement('canvas')
  private readonly ctx: CanvasRenderingContext2D
  private handles: Handle[] = []
  private drag: Drag | null = null
  private mapDrag: MapDrag | null = null
  private grips = new Map<string, Grip>()
  /** El rectángulo que se está marcando, en la pantalla de la página. */
  private region: { x: number; y: number; x1: number; y1: number; id: number } | null = null
  private hover: Handle | null = null
  /** Primer punto de lo que se está poniendo y dónde está el cursor. */
  private first: Vec3 | null = null
  private ghost: Vec3 | null = null
  /** Dónde quedaría con el cursor ahí. */
  private ghostStand: Vec3 | null = null
  private press: { x: number; y: number; id: number } | null = null
  /** Última cámara escrita o leída al mirar a través de ella. */
  private seen = ''
  /** Cámara que se está moviendo al mirar a través de ella. */
  private eye = ''
  private saveTimer: ReturnType<typeof setTimeout> | undefined
  private pipTimer: ReturnType<typeof setTimeout> | undefined
  private pipKey = ''
  private readonly off: Array<() => void> = []
  /** Lienzo de la vista chica de la cámara elegida. */
  pip: HTMLCanvasElement | null = null

  constructor(
    private readonly vp: Viewport,
    private readonly host: SceneHost,
  ) {
    this.ctx = this.canvas.getContext('2d')!
    this.canvas.className = 'rv-scene'
    this.canvas.setAttribute('data-testid', 'scene-layer')
    const el = vp.host
    el.appendChild(this.canvas)
    const on = <K extends keyof HTMLElementEventMap>(t: EventTarget, type: K, f: (e: HTMLElementEventMap[K]) => void): void => {
      t.addEventListener(type, f as EventListener, true)
      this.off.push(() => t.removeEventListener(type, f as EventListener, true))
    }
    on(el, 'pointerdown', this.down)
    on(window, 'pointermove', this.move)
    on(window, 'pointerup', this.up)
    on(window, 'pointercancel', this.up)
    on(el, 'dblclick', this.double)
    vp.onDrawn = () => this.draw()
    vp.invalidate()
  }

  dispose(): void {
    this.vp.onDrawn = null
    clearTimeout(this.pipTimer)
    this.flush()
    clearTimeout(this.remapTimer)
    for (const f of this.off) f()
    this.canvas.remove()
    this.vp.host.style.cursor = ''
  }

  /** Cambió la escena, la elección o la cámara por la que se mira. */
  refresh(): void {
    const cam = this.lookedAt()
    if (cam && !this.saveTimer) this.show(cam)
    this.frameShot()
    if (!this.host.placing()) this.first = this.ghost = null
    this.pipKey = ''
    this.vp.invalidate()
  }

  private filmed = false
  /** Con una animación a la vista, la lente y el recuadro son los de su cámara. */
  private frameShot(): void {
    const shot = this.host.shot()
    const { host } = this.vp
    if (shot) this.vp.setLens(lensFor(shot, this.aspect(), host.clientWidth / Math.max(1, host.clientHeight)))
    else if (this.filmed && !this.lookedAt()) this.vp.setLens(null)
    this.filmed = !!shot
  }

  private setup(): RenderSetup {
    return this.drag?.setup ?? this.host.setup()
  }
  private aspect(): number {
    const s = this.host.setup()
    return s.width / s.height
  }
  private boxed: { key: string; box: SceneBox } | null = null
  /** Lo que ocupa el modelo. */
  private box(): SceneBox {
    const key = this.vp.sceneKey()
    if (this.boxed?.key !== key) this.boxed = { key, box: this.measure() }
    return this.boxed.box
  }
  private measure(): SceneBox {
    return this.vp.extentsBox() ?? { min: [0, 0, 0], max: [1000 / this.host.mm(), 1000 / this.host.mm(), 0] }
  }

  // --- Mirar a través de una cámara ---------------------------------------------------------------------

  private lookedAt(): SceneCamera | undefined {
    return found(this.host.setup().cameras, this.host.looking() ?? undefined)
  }

  private show(c: SceneCamera): void {
    const { host } = this.vp
    this.vp.setLens(lensFor(c, this.aspect(), host.clientWidth / Math.max(1, host.clientHeight)))
    const v = viewOfCamera(c)
    const key = viewKey(v)
    if (key === this.seen) return
    this.vp.setCamera(v)
    this.seen = viewKey(this.vp.getCamera())
  }

  /** Mirando por una cámara, mover la vista la mueve: se guarda al quedarse quieta. */
  private follow(): void {
    const c = this.lookedAt()
    if (!c) return
    const key = viewKey(this.vp.getCamera())
    if (key === this.seen) return
    this.seen = key
    this.eye = c.id
    clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => this.flush(), 350)
  }

  /** Se dejó de mirar por la cámara. */
  left(): void {
    this.seen = ''
    this.refresh()
  }

  /** Guarda ya lo que se movió. */
  flush(): void {
    if (!this.saveTimer) return
    clearTimeout(this.saveTimer)
    this.saveTimer = undefined
    const c = found(this.host.setup().cameras, this.eye)
    if (!c) return
    const v = this.vp.getCamera()
    this.saveCamera(c.id, { position: eyeOfView(v), target: v.target })
  }

  private saveCamera(id: string, p: Partial<SceneCamera>): void {
    this.host.save('camera', { cameras: this.host.setup().cameras.map((c) => (c.id === id ? { ...c, ...p } : c)) })
  }

  // --- Mouse y dedos ------------------------------------------------------------------------------------

  private local(e: MouseEvent): [number, number] {
    const r = this.canvas.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top]
  }
  private ray(e: MouseEvent): Ray {
    return this.vp.rayAt(e.clientX, e.clientY)
  }

  private hit(e: PointerEvent | MouseEvent): Handle | null {
    const [x, y] = this.local(e)
    let best: Handle | null = null
    let reach = (e as PointerEvent).pointerType === 'touch' ? REACH.touch : REACH.mouse
    // Del último al primero: los de lo elegido van encima.
    for (let i = this.handles.length - 1; i >= 0; i--) {
      const h = this.handles[i]
      const d = Math.hypot(h.px[0] - x, h.px[1] - y)
      if (d < reach) [best, reach] = [h, d]
    }
    return best
  }

  private overUi(e: Event): boolean {
    return e.target instanceof Element && !!e.target.closest('button, select, input, .viewnet')
  }

  private readonly down = (e: PointerEvent): void => {
    if (this.overUi(e) || (e.pointerType !== 'touch' && e.button !== 0)) return
    const picking = this.host.mapPick()
    if (picking === 'region') {
      swallow(e)
      this.region = { x: e.clientX, y: e.clientY, x1: e.clientX, y1: e.clientY, id: e.pointerId }
      return
    }
    const h = this.host.placing() || this.host.focusing() || picking ? null : this.hit(e)
    if (!h && (this.host.placing() || this.host.focusing() || picking || this.host.picksFaces())) {
      this.press = this.press ? null : { x: e.clientX, y: e.clientY, id: e.pointerId }
      // Con un dedo se sigue pudiendo girar la vista mientras se elige el lugar.
      if (e.pointerType !== 'touch') swallow(e)
      return
    }
    if (!h) return
    swallow(e)
    if (h.kind === 'map') {
      const m = this.host.mapping()
      const grip = this.grips.get(h.id)
      if (!m || !grip) return
      this.mapDrag = { start: grab(m.map, grip, this.ray(e), this.vp.viewDir()), now: m.map, value: 0, moved: false }
      this.press = { x: e.clientX, y: e.clientY, id: e.pointerId }
      return
    }
    this.host.setPick(h.kind === 'sun' ? { kind: this.host.photo() ? 'environment' : 'sun' } : { kind: h.kind, id: h.id })
    const at = this.point(h, this.ray(e), h.at)
    this.drag = { h, off: at ? sub(h.at, at) : [0, 0, 0], setup: this.host.setup(), moved: false }
    this.press = { x: e.clientX, y: e.clientY, id: e.pointerId }
  }

  private readonly move = (e: PointerEvent): void => {
    if (this.region) {
      if (e.pointerId !== this.region.id) return
      swallow(e)
      this.region = { ...this.region, x1: e.clientX, y1: e.clientY }
      return this.vp.invalidate()
    }
    if (this.mapDrag) return this.moveMap(this.mapDrag, e)
    const d = this.drag
    if (d) {
      if (e.pointerId !== this.press?.id) return
      swallow(e)
      if (!d.moved && Math.hypot(e.clientX - this.press.x, e.clientY - this.press.y) < 3) return
      d.moved = true
      this.apply(d, e)
      this.vp.invalidate()
      return
    }
    if (!this.vp.host.contains(e.target as Node)) return
    if (this.host.mapPick()) {
      this.hover = null
      this.vp.host.style.cursor = 'crosshair'
      return
    }
    if (this.host.placing() || this.host.focusing()) {
      this.ghost = e.pointerType === 'touch' ? null : this.where(e)
      const kind = this.host.placing()
      this.ghostStand = this.ghost && kind && !this.first ? this.stand(kind, e, this.ghost) : null
      this.vp.host.style.cursor = 'crosshair'
      return this.vp.invalidate()
    }
    const h = e.buttons || this.overUi(e) ? null : this.hit(e)
    if (h?.role !== this.hover?.role || h?.id !== this.hover?.id) this.vp.invalidate()
    this.hover = h
    this.vp.host.style.cursor = h ? (h.role === 'height' || h.role === 'targetHeight' ? 'ns-resize' : 'grab') : ''
  }

  /** Arrastra un mapeo: su forma sigue al cursor siempre; el modelo, tan seguido como dé la máquina. */
  private moveMap(d: MapDrag, e: PointerEvent): void {
    if (e.pointerId !== this.press?.id) return
    swallow(e)
    if (!d.moved && Math.hypot(e.clientX - this.press.x, e.clientY - this.press.y) < 3) return
    const to = dragGrip(d.start, this.ray(e), this.vp.viewDir(), e.shiftKey)
    if (!to) return
    Object.assign(d, { now: to.m, value: to.value, moved: true })
    this.vp.invalidate()
    this.remapSoon()
  }
  private remapTimer: ReturnType<typeof setTimeout> | undefined
  /** Lo que tardó el último cambio en verse. */
  private remapCost = 0
  private remapSoon(): void {
    this.remapTimer ??= setTimeout(() => {
      const d = this.mapDrag
      const from = performance.now()
      if (d) this.host.remap(d.now, false)
      // El visor lo dibuja en el cuadro que sigue.
      requestAnimationFrame(() => requestAnimationFrame(() => (this.remapCost = performance.now() - from)))
      this.remapTimer = undefined
    }, Math.min(800, REST * this.remapCost))
  }
  private dropMap(): void {
    clearTimeout(this.remapTimer)
    this.remapTimer = undefined
    this.mapDrag = this.press = null
    this.vp.invalidate()
  }

  private readonly up = (e: PointerEvent): void => {
    const area = this.region
    if (area) {
      if (e.pointerId !== area.id) return
      swallow(e)
      this.region = null
      const to = e.type === 'pointerup' && this.markRegion(area)
      if (to) this.host.remap(to, true)
      return this.vp.invalidate()
    }
    const md = this.mapDrag
    if (md) {
      if (e.pointerId !== this.press?.id) return
      swallow(e)
      this.dropMap()
      if (!md.moved) return
      if (e.type === 'pointerup') this.host.remap(md.now, true)
      else this.host.unmap()
      return
    }
    const d = this.drag
    const p = this.press
    if (d) {
      if (e.pointerId !== p?.id) return
      swallow(e)
      this.drag = this.press = null
      if (d.moved && e.type === 'pointerup') this.commit(d)
      return this.vp.invalidate()
    }
    if (!p || e.pointerId !== p.id) return
    this.press = null
    if (e.type !== 'pointerup' || Math.hypot(e.clientX - p.x, e.clientY - p.y) > 8) return
    if (e.pointerType !== 'touch') swallow(e)
    else setTimeout(() => this.vp.cancelTap())
    this.click(e)
  }

  private readonly double = (e: MouseEvent): void => {
    const h = this.hit(e)
    if (h?.kind !== 'camera') return
    swallow(e)
    this.host.look(h.id)
  }

  /** Suelta lo que se esté arrastrando o poniendo. true si había algo. */
  cancel(): boolean {
    const had = !!this.drag || !!this.first || !!this.mapDrag || !!this.region
    if (this.mapDrag?.moved) this.host.unmap()
    this.dropMap()
    this.region = null
    this.drag = this.press = this.first = null
    this.host.aiming(false)
    this.vp.invalidate()
    return had
  }

  // --- Poner ------------------------------------------------------------------------------------------

  /** Punto de la escena bajo el cursor: la pieza que se ve ahí o el piso. */
  private where(e: MouseEvent): Vec3 | null {
    const s = this.vp.surfaceAt(e.clientX, e.clientY)
    if (s || this.host.focusing()) return s?.point ?? null
    const b = this.box()
    return dragPoint(this.ray(e), [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, b.min[2]], this.vp.viewDir())
  }

  /** Dónde queda lo que se pone con el cursor en `e`, que señala `p`. */
  private stand(kind: Placing, e: MouseEvent, p: Vec3): Vec3 {
    if (kind === 'camera') return this.lifted(kind, p)
    const b = this.box()
    const s = this.vp.surfaceAt(e.clientX, e.clientY)
    const ray = this.ray(e)
    if (!s) {
      // En el aire: bajo el cursor, a la distancia del modelo.
      const q = rayPlane(ray, [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2], this.vp.viewDir())
      return q && q[2] > b.min[2] + 0.3 * (b.max[2] - b.min[2]) ? q : this.lifted(kind, p)
    }
    // En un ambiente, sobre un techo o una pared: pegada ahí. Sobre un piso o un mueble: arriba.
    const mm = this.host.mm()
    const n = s.normal[0] * ray.dir[0] + s.normal[1] * ray.dir[1] + s.normal[2] * ray.dir[2] > 0 ? (s.normal.map((x) => -x) as Vec3) : s.normal
    return (b.max[2] - b.min[2]) * mm > 2200 && n[2] < 0.5 ? add(p, n, 60 / mm) : this.lifted(kind, p)
  }

  private click(e: MouseEvent): void {
    if (this.host.mapPick()) return this.host.mapPicked(this.vp.surfaceAt(e.clientX, e.clientY))
    if (!this.host.placing() && !this.host.focusing()) return this.host.pickFace(this.vp.surfaceAt(e.clientX, e.clientY), e.shiftKey)
    const p = this.where(e)
    if (!p) return
    if (this.host.focusing()) return this.host.focus(p)
    const kind = this.host.placing()
    if (!kind) return
    if (!this.first && kind !== 'point') {
      this.first = this.stand(kind, e, p)
      this.host.aiming(true)
      return this.vp.invalidate()
    }
    const position = this.first ?? this.stand(kind, e, p)
    this.first = this.ghost = null
    this.host.aiming(false)
    this.host.place(kind, position, len(sub(p, position)) > 1e-6 ? p : add(position, UP, -1))
  }

  /** Lo apoyado en `p`, a la altura en que se usa. */
  private lifted(kind: Placing, p: Vec3): Vec3 {
    const b = this.box()
    const s = Math.abs(p[2] - b.min[2]) < 0.3 * (b.max[2] - b.min[2]) ? p[2] : b.min[2]
    return [p[0], p[1], riseOf(kind, b, s, this.host.mm())]
  }

  // --- Arrastrar ----------------------------------------------------------------------------------------

  /** A dónde lleva el cursor a un manejador. `from`: dónde estaba. */
  private point(h: Handle, r: Ray, from: Vec3): Vec3 | null {
    const s = this.host.setup()
    const o = h.kind === 'camera' ? found(s.cameras, h.id) : found(s.lights, h.id)
    if (h.role === 'height' || h.role === 'targetHeight') {
      const t = alongAxis(r, from, UP)
      return t === null ? null : add(from, UP, t)
    }
    if (!o) return null
    const { forward } = frameOf(o.position, o.target)
    if (h.role === 'focus') {
      const t = alongAxis(r, o.position, forward)
      return t === null ? null : add(o.position, forward, Math.max(1e-3, t))
    }
    if (h.role === 'size') return rayPlane(r, o.position, forward)
    if (h.role === 'angle') return rayPlane(r, o.target, forward)
    return dragPoint(r, from, this.vp.viewDir())
  }

  private apply(d: Drag, e: PointerEvent): void {
    const base = this.host.setup()
    const { h } = d
    if (h.kind === 'sun') {
      const g = this.sunGlobe()
      const sun = sunUnder(this.ray(e), g.c, g.r)
      const photo = this.host.photo()
      // La foto se gira entera: la altura de su luz no cambia.
      d.setup = photo ? { ...base, envRotation: Math.round(turnFor(photo, sun.sunAzimuth)) } : { ...base, ...sun }
      return
    }
    // Apuntar: a la pieza que está bajo el cursor.
    const s = h.role === 'target' ? this.vp.surfaceAt(e.clientX, e.clientY) : null
    const p = s?.point ?? this.point(h, this.ray(e), h.at)
    if (!p) return
    let to = s ? p : add(p, d.off)
    if (h.role === 'height' || h.role === 'targetHeight') to = add(to, UP, -(h.at[2] - this.anchor(base, h)[2]))
    d.setup =
      h.kind === 'camera'
        ? { ...base, cameras: base.cameras.map((c) => (c.id === h.id ? { ...c, ...dragCamera(c, h.role, to) } : c)) }
        : { ...base, lights: base.lights.map((l) => (l.id === h.id ? { ...l, ...dragLight(l, h.role, to, this.host.mm()) } : l)) }
  }

  /** El mapeo de esquina a esquina de lo que se está marcando. */
  private markRegion(a: { x: number; y: number; x1: number; y1: number }): Mapping | null {
    const m = this.host.mapping()?.map
    if (!m?.box || Math.hypot(a.x1 - a.x, a.y1 - a.y) < 6) return null
    return dragRegion(m, this.vp.rayAt(a.x, a.y), this.vp.rayAt(a.x1, a.y1), this.vp.viewDir())
  }

  /** Punto que mueve una flecha de altura. */
  private anchor(s: RenderSetup, h: Handle): Vec3 {
    const o = (h.kind === 'camera' ? found(s.cameras, h.id) : found(s.lights, h.id))!
    return h.role === 'height' ? o.position : o.target
  }

  private commit(d: Drag): void {
    const { cameras, lights, sunAzimuth, sunElevation, envRotation } = d.setup
    if (d.h.kind === 'camera') this.host.save('camera', { cameras })
    else if (d.h.kind === 'light') this.host.save('light', { lights })
    else if (this.host.photo()) this.host.save(d.setup.backdrop === 'ground' ? 'scene' : 'light', { envRotation })
    else this.host.save('light', { sunAzimuth, sunElevation })
  }

  // --- Dibujo -------------------------------------------------------------------------------------------

  private sunGlobe(): { c: Vec3; r: number } {
    const b = this.box()
    const c: Vec3 = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2]
    const { clientWidth: w, clientHeight: h } = this.vp.host
    return { c, r: 0.38 * Math.min(w, h) * this.vp.unitsPerPx(c) }
  }

  private draw(): void {
    this.follow()
    const { clientWidth: w, clientHeight: h } = this.vp.host
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const [pw, ph] = [Math.round(w * dpr), Math.round(h * dpr)]
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw
      this.canvas.height = ph
      const cam = this.lookedAt()
      if (cam) this.vp.setLens(lensFor(cam, this.aspect(), w / Math.max(1, h)))
      this.frameShot()
    }
    const q = this.ctx
    q.setTransform(dpr, 0, 0, dpr, 0, 0)
    q.clearRect(0, 0, w, h)
    q.lineJoin = q.lineCap = 'round'
    this.handles = []
    const s = this.setup()
    const looked = this.lookedAt()
    const pick = this.host.pick()
    const id = 'id' in pick ? pick.id : null
    const photo = this.host.photo()
    if (s.lighting === 'sun') this.drawSun(s.sunAzimuth, s.sunElevation, pick.kind === 'sun')
    else if (photo) this.drawSun(lightAzimuth(photo, s.envRotation), photo.light[1], pick.kind === 'environment')
    // Lo elegido, al final: queda encima.
    for (const l of [...s.lights].sort((a, b) => +(a.id === id) - +(b.id === id))) this.drawLight(l, pick.kind === 'light' && l.id === id)
    for (const c of [...s.cameras].sort((a, b) => +(a.id === id) - +(b.id === id))) if (c.id !== looked?.id) this.drawCamera(c, pick.kind === 'camera' && c.id === id, c.id === s.activeCamera)
    const shot = this.host.shot()
    const route = shot ? null : this.host.route()
    if (route) this.path(route, INK.picked, { width: 2 })
    if (looked ?? shot) this.drawGate((looked ?? shot)!, w, h)
    this.drawMapping()
    this.drawGhost()
    this.schedulePip(s, pick)
  }

  private path(pts: readonly Vec3[], color: string, o: { close?: boolean; dash?: boolean; width?: number; fill?: string } = {}): void {
    const q = this.ctx
    const p = new Path2D()
    const n = pts.length - (o.close ? 0 : 1)
    let last: [number, number] | null = null
    for (let i = 0; i < n; i++) {
      const s = this.vp.segmentPx(pts[i], pts[(i + 1) % pts.length])
      if (!s) {
        last = null
        continue
      }
      if (!last || Math.hypot(last[0] - s[0], last[1] - s[1]) > 0.5) p.moveTo(s[0], s[1])
      p.lineTo(s[2], s[3])
      last = [s[2], s[3]]
    }
    if (o.fill) {
      q.fillStyle = o.fill
      q.fill(p)
    }
    q.setLineDash(o.dash ? [5, 5] : [])
    q.lineWidth = (o.width ?? 1.5) + 2
    q.strokeStyle = INK.halo
    q.stroke(p)
    q.lineWidth = o.width ?? 1.5
    q.strokeStyle = color
    q.stroke(p)
    q.setLineDash([])
  }

  private at(p: Vec3): [number, number] | null {
    const s = this.vp.segmentPx(p, p)
    return s ? [s[0], s[1]] : null
  }

  /** Un manejador redondo; `glyph` dibuja lo de adentro alrededor de 0,0. */
  private knob(h: Omit<Handle, 'px'>, r: number, fill: string, ring: string, glyph?: (q: CanvasRenderingContext2D) => void): void {
    const px = this.at(h.at)
    if (!px) return
    this.handles.push({ ...h, px })
    const over = this.hover?.role === h.role && this.hover.id === h.id
    const q = this.ctx
    q.beginPath()
    q.arc(px[0], px[1], over ? r + 2 : r, 0, 2 * Math.PI)
    q.fillStyle = fill
    q.fill()
    q.lineWidth = 2
    q.strokeStyle = ring
    q.stroke()
    if (!glyph) return
    q.save()
    q.translate(px[0], px[1])
    glyph(q)
    q.restore()
  }

  private label(p: Vec3, text: string): void {
    const px = this.at(p)
    if (!px) return
    const q = this.ctx
    q.font = '600 12px system-ui, sans-serif'
    const w = q.measureText(text).width
    q.fillStyle = INK.plate
    q.beginPath()
    q.roundRect(px[0] - w / 2 - 7, px[1] + 18, w + 14, 20, 5)
    q.fill()
    q.fillStyle = INK.text
    q.textAlign = 'center'
    q.textBaseline = 'middle'
    q.fillText(text, px[0], px[1] + 28.5)
  }

  /** La altura de algo que flota: una línea hasta el piso. */
  private plumb(p: Vec3, color: string): void {
    const floor = this.box().min[2]
    const u = this.vp.unitsPerPx(p)
    if (Math.abs(p[2] - floor) < 8 * u || Math.abs(this.vp.viewDir()[2]) > 0.97) return
    const foot: Vec3 = [p[0], p[1], floor]
    this.path([p, foot], color, { width: 1, dash: true })
    this.path(Array.from({ length: 20 }, (_, i): Vec3 => add(foot, [Math.cos((i * Math.PI) / 10), Math.sin((i * Math.PI) / 10), 0], 7 * u)), color, { close: true, width: 1 })
  }

  private arrow(kind: 'camera' | 'light', id: string, role: 'height' | 'targetHeight', p: Vec3): void {
    if (Math.abs(this.vp.viewDir()[2]) > 0.93) return
    const tip = add(p, UP, ARROW_PX * this.vp.unitsPerPx(p))
    this.path([p, tip], INK.picked, { width: 2 })
    this.knob({ role, kind, id, at: tip }, 6, INK.plate, INK.picked, (q) => chevron(q))
  }

  private aim(kind: 'camera' | 'light', id: string, target: Vec3): void {
    this.arrow(kind, id, 'targetHeight', target)
    this.knob({ role: 'target', kind, id, at: target }, 7, INK.plate, INK.picked, (q) => {
      q.beginPath()
      q.arc(0, 0, 2.2, 0, 2 * Math.PI)
      q.fillStyle = INK.picked
      q.fill()
    })
  }

  private drawCamera(c: SceneCamera, picked: boolean, active: boolean): void {
    const color = picked ? INK.picked : INK.camera
    const reach = len(sub(c.target, c.position))
    const a = this.aspect()
    const near = Math.min(reach, 70 * this.vp.unitsPerPx(c.position))
    this.plumb(c.position, color)
    for (const d of picked ? [reach, near] : [near]) {
      const f = frustum(c, a, d)
      this.path(f, color, { close: true, width: picked ? 1.75 : 1.25, fill: d === near ? 'rgba(125, 180, 255, 0.12)' : undefined })
      if (d === (picked ? reach : near)) for (const k of f) this.path([c.position, k], color, { width: 1 })
    }
    if (picked) {
      this.path([c.position, c.target], color, { dash: true, width: 1.25 })
      if (c.fStop > 0) {
        const { forward } = frameOf(c.position, c.target)
        const dist = focusDistance(c)
        this.path(frustum(c, a, dist), INK.focus, { close: true, fill: 'rgba(95, 224, 183, 0.10)' })
        this.knob({ role: 'focus', kind: 'camera', id: c.id, at: add(c.position, forward, dist) }, 6, INK.focus, INK.plate)
      }
      this.aim('camera', c.id, c.target)
      this.arrow('camera', c.id, 'height', c.position)
    }
    this.knob({ role: 'body', kind: 'camera', id: c.id, at: c.position }, 13, active ? color : INK.plate, active ? INK.plate : color, (q) => cameraGlyph(q, active ? '#101216' : color))
    if (picked || this.hover?.id === c.id) this.label(c.position, c.name)
  }

  private drawLight(l: RenderLight, picked: boolean): void {
    const color = picked ? INK.picked : l.on ? l.color : '#8b9099'
    this.plumb(l.position, color)
    if (l.kind === 'area') {
      const p = panel(l, this.host.mm())
      this.path(p, color, { close: true, width: 2, fill: l.on ? `${l.color}59` : 'rgba(139, 144, 153, 0.2)' })
      if (picked) this.knob({ role: 'size', kind: 'light', id: l.id, at: p[2] }, 6, INK.plate, INK.picked)
    }
    if (l.kind === 'spot') {
      const ring = cone(l)
      this.path(ring, color, { close: true, width: picked ? 1.75 : 1, fill: picked && l.on ? `${l.color}0d` : undefined })
      for (let i = 0; i < ring.length; i += 8) this.path([l.position, ring[i]], color, { width: 1 })
      if (picked) this.knob({ role: 'angle', kind: 'light', id: l.id, at: ring[0] }, 6, INK.plate, INK.picked)
    }
    if (l.kind !== 'point') {
      const { forward } = frameOf(l.position, l.target)
      const short = add(l.position, forward, Math.min(len(sub(l.target, l.position)), 46 * this.vp.unitsPerPx(l.position)))
      this.path([l.position, picked ? l.target : short], color, { dash: picked, width: 1.25 })
      if (picked) this.aim('light', l.id, l.target)
    }
    if (picked) this.arrow('light', l.id, 'height', l.position)
    this.knob({ role: 'body', kind: 'light', id: l.id, at: l.position }, 12, l.on ? l.color : '#4b5058', picked ? INK.picked : INK.plate, lampGlyph)
    if (picked || this.hover?.id === l.id) this.label(l.position, l.on ? l.name : `${l.name} (off)`)
  }

  private drawSun(azimuth: number, elevation: number, picked: boolean): void {
    const { c, r } = this.sunGlobe()
    const color = picked ? INK.picked : '#ffd35c'
    const at = add(c, sunDirection(azimuth, elevation), r)
    if (picked) {
      const ring = Array.from({ length: 48 }, (_, i) => add(c, sunDirection((i * 360) / 48, 0), r))
      this.path(ring, color, { close: true, width: 1 })
      this.path(Array.from({ length: 13 }, (_, i) => add(c, sunDirection(azimuth, (i * 90) / 12), r)), color, { width: 1 })
    }
    this.path([at, add(c, unit(sub(at, c)), 0.55 * r)], color, { dash: true })
    this.knob({ role: 'sun', kind: 'sun', id: 'sun', at }, 11, '#ffd35c', picked ? INK.picked : INK.plate, sunGlyph)
  }

  /** La forma del mapeo de lo elegido y los manejadores del modo en uso. */
  private drawMapping(): void {
    this.grips.clear()
    const m = this.host.mapping()
    if (!m?.map.box) return
    const map = this.mapDrag?.now ?? (this.region && this.markRegion(this.region)) ?? m.map
    const mode = this.mapDrag?.start.grip.mode ?? m.mode
    for (const s of gizmoShape(map)) this.path(s.pts, s.mark ? INK.focus : INK.picked, { width: s.mark ? 2.5 : 1.5 })
    if (this.host.mapPick()) return
    const centre = mapFrame(map.box!).at
    const active = this.mapDrag?.start.grip
    if (mode === 'turn') for (const k of [0, 1, 2] as const) if (!active || active.axis === k) this.path(turnRing(map, k), AXIS_INK[k], { width: 1.5 })
    for (const g of gizmoGrips(map, mode, MAP_ARROW_PX * this.vp.unitsPerPx(centre))) {
      const id = gripId(g)
      if (active && gripId(active) !== id) continue
      const ink = g.axis === 'free' ? INK.picked : AXIS_INK[g.axis]
      if (mode === 'move' && g.axis !== 'free') this.path([centre, g.at], ink, { width: 2 })
      this.grips.set(id, g)
      this.knob({ role: 'map', kind: 'map', id, at: g.at }, g.axis === 'free' ? 8 : 7, mode === 'size' ? INK.plate : ink, mode === 'size' ? ink : INK.plate)
      if (active && this.mapDrag?.moved) this.label(g.at, mode === 'turn' ? `${Math.round(this.mapDrag.value * 10) / 10}°` : `${Math.round(this.mapDrag.value * this.host.mm() * 100) / 100} mm`)
    }
  }

  /** Mirando por la cámara: lo que queda fuera de la imagen, oscurecido. */
  private drawGate(c: Shot, w: number, h: number): void {
    const g = gate(this.aspect(), w, h)
    const q = this.ctx
    q.fillStyle = 'rgba(12, 14, 18, 0.55)'
    q.beginPath()
    q.rect(0, 0, w, h)
    q.rect(g.x, g.y, g.w, g.h)
    q.fill('evenodd')
    q.lineWidth = 1.5
    q.strokeStyle = INK.picked
    q.strokeRect(g.x, g.y, g.w, g.h)
    if (c.fStop > 0 && c.focus) {
      const px = this.at(c.focus)
      if (px) {
        q.strokeStyle = INK.focus
        q.strokeRect(px[0] - 9, px[1] - 9, 18, 18)
      }
    }
  }

  /** Lo que se está por poner, siguiendo al cursor. */
  private drawGhost(): void {
    const kind = this.host.placing()
    const g = this.ghost
    if (!g) {
      if (this.first) this.spot(this.first)
      return
    }
    if (!kind) return this.spot(g, INK.focus)
    const p = this.first ?? this.ghostStand ?? g
    this.path([p, g], INK.picked, { dash: true })
    this.spot(p)
    this.spot(g)
    if (this.first && kind === 'camera') this.path(frustum({ position: p, target: g, focalLength: 50 }, this.aspect(), len(sub(g, p)) || 1), INK.picked, { close: true, width: 1 })
  }
  private spot(p: Vec3, color = INK.picked): void {
    const px = this.at(p)
    if (!px) return
    const q = this.ctx
    q.beginPath()
    q.arc(px[0], px[1], 5, 0, 2 * Math.PI)
    q.fillStyle = color
    q.fill()
    q.lineWidth = 2
    q.strokeStyle = INK.plate
    q.stroke()
  }

  // --- Vista chica de la cámara elegida -------------------------------------------------------------------

  private schedulePip(s: RenderSetup, pick: ScenePick): void {
    const c = pick.kind === 'camera' ? found(s.cameras, pick.id) : undefined
    if (!this.pip || !c) return
    const key = JSON.stringify([c.position, c.target, c.focalLength, c.straightVerticals, this.aspect(), this.vp.sceneKey()])
    if (key === this.pipKey) return
    clearTimeout(this.pipTimer)
    this.pipTimer = setTimeout(() => {
      const out = this.pip
      if (!out) return
      this.pipKey = key
      const a = this.aspect()
      const long = 2 * Math.max(120, out.clientWidth)
      out.width = Math.round(a >= 1 ? long : long * a)
      out.height = Math.round(a >= 1 ? long / a : long)
      this.vp.snapshot(viewOfCamera(c), lensFor(c, a, a, 1), out)
    }, 90)
  }
}

const viewKey = (v: CameraState): string => [...v.target, v.az, v.el, v.radius].map((n) => n.toPrecision(9)).join()

const swallow = (e: Event): void => {
  e.preventDefault()
  e.stopImmediatePropagation()
}

function cameraGlyph(q: CanvasRenderingContext2D, color: string): void {
  q.fillStyle = color
  q.beginPath()
  q.roundRect(-7, -4.5, 9, 9, 1.5)
  q.moveTo(3, -1)
  q.lineTo(7, -4)
  q.lineTo(7, 4)
  q.lineTo(3, 1)
  q.fill()
}
function lampGlyph(q: CanvasRenderingContext2D): void {
  q.strokeStyle = '#101216'
  q.lineWidth = 1.6
  q.beginPath()
  q.arc(0, -1.5, 4, 0.75 * Math.PI, 0.25 * Math.PI)
  q.lineTo(2, 4)
  q.lineTo(-2, 4)
  q.closePath()
  q.moveTo(-1.5, 6.5)
  q.lineTo(1.5, 6.5)
  q.stroke()
}
function sunGlyph(q: CanvasRenderingContext2D): void {
  q.strokeStyle = '#101216'
  q.lineWidth = 1.5
  q.beginPath()
  q.arc(0, 0, 2.6, 0, 2 * Math.PI)
  for (let i = 0; i < 8; i++) {
    const [s, c] = [Math.sin((i * Math.PI) / 4), Math.cos((i * Math.PI) / 4)]
    q.moveTo(4.6 * c, 4.6 * s)
    q.lineTo(6.8 * c, 6.8 * s)
  }
  q.stroke()
}
function chevron(q: CanvasRenderingContext2D): void {
  q.strokeStyle = INK.picked
  q.lineWidth = 1.6
  q.beginPath()
  q.moveTo(-2.6, -0.8)
  q.lineTo(0, -3.4)
  q.lineTo(2.6, -0.8)
  q.moveTo(-2.6, 0.8)
  q.lineTo(0, 3.4)
  q.lineTo(2.6, 0.8)
  q.stroke()
}
