import type { LightingPreset, RenderSetup } from '../../core/render/setup'
import { imageEnvironment, type PackedHdr } from './hdri'
import type { Pixels } from './types'

/** Luz del entorno: imagen equirrectangular de brillos reales. La fila 0 mira hacia abajo, como la leen los motores. */
export interface Environment {
  width: number
  height: number
  data: Float32Array
  /** Suelo de la foto, si se pidió (`groundMap`). */
  ground?: Pixels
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

/** Un objeto del estudio visto desde el centro: hacia dónde está, su tamaño en grados y su brillo. */
interface Panel {
  az: number
  el: number
  w: number
  h: number
  color: Rgb
  /** Cuánto se apaga la luz de una punta a la otra: ese degradado es el que modela el metal. */
  fade: number
  /** Giro sobre sí mismo, en grados. */
  roll?: number
  /** Dónde empieza a esfumarse el borde: cerca de 1, borde neto. */
  soft?: number
  /** Marco oscuro de la caja, en partes de su ancho. */
  frame?: number
  /** Varillas que lo dividen, como en una ventana: columnas y filas. */
  grid?: [number, number]
  /** Tapa lo que tiene detrás en vez de sumar luz. */
  solid?: boolean
}

interface Rig {
  /** Color de la pared, del techo y del piso, y cuánto varía la pared de un lado al otro. */
  wall: Rgb
  ceiling: Rgb
  floor: Rgb
  /** Cuarto con zócalo, vigas y piso de tablas. */
  room: boolean
  panels: Panel[]
}

const flag = (az: number, el: number, w: number, h: number, v = 0.02, roll = 0): Panel => ({ az, el, w, h, roll, color: [v, v, v * 1.05], fade: 0, soft: 0.97, solid: true })

/**
 * Vista desde el frente del mueble (+Z), una luz principal arriba a la izquierda, relleno a la derecha y contraluz.
 * El estudio está amueblado: ventanas, tiras, banderas, trípodes y lámparas. Nada de eso se ve en el fondo, que es
 * liso; aparece en los reflejos, y es lo que hace creíble a un metal o a un vidrio. Las luces grandes dan la forma y
 * lo demás casi no cambia cuánta luz hay.
 */
const RIGS: Record<'studio' | 'softbox', Rig> = {
  studio: {
    wall: [0.135, 0.132, 0.13],
    ceiling: [0.15, 0.152, 0.158],
    floor: [0.23, 0.205, 0.18],
    room: true,
    panels: [
      // Pared de atrás de la cámara: ventanal con varillas, puerta oscura, un cuadro claro y una biblioteca.
      { az: 28, el: 9, w: 34, h: 40, color: [2.5, 2.7, 3], fade: 0.45, soft: 0.985, frame: 0.05, grid: [3, 4] },
      flag(-3, -4, 13, 42, 0.03),
      { az: -26, el: 8, w: 15, h: 19, color: [0.62, 0.55, 0.46], fade: 0.3, soft: 0.985, frame: 0.09, solid: true },
      { az: 2, el: 30, w: 58, h: 16, color: [1.5, 1.47, 1.42], fade: 1 },
      // Luz principal con su marco y su trípode, y una bandera negra al lado que le dibuja el borde.
      { az: -58, el: 38, w: 60, h: 56, color: [11.2, 10.8, 10.1], fade: 0.75, soft: 0.95, frame: 0.035 },
      flag(-58, -16, 1.6, 44),
      flag(-101, 24, 13, 62, 0.015, 6),
      // Relleno: dos tiras finas paralelas en vez de una sola.
      { az: 55, el: 22, w: 9, h: 86, color: [4.7, 4.95, 5.4], fade: 0.5, soft: 0.96, frame: 0.12 },
      { az: 71, el: 20, w: 3.5, h: 78, color: [4.4, 4.7, 5.2], fade: 0.35, soft: 0.95 },
      flag(63, 14, 5, 90, 0.015),
      { az: 112, el: 30, w: 34, h: 60, color: [1.6, 1.7, 1.85], fade: 0.8, soft: 0.95, grid: [2, 1] },
      // Planchas blancas en el piso, delante del papel: devuelven la luz que sin ellas faltaría de frente.
      { az: -18, el: -25, w: 50, h: 27, color: [1.35, 1.32, 1.27], fade: 0.5, soft: 0.98, solid: true },
      { az: 36, el: -23, w: 34, h: 23, roll: -8, color: [1.05, 1.05, 1.06], fade: 0.5, soft: 0.98, solid: true },
      // Una lámpara cálida chica lejos, y contraluz de atrás.
      { az: -132, el: 12, w: 7, h: 9, color: [7, 4.7, 2.7], fade: 0.3, soft: 0.6 },
      { az: 168, el: 50, w: 90, h: 13, color: [8.5, 8.6, 8.9], fade: 0.3, soft: 0.95 },
      { az: -160, el: 14, w: 26, h: 46, color: [0.75, 0.72, 0.68], fade: 0.8 },
      // Techo: dos hileras de tubos y un difusor.
      { az: 0, el: 86, w: 40, h: 26, color: [2.4, 2.4, 2.4], fade: 0.6, soft: 0.93, grid: [3, 1] },
      { az: 90, el: 62, w: 4, h: 58, roll: 90, color: [3.6, 3.7, 3.9], fade: 0.2, soft: 0.9 },
      { az: -90, el: 72, w: 4, h: 58, roll: 90, color: [3.6, 3.7, 3.9], fade: 0.2, soft: 0.9 },
    ],
  },
  softbox: {
    // Casi todo oscuro: una luz angosta de costado que roza las formas, y dos filos desde atrás.
    wall: [0.016, 0.016, 0.018],
    ceiling: [0.022, 0.022, 0.025],
    floor: [0.006, 0.006, 0.006],
    room: false,
    panels: [
      { az: -84, el: 24, w: 30, h: 58, color: [8.6, 8, 7.2], fade: 0.7, frame: 0.04 },
      { az: 152, el: 30, w: 12, h: 84, color: [6, 6.4, 7.2], fade: 0.4 },
      { az: 84, el: 18, w: 5, h: 80, color: [3.4, 3.7, 4.2], fade: 0.5 },
      // Apenas presentes: un filo cálido lejos y un reflejo de la sala, para que lo pulido no quede vacío.
      { az: 18, el: 12, w: 22, h: 30, color: [0.16, 0.17, 0.2], fade: 0.8, soft: 0.97, frame: 0.06, grid: [2, 3] },
      { az: -30, el: 6, w: 3, h: 4, color: [2.6, 1.7, 0.9], fade: 0.2, soft: 0.5 },
    ],
  },
}

function studio(kind: 'studio' | 'softbox', w: number, h: number): Environment {
  const rig = RIGS[kind]
  // Un borde nunca es más fino que un píxel y medio: si no, titila en los reflejos.
  const px = (3 * Math.PI) / w
  const panels = rig.panels.map((b) => {
    const [a, e, r] = [b.az * RAD, b.el * RAD, (b.roll ?? 0) * RAD]
    const n: Dir = [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)]
    const u0: Dir = [Math.cos(a), 0, -Math.sin(a)]
    const v0: Dir = [-Math.sin(a) * Math.sin(e), Math.cos(e), -Math.cos(a) * Math.sin(e)]
    const mix = (p: number, q: number): Dir => [u0[0] * p + v0[0] * q, u0[1] * p + v0[1] * q, u0[2] * p + v0[2] * q]
    const [pw, ph] = [Math.tan((b.w / 2) * RAD), Math.tan((b.h / 2) * RAD)]
    const soft = b.soft ?? 0.86
    return { ...b, fy: ((b.frame ?? 0) * pw) / ph, n, u: mix(Math.cos(r), Math.sin(r)), v: mix(-Math.sin(r), Math.cos(r)), pw, ph, sx: Math.min(soft, 1 - px / pw), sy: Math.min(soft, 1 - px / ph), reach: Math.cos(Math.atan(Math.hypot(pw, ph))) }
  })
  /** Varillas: 0 sobre la varilla, 1 en el vidrio. */
  const bars = (t: number, n: number, size: number): number => {
    if (n < 2) return 1
    const k = ((t + 1) / 2) * n
    const near = Math.abs(k - Math.round(k)) * (2 / n) * size
    return Math.round(k) <= 0 || Math.round(k) >= n ? 1 : smooth(0.009, 0.009 + px, near)
  }
  return fill(w, h, (d) => {
    const c = rig.room ? room(rig, d) : plain(rig, d)
    for (const b of panels) {
      const z = d[0] * b.n[0] + d[1] * b.n[1] + d[2] * b.n[2]
      if (z <= b.reach) continue
      const x = (d[0] * b.u[0] + d[1] * b.u[1] + d[2] * b.u[2]) / z / b.pw
      const y = (d[0] * b.v[0] + d[1] * b.v[1] + d[2] * b.v[2]) / z / b.ph
      const [ax, ay] = [Math.abs(x), Math.abs(y)]
      if (ax >= 1 || ay >= 1) continue
      const cover = (1 - smooth(b.sx, 1, ax)) * (1 - smooth(b.sy, 1, ay))
      // Más brillo donde está la lámpara, y apagándose hacia abajo y hacia afuera.
      let m = (1 - b.fade * (0.5 - 0.5 * y) ** 1.3) * (1 - 0.35 * Math.min(1, x * x))
      if (b.grid) m *= bars(x, b.grid[0], b.pw) * bars(y, b.grid[1], b.ph)
      if (b.frame) m *= (1 - smooth(1 - b.frame - px / b.pw, 1 - b.frame, ax)) * (1 - smooth(1 - b.fy - px / b.ph, 1 - b.fy, ay))
      const hide = b.solid || b.frame ? cover : 0
      for (let i = 0; i < 3; i++) c[i] = c[i] * (1 - hide) + b.color[i] * m * cover
    }
    return c
  })
}

/** Paredes que se pierden: el estudio devuelve menos luz abajo que arriba. */
function plain(rig: Rig, d: Dir): Rgb {
  const k = 0.75 + 0.25 * d[0] * d[2]
  const up = smooth(-0.1, 0.95, d[1])
  const down = smooth(0, -0.5, d[1])
  return [0, 1, 2].map((i) => (rig.wall[i] * (1 - up - down) + rig.ceiling[i] * up * 1.4 + rig.floor[i] * down) * k) as Rgb
}

/** Una sala de 9 × 7 × 4 m vista desde el objeto: piso de tablas, zócalo, vigas y paredes que se oscurecen en las esquinas. */
function room(rig: Rig, d: Dir): Rgb {
  const [X, Z, UP, DOWN] = [4.5, 3.5, 3, 1]
  const tx = X / Math.max(1e-6, Math.abs(d[0]))
  const tz = Z / Math.max(1e-6, Math.abs(d[2]))
  const ty = (d[1] > 0 ? UP : DOWN) / Math.max(1e-6, Math.abs(d[1]))
  const t = Math.min(tx, tz, ty)
  const [x, y, z] = [d[0] * t, d[1] * t, d[2] * t]
  /** Oscurece hacia donde se juntan dos planos. */
  const corner = (a: number): number => 1 - 0.55 * Math.exp(-a / 0.35)
  if (t === ty) {
    const k = corner(X - Math.abs(x)) * corner(Z - Math.abs(z))
    if (d[1] > 0) {
      const beam = 1 - 0.6 * smooth(0.42, 0.46, Math.abs((((x / 1.5) % 1) + 1) % 1 - 0.5))
      return rig.ceiling.map((v) => v * k * beam * 1.25) as Rgb
    }
    const plank = Math.floor(z / 0.16)
    const tone = 0.82 + 0.36 * Math.abs((Math.sin(plank * 12.9898) * 43758.5453) % 1)
    // La luz principal deja una mancha clara en el piso.
    const spill = 1 + 1.5 * Math.exp(-((x + 1.2) ** 2 + (z - 1) ** 2) / 2.2)
    return rig.floor.map((v) => v * k * tone * spill) as Rgb
  }
  const side = t === tx ? Z - Math.abs(z) : X - Math.abs(x)
  // Cada pared con su tinte: cálida de un lado y fría del otro.
  const warm = t === tx ? Math.sign(d[0]) * -0.07 : Math.sign(d[2]) * 0.03
  const k = corner(side) * corner(UP - y) * corner(y + DOWN) * (0.62 + 0.5 * smooth(-DOWN, UP, y))
  const skirting = y < -DOWN + 0.12 ? 1.7 : 1
  return [rig.wall[0] * (1 + warm), rig.wall[1], rig.wall[2] * (1 - warm)].map((v) => v * k * skirting) as Rgb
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

const MAKE: Record<LightingPreset, (s: RenderSetup, size: number, image?: PackedHdr) => Environment> = {
  studio: () => studio('studio', 1024, 512),
  softbox: () => studio('softbox', 1024, 512),
  sun: (s, size) => daySky(s.sunAzimuth, s.sunElevation, s.turbidity, size, size / 2, s.clouds),
  overcast: () => overcast(256, 128),
  night: () => night(128, 64),
  // Sin la imagen (no se pudo leer), la luz de estudio.
  image: (s, size, image) => (image ? imageEnvironment(image, size, s.backdrop === 'ground') : studio('studio', 1024, 512)),
}

export const environmentKey = (s: RenderSetup): string => (s.lighting === 'sun' ? `sun|${s.sunAzimuth}|${s.sunElevation}|${s.turbidity}|${s.clouds}` : s.lighting === 'image' ? `image|${s.envImage}|${s.backdrop === 'ground'}` : s.lighting)
/** `size`: ancho del cielo en píxeles. */
export const makeEnvironment = (s: RenderSetup, size = 2048, image?: PackedHdr): Environment => MAKE[s.lighting](s, size, image)
