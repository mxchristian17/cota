import type { LightingPreset, RenderSetup } from '../../core/render/setup'

/** Luz del entorno: imagen equirrectangular de brillos reales. La fila 0 mira hacia abajo, como la leen los motores. */
export interface Environment {
  width: number
  height: number
  data: Float32Array
}

type Rgb = [number, number, number]
type Dir = [number, number, number]
const RAD = Math.PI / 180
const smooth = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

function fill(width: number, height: number, f: (d: Dir) => Rgb): Environment {
  const data = new Float32Array(width * height * 4)
  for (let j = 0, o = 0; j < height; j++) {
    const lat = ((j + 0.5) / height - 0.5) * Math.PI
    for (let i = 0; i < width; i++, o += 4) {
      const lon = ((i + 0.5) / width - 0.5) * 2 * Math.PI
      const c = f([Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon)])
      data[o] = c[0]
      data[o + 1] = c[1]
      data[o + 2] = c[2]
      data[o + 3] = 1
    }
  }
  return { width, height, data }
}

/** Una caja de luz de estudio: hacia dónde está, su tamaño en grados y su brillo. */
interface Softbox {
  az: number
  el: number
  w: number
  h: number
  color: Rgb
  /** Cuánto se apaga la luz de una punta a la otra: ese degradado es el que modela el metal. */
  fade: number
}

/** Vista desde el frente del mueble (+Z), una luz principal arriba a la izquierda, relleno a la derecha y contraluz. */
const RIGS: Record<'studio' | 'softbox', { base: Rgb; boxes: Softbox[] }> = {
  studio: {
    base: [0.13, 0.132, 0.138],
    boxes: [
      { az: -58, el: 38, w: 62, h: 58, color: [11, 10.6, 9.9], fade: 0.75 },
      { az: 58, el: 22, w: 13, h: 88, color: [5.2, 5.5, 6], fade: 0.5 },
      { az: 112, el: 30, w: 34, h: 60, color: [1.5, 1.6, 1.75], fade: 0.8 },
      { az: 168, el: 50, w: 90, h: 13, color: [8.5, 8.6, 8.9], fade: 0.3 },
      { az: 0, el: 86, w: 44, h: 30, color: [2.4, 2.4, 2.4], fade: 0.6 },
      // Un paño grande y tenue detrás de la cámara: lo reflejan las caras que miran de frente.
      { az: -14, el: 20, w: 74, h: 66, color: [1.05, 1.03, 1], fade: 1 },
    ],
  },
  softbox: {
    // Casi todo oscuro: una luz angosta de costado que roza las formas, y dos filos desde atrás.
    base: [0.016, 0.016, 0.018],
    boxes: [
      { az: -84, el: 24, w: 30, h: 58, color: [8.6, 8, 7.2], fade: 0.7 },
      { az: 152, el: 30, w: 12, h: 84, color: [6, 6.4, 7.2], fade: 0.4 },
      { az: 84, el: 18, w: 5, h: 80, color: [3.4, 3.7, 4.2], fade: 0.5 },
    ],
  },
}

function studio(kind: 'studio' | 'softbox', w: number, h: number): Environment {
  const rig = RIGS[kind]
  const boxes = rig.boxes.map((b) => {
    const [a, e] = [b.az * RAD, b.el * RAD]
    const n: Dir = [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)]
    const u: Dir = [Math.cos(a), 0, -Math.sin(a)]
    const v: Dir = [-Math.sin(a) * Math.sin(e), Math.cos(e), -Math.cos(a) * Math.sin(e)]
    return { n, u, v, w: Math.tan((b.w / 2) * RAD), h: Math.tan((b.h / 2) * RAD), color: b.color, fade: b.fade }
  })
  return fill(w, h, (d) => {
    // El piso del estudio devuelve menos luz que el techo, y las paredes no son parejas.
    const k = 0.3 + 1.1 * smooth(-0.5, 0.95, d[1]) + 0.25 * d[0] * d[2]
    const c: Rgb = [rig.base[0] * k, rig.base[1] * k, rig.base[2] * k]
    for (const b of boxes) {
      const z = d[0] * b.n[0] + d[1] * b.n[1] + d[2] * b.n[2]
      if (z <= 0.05) continue
      const x = (d[0] * b.u[0] + d[1] * b.u[1] + d[2] * b.u[2]) / z / b.w
      const y = (d[0] * b.v[0] + d[1] * b.v[1] + d[2] * b.v[2]) / z / b.h
      if (Math.abs(x) >= 1 || Math.abs(y) >= 1) continue
      // Bordes difusos, más brillo donde está la lámpara, y apagándose hacia abajo y hacia afuera.
      const edge = (1 - smooth(0.86, 1, Math.abs(x))) * (1 - smooth(0.86, 1, Math.abs(y)))
      const m = edge * (1 - b.fade * (0.5 - 0.5 * y) ** 1.3) * (1 - 0.35 * Math.min(1, x * x))
      for (let i = 0; i < 3; i++) c[i] += b.color[i] * m
    }
    return c
  })
}

/** Dirección del sol en el espacio del render. Rumbo 0 = +Y del dibujo, hacia +X. */
export function sunDirection(azimuth: number, elevation: number): Dir {
  const a = azimuth * RAD
  const e = elevation * RAD
  return [Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)]
}

/** Función de Perez: cómo cambia el cielo según la altura y la distancia al sol. */
const perez = (c: readonly number[], cosT: number, g: number): number => (1 + c[0] * Math.exp(c[1] / Math.max(cosT, 0.01))) * (1 + c[2] * Math.exp(c[3] * g) + c[4] * Math.cos(g) ** 2)

/**
 * Cielo de día de Preetham, Shirley y Smits (1999): color y brillo según la altura del sol y la turbiedad del aire, con
 * el disco del sol en su lugar. El brillo está normalizado: a mediodía, una pared blanca al sol queda cerca de 1.
 */
export function daySky(azimuth: number, elevation: number, T: number, w: number, h: number, clouds = 0): Environment {
  const el = Math.max(elevation, 0.5)
  const sun = sunDirection(azimuth, el)
  const ts = (90 - el) * RAD
  const Y = [0.1787 * T - 1.463, -0.3554 * T + 0.4275, -0.0227 * T + 5.3251, 0.1206 * T - 2.5771, -0.067 * T + 0.3703]
  const x = [-0.0193 * T - 0.2592, -0.0665 * T + 0.0008, -0.0004 * T + 0.2125, -0.0641 * T - 0.8989, -0.0033 * T + 0.0452]
  const y = [-0.0167 * T - 0.2608, -0.095 * T + 0.0092, -0.0079 * T + 0.2102, -0.0441 * T - 1.6537, -0.0109 * T + 0.0529]
  const chi = (4 / 9 - T / 120) * (Math.PI - 2 * ts)
  const Yz = Math.max(0.05, (4.0453 * T - 4.971) * Math.tan(chi) - 0.2155 * T + 2.4192)
  const cubic = (m: number[][]): number => [T * T, T, 1].reduce((s, t, r) => s + t * (m[r][0] * ts ** 3 + m[r][1] * ts ** 2 + m[r][2] * ts + m[r][3]), 0)
  const xz = cubic([[0.00166, -0.00375, 0.00209, 0], [-0.02903, 0.06377, -0.03202, 0.00394], [0.11693, -0.21196, 0.06052, 0.25886]])
  const yz = cubic([[0.00275, -0.0061, 0.00317, 0], [-0.04214, 0.0897, -0.04153, 0.00516], [0.15346, -0.26756, 0.0667, 0.26688]])
  const d0 = [Y, x, y].map((c) => perez(c, 1, ts))
  // De kcd/m² a la escala del render.
  const K = 0.03
  // Sol: la luz que deja pasar el aire, que tiñe de naranja el sol bajo.
  const mass = 1 / (Math.sin(el * RAD) + 0.15 * (el + 3.885) ** -1.253)
  const beta = 0.0046 * T - 0.0046
  const through = [0.65, 0.57, 0.475].map((l) => Math.exp(-0.008735 * l ** -4.08 * mass) * Math.exp(-beta * l ** -1.3 * mass)) as Rgb
  // El disco ocupa al menos dos píxeles: su energía se conserva aunque se vea más grande.
  const size = Math.max(0.53 / 2, (360 / w) * 1.1) * RAD
  const solid = 2 * Math.PI * (1 - Math.cos(size))
  // Al sol directo le toca unas cuatro veces la luz del cielo, como en un día despejado: de ahí sale la fuerza de las
  // sombras.
  const power = 5.6 / solid
  const cover = clouds > 0 ? cloudField(clouds) : null
  const lit = through.map((t) => (0.55 * t + 0.42) * smooth(-2, 25, el) + 0.1) as Rgb
  return fill(w, h, (d) => {
    const cosG = d[0] * sun[0] + d[1] * sun[1] + d[2] * sun[2]
    if (d[1] < 0) {
      // Bajo el horizonte: la bruma del horizonte que se apaga hacia un suelo neutro.
      const t = smooth(0, -0.25, d[1])
      const hz = skyAt(0.01, Math.acos(Math.min(1, Math.max(-1, cosG))))
      return [hz[0] * (1 - t) + 0.16 * t, hz[1] * (1 - t) + 0.155 * t, hz[2] * (1 - t) + 0.145 * t]
    }
    const g = Math.acos(Math.min(1, Math.max(-1, cosG)))
    const c = skyAt(d[1], g)
    if (cover) {
      const [a, thick] = cover(d)
      // Por el lado del sol las nubes dejan pasar la luz; las gruesas tienen la panza gris.
      const glow = 1 + 0.9 * Math.exp(-3 * g) - 0.45 * thick
      for (let i = 0; i < 3; i++) c[i] += (lit[i] * glow * 0.85 - c[i]) * a
    }
    if (g < size) for (let i = 0; i < 3; i++) c[i] += power * through[i]
    return c
  })

  function skyAt(cosT: number, g: number): Rgb {
    const L = (Yz * perez(Y, cosT, g)) / d0[0] * K
    const cx = (xz * perez(x, cosT, g)) / d0[1]
    const cy = (yz * perez(y, cosT, g)) / d0[2]
    const X = (cx / cy) * L
    const Z = ((1 - cx - cy) / cy) * L
    const c = [3.2406 * X - 1.5372 * L - 0.4986 * Z, -0.9689 * X + 1.8758 * L + 0.0415 * Z, 0.0557 * X - 0.204 * L + 1.057 * Z].map((v) => Math.max(0, v)) as Rgb
    // La fórmula vira al rosa cerca del horizonte con el sol alto; el aire real ahí es celeste blanquecino.
    const k = 0.85 * (1 - smooth(0.02, 0.4, cosT)) * smooth(6, 22, el)
    const M = L * (1 + 0.7 * k)
    return [c[0] + (0.8 * M - c[0]) * k, c[1] + (1.01 * M - c[1]) * k, c[2] + (1.34 * M - c[2]) * k]
  }
}

/** Nubes sobre un plano alto, vistas desde el piso: cuánto tapan y qué tan gruesas son hacia cada dirección. */
function cloudField(amount: number): (d: Dir) => [number, number] {
  const hash = (x: number, y: number): number => {
    let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263)
    n = Math.imul(n ^ (n >>> 13), 1274126177)
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295
  }
  const noise = (x: number, y: number): number => {
    const [i, j] = [Math.floor(x), Math.floor(y)]
    const [u, v] = [smooth(0, 1, x - i), smooth(0, 1, y - j)]
    const a = hash(i, j) * (1 - u) + hash(i + 1, j) * u
    return a * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v
  }
  const fbm = (x: number, y: number, n: number): number => {
    let s = 0
    for (let k = 0, w = 0.5; k < n; k++, w /= 2, x = x * 2.03 + 17.1, y = y * 2.03 - 9.7) s += noise(x, y) * w
    return s
  }
  const lo = 0.66 - 0.32 * Math.min(1, amount)
  return (d) => {
    if (d[1] < 0.015) return [0, 0]
    // La curvatura de la tierra evita que se apilen infinitas en el horizonte.
    const k = 1.5 / (d[1] + 0.12)
    const [x, y] = [d[0] * k + 3.3, d[2] * k * 1.25 + 8.1]
    const wind = fbm(x * 0.6, y * 0.6, 3) - 0.45
    const v = fbm(x + wind * 1.6, y + wind, 7)
    const a = smooth(lo, lo + 0.2, v)
    return [a * smooth(0.015, 0.12, d[1]) * 0.94, smooth(lo + 0.08, lo + 0.34, v)]
  }
}

/** Cielo cubierto (CIE): tres veces más brillo arriba que en el horizonte, sin sombras duras. */
const overcast = (w: number, h: number): Environment =>
  fill(w, h, (d) => {
    const k = d[1] >= 0 ? (0.95 * (1 + 2 * d[1])) / 3 : 0.95 / 3 + (0.14 - 0.95 / 3) * smooth(0, -0.2, d[1])
    return [k * 0.96, k, k * 1.05]
  })

/** Noche: una luz azulada mínima; el resto lo ponen las lámparas y los materiales con luz propia. */
const night = (w: number, h: number): Environment =>
  fill(w, h, (d) => {
    // Azul suave: con uno más saturado, la madera (que casi no devuelve azul) queda negra.
    const k = 0.03 + 0.07 * smooth(-0.3, 0.5, d[1])
    return [k * 0.78, k * 0.88, k * 1.12]
  })

const MAKE: Record<LightingPreset, (s: RenderSetup, size: number) => Environment> = {
  studio: () => studio('studio', 512, 256),
  softbox: () => studio('softbox', 512, 256),
  sun: (s, size) => daySky(s.sunAzimuth, s.sunElevation, s.turbidity, size, size / 2, s.clouds),
  overcast: () => overcast(256, 128),
  night: () => night(128, 64),
}

export const environmentKey = (s: RenderSetup): string => (s.lighting === 'sun' ? `sun|${s.sunAzimuth}|${s.sunElevation}|${s.turbidity}|${s.clouds}` : s.lighting)
/** `size`: ancho del cielo en píxeles. */
export const makeEnvironment = (s: RenderSetup, size = 2048): Environment => MAKE[s.lighting](s, size)
