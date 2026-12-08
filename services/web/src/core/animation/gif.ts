/**
 * Codificador GIF89a animado, sin dependencias: paleta local por cuadro (exacta con hasta 256 colores; si no,
 * corte por la mediana sobre un histograma de 15 bits), compresión LZW de código variable hasta 12 bits, retardo por
 * cuadro en centésimas y bucle infinito (extensión NETSCAPE2.0). Sin tramado: las vistas de CAD tienen pocos colores y
 * el tramado agrega ruido que cambia de un cuadro a otro.
 */

/** Bytes que crecen a medida que se escriben. */
class Bytes implements ByteSink {
  private buf = new Uint8Array(1 << 16)
  length = 0

  private reserve(n: number): void {
    if (this.length + n <= this.buf.length) return
    let size = this.buf.length * 2
    while (size < this.length + n) size *= 2
    const next = new Uint8Array(size)
    next.set(this.buf.subarray(0, this.length))
    this.buf = next
  }

  byte(b: number): void {
    this.reserve(1)
    this.buf[this.length++] = b & 0xff
  }

  u16(v: number): void {
    this.byte(v)
    this.byte(v >> 8)
  }

  bytes(src: ArrayLike<number>): void {
    this.reserve(src.length)
    this.buf.set(src, this.length)
    this.length += src.length
  }

  text(s: string): void {
    for (let i = 0; i < s.length; i++) this.byte(s.charCodeAt(i))
  }

  result(): Uint8Array {
    return this.buf.slice(0, this.length)
  }
}

/** Destino de bytes del codificador LZW. */
export interface ByteSink {
  byte(b: number): void
  bytes(src: ArrayLike<number>): void
}

/** Paleta (r, g, b seguidos, hasta 256 colores) e índice de cada píxel. */
export interface Indexed {
  palette: Uint8Array
  indices: Uint8Array
}

const MAX_COLORS = 256

/** Paleta exacta si la imagen tiene hasta 256 colores (null si tiene más). */
function exactPalette(rgba: ArrayLike<number>, n: number): Indexed | null {
  const map = new Map<number, number>()
  const indices = new Uint8Array(n)
  const colors: number[] = []
  for (let i = 0; i < n; i++) {
    const c = (rgba[4 * i] << 16) | (rgba[4 * i + 1] << 8) | rgba[4 * i + 2]
    let k = map.get(c)
    if (k === undefined) {
      if (colors.length >= MAX_COLORS) return null
      k = colors.length
      map.set(c, k)
      colors.push(c)
    }
    indices[i] = k
  }
  const palette = new Uint8Array(colors.length * 3)
  colors.forEach((c, k) => palette.set([(c >> 16) & 0xff, (c >> 8) & 0xff, c & 0xff], 3 * k))
  return { palette, indices }
}

const bin15 = (r: number, g: number, b: number): number => ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)
const channel = (bin: number, c: number): number => (bin >> (10 - 5 * c)) & 31

/** Caja del corte por la mediana: colores de 15 bits que tiene y su peso (cantidad de píxeles). */
interface Box {
  bins: number[]
  weight: number
}

/** Canal más ancho de una caja y su ancho (0 si no se puede partir). */
function widest(box: Box): { c: number; range: number } {
  let best = { c: 0, range: 0 }
  for (let c = 0; c < 3; c++) {
    let lo = 31
    let hi = 0
    for (const bin of box.bins) {
      const v = channel(bin, c)
      if (v < lo) lo = v
      if (v > hi) hi = v
    }
    if (hi - lo > best.range) best = { c, range: hi - lo }
  }
  return best
}

/** Parte una caja por la mediana ponderada de su canal más ancho. */
function split(box: Box, hist: Uint32Array, c: number): [Box, Box] {
  const bins = [...box.bins].sort((a, b) => channel(a, c) - channel(b, c))
  let acc = 0
  let cut = 1
  for (let i = 0; i < bins.length - 1; i++) {
    acc += hist[bins[i]]
    cut = i + 1
    if (acc * 2 >= box.weight) break
  }
  const a = bins.slice(0, cut)
  const b = bins.slice(cut)
  const w = (list: number[]) => list.reduce((s, x) => s + hist[x], 0)
  return [
    { bins: a, weight: w(a) },
    { bins: b, weight: w(b) },
  ]
}

/** Corte por la mediana sobre el histograma de 15 bits: hasta 256 colores, cada uno el promedio de su caja. */
function medianCut(rgba: ArrayLike<number>, n: number): Indexed {
  const hist = new Uint32Array(1 << 15)
  const pix = new Uint16Array(n)
  for (let i = 0; i < n; i++) {
    const b = bin15(rgba[4 * i], rgba[4 * i + 1], rgba[4 * i + 2])
    pix[i] = b
    hist[b]++
  }
  const used: number[] = []
  for (let b = 0; b < hist.length; b++) if (hist[b]) used.push(b)
  const boxes: Box[] = [{ bins: used, weight: n }]
  while (boxes.length < MAX_COLORS) {
    // La caja más pesada × ancha que todavía se puede partir.
    let pick = -1
    let score = 0
    let axis = 0
    boxes.forEach((box, i) => {
      if (box.bins.length < 2) return
      const { c, range } = widest(box)
      if (range > 0 && box.weight * range > score) {
        score = box.weight * range
        pick = i
        axis = c
      }
    })
    if (pick < 0) break
    boxes.splice(pick, 1, ...split(boxes[pick], hist, axis))
  }
  const palette = new Uint8Array(boxes.length * 3)
  const lut = new Uint8Array(1 << 15)
  boxes.forEach((box, k) => {
    const sum = [0, 0, 0]
    for (const bin of box.bins) {
      lut[bin] = k
      for (let c = 0; c < 3; c++) sum[c] += ((channel(bin, c) << 3) | 4) * hist[bin]
    }
    for (let c = 0; c < 3; c++) palette[3 * k + c] = Math.round(sum[c] / Math.max(1, box.weight))
  })
  const indices = new Uint8Array(n)
  for (let i = 0; i < n; i++) indices[i] = lut[pix[i]]
  return { palette, indices }
}

/** Paleta e índices de una imagen RGBA (se ignora el alfa). */
export function quantize(rgba: ArrayLike<number>, width: number, height: number): Indexed {
  const n = width * height
  return exactPalette(rgba, n) ?? medianCut(rgba, n)
}

/** Bits de la tabla de colores (la tabla tiene 2^bits entradas, al menos 2). */
export const tableBits = (colors: number): number => Math.max(1, Math.ceil(Math.log2(Math.max(2, colors))))

const MAX_CODE = 4096

/** Compresión LZW de GIF (códigos de `min + 1` a 12 bits, LSB primero) en sub-bloques de hasta 255 bytes. */
export function lzwEncode(indices: Uint8Array, minCodeSize: number, out: ByteSink): void {
  const clear = 1 << minCodeSize
  const eoi = clear + 1
  let size = minCodeSize + 1
  let next = eoi + 1
  let dict = new Map<number, number>()
  const block: number[] = []
  let cur = 0
  let bits = 0
  const flushBlock = () => {
    out.byte(block.length)
    out.bytes(block)
    block.length = 0
  }
  const emit = (code: number) => {
    cur |= code << bits
    bits += size
    while (bits >= 8) {
      block.push(cur & 0xff)
      if (block.length === 255) flushBlock()
      cur >>>= 8
      bits -= 8
    }
  }
  emit(clear)
  let prefix = indices.length ? indices[0] : 0
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i]
    const key = (prefix << 8) | k
    const code = dict.get(key)
    if (code !== undefined) {
      prefix = code
      continue
    }
    emit(prefix)
    if (next < MAX_CODE) {
      if (next >= 1 << size) size++
      dict.set(key, next++)
    } else {
      emit(clear)
      dict = new Map()
      size = minCodeSize + 1
      next = eoi + 1
    }
    prefix = k
  }
  emit(prefix)
  emit(eoi)
  if (bits > 0) block.push(cur & 0xff)
  if (block.length) flushBlock()
  out.byte(0)
}

/** GIF animado: `addFrame` por cuadro (RGBA de `width × height`) y `finish` para los bytes. */
export class GifEncoder {
  private readonly out = new Bytes()
  private frames = 0

  constructor(
    readonly width: number,
    readonly height: number,
    opts: { loop?: number } = {},
  ) {
    if (!(width >= 1 && height >= 1 && width <= 0xffff && height <= 0xffff)) throw new Error(`GIF size out of range: ${width}×${height}`)
    const o = this.out
    o.text('GIF89a')
    o.u16(width)
    o.u16(height)
    o.byte(0x70) // sin tabla global, 8 bits por canal
    o.byte(0) // fondo
    o.byte(0) // proporción del píxel
    // NETSCAPE2.0: repetir `loop` veces (0 = siempre).
    o.bytes([0x21, 0xff, 0x0b])
    o.text('NETSCAPE2.0')
    o.bytes([0x03, 0x01])
    o.u16(opts.loop ?? 0)
    o.byte(0)
  }

  /** Agrega un cuadro que dura `delayCs` centésimas de segundo. */
  addFrame(rgba: ArrayLike<number>, delayCs: number): void {
    const { palette, indices } = quantize(rgba, this.width, this.height)
    const bits = tableBits(palette.length / 3)
    const o = this.out
    // Control gráfico: sin transparencia, el cuadro queda (disposición 1) y su retardo.
    o.bytes([0x21, 0xf9, 0x04, 0x04])
    o.u16(Math.max(0, Math.round(delayCs)))
    o.bytes([0, 0])
    // Descriptor de la imagen con tabla local de 2^bits colores.
    o.byte(0x2c)
    o.u16(0)
    o.u16(0)
    o.u16(this.width)
    o.u16(this.height)
    o.byte(0x80 | (bits - 1))
    const table = new Uint8Array(3 << bits)
    table.set(palette)
    o.bytes(table)
    const min = Math.max(2, bits)
    o.byte(min)
    lzwEncode(indices, min, o)
    this.frames++
  }

  get frameCount(): number {
    return this.frames
  }

  finish(): Uint8Array {
    this.out.byte(0x3b)
    return this.out.result()
  }
}
