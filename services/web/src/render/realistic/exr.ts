/** Imagen EXR de media precisión sin comprimir: la luz sin revelar, para retocar la exposición después. */
export function encodeExr(img: { width: number; height: number; data: Float32Array }): Uint8Array<ArrayBuffer> {
  const { width: w, height: h, data } = img
  const head: number[] = []
  const str = (s: string): void => void head.push(...[...s].map((c) => c.charCodeAt(0)), 0)
  const i32 = (...v: number[]): void => v.forEach((n) => head.push(n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >> 24) & 255))
  const attr = (name: string, type: string, size: number): void => {
    str(name)
    str(type)
    i32(size)
  }
  i32(20000630, 2)
  attr('channels', 'chlist', 4 * 18 + 1)
  for (const c of ['A', 'B', 'G', 'R']) {
    str(c)
    i32(1, 0, 1, 1) // media precisión, sin submuestreo
  }
  head.push(0)
  attr('compression', 'compression', 1)
  head.push(0)
  for (const k of ['dataWindow', 'displayWindow']) {
    attr(k, 'box2i', 16)
    i32(0, 0, w - 1, h - 1)
  }
  attr('lineOrder', 'lineOrder', 1)
  head.push(0)
  attr('pixelAspectRatio', 'float', 4)
  head.push(0, 0, 0x80, 0x3f)
  attr('screenWindowCenter', 'v2f', 8)
  i32(0, 0)
  attr('screenWindowWidth', 'float', 4)
  head.push(0, 0, 0x80, 0x3f)
  head.push(0)
  const line = 8 + w * 8
  const start = head.length + 8 * h
  const out = new Uint8Array(start + line * h)
  out.set(head)
  const v = new DataView(out.buffer)
  for (let y = 0; y < h; y++) {
    const at = start + y * line
    v.setBigUint64(head.length + 8 * y, BigInt(at), true)
    v.setInt32(at, y, true)
    v.setInt32(at + 4, w * 8, true)
    for (const [k, ch] of [3, 2, 1, 0].entries()) for (let x = 0; x < w; x++) v.setUint16(at + 8 + 2 * (k * w + x), toHalf(data[4 * (y * w + x) + ch]), true)
  }
  return out
}

const f32 = new Float32Array(1)
const u32 = new Uint32Array(f32.buffer)
const HALF = new Float32Array(65536)
/** El número que representa uno de media precisión. */
export function fromHalf(h: number): number {
  if (!HALF[1]) for (let i = 1; i < 65536; i++) {
    const [e, m] = [(i >> 10) & 31, i & 1023]
    const v = e === 0 ? m * 2 ** -24 : e === 31 ? (m ? NaN : Infinity) : (1 + m / 1024) * 2 ** (e - 15)
    HALF[i] = i & 0x8000 ? -v : v
  }
  return HALF[h]
}

/** Número de media precisión (16 bits) más cercano. */
export function toHalf(x: number): number {
  if (Number.isNaN(x)) return 0
  f32[0] = Math.max(-65504, Math.min(65504, x))
  const b = u32[0]
  const sign = (b >> 16) & 0x8000
  const e = ((b >> 23) & 255) - 112
  const m = b & 0x7fffff
  if (e <= 0) return e < -10 ? sign : sign | (((m | 0x800000) >> (1 - e)) + 0x1000) >> 13
  return Math.min(sign | 0x7bff, (sign | (e << 10) | (m >> 13)) + ((m >> 12) & 1))
}
