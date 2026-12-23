import { describe, expect, it } from 'vitest'
import { RENDER_DEFAULTS } from '../../core/render/setup'
import { backdropCovers, backdropFor, backdropGeometry, backdropsFor } from './backdrop'
import { fitOrbit, orbitPosition } from './camera'
import { makeEnvironment } from './environment'
import type { EngineCamera, RenderBounds } from './types'

const box: RenderBounds = { min: [-0.8, 0, -0.25], max: [0.8, 0.7, 0.25] }
const ASPECT = 1.6
const look = (az: number, el: number, more = 1): EngineCamera => {
  const o = fitOrbit(box, az, el, 24, ASPECT)
  return { position: orbitPosition({ ...o, dist: o.dist * more }), target: o.target, fov: 24, fStop: 0, focus: 1, shiftY: 0 }
}
const setup = { ...RENDER_DEFAULTS, width: 1600, height: 1000 }

/** ¿Un rayo de la cámara pega en el telón? */
function hits(tris: Float32Array, o: readonly number[], d: readonly number[]): boolean {
  for (let i = 0; i < tris.length; i += 9) {
    const [a, b, c] = [0, 3, 6].map((k) => [tris[i + k], tris[i + k + 1], tris[i + k + 2]])
    const e = b.map((v, k) => v - a[k])
    const f = c.map((v, k) => v - a[k])
    const cross = (p: readonly number[], q: readonly number[]): number[] => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]]
    const dot = (p: readonly number[], q: readonly number[]): number => p[0] * q[0] + p[1] * q[1] + p[2] * q[2]
    const h = cross(d, f)
    const det = dot(e, h)
    if (Math.abs(det) < 1e-12) continue
    const s = o.map((v, k) => v - a[k])
    const u = dot(s, h) / det
    const q = cross(s, e)
    const v = dot(d, q) / det
    if (u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6 && dot(f, q) / det > 0) return true
  }
  return false
}

describe('telón del estudio', () => {
  it('tapa todo el cuadro desde cualquier lado, cerca y lejos', () => {
    for (const az of [-0.6, 0, 0.9, 2.5, 4]) for (const el of [0.12, 0.35, 0.8]) for (const more of [0.6, 1, 1.7]) {
      const cam = look(az, el, more)
      const g = backdropGeometry(setup, box, cam)
      const f = cam.target.map((v, i) => v - cam.position[i])
      const n = Math.hypot(...f)
      const fw = f.map((v) => v / n)
      const flat = Math.hypot(fw[0], fw[2])
      const right = [-fw[2] / flat, 0, fw[0] / flat]
      const up = [right[1] * fw[2] - right[2] * fw[1], right[2] * fw[0] - right[0] * fw[2], right[0] * fw[1] - right[1] * fw[0]]
      const tan = Math.tan((cam.fov * Math.PI) / 360)
      for (let k = 0; k <= 10; k++) for (const [u, v] of [[k / 5 - 1, -1], [k / 5 - 1, 1], [-1, k / 5 - 1], [1, k / 5 - 1]]) {
        const d = fw.map((w, i) => w + right[i] * u * tan * ASPECT + up[i] * v * tan)
        expect(hits(g.position, cam.position, d), `az ${az} el ${el} × ${more} (${u}, ${v})`).toBe(true)
      }
    }
  })
  it('termina cerca del cuadro, para que lo pulido refleje el estudio', () => {
    const d = backdropFor(box, look(-0.6, 0.26), ASPECT)
    expect(d.front).toBeLessThan(1.6 * 1.6)
    expect(d.top).toBeLessThan(1.6 * 2.5)
  })
  it('sirve mientras alcance y pide otro cuando no', () => {
    const d = backdropFor(box, look(0, 0.3), ASPECT)
    expect(backdropCovers(d, box, look(0.02, 0.31), ASPECT)).toBe(true)
    expect(backdropCovers(d, box, look(0, 0.3, 3), ASPECT)).toBe(false)
    expect(backdropCovers(d, box, look(1.2, 0.3), ASPECT)).toBe(false)
  })
})

it('el estudio tiene mucho para reflejar y ningún brillo inválido', () => {
  const e = makeEnvironment({ ...RENDER_DEFAULTS, lighting: 'studio' })
  let edges = 0
  // Una vuelta completa a la altura de los ojos: cuántas veces cambia de golpe la luz.
  const row = Math.round(e.height * 0.55) * e.width
  for (let i = 1; i < e.width; i++) {
    const [a, b] = [e.data[(row + i - 1) * 4 + 1], e.data[(row + i) * 4 + 1]]
    if (Math.abs(a - b) > 0.25 * Math.max(a, b)) edges++
  }
  expect(edges).toBeGreaterThan(20)
  expect(e.data.every((v) => Number.isFinite(v) && v >= 0)).toBe(true)
})

describe('telón de un video', () => {
  it('queda quieto si alcanza para todas las tomas', () => {
    const cams = [-0.3, 0, 0.4].map((az) => look(az, 0.2))
    const drops = backdropsFor(box, cams, ASPECT)
    expect(new Set(drops.map((d) => JSON.stringify(d))).size).toBe(1)
    for (const c of cams) expect(backdropCovers(drops[0], box, c, ASPECT)).toBe(true)
  })
  it('en una vuelta entera gira con la cámara, sin cambiar de tamaño ni saltar', () => {
    const cams = Array.from({ length: 24 }, (_, i) => look((i / 24) * 2 * Math.PI, 0.2))
    const drops = backdropsFor(box, cams, ASPECT)
    drops.forEach((d, i) => {
      expect(backdropCovers(d, box, cams[i], ASPECT)).toBe(true)
      expect([d.front, d.near, d.far, d.top]).toEqual([drops[0].front, drops[0].near, drops[0].far, drops[0].top])
      if (i) expect(Math.abs(d.heading - drops[i - 1].heading)).toBeCloseTo(15, 3)
    })
  })
})
