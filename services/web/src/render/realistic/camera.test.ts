import { describe, expect, it } from 'vitest'
import { RENDER_DEFAULTS } from '../../core/render/setup'
import { defaultCamera, engineCamera, fitOrbit, orbitOf, orbitPosition, verticalFov } from './camera'
import { encodeExr, toHalf } from './exr'
import { daySky } from './environment'
import type { RenderScene } from './types'

const scene = { origin: [100, 50, 0], metersPerUnit: 0.001, bounds: { min: [-1, 0, -0.5], max: [1, 0.8, 0.5] } } as unknown as RenderScene

describe('cámara del render', () => {
  it('el campo visual sale de la focal sobre el lado largo de 36 mm', () => {
    expect(verticalFov(18, 1)).toBeCloseTo(90, 6)
    expect(verticalFov(50, 1.5)).toBeCloseTo((2 * Math.atan(12 / 50) * 180) / Math.PI, 6)
    expect(verticalFov(18, 0.5)).toBeCloseTo(90, 6)
  })

  it('la órbita va y vuelve', () => {
    const o = orbitOf([1, 2, 3], [0.2, 0.1, -0.4])
    orbitPosition(o).forEach((v, i) => expect(v).toBeCloseTo([1, 2, 3][i], 9))
  })

  it('encuadra las ocho esquinas', () => {
    for (const [az, el] of [[0, 0], [-0.6, 0.26], [2, 1.2]]) {
      const [fov, aspect] = [30, 1.5]
      const o = fitOrbit(scene.bounds, az, el, fov, aspect, 1)
      const p = orbitPosition(o)
      const f = o.target.map((v, i) => (v - p[i]) / o.dist)
      const right = [Math.cos(az), 0, -Math.sin(az)]
      const up = [right[1] * f[2] - right[2] * f[1], right[2] * f[0] - right[0] * f[2], right[0] * f[1] - right[1] * f[0]]
      const t = Math.tan((fov * Math.PI) / 360)
      const dot = (a: number[], b: number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
      let edge = 0
      for (let i = 0; i < 8; i++) {
        const c = [0, 1, 2].map((k) => (i & (1 << k) ? scene.bounds.max[k] : scene.bounds.min[k]) - p[k])
        const z = dot(c, f)
        edge = Math.max(edge, Math.abs(dot(c, up)) / (z * t), Math.abs(dot(c, right)) / (z * t * aspect))
      }
      expect(edge).toBeLessThanOrEqual(1 + 1e-9)
      expect(edge).toBeGreaterThan(0.95)
    }
  })

  it('la cámara guardada queda en unidades del dibujo y con las verticales derechas mira a nivel', () => {
    const c = defaultCamera(scene, 1.5)
    const flat = engineCamera(c, { ...RENDER_DEFAULTS, straightVerticals: true }, scene, 1.5)
    const free = engineCamera(c, RENDER_DEFAULTS, scene, 1.5)
    expect(free.target[1]).toBeCloseTo(0.4, 6)
    expect(flat.target[1]).toBeCloseTo(flat.position[1], 9)
    expect(flat.shiftY).toBeLessThan(0)
    expect(free.shiftY).toBe(0)
  })

  it('el foco es la distancia al punto elegido, medida sobre el eje', () => {
    const c = { position: [100, 50, 1000] as [number, number, number], target: [100, 2050, 1000] as [number, number, number], focalLength: 50, focus: [600, 1050, 1000] as [number, number, number] }
    expect(engineCamera(c, RENDER_DEFAULTS, scene, 1.5).focus).toBeCloseTo(1, 9)
  })
})

describe('EXR', () => {
  it('guarda media precisión', () => {
    expect([0, 1, -2, 0.5, 65504, 1e9].map(toHalf)).toEqual([0, 0x3c00, 0xc000, 0x3800, 0x7bff, 0x7bff])
    expect(toHalf(2 ** -24)).toBe(1)
    expect(toHalf(NaN)).toBe(0)
  })

  it('escribe la cabecera, el índice de líneas y los canales en orden A B G R', () => {
    const f = encodeExr({ width: 2, height: 2, data: new Float32Array([1, 2, 4, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0.5, 0, 0, 1]) })
    const v = new DataView(f.buffer)
    expect(v.getUint32(0, true)).toBe(20000630)
    const line = 8 + 2 * 8
    const first = f.length - 2 * line
    expect(Number(v.getBigUint64(first - 16, true))).toBe(first)
    expect(v.getInt32(first + line, true)).toBe(1)
    expect([0, 4, 8, 12].map((k) => v.getUint16(first + 8 + k, true))).toEqual([1, 4, 2, 1].map(toHalf))
  })
})

describe('cielo de día', () => {
  const light = (el: number, clouds = 0): { sun: number; sky: number } => {
    const [w, h] = [512, 256]
    const e = daySky(200, el, 3, w, h, clouds)
    let [sun, sky] = [0, 0]
    for (let y = h / 2; y < h; y++) for (let x = 0; x < w; x++) {
      const lat = ((y + 0.5) / h - 0.5) * Math.PI
      const g = e.data[4 * (y * w + x) + 1] * Math.sin(lat) * Math.cos(lat) * (Math.PI / h) * ((2 * Math.PI) / w)
      if (e.data[4 * (y * w + x) + 1] > 20) sun += g
      else sky += g
    }
    return { sun, sky }
  }

  it('el sol da varias veces la luz del cielo: de ahí salen las sombras', () => {
    const { sun, sky } = light(40)
    expect(sun / sky).toBeGreaterThan(2.5)
    expect(sun / sky).toBeLessThan(6)
  })

  it('las nubes cambian el cielo, no el sol', () => {
    expect(light(40, 0.6).sun).toBeCloseTo(light(40).sun, 0)
    expect(light(40, 0.6).sky).not.toBeCloseTo(light(40).sky, 2)
  })
})
