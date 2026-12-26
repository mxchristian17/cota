import { readFileSync } from 'node:fs'
import { PerspectiveCamera, Vector4 } from 'three'
import { describe, expect, it } from 'vitest'
import type { LensCamera } from './build'
import { clipFor, crop } from './denoiseGuides'
import { ALIGN, aligned, exposureFor, fromNet, INPUTS, LAYERS, lensSamples, OVERLAP, packConv, readTza, slices, spans, toNet } from './denoiseNet'

const bytes = (() => {
  const b = readFileSync(new URL('../../../public/render/denoise-guided.tza', import.meta.url))
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer
})()

describe('la red que limpia el ruido', () => {
  it('el archivo que viaja con Cota trae cada capa, y los canales de una entran en la que sigue', () => {
    const t = readTza(bytes)
    const channels = new Map([['input', INPUTS]])
    for (const l of LAYERS) {
      const entering = channels.get(l.from)!
      if (l.op === 'pool') {
        channels.set(l.id, entering)
        continue
      }
      const [out, inp, h, w] = t.get(`${l.id}.weight`)!.dims
      expect([l.id, inp, h, w]).toEqual([l.id, entering + (l.skip ? channels.get(l.skip)! : 0), 3, 3])
      expect(t.get(`${l.id}.bias`)!.dims).toEqual([out])
      // Lo que se junta va de a cuatro canales: la primera parte no puede quedar por la mitad.
      if (l.skip) expect(entering % 4).toBe(0)
      channels.set(l.id, out)
    }
    expect(channels.get('dec_conv0')).toBe(3)
    expect(t.size).toBe(2 * LAYERS.filter((l) => l.op === 'conv').length)
  })
  it('un archivo que no es la red se rechaza', () => {
    expect(() => readTza(new TextEncoder().encode('<!doctype html>').buffer as ArrayBuffer)).toThrow('could not be read')
    expect(() => readTza(new ArrayBuffer(0))).toThrow('could not be read')
  })
  it('cada peso va donde el shader lo busca', () => {
    // 5 canales entran y 6 salen; el valor dice de dónde es.
    const data = new Uint16Array(6 * 5 * 9)
    for (let o = 0; o < 6; o++) for (let i = 0; i < 5; i++) for (let k = 0; k < 9; k++) data[9 * (o * 5 + i) + k] = 1 + 1000 * o + 100 * i + k
    const p = packConv({ dims: [6, 5, 3, 3], data }, { dims: [6], data: new Uint16Array([10, 11, 12, 13, 14, 15]) })
    expect([p.inputs, p.outputs, p.width]).toEqual([2, 2, 73])
    const at = (x: number, row: number, c: number): number => p.data[4 * (row * p.width + x) + c]
    // Vecino 7, segunda tanda de entrada (el canal 4 es su primero), salida 5.
    expect(at(4 * (7 * 2 + 1), 1, 1)).toBe(1 + 5000 + 400 + 7)
    expect(at(4 * (0 * 2 + 0) + 3, 0, 2)).toBe(1 + 2000 + 300)
    expect([at(72, 0, 0), at(72, 1, 1), at(72, 1, 3)]).toEqual([10, 15, 0])
    expect(() => packConv({ dims: [4, 4, 5, 5], data }, { dims: [4], data })).toThrow('another shape')
  })
  it('los mosaicos cubren la imagen una sola vez y leen a los costados todo lo que mira la red', () => {
    for (const [length, tile] of [[1, 512], [512, 512], [513, 512], [1080, 640], [1920, 640], [8192, 640]]) {
      const s = spans(length, tile)
      let covered = 0
      for (const t of s) {
        expect(t.from).toBe(covered)
        covered = t.to
        expect(t.at % ALIGN).toBe(0)
        expect(t.size).toBeLessThanOrEqual(tile)
        if (t.at) expect(t.from - t.at).toBeGreaterThanOrEqual(OVERLAP)
        if (t.to < length) expect(t.at + t.size - t.to).toBeGreaterThanOrEqual(OVERLAP)
      }
      expect(covered).toBe(length)
    }
    expect([aligned(1), aligned(16), aligned(300)]).toEqual([16, 16, 304])
    expect([slices(3), slices(4), slices(9)]).toEqual([1, 1, 3])
  })
  it('la curva de luces va y vuelve, de la sombra al sol', () => {
    for (const y of [0, 1e-6, 1e-4, 0.01, 0.18, 1, 40, 5000, 65504]) expect(fromNet(toNet(y))).toBeCloseTo(y, y > 100 ? 0 : 5)
    expect(toNet(65504)).toBe(1)
  })
  it('la exposición lleva el brillo medio a un gris y no se confunde con el negro', () => {
    expect(exposureFor([2, 2, 2])).toBeCloseTo(0.09)
    expect(exposureFor([0, 0.5, NaN, 0.5])).toBeCloseTo(0.36)
    expect(exposureFor([0, 0])).toBe(1)
    expect(exposureFor([1, 9, 9, 9, 1, 9, 9, 9], 4)).toBeCloseTo(0.18)
  })
})

describe('las guías de la limpieza', () => {
  const camera = Object.assign(new PerspectiveCamera(40, 1.5, 0.1, 100), { bokehSize: 0, focusDistance: 5 }) as unknown as LensCamera
  camera.position.set(1, 2, 8)
  camera.lookAt(0, 0.5, 0)
  camera.updateMatrixWorld(true)
  const whole = { at: 0, size: 600, from: 0, to: 600 }
  const still = { x: 0, y: 0, u: 0, v: 0 }
  const px = (p: [number, number, number], at = still, x = whole, y = { ...whole, size: 400 }): [number, number] => {
    const v = new Vector4(...p, 1).applyMatrix4(clipFor(camera.matrix.clone(), camera, at, crop(600, x), crop(400, y)))
    return [((v.x / v.w + 1) / 2) * x.size, ((v.y / v.w + 1) / 2) * y.size]
  }
  /** Un punto a `depth` de la cámara, sobre su eje. */
  const ahead = (depth: number): [number, number, number] => camera.localToWorld(camera.position.clone().set(0, 0, -depth)).toArray() as [number, number, number]

  it('cada mosaico muestra su parte de la imagen, en el mismo lugar', () => {
    const [x, y] = px([0.7, 0.2, 1])
    const [tx, ty] = px([0.7, 0.2, 1], still, { at: 208, size: 320, from: 304, to: 528 }, { at: 96, size: 256, from: 192, to: 352 })
    expect(tx).toBeCloseTo(x - 208, 4)
    expect(ty).toBeCloseTo(y - 96, 4)
  })
  it('dentro de la lente, lo que está en foco queda quieto y el resto se corre', () => {
    const lens = { x: 0, y: 0, u: 0.05, v: -0.03 }
    const [near, sharp] = [ahead(2), ahead(5)]
    expect(px(sharp, lens)[0]).toBeCloseTo(300, 4)
    expect(px(sharp, lens)[1]).toBeCloseTo(200, 4)
    expect(Math.abs(px(near, lens)[0] - 300)).toBeGreaterThan(5)
    // Medio punto a la derecha y uno abajo.
    const [x, y] = px(sharp, { ...still, x: 0.5 / 600, y: -1 / 400 })
    expect([x, y].map((v) => +v.toFixed(3))).toEqual([300.5, 199])
  })
  it('las corridas se reparten en el punto y en toda la lente', () => {
    const s = lensSamples(48)
    expect(Math.max(...s.map((p) => Math.hypot(p.u, p.v)))).toBeLessThanOrEqual(1)
    for (const k of ['x', 'y', 'u', 'v'] as const) {
      expect(Math.abs(s.reduce((a, p) => a + p[k], 0) / 48)).toBeLessThan(0.1)
      expect(Math.min(...s.map((p) => p[k]))).toBeLessThan(-0.5)
      expect(Math.max(...s.map((p) => p[k]))).toBeGreaterThan(0.5)
    }
  })
})
