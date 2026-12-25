import type { ProceduralKind } from '../../core/materials/types'
import type { Pixels } from './types'

/**
 * Texturas calculadas: sin archivos ni descargas, y se repiten sin que se note el corte. `tint` multiplica el color del
 * material (blanco = sin cambios), así el mismo patrón sirve para cualquier madera o piedra; `height` es el relieve.
 */
export interface Pattern {
  size: number
  /** 3 por píxel, de 0 a 1. */
  tint: Float32Array
  /** De 0 (hondo) a 1. */
  height: Float32Array
}

export const PATTERN_SIZE = 1024
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
const clamp = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v)
const smooth = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a))
  return t * t * (3 - 2 * t)
}

export function rng(seed: number): () => number {
  let s = (seed * 2654435761) >>> 0 || 1
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Ruido suave que se repite: `cx`×`cy` celdas en la textura. Recibe u y v de 0 a 1. */
export type Noise = (u: number, v: number) => number
export function noise(rand: () => number, cx: number, cy: number): Noise {
  const g = Float32Array.from({ length: cx * cy }, rand)
  return (u, v) => {
    const x = (u - Math.floor(u)) * cx
    const y = (v - Math.floor(v)) * cy
    const i = Math.floor(x), j = Math.floor(y)
    const fx = x - i, fy = y - j
    const a = fx * fx * fx * (fx * (fx * 6 - 15) + 10)
    const b = fy * fy * fy * (fy * (fy * 6 - 15) + 10)
    const i0 = i % cx, i1 = (i + 1) % cx
    const r0 = (j % cy) * cx, r1 = ((j + 1) % cy) * cx
    return lerp(lerp(g[r0 + i0], g[r0 + i1], a), lerp(g[r1 + i0], g[r1 + i1], a), b)
  }
}
/** Suma de ruidos cada vez más finos, de 0 a 1. */
function fbm(rand: () => number, cx: number, cy: number, octaves: number): Noise {
  const ns = Array.from({ length: octaves }, (_, k) => noise(rand, cx << k, cy << k))
  const total = 2 - 2 ** (1 - octaves)
  return (u, v) => {
    let s = 0
    let w = 1
    for (let k = 0; k < octaves; k++, w /= 2) s += ns[k](u, v) * w
    return s / total
  }
}
/** Distancias al primero y al segundo punto más cercano de una grilla desordenada (celdas de cuero, granos). */
function cells(rand: () => number, n: number): (u: number, v: number) => [number, number] {
  const px = Float32Array.from({ length: n * n }, rand)
  const py = Float32Array.from({ length: n * n }, rand)
  return (u, v) => {
    const x = u * n, y = v * n
    const i = Math.floor(x), j = Math.floor(y)
    let a = 9, b = 9
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const k = ((j + dj + n) % n) * n + ((i + di + n) % n)
      const d = Math.hypot(i + di + px[k] - x, j + dj + py[k] - y)
      if (d < a) {
        b = a
        a = d
      } else if (d < b) b = d
    }
    return [a, b]
  }
}

type Sample = (u: number, v: number) => { h: number; r: number; g?: number; b?: number }

const PATTERNS: Record<ProceduralKind, (rand: () => number) => Sample> = {
  // Veta a lo largo de U: anillos finos de ancho desparejo que se abren en el medio de la tabla (la «catedral» de una
  // tabla cortada al hilo), fibra muy fina y poros cortos y oscuros.
  wood: (rand) => {
    const bend = fbm(rand, 2, 2, 2)
    const drift = noise(rand, 3, 4)
    const wobble = noise(rand, 9, 24)
    const pace = noise(rand, 2, 11)
    const fiber = noise(rand, 22, 700)
    const fine = noise(rand, 80, 1000)
    const poreAt = noise(rand, 110, 560)
    const tone = fbm(rand, 2, 6, 2)
    const strong = noise(rand, 3, 14)
    return (u, v) => {
      const x = v * 34 + (bend(u, v) - 0.5) * 9 + drift(u, v) * 2 + wobble(u, v) * 0.3 + pace(u, v) * 2.2
      const ring = x - Math.floor(x)
      // Madera temprana que oscurece despacio y corta de golpe en la tardía.
      const late = smooth(0.35, 0.95, ring) ** 1.6 * (1 - smooth(0.955, 1, ring)) * (0.35 + 0.65 * strong(u, v))
      const f = fiber(u, v) * 0.55 + fine(u, v) * 0.45
      const pore = smooth(0.76, 0.92, poreAt(u, v)) * (0.35 + 0.65 * (1 - ring))
      const l = clamp(1.03 - 0.21 * late - 0.2 * (f - 0.35) - 0.26 * pore - 0.24 * (tone(u, v) - 0.3))
      return { h: clamp(0.85 - 0.75 * pore - 0.2 * f + 0.05 * late), r: l, g: l * (0.965 - 0.055 * late - 0.02 * pore), b: l * (0.92 - 0.11 * late - 0.03 * pore) }
    }
  },
  // Tejido plano: hilos que pasan arriba y abajo, con grosor irregular.
  fabric: (rand) => {
    const N = 64
    const warp = noise(rand, 6, N)
    const weft = noise(rand, N, 6)
    const fuzz = noise(rand, 512, 512)
    return (u, v) => {
      const a = u * N, b = v * N
      const over = (Math.floor(a) + Math.floor(b)) % 2 === 0
      const x = (a % 1) - 0.5, y = (b % 1) - 0.5
      const across = over ? y : x
      const along = over ? x : y
      const round = Math.sqrt(Math.max(0, 1 - 4 * across * across))
      const crown = Math.cos(along * Math.PI)
      const h = clamp(round * (0.55 + 0.45 * crown))
      const t = over ? warp(u, v) : weft(u, v)
      const l = clamp(0.62 + 0.3 * h + 0.16 * (t - 0.5) + 0.1 * (fuzz(u, v) - 0.5))
      return { h: clamp(h * 0.92 + 0.08 * fuzz(u, v)), r: l }
    }
  },
  concrete: (rand) => {
    const big = fbm(rand, 3, 3, 5)
    const grain = noise(rand, 400, 400)
    const holes = cells(rand, 34)
    const pick = noise(rand, 34, 34)
    return (u, v) => {
      const d = holes(u, v)[0]
      const pit = pick(u, v) > 0.66 ? 1 - smooth(0.05, 0.13, d) : 0
      const l = clamp(0.8 + 0.42 * (big(u, v) - 0.5) + 0.08 * (grain(u, v) - 0.5) - 0.3 * pit)
      return { h: clamp(0.8 + 0.12 * (grain(u, v) - 0.5) + 0.15 * (big(u, v) - 0.5) - 0.75 * pit), r: l, g: l * 0.995, b: l * 0.98 }
    }
  },
  marble: (rand) => {
    const warpU = fbm(rand, 3, 3, 4)
    const warpV = fbm(rand, 3, 3, 4)
    const vein = fbm(rand, 3, 3, 5)
    const thin = fbm(rand, 6, 6, 4)
    const cloud = fbm(rand, 2, 2, 4)
    return (u, v) => {
      const x = u + 0.35 * (warpU(u, v) - 0.5)
      const y = v + 0.35 * (warpV(u, v) - 0.5)
      const a = 1 - smooth(0, 0.045, Math.abs(vein(x, y) - 0.5))
      const b = 1 - smooth(0, 0.02, Math.abs(thin(x, y) - 0.5))
      const l = clamp(0.97 - 0.42 * a * cloud(u, v) - 0.2 * b * cloud(v, u) - 0.16 * (cloud(u, v) - 0.35))
      return { h: 1, r: l, g: l * 0.995, b: l * (0.99 + 0.015 * a) }
    }
  },
  brushed: (rand) => {
    const a = noise(rand, 5, 512)
    const b = noise(rand, 12, 1024)
    return (u, v) => {
      const s = a(u, v) * 0.5 + b(u, v) * 0.5
      return { h: s, r: clamp(0.9 + 0.16 * (s - 0.5)) }
    }
  },
  // Uso: manchas de manos y rayitas finas. Va en la rugosidad: ningún metal pulido refleja igual en toda la pieza.
  wear: (rand) => {
    const smudge = fbm(rand, 3, 3, 5)
    const dust = noise(rand, 300, 300)
    const lines = Array.from({ length: 5 }, (_, i) => {
      // Direcciones enteras: la raya sigue del otro lado al repetirse.
      const [p, q] = [[1, 3], [3, -1], [2, 1], [-1, 2], [1, -4]][i]
      return { p, q, n: noise(rand, 4, 256), cut: noise(rand, 9, 7) }
    })
    return (u, v) => {
      let s = 0
      for (const l of lines) {
        const across = l.p * u + l.q * v
        s = Math.max(s, smooth(0.86, 0.97, l.n(l.q * u - l.p * v, across)) * smooth(0.45, 0.7, l.cut(u, v)))
      }
      const m = smooth(0.38, 0.7, smudge(u, v))
      return { h: clamp(0.42 + 0.36 * m + 0.1 * (dust(u, v) - 0.5) + 0.35 * s), r: 1 }
    }
  },
  leather: (rand) => {
    const c = cells(rand, 70)
    const fold = fbm(rand, 4, 4, 4)
    const tone = fbm(rand, 3, 3, 3)
    return (u, v) => {
      const [d1, d2] = c(u + 0.02 * fold(u, v), v + 0.02 * fold(v, u))
      const bump = smooth(0, 0.32, d2 - d1)
      const h = clamp(bump * 0.8 + 0.2 * fold(u, v))
      return { h, r: clamp(0.78 + 0.16 * bump + 0.2 * (tone(u, v) - 0.5)) }
    }
  },
  plaster: (rand) => {
    const soft = fbm(rand, 8, 8, 5)
    const grain = noise(rand, 420, 420)
    return (u, v) => {
      const h = clamp(soft(u, v) * 0.75 + grain(u, v) * 0.25)
      return { h, r: clamp(0.95 + 0.07 * (soft(u, v) - 0.5)) }
    }
  },
  // Cuatro piezas por repetición, con junta hundida y un tono propio cada una.
  tiles: (rand) => {
    const tones = Array.from({ length: 4 }, () => 0.9 + 0.1 * rand())
    const wear = fbm(rand, 6, 6, 5)
    return (u, v) => {
      const a = u * 2, b = v * 2
      const x = Math.abs((a % 1) - 0.5), y = Math.abs((b % 1) - 0.5)
      const joint = smooth(0.488, 0.494, Math.max(x, y))
      const l = lerp(tones[(Math.floor(a) % 2) + 2 * (Math.floor(b) % 2)] * (0.94 + 0.1 * wear(u, v)), 0.55, joint)
      return { h: 1 - joint, r: l }
    }
  },
  // Pasto cortado: hojas cortas en todas las direcciones, con matas más verdes y otras más secas.
  grass: (rand) => {
    const a = noise(rand, 240, 60)
    const b = noise(rand, 60, 240)
    const c = noise(rand, 170, 170)
    const tuft = fbm(rand, 26, 26, 3)
    const dry = fbm(rand, 3, 3, 4)
    return (u, v) => {
      const h = clamp((Math.max(a(u, v), b(u, v)) * 0.7 + c(u, v) * 0.3) * 1.25 - 0.2)
      const l = (0.32 + 0.68 * h) * (0.72 + 0.5 * tuft(u, v))
      const d = smooth(0.42, 0.72, dry(u, v))
      return { h: clamp(h * 0.7 + tuft(u, v) * 0.3), r: clamp(l * (0.82 + 0.3 * d)), g: clamp(l * (0.94 + 0.06 * d)), b: clamp(l * (0.8 - 0.12 * d)) }
    }
  },
  // Virutas largas prensadas, casi todas a lo largo: cada una tapa a las de abajo.
  osb: (rand) => {
    const N = 512
    const tone = new Float32Array(N * N).fill(0.55)
    const depth = new Float32Array(N * N)
    const COUNT = 2600
    for (let k = 0; k < COUNT; k++) {
      const [cx, cy, a] = [rand() * N, rand() * N, (rand() - 0.5) * (rand() < 0.8 ? 0.9 : 3)]
      const [len, wid] = [(0.025 + 0.03 * rand()) * N, (0.006 + 0.006 * rand()) * N]
      const [ca, sa, shade] = [Math.cos(a), Math.sin(a), 0.62 + 0.38 * rand()]
      const r = Math.ceil(len)
      for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
        const along = i * ca + j * sa
        const across = j * ca - i * sa
        if (Math.abs(along) > len || Math.abs(across) > wid * (1 - 0.35 * (along / len) ** 2)) continue
        const at = ((Math.floor(cy + j) + N) % N) * N + ((Math.floor(cx + i) + N) % N)
        // Fibra a lo largo de la viruta y borde en sombra.
        tone[at] = shade * (0.94 + 0.06 * Math.sin(across * 2.1 + k)) * (1 - 0.3 * smooth(0.7, 1, Math.abs(across) / wid))
        depth[at] = 0.35 + (0.65 * k) / COUNT
      }
    }
    return (u, v) => {
      const at = (Math.floor(v * N) % N) * N + (Math.floor(u * N) % N)
      const l = tone[at]
      return { h: depth[at], r: l, g: l * (0.86 + 0.1 * l), b: l * (0.68 + 0.22 * l) }
    }
  },
  // Granos de dos tamaños, cada uno con su tono: aglomerado, granito, cuarzo o terrazo según la escala y el color.
  chips: (rand) => {
    const shade = (n: number): ((u: number, v: number) => [number, number]) => {
      const near = cells(rand, n)
      const own = Float32Array.from({ length: n * n }, rand)
      const [px, py] = [noise(rand, n, n), noise(rand, n, n)]
      return (u, v) => {
        const [a, b] = near(u, v)
        // El tono de cada grano: el de la celda donde cae, corrida de a poco para que los bordes no sigan la grilla.
        const i = Math.floor((u + (0.9 * (px(u, v) - 0.5)) / n) * n + n) % n
        const j = Math.floor((v + (0.9 * (py(u, v) - 0.5)) / n) * n + n) % n
        return [own[j * n + i], smooth(0, 0.12, b - a)]
      }
    }
    const big = shade(46)
    const small = shade(130)
    return (u, v) => {
      const [t, edge] = big(u, v)
      const [s] = small(u, v)
      const pick = t > 0.55 ? t : s
      const l = clamp(0.58 + 0.42 * pick - 0.08 * (1 - edge))
      return { h: clamp(0.6 + 0.4 * edge * pick), r: l, g: l * (0.97 + 0.03 * s), b: l * (0.93 + 0.07 * t) }
    }
  },
  // Ladrillo a soga, trabado: seis hiladas de dos por repetición. El color del material es el de la junta.
  brick: (rand) => {
    const tones = Array.from({ length: 12 }, () => [0.72 + 0.16 * rand(), 0.9 + 0.2 * rand()])
    const wear = fbm(rand, 10, 10, 5)
    const wave = noise(rand, 30, 30)
    return (u, v) => {
      const row = Math.floor(v * 6) % 6
      const x = u * 2 + (row % 2) / 2
      const w = 0.012 * (wave(u, v) - 0.5)
      const dx = Math.abs((x % 1) - 0.5) * 250, dy = Math.abs(((v * 6) % 1) - 0.5) * 75
      const joint = smooth(-1.5, 1, Math.max(dx - 120, dy - 32.5) + 100 * w)
      const [light, warm] = tones[row * 2 + (Math.floor(x) % 2)]
      const f = light * (0.86 + 0.28 * wear(u, v))
      return { h: (1 - joint) * (0.8 + 0.2 * wear(v, u)), r: lerp(f, 0.95, joint), g: lerp(f * 0.6 * warm, 0.95, joint), b: lerp(f * 0.46 * warm, 0.94, joint) }
    }
  },
  noise: (rand) => {
    const n = fbm(rand, 6, 6, 6)
    return (u, v) => {
      const h = smooth(0.25, 0.75, n(u, v))
      return { h, r: h }
    }
  },
  checker: () => (u, v) => {
    const on = (Math.floor(u * 2) + Math.floor(v * 2)) % 2 === 0
    return { h: on ? 1 : 0, r: on ? 1 : 0.08 }
  },
}

const cache = new Map<string, Pattern>()

export function pattern(kind: ProceduralKind, seed = 1, size = PATTERN_SIZE): Pattern {
  const key = `${kind}|${seed}|${size}`
  const have = cache.get(key)
  if (have) return have
  const f = PATTERNS[kind](rng(seed + 1))
  const tint = new Float32Array(size * size * 3)
  const height = new Float32Array(size * size)
  for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i++) {
    const s = f((x + 0.5) / size, (y + 0.5) / size)
    height[i] = s.h
    tint[3 * i] = clamp(s.r)
    tint[3 * i + 1] = clamp(s.g ?? s.r)
    tint[3 * i + 2] = clamp(s.b ?? s.r)
  }
  const out = { size, tint, height }
  cache.set(key, out)
  // Cada patrón de 1024 ocupa 16 MB.
  if (cache.size > 3) cache.delete(cache.keys().next().value!)
  return out
}

/** El patrón como imagen de color (sRGB) o, con `gray`, su relieve en gris. */
export function patternPixels(p: Pattern, gray = false): Pixels {
  const data = new Uint8ClampedArray(p.size * p.size * 4)
  for (let i = 0; i < p.size * p.size; i++) {
    for (let k = 0; k < 3; k++) data[4 * i + k] = 255 * (gray ? p.height[i] : p.tint[3 * i + k])
    data[4 * i + 3] = 255
  }
  return { width: p.size, height: p.size, data }
}

/** Relieve (0 a 1) de una imagen: su brillo. */
export function heightOf(px: Pixels): Float32Array {
  const out = new Float32Array(px.width * px.height)
  for (let i = 0; i < out.length; i++) out[i] = (0.2126 * px.data[4 * i] + 0.7152 * px.data[4 * i + 1] + 0.0722 * px.data[4 * i + 2]) / 255
  return out
}

/**
 * Mapa de normales de un relieve de `depth` mm de altura en una textura de `w`×`h` mm. Los dos motores lo entienden
 * (el de WebGL 2 no lee relieves) y así la pendiente es la real: agrandar la textura la hace más suave. `rotation`: la que
 * tiene la textura sobre la pieza; los motores giran el dibujo pero no la dirección del relieve.
 */
export function normalMap(height: Float32Array, width: number, rows: number, depth: number, w: number, h: number, rotation = 0): Pixels {
  const data = new Uint8ClampedArray(width * rows * 4)
  const sx = (depth * width) / (2 * w)
  const sy = (depth * rows) / (2 * h)
  const [c, s] = [Math.cos(rotation), Math.sin(rotation)]
  for (let y = 0, i = 0; y < rows; y++) {
    const up = ((y + rows - 1) % rows) * width
    const down = ((y + 1) % rows) * width
    for (let x = 0; x < width; x++, i++) {
      const a = (height[y * width + ((x + 1) % width)] - height[y * width + ((x + width - 1) % width)]) * sx
      const b = (height[down + x] - height[up + x]) * sy
      const [gx, gy] = [c * a - s * b, s * a + c * b]
      const l = Math.hypot(gx, gy, 1)
      data[4 * i] = 127.5 - (127.5 * gx) / l
      data[4 * i + 1] = 127.5 - (127.5 * gy) / l
      data[4 * i + 2] = 127.5 + 127.5 / l
      data[4 * i + 3] = 255
    }
  }
  return { width, height: rows, data }
}

