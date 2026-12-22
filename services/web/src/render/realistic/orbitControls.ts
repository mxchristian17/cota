import type { Orbit } from './camera'

/** Lo que pasó con el mouse o los dedos sobre una vista. */
export interface OrbitHost {
  orbit(): Orbit
  /** `end` = terminó el gesto (ahí se guarda). */
  move(o: Orbit, end: boolean): void
  /** Alto visible a la distancia del centro, para que desplazar siga al cursor. */
  viewHeight(): number
  click(x: number, y: number, remove: boolean): void
  /** Ventana de selección; sin él, arrastrar con el botón izquierdo orbita. */
  box?(r: { x0: number; y0: number; x1: number; y1: number }, phase: 'drag' | 'end' | 'cancel', remove: boolean): void
  double?(): void
}

const CLICK_PX = 5

/**
 * Navegación de las dos vistas del render, igual a la del modelo: botón derecho orbita, el del medio o Shift+derecho
 * desplaza, la rueda acerca. Con los dedos: uno orbita, dos desplazan y acercan, un toque elige.
 */
export function attachOrbit(el: HTMLElement, host: OrbitHost): () => void {
  const pts = new Map<number, { x: number; y: number }>()
  let mode: 'orbit' | 'pan' | 'box' | 'pinch' | null = null
  let start = { x: 0, y: 0 }
  let moved = false
  let wheelEnd: ReturnType<typeof setTimeout> | undefined
  const local = (e: { clientX: number; clientY: number }): { x: number; y: number } => {
    const r = el.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  const orbit = (dx: number, dy: number, end: boolean): void => {
    const o = host.orbit()
    host.move({ ...o, az: o.az - dx * 0.008, el: Math.max(-1.45, Math.min(1.5, o.el + dy * 0.008)) }, end)
  }
  const pan = (dx: number, dy: number, zoom: number, end: boolean): void => {
    const o = host.orbit()
    const k = host.viewHeight() / Math.max(1, el.clientHeight)
    const [s, c] = [Math.sin(o.az), Math.cos(o.az)]
    const [se, ce] = [Math.sin(o.el), Math.cos(o.el)]
    const [r, u] = [-dx * k, dy * k]
    host.move({ ...o, dist: Math.max(1e-3, o.dist * zoom), target: [o.target[0] + c * r - s * se * u, o.target[1] + ce * u, o.target[2] - s * r - c * se * u] }, end)
  }
  const spread = (): { x: number; y: number; d: number } => {
    const [a, b] = [...pts.values()]
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 }
  }
  const down = (e: PointerEvent): void => {
    const p = local(e)
    pts.set(e.pointerId, p)
    el.setPointerCapture(e.pointerId)
    if (pts.size === 2) {
      if (mode === 'box') host.box?.({ x0: 0, y0: 0, x1: 0, y1: 0 }, 'cancel', false)
      mode = 'pinch'
      moved = true
      return
    }
    start = p
    moved = false
    if (e.pointerType !== 'touch' && e.button === 1) mode = 'pan'
    else if (e.pointerType !== 'touch' && e.button === 2) mode = e.shiftKey ? 'pan' : 'orbit'
    else mode = e.pointerType === 'touch' || !host.box ? 'orbit' : 'box'
    e.preventDefault()
  }
  const move = (e: PointerEvent): void => {
    const last = pts.get(e.pointerId)
    if (!last || !mode) return
    const p = local(e)
    if (mode === 'pinch' && pts.size === 2) {
      const a = spread()
      pts.set(e.pointerId, p)
      const b = spread()
      pan(b.x - a.x, b.y - a.y, a.d / b.d, false)
      return
    }
    if (!moved && Math.hypot(p.x - start.x, p.y - start.y) < CLICK_PX) return
    moved = true
    pts.set(e.pointerId, p)
    if (mode === 'orbit') orbit(p.x - last.x, p.y - last.y, false)
    else if (mode === 'pan') pan(p.x - last.x, p.y - last.y, 1, false)
    else host.box?.({ x0: start.x, y0: start.y, x1: p.x, y1: p.y }, 'drag', e.shiftKey)
  }
  const up = (e: PointerEvent): void => {
    if (!pts.delete(e.pointerId)) return
    const p = local(e)
    if (!moved && e.type === 'pointerup' && (mode === 'box' || (mode === 'orbit' && (e.button === 0 || e.pointerType === 'touch')))) host.click(p.x, p.y, e.shiftKey)
    else if (mode === 'box') host.box?.({ x0: start.x, y0: start.y, x1: p.x, y1: p.y }, e.type === 'pointerup' ? 'end' : 'cancel', e.shiftKey)
    else if (moved) host.move(host.orbit(), true)
    if (!pts.size) mode = null
  }
  const wheel = (e: WheelEvent): void => {
    e.preventDefault()
    const o = host.orbit()
    host.move({ ...o, dist: Math.max(1e-3, o.dist * Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.0022)) }, false)
    clearTimeout(wheelEnd)
    wheelEnd = setTimeout(() => host.move(host.orbit(), true), 350)
  }
  const menu = (e: Event): void => e.preventDefault()
  const dbl = (): void => host.double?.()
  const on: Array<[string, (e: never) => void]> = [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', up], ['wheel', wheel], ['contextmenu', menu], ['dblclick', dbl]]
  for (const [t, f] of on) el.addEventListener(t, f as unknown as EventListener, { passive: false })
  return () => {
    clearTimeout(wheelEnd)
    for (const [t, f] of on) el.removeEventListener(t, f as unknown as EventListener)
  }
}
