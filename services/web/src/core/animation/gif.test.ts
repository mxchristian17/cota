import { describe, expect, it } from 'vitest'
import { GifEncoder, lzwEncode, quantize, tableBits, type ByteSink } from './gif'

/** Decodificador LZW de GIF mínimo, sólo para comprobar el codificador. */
function lzwDecode(data: Uint8Array, minCodeSize: number, count: number): Uint8Array {
  const clear = 1 << minCodeSize
  const eoi = clear + 1
  const out = new Uint8Array(count)
  let o = 0
  let size = minCodeSize + 1
  let dict: number[][] = []
  const reset = () => {
    dict = []
    for (let i = 0; i < clear; i++) dict.push([i])
    dict.push([], [])
    size = minCodeSize + 1
  }
  reset()
  let prev: number[] | null = null
  let pos = 0
  const read = (): number => {
    let code = 0
    for (let i = 0; i < size; i++, pos++) code |= ((data[pos >> 3] >> (pos & 7)) & 1) << i
    return code
  }
  for (;;) {
    const code = read()
    if (code === clear) {
      reset()
      prev = null
      continue
    }
    if (code === eoi) break
    let entry: number[]
    if (code < dict.length) entry = dict[code]
    else if (code === dict.length && prev) entry = [...prev, prev[0]]
    else throw new Error(`bad code ${code}`)
    for (const v of entry) out[o++] = v
    if (prev && dict.length < 4096) dict.push([...prev, entry[0]])
    if (dict.length === 1 << size && size < 12) size++
    prev = entry
  }
  expect(o).toBe(count)
  return out
}

interface Frame {
  delay: number
  palette: Uint8Array
  indices: Uint8Array
}

/** Lee un GIF de cuadros completos con tabla local (lo que escribe GifEncoder). */
function decodeGif(bytes: Uint8Array): { width: number; height: number; loop: number | null; frames: Frame[] } {
  const text = (a: number, n: number) => String.fromCharCode(...bytes.subarray(a, a + n))
  const u16 = (a: number) => bytes[a] | (bytes[a + 1] << 8)
  expect(text(0, 6)).toBe('GIF89a')
  const width = u16(6)
  const height = u16(8)
  let p = 13
  if (bytes[10] & 0x80) p += 3 << ((bytes[10] & 7) + 1)
  let loop: number | null = null
  let delay = 0
  const frames: Frame[] = []
  const subBlocks = (): Uint8Array => {
    const parts: number[] = []
    for (let n = bytes[p++]; n; n = bytes[p++]) {
      parts.push(...bytes.subarray(p, p + n))
      p += n
    }
    return Uint8Array.from(parts)
  }
  for (;;) {
    const tag = bytes[p++]
    if (tag === 0x3b) break
    if (tag === 0x21) {
      const label = bytes[p++]
      if (label === 0xf9) delay = u16(p + 2)
      if (label === 0xff && text(p + 1, 11) === 'NETSCAPE2.0') loop = u16(p + 14)
      p += bytes[p] + 1
      subBlocks()
      continue
    }
    expect(tag).toBe(0x2c)
    expect([u16(p), u16(p + 2), u16(p + 4), u16(p + 6)]).toEqual([0, 0, width, height])
    const packed = bytes[p + 8]
    p += 9
    expect(packed & 0x80).toBe(0x80)
    const entries = 1 << ((packed & 7) + 1)
    const palette = bytes.slice(p, p + 3 * entries)
    p += 3 * entries
    const min = bytes[p++]
    const indices = lzwDecode(subBlocks(), min, width * height)
    frames.push({ delay, palette, indices })
  }
  return { width, height, loop, frames }
}

const rgbAt = (f: Frame, i: number): number[] => {
  const k = f.indices[i]
  return [f.palette[3 * k], f.palette[3 * k + 1], f.palette[3 * k + 2]]
}

/** Imagen RGBA de `w × h` con el color que da `fn(x, y)`. */
function image(w: number, h: number, fn: (x: number, y: number) => number[]): Uint8Array {
  const px = new Uint8Array(4 * w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, g, b] = fn(x, y)
      px.set([r, g, b, 255], 4 * (y * w + x))
    }
  return px
}

describe('GIF', () => {
  it('escribe cabecera, bucle, retardos y colores exactos con pocos colores', () => {
    const w = 7
    const h = 5
    const red = image(w, h, (x) => (x < 3 ? [255, 0, 0] : [255, 255, 255]))
    const blue = image(w, h, (_x, y) => (y < 2 ? [0, 0, 255] : [10, 20, 30]))
    const gif = new GifEncoder(w, h)
    gif.addFrame(red, 4)
    gif.addFrame(blue, 5)
    expect(gif.frameCount).toBe(2)
    const bytes = gif.finish()
    expect(bytes[bytes.length - 1]).toBe(0x3b)
    const d = decodeGif(bytes)
    expect([d.width, d.height, d.loop, d.frames.length]).toEqual([7, 5, 0, 2])
    expect(d.frames.map((f) => f.delay)).toEqual([4, 5])
    expect(rgbAt(d.frames[0], 0)).toEqual([255, 0, 0])
    expect(rgbAt(d.frames[0], 3)).toEqual([255, 255, 255])
    expect(rgbAt(d.frames[1], 0)).toEqual([0, 0, 255])
    expect(rgbAt(d.frames[1], w * h - 1)).toEqual([10, 20, 30])
  })

  it('reduce a 256 colores con el corte por la mediana y queda cerca del original', () => {
    const w = 64
    const h = 64
    const px = image(w, h, (x, y) => [x * 4, y * 4, (x * y) & 255])
    const q = quantize(px, w, h)
    expect(q.palette.length / 3).toBeLessThanOrEqual(256)
    expect(q.palette.length / 3).toBeGreaterThan(64)
    let worst = 0
    for (let i = 0; i < w * h; i++) {
      const k = q.indices[i]
      for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(q.palette[3 * k + c] - px[4 * i + c]))
    }
    expect(worst).toBeLessThan(80)
    const gif = new GifEncoder(w, h)
    gif.addFrame(px, 2)
    const d = decodeGif(gif.finish())
    expect(d.frames[0].indices).toEqual(q.indices)
  })

  it('LZW: tabla llena (clear a 4096 códigos) y sub-bloques de 255 bytes ida y vuelta', () => {
    const n = 200 * 200
    const idx = new Uint8Array(n)
    let seed = 7
    for (let i = 0; i < n; i++) {
      seed = (seed * 1103515245 + 12345) >>> 0
      idx[i] = (seed >>> 16) & 255
    }
    const chunks: number[] = []
    const sink: ByteSink = {
      byte: (b) => chunks.push(b),
      bytes: (src) => chunks.push(...Array.from(src)),
    }
    lzwEncode(idx, 8, sink)
    // Los sub-bloques: largo ≤ 255 y terminador 0.
    const data: number[] = []
    let p = 0
    for (let len = chunks[p++]; len; len = chunks[p++]) {
      expect(len).toBeLessThanOrEqual(255)
      data.push(...chunks.slice(p, p + len))
      p += len
    }
    expect(p).toBe(chunks.length)
    expect(lzwDecode(Uint8Array.from(data), 8, n)).toEqual(idx)
    // Imagen de un solo color: tabla mínima de 2 entradas, código mínimo 2.
    expect(tableBits(1)).toBe(1)
    expect(tableBits(3)).toBe(2)
    expect(tableBits(256)).toBe(8)
    const one = new GifEncoder(3, 3)
    one.addFrame(image(3, 3, () => [9, 9, 9]), 10)
    const d = decodeGif(one.finish())
    expect(Array.from(d.frames[0].indices)).toEqual(new Array(9).fill(0))
    expect(rgbAt(d.frames[0], 4)).toEqual([9, 9, 9])
  })

  it('rechaza tamaños fuera de rango', () => {
    expect(() => new GifEncoder(0, 10)).toThrow()
    expect(() => new GifEncoder(70000, 10)).toThrow()
  })
})
