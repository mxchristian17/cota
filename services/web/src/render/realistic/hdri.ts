import type { Environment } from './environment'
import { fromHalf } from './exr'
import type { Pixels } from './types'

/** Lectura, compresión y uso de los mapas HDRI. Todo esto corre en un worker. */

/** Luz sin revelar de un archivo, 4 valores por píxel; la fila 0 mira hacia arriba. */
export interface HdrImage {
  width: number
  height: number
  data: Float32Array | Uint16Array
}
/** Un HDRI como dos imágenes comunes (ver `EnvironmentImage`). */
export interface PackedHdr {
  color: Pixels
  gain: Pixels
  stops: number
}

/** Brillo medio de un día de sol de Cota: un HDRI recién importado alumbra lo mismo, sin importar cómo se fotografió. */
export const DAY_LEVEL = 0.6

export async function decodeHdr(bytes: ArrayBuffer): Promise<HdrImage> {
  const head = new Uint8Array(bytes, 0, Math.min(4, bytes.byteLength))
  const half = 1016 // THREE.HalfFloatType
  if (head[0] === 0x76 && head[1] === 0x2f && head[2] === 0x31 && head[3] === 0x01) {
    const { EXRLoader } = await import('three/examples/jsm/loaders/EXRLoader.js')
    const r = new EXRLoader().setDataType(half).parse(bytes) as unknown as HdrImage & { format: number }
    const px = r.width * r.height
    if (r.data.length !== px * 4) throw new Error('not a color image')
    return { width: r.width, height: r.height, data: upright(r) }
  }
  const { RGBELoader } = await import('three/examples/jsm/loaders/RGBELoader.js')
  const r = new RGBELoader().setDataType(half).parse(bytes) as HdrImage
  return { width: r.width, height: r.height, data: r.data }
}

/** `EXRLoader` entrega la fila de abajo primero. */
function upright(r: HdrImage): HdrImage['data'] {
  const row = r.width * 4
  const out = r.data.slice()
  for (let y = 0; y < r.height; y++) out.set(r.data.subarray(y * row, (y + 1) * row), (r.height - 1 - y) * row)
  return out
}

/** Panorama de 360° × 180°: el doble de ancho que de alto. */
export const isPanorama = (w: number, h: number): boolean => w >= 64 && Math.abs(w / h - 2) < 0.05

/** La imagen achicada a `width`, promediando: ninguna luz se pierde. Los valores imposibles cuentan como negro. */
export function shrink(img: HdrImage, width: number): HdrImage & { data: Float32Array } {
  const half = img.data instanceof Uint16Array
  const w = Math.min(width, img.width)
  const h = Math.max(1, Math.round((img.height * w) / img.width))
  const out = new Float32Array(w * h * 4)
  const [kx, ky] = [img.width / w, img.height / h]
  for (let y = 0; y < h; y++) {
    const [y0, y1] = [Math.floor(y * ky), Math.max(Math.floor(y * ky) + 1, Math.floor((y + 1) * ky))]
    for (let x = 0; x < w; x++) {
      const [x0, x1] = [Math.floor(x * kx), Math.max(Math.floor(x * kx) + 1, Math.floor((x + 1) * kx))]
      const o = 4 * (y * w + x)
      const n = (x1 - x0) * (y1 - y0)
      for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) {
        const p = 4 * (j * img.width + i)
        for (let c = 0; c < 3; c++) {
          const v = half ? fromHalf(img.data[p + c]) : img.data[p + c]
          if (v > 0 && v < Infinity) out[o + c] += v / n
        }
      }
      out[o + 3] = 1
    }
  }
  return { width: w, height: h, data: out }
}

const lum = (d: ArrayLike<number>, i: number): number => 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]
/** Brillo medio en todas las direcciones (las filas de los polos pesan menos). */
export function meanLight(img: { width: number; height: number; data: ArrayLike<number> }): number {
  let [sum, all] = [0, 0]
  for (let y = 0; y < img.height; y++) {
    const k = Math.sin(((y + 0.5) / img.height) * Math.PI)
    for (let x = 0; x < img.width; x++) sum += k * lum(img.data, 4 * (y * img.width + x))
    all += k * img.width
  }
  return sum / all
}

const toSrgb = (v: number): number => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)
const LINEAR = Float32Array.from({ length: 256 }, (_, i) => (i / 255 <= 0.04045 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4))

/** De dónde viene la luz más fuerte por encima del horizonte (ver `EnvironmentImage.light`). */
export function mainLight(img: HdrImage & { data: Float32Array }): [number, number] {
  const s = shrink(img, 72)
  let [best, at] = [-1, 0]
  for (let y = 0; y < s.height >> 1; y++) for (let x = 0; x < s.width; x++) {
    const v = lum(s.data, 4 * (y * s.width + x))
    if (v > best) [best, at] = [v, y * s.width + x]
  }
  const [x, y] = [at % s.width, Math.floor(at / s.width)]
  return [Math.round((((x + 0.5) / s.width) * 360 + 270) % 360), Math.round(90 - ((y + 0.5) / s.height) * 180)]
}

export function packHdr(img: HdrImage & { data: Float32Array }, light = DAY_LEVEL): PackedHdr {
  const n = img.width * img.height
  const mean = meanLight(img)
  const level = mean > 0 ? light / mean : 1
  let top = 1
  for (let i = 0; i < n * 4; i++) if (i % 4 < 3) top = Math.max(top, img.data[i] * level)
  const stops = Math.log2(top)
  const color = new Uint8ClampedArray(n * 4)
  const gain = new Uint8ClampedArray(n * 4)
  for (let p = 0; p < n * 4; p += 4) {
    const over = Math.max(1, level * Math.max(img.data[p], img.data[p + 1], img.data[p + 2]))
    const g = stops ? Math.round((255 * Math.log2(over)) / stops) : 0
    // El color absorbe el redondeo del brillo, salvo cuando ya está en el blanco.
    const k = level / 2 ** ((g * stops) / 255)
    for (let c = 0; c < 3; c++) {
      color[p + c] = 255 * toSrgb(Math.min(1, img.data[p + c] * k))
      gain[p + c] = g
    }
    color[p + 3] = gain[p + 3] = 255
  }
  return { color: { width: img.width, height: img.height, data: color }, gain: { width: img.width, height: img.height, data: gain }, stops }
}

export function unpackHdr({ color, gain, stops }: PackedHdr): HdrImage & { data: Float32Array } {
  const n = color.width * color.height
  const data = new Float32Array(n * 4)
  const same = gain.width === color.width && gain.height === color.height
  const up = Float32Array.from({ length: 256 }, (_, i) => 2 ** ((i * stops) / 255))
  for (let p = 0; p < n * 4; p += 4) {
    const k = same ? up[gain.data[p]] : 1
    for (let c = 0; c < 3; c++) data[p + c] = LINEAR[color.data[p + c]] * k
    data[p + 3] = 1
  }
  return { width: color.width, height: color.height, data }
}

/** Radio del suelo fotografiado, en alturas de la cámara que sacó la foto. */
export const GROUND_REACH = 20
const GROUND_SIZE = 1024
/** Ángulo desde la vertical donde el suelo empieza a fundirse: a unas cinco alturas de distancia. */
const FADE = Math.atan(5)

/**
 * El suelo de la foto como textura de un piso: qué tan claro es cada punto, sacando la luz que le llega. Puesto debajo
 * del modelo se ve igual que en la foto, y además recibe su sombra. Va del centro (lo que está justo debajo de la
 * cámara) al borde en ángulos parejos, así lo cercano no se pixela.
 */
export function groundMap(env: Environment): Pixels {
  const { width: w, height: h, data } = env
  const at = (y: number, x: number): number => 4 * (y * w + x)
  // Luz que recibe un piso horizontal. En `Environment` la fila 0 mira hacia abajo.
  const light = [0, 0, 0]
  for (let y = h >> 1; y < h; y++) {
    const lat = ((y + 0.5) / h - 0.5) * Math.PI
    const k = Math.sin(lat) * Math.cos(lat) * (Math.PI / h) * ((2 * Math.PI) / w)
    for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) light[c] += data[at(y, x) + c] * k
  }
  const out = new Uint8ClampedArray(GROUND_SIZE * GROUND_SIZE * 4)
  const most = Math.atan(GROUND_REACH)
  for (let j = 0, o = 0; j < GROUND_SIZE; j++) for (let i = 0; i < GROUND_SIZE; i++, o += 4) {
    const [s, t] = [(2 * (i + 0.5)) / GROUND_SIZE - 1, (2 * (j + 0.5)) / GROUND_SIZE - 1]
    const down = Math.min(most, Math.hypot(s, t) * most)
    const x = ((Math.atan2(t, s) / (2 * Math.PI) + 0.5) * w - 0.5 + w) % w
    const y = Math.max(0, (down / Math.PI) * h - 0.5)
    const [x0, y0] = [Math.floor(x), Math.floor(y)]
    const [fx, fy, x1, y1] = [x - x0, y - y0, (x0 + 1) % w, Math.min(h - 1, y0 + 1)]
    for (let c = 0; c < 3; c++) {
      const v = (data[at(y0, x0) + c] * (1 - fx) + data[at(y0, x1) + c] * fx) * (1 - fy) + (data[at(y1, x0) + c] * (1 - fx) + data[at(y1, x1) + c] * fx) * fy
      out[o + c] = 255 * toSrgb(Math.min(0.92, (Math.PI * v) / Math.max(1e-6, light[c])))
    }
    // Hacia el borde se funde con el fondo: visto desde otro lado que la foto, el corte no puede coincidir justo.
    const k = Math.min(1, Math.max(0, (down - FADE) / (most - FADE)))
    out[o + 3] = 255 * (1 - k * k * (3 - 2 * k))
  }
  return { width: GROUND_SIZE, height: GROUND_SIZE, data: out }
}

/**
 * La imagen al doble, con una curva suave entre píxeles: de fondo se ve desenfocada, no en bloques. La luz total no
 * cambia (cada píxel reparte la suya entre los vecinos).
 */
export function smoothDouble(img: HdrImage & { data: Float32Array }): HdrImage & { data: Float32Array } {
  const { width: w, height: h } = img
  // Pesos de la curva a 1/4 y 3/4 de píxel.
  const cubic = (t: number): number[] => [(1 - t) ** 3 / 6, (3 * t ** 3 - 6 * t ** 2 + 4) / 6, (-3 * t ** 3 + 3 * t ** 2 + 3 * t + 1) / 6, t ** 3 / 6]
  const K = [cubic(0.75), cubic(0.25)]
  const wide = new Float32Array(2 * w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < 2 * w; x++) {
    const k = K[x & 1]
    const at = (x >> 1) + (x & 1) - 2
    for (let i = 0; i < 4; i++) {
      const from = 4 * (y * w + ((at + i + w) % w))
      for (let c = 0; c < 4; c++) wide[4 * (y * 2 * w + x) + c] += img.data[from + c] * k[i]
    }
  }
  const out = new Float32Array(4 * w * h * 4)
  const row = 2 * w * 4
  for (let y = 0; y < 2 * h; y++) {
    const k = K[y & 1]
    const at = (y >> 1) + (y & 1) - 2
    for (let i = 0; i < 4; i++) {
      const from = Math.min(h - 1, Math.max(0, at + i)) * row
      for (let x = 0; x < row; x++) out[y * row + x] += wide[from + x] * k[i]
    }
  }
  return { width: 2 * w, height: 2 * h, data: out }
}

/** El HDRI del dibujo como luz del entorno. */
export function imageEnvironment(p: PackedHdr, width: number, ground: boolean): Environment {
  let img = shrink(unpackHdr(p), width)
  while (img.width < 2048 && img.width * 2 <= width) img = smoothDouble(img)
  const env: Environment = { width: img.width, height: img.height, data: upright(img) as Float32Array }
  return ground ? { ...env, ground: groundMap(env) } : env
}
