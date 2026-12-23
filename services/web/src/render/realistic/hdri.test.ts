import { describe, expect, it } from 'vitest'
import { lightAzimuth, turnFor } from '../../core/render/environments'
import { RENDER_DEFAULTS } from '../../core/render/setup'
import { groundGeometry } from './backdrop'
import { makeEnvironment } from './environment'
import { decodeHdr, GROUND_REACH, groundMap, imageEnvironment, isPanorama, mainLight, meanLight, packHdr, shrink, smoothDouble, DAY_LEVEL, unpackHdr, type HdrImage } from './hdri'

const sky = (w: number, f: (x: number, y: number) => [number, number, number]): HdrImage & { data: Float32Array } => {
  const h = w / 2
  const data = new Float32Array(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set([...f(x, y), 1], 4 * (y * w + x))
  return { width: w, height: h, data }
}

describe('HDRI', () => {
  it('alumbra lo mismo que un día de sol, esté como esté expuesta la foto', () => {
    expect(meanLight(makeEnvironment({ ...RENDER_DEFAULTS, lighting: 'sun' }, 1024))).toBeCloseTo(DAY_LEVEL, 1)
    for (const k of [0.01, 1, 80]) expect(meanLight(unpackHdr(packHdr(sky(64, (x) => [k, k * (x / 64), k * 0.5]))))).toBeCloseTo(DAY_LEVEL, 1)
  })
  it('guarda el sol sin perderle fuerza', () => {
    const img = sky(128, (x, y) => (x === 40 && y === 12 ? [30000, 26000, 20000] : [0.3, 0.4, 0.6]))
    const back = unpackHdr(packHdr(img))
    const k = back.data[0] / img.data[0]
    const p = 4 * (12 * 128 + 40)
    for (let c = 0; c < 3; c++) expect(back.data[p + c] / (img.data[p + c] * k)).toBeCloseTo(1, 1)
  })
  it('al achicarla no se pierde luz, y lo imposible cuenta como negro', () => {
    const img = sky(256, (x, y) => (x === 9 && y === 60 ? [5000, 5000, 5000] : [1, 1, 1]))
    const sum = (d: ArrayLike<number>, n: number): number => { let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i]; return s / n }
    const small = shrink(img, 64)
    expect([small.width, small.height]).toEqual([64, 32])
    expect(sum(small.data, 64 * 32)).toBeCloseTo(sum(img.data, 256 * 128), 4)
    img.data[0] = NaN
    img.data[4] = Infinity
    img.data[8] = -3
    expect(shrink(img, 64).data.every((v) => Number.isFinite(v) && v >= 0)).toBe(true)
  })
  it('encuentra el sol y lo lleva a donde se pida', () => {
    // u = 0,5 mira a +X (rumbo 90); fila de arriba = cenit.
    const light = mainLight(sky(144, (x, y) => (x === 72 && y === 18 ? [900, 900, 900] : [0.5, 0.5, 0.5])))
    expect(Math.abs(light[0] - 90)).toBeLessThan(5)
    expect(Math.abs(light[1] - 45)).toBeLessThan(5)
    for (const az of [0, 45, 200, 359]) expect(lightAzimuth({ light }, turnFor({ light }, az))).toBeCloseTo(az, 6)
  })
  it('sólo acepta panoramas completos', () => {
    expect([isPanorama(4096, 2048), isPanorama(1024, 512), isPanorama(1920, 1080), isPanorama(2, 1)]).toEqual([true, true, false, false])
  })
  it('lee un .hdr con la fila de arriba primero', async () => {
    const px = [[255, 0, 0, 129], [0, 0, 255, 129]].flat() // rojo arriba, azul abajo
    const head = new TextEncoder().encode('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 2 +X 1\n')
    const img = await decodeHdr(new Uint8Array([...head, ...px]).buffer)
    const { data } = shrink(img, 1)
    expect([data[0] > 1, data[2], data[4], data[6] > 1]).toEqual([true, 0, 0, true])
  })
  it('al agrandarla queda suave y con la misma luz', () => {
    const img = sky(64, (x, y) => (x === 63 && y === 10 ? [100, 100, 100] : [1, 1, 1]))
    const big = smoothDouble(img)
    expect([big.width, big.height]).toEqual([128, 64])
    const sum = (d: ArrayLike<number>): number => { let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i]; return s }
    expect(sum(big.data) / 4).toBeCloseTo(sum(img.data), 1)
    // Pasa de un borde al otro: la foto da la vuelta.
    expect(big.data[4 * (21 * 128)]).toBeGreaterThan(1.5)
    // El punto más claro sigue en su lugar.
    let at = 0
    for (let i = 0; i < 128 * 64; i++) if (big.data[4 * i] > big.data[4 * at]) at = i
    expect([(at % 128) >> 1, at >> 8]).toEqual([63, 10])
  })
  it('como entorno, la fila 0 mira hacia abajo', () => {
    const e = imageEnvironment(packHdr(sky(64, (_, y) => (y < 16 ? [0, 0, 1] : [1, 0, 0]))), 64, false)
    expect(e.ground).toBeUndefined()
    expect(e.data[0]).toBeGreaterThan(e.data[2])
    expect(e.data[e.data.length - 2]).toBeGreaterThan(e.data[e.data.length - 4])
  })
})

describe('suelo de la foto', () => {
  it('un piso que devuelve la mitad de la luz queda con esa claridad', () => {
    // Cielo parejo de brillo 1: al piso le llega π, y uno que devuelve la mitad brilla 0,5.
    const env = imageEnvironment(packHdr(sky(128, (_, y) => (y < 32 ? [1, 1, 1] : [0.5, 0.5, 0.5]))), 128, true)
    const g = env.ground!
    const v = g.data[4 * (g.width * 500 + 500)] / 255
    expect(((v + 0.055) / 1.055) ** 2.4).toBeCloseTo(0.5, 1)
    expect(groundMap(env).data.length).toBe(g.data.length)
  })
  it('llega hasta donde la foto casi mira al horizonte', () => {
    const { position, uv, index } = groundGeometry(1.6)
    expect(Math.max(...position)).toBeCloseTo(1.6 * GROUND_REACH, 3)
    expect([Math.min(...uv), Math.max(...uv)]).toEqual([0, 1])
    expect(Math.max(...index)).toBe(position.length / 3 - 1)
  })
})
