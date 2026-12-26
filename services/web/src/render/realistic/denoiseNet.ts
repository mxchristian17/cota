/**
 * La red que limpia el ruido (la U-Net de Open Image Denoise, https://www.openimagedenoise.org, Apache 2.0): sus pesos,
 * sus capas y las cuentas que no necesitan placa de video. La corre `denoiseGl`.
 */

/** Lado al que se alinean los mosaicos: la red achica la imagen cuatro veces a la mitad. */
export const ALIGN = 16
/** Lo que un mosaico lee de más hacia cada vecino: hasta ahí mira la red. */
export const OVERLAP = 96

export interface Tensor {
  dims: number[]
  /** Números de 16 bits con coma, como los guarda el archivo. */
  data: Uint16Array
}

/** Lee un archivo de pesos `.tza`. */
export function readTza(bytes: ArrayBuffer): Map<string, Tensor> {
  const v = new DataView(bytes)
  if (bytes.byteLength < 12 || v.getUint16(0, true) !== 0x41d7 || v.getUint8(2) !== 2) throw new Error('The noise cleaner could not be read.')
  const text = (at: number, n: number): string => new TextDecoder().decode(new Uint8Array(bytes, at, n))
  let at = Number(v.getBigUint64(4, true))
  const count = v.getUint32(at, true)
  at += 4
  const out = new Map<string, Tensor>()
  for (let i = 0; i < count; i++) {
    const name = v.getUint16(at, true)
    const id = text(at + 2, name)
    at += 2 + name
    const rank = v.getUint8(at)
    const dims = Array.from({ length: rank }, (_, k) => v.getUint32(at + 1 + 4 * k, true))
    at += 1 + 5 * rank
    if (text(at, 1) !== 'h') throw new Error('The noise cleaner has another number format.')
    const from = Number(v.getBigUint64(at + 1, true))
    at += 9
    out.set(id, { dims, data: new Uint16Array(bytes.slice(from, from + 2 * dims.reduce((a, b) => a * b, 1))) })
  }
  return out
}

/** Un paso de la red. `level`: cuántas veces está achicada a la mitad su salida. */
export type Layer =
  | { op: 'conv'; id: string; level: number; from: string; /** Capas que se suman a la entrada, que en ese caso se agranda al doble. */ skip?: string }
  | { op: 'pool'; id: string; level: number; from: string }

const conv = (id: string, level: number, from: string, skip?: string): Layer => ({ op: 'conv', id, level, from, ...(skip ? { skip } : {}) })
const pool = (id: string, level: number, from: string): Layer => ({ op: 'pool', id, level, from })

export const LAYERS: readonly Layer[] = [
  conv('enc_conv0', 0, 'input'),
  conv('enc_conv1', 0, 'enc_conv0'),
  pool('pool1', 1, 'enc_conv1'),
  conv('enc_conv2', 1, 'pool1'),
  pool('pool2', 2, 'enc_conv2'),
  conv('enc_conv3', 2, 'pool2'),
  pool('pool3', 3, 'enc_conv3'),
  conv('enc_conv4', 3, 'pool3'),
  pool('pool4', 4, 'enc_conv4'),
  conv('enc_conv5a', 4, 'pool4'),
  conv('enc_conv5b', 4, 'enc_conv5a'),
  conv('dec_conv4a', 3, 'enc_conv5b', 'pool3'),
  conv('dec_conv4b', 3, 'dec_conv4a'),
  conv('dec_conv3a', 2, 'dec_conv4b', 'pool2'),
  conv('dec_conv3b', 2, 'dec_conv3a'),
  conv('dec_conv2a', 1, 'dec_conv3b', 'pool1'),
  conv('dec_conv2b', 1, 'dec_conv2a'),
  conv('dec_conv1a', 0, 'dec_conv2b', 'input'),
  conv('dec_conv1b', 0, 'dec_conv1a'),
  conv('dec_conv0', 0, 'dec_conv1b'),
]

/** Canales que entran a la red: color, color propio de la superficie y normal. */
export const INPUTS = 9
/** Los canales van de a cuatro, uno por componente. */
export const slices = (channels: number): number => Math.ceil(channels / 4)

export interface PackedConv {
  /** Tandas de cuatro canales que entran y que salen. */
  inputs: number
  outputs: number
  /** Textura de cuatro números por punto: una fila por tanda de salida. */
  width: number
  data: Uint16Array
}

/**
 * Pesos de una capa como los lee el shader: en la fila de la tanda de salida, por cada vecino (de los nueve) y cada
 * tanda de entrada, cuatro puntos, uno por canal que entra. Al final de la fila, lo que se suma.
 */
export function packConv(weight: Tensor, bias: Tensor): PackedConv {
  const [out, inp, h, w] = weight.dims
  if (h !== 3 || w !== 3 || bias.dims[0] !== out) throw new Error('The noise cleaner has another shape.')
  const [inputs, outputs] = [slices(inp), slices(out)]
  const width = 36 * inputs + 1
  const data = new Uint16Array(4 * width * outputs)
  for (let o = 0; o < out; o++) {
    const row = 4 * width * (o >> 2) + (o & 3)
    for (let i = 0; i < inp; i++) for (let k = 0; k < 9; k++) data[row + 4 * (4 * (k * inputs + (i >> 2)) + (i & 3))] = weight.data[9 * (o * inp + i) + k]
    data[row + 4 * (width - 1)] = bias.data[o]
  }
  return { inputs, outputs, width, data }
}

/** Un mosaico: qué lee (`x`, `w`) y qué parte de eso queda (`from` a `to`), en puntos de la imagen. */
export interface Span {
  at: number
  size: number
  from: number
  to: number
}

/** Reparte un lado de la imagen en mosaicos de hasta `tile` puntos. */
export function spans(length: number, tile: number): Span[] {
  if (length <= tile) return [{ at: 0, size: length, from: 0, to: length }]
  const out: Span[] = []
  const step = tile - 2 * OVERLAP
  for (let at = 0; ; at += step) {
    const last = at + tile >= length
    out.push({ at, size: last ? length - at : tile, from: at ? at + OVERLAP : 0, to: last ? length : at + tile - OVERLAP })
    if (last) return out
  }
}

export const aligned = (n: number): number => Math.ceil(n / ALIGN) * ALIGN

/** Cuánta luz hay que darle a la imagen para que la red la vea con brillo medio. `luminance`: promedios por zonas. */
export function exposureFor(luminance: ArrayLike<number>, stride = 1): number {
  let [sum, n] = [0, 0]
  for (let i = 0; i < luminance.length; i += stride) if (luminance[i] > 1e-8 && Number.isFinite(luminance[i])) {
    sum += Math.log2(luminance[i])
    n++
  }
  return n ? 0.18 / 2 ** (sum / n) : 1
}

/** La curva con la que la red ve las luces («PU», de Open Image Denoise): reparte los pasos como los ve el ojo. */
const PU = { a: 1.41283765e3, b: 1.64593172, c: 4.31384981e-1, d: -2.94139609e-3, e: 1.92653254e-1, f: 6.26026094e-3, g: 9.98620152e-1, y0: 1.5794576e-6, y1: 3.22087631e-2, x0: 2.23151711e-3, x1: 3.70974749e-1 }
const BRIGHTEST = 65504
const curve = (y: number): number => (y <= PU.y0 ? PU.a * y : y <= PU.y1 ? PU.b * y ** PU.c + PU.d : PU.e * Math.log(y + PU.f) + PU.g)
const TOP = curve(BRIGHTEST)

export const toNet = (y: number): number => curve(y) / TOP
export function fromNet(v: number): number {
  const x = v * TOP
  return x <= PU.x0 ? x / PU.a : x <= PU.x1 ? ((x - PU.d) / PU.b) ** (1 / PU.c) : Math.exp((x - PU.g) / PU.e) - PU.f
}

const num = (n: number): string => (Number.isInteger(n) ? n.toFixed(1) : String(n))
/** Las dos curvas para los shaders. */
export const CURVES = /* glsl */ `
  float toNet( float y ) {
    float v = y <= ${num(PU.y0)} ? ${num(PU.a)} * y : y <= ${num(PU.y1)} ? ${num(PU.b)} * pow( y, ${num(PU.c)} ) + ( ${num(PU.d)} ) : ${num(PU.e)} * log( y + ${num(PU.f)} ) + ${num(PU.g)};
    return v / ${num(TOP)};
  }
  float fromNet( float v ) {
    float x = v * ${num(TOP)};
    return x <= ${num(PU.x0)} ? x / ${num(PU.a)} : x <= ${num(PU.x1)} ? pow( ( x - ( ${num(PU.d)} ) ) / ${num(PU.b)}, ${num(1 / PU.c)} ) : exp( ( x - ${num(PU.g)} ) / ${num(PU.e)} ) - ${num(PU.f)};
  }
`

/** Corridas de la cámara para las guías: dentro del punto (`x`, `y`, de -1 a 1) y dentro de la lente (`u`, `v`, radio 1). */
export function lensSamples(count: number): Array<{ x: number; y: number; u: number; v: number }> {
  const tent = (t: number): number => (t < 0.5 ? Math.sqrt(2 * t) - 1 : 1 - Math.sqrt(2 - 2 * t))
  return Array.from({ length: count }, (_, i) => {
    const [r, a] = [Math.sqrt((i + 0.5) / count), i * Math.PI * (3 - Math.sqrt(5))]
    return { x: tent((0.5 + i * 0.7548776662466927) % 1), y: tent((0.5 + i * 0.5698402909980532) % 1), u: r * Math.cos(a), v: r * Math.sin(a) }
  })
}
