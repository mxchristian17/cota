import { paramOf } from '../../core/materials/material'
import type { FinishKind, MaterialDef } from '../../core/materials/types'
import type { Lay } from './faceUv'
import type { MaterialMap } from './physical'
import { noise, normalMap, PATTERN_SIZE, rng } from './procedural'

/**
 * Marcas de mecanizado como mapa de normales. De cerca son surcos; de lejos, cada píxel promedia muchos y queda el
 * reflejo estirado de una pieza torneada, sin nada especial: es lo mismo que pasa con el metal de verdad.
 */
type Machined = Exclude<FinishKind, 'none'>
/** Relieve de 0 a 1 en una repetición. */
type Relief = (u: number, v: number) => number

interface Finish {
  /** Hacia dónde corren las marcas en cada cara; sin esto, como cualquier textura. */
  lay?: Exclude<Lay, 'grain'>
  /** Lo que mide una repetición, en mm. */
  size(m: MaterialDef): [number, number]
  relief(m: MaterialDef): Relief
}

/** Marcas por repetición: bastantes para que no se note que vuelven, y con lugar para ver cada una de cerca. */
const [TURNS, TEETH, CELLS] = [16, 32, 8]
const frac = (v: number): number => v - Math.floor(v)
/** Lo que deja una punta redonda que avanza: un valle entre dos crestas. */
const valley = (phase: number): number => (2 * frac(phase) - 1) ** 2
const ridge = (phase: number): number => 1 - Math.abs(2 * frac(phase) - 1)

const FINISH: Record<Machined, Finish> = {
  // Una vuelta de la pieza es una repetición a lo ancho y corre la marca un avance: al dar la vuelta cae en el surco siguiente.
  turned: {
    lay: 'turned',
    size: (m) => [paramOf(m, 'mapWidth'), TURNS * paramOf(m, 'finishPitch')],
    relief: () => {
      const rand = rng(11)
      const [deep, line] = [noise(rand, 5, 3 * TURNS), noise(rand, 24, 24 * TURNS)]
      return (u, v) => valley(TURNS * v - u + 0.5) * (0.75 + 0.25 * deep(u, v)) + 0.12 * (line(u, v) - 0.5)
    },
  },
  // El plato avanza y deja un arco por diente; al volver, roza y cruza otro más suave.
  milled: {
    size: (m) => [TEETH * paramOf(m, 'finishPitch'), 2 * step(m)],
    relief: (m) => {
      const [r, s, f] = [paramOf(m, 'finishTool') / 2, step(m), paramOf(m, 'finishPitch')]
      const rand = rng(12)
      const [deep, line] = [noise(rand, TEETH, 2), noise(rand, 200, 90)]
      return (u, v) => {
        const y = (frac(2 * v) - 0.5) * s
        const arc = Math.sqrt(Math.max(0, r * r - y * y)) / f
        return valley(TEETH * u - arc) * (0.55 + 0.25 * deep(u, v)) + 0.2 * valley(TEETH * u + arc) + 0.08 * line(u, v)
      }
    },
  },
  ground: {
    lay: 'ground',
    size: (m) => [400 * paramOf(m, 'finishPitch'), 256 * paramOf(m, 'finishPitch')],
    relief: () => {
      const rand = rng(13)
      const [wide, fine, long] = [noise(rand, 7, 256), noise(rand, 16, 512), noise(rand, 3, 60)]
      return (u, v) => 0.45 * wide(u, v) + 0.35 * fine(u, v) + 0.2 * long(u, v)
    },
  },
  knurled: {
    lay: 'knurled',
    size: (m) => {
      const [p, a] = [paramOf(m, 'finishPitch'), knurlAngle(m)]
      return [(CELLS * p) / Math.cos(a), (CELLS * p) / (a ? Math.sin(a) : 1)]
    },
    relief: (m) => {
      const cross = knurlAngle(m) > 0
      // La punta del diente queda un poco aplastada.
      return (u, v) => Math.min(ridge(CELLS * (u + (cross ? v : 0))), ridge(CELLS * (u - (cross ? v : 0))), 0.85) / 0.85
    },
  },
}
/** Más ancha que el plato, una pasada dejaría material sin tocar. */
const step = (m: MaterialDef): number => Math.min(paramOf(m, 'finishStep'), 0.95 * paramOf(m, 'finishTool'))
/** Casi derecho es derecho: las rayas van a lo largo del eje. */
const knurlAngle = (m: MaterialDef): number => {
  const a = Math.min(Math.abs(paramOf(m, 'finishAngle')), 80)
  return a < 3 ? 0 : (a * Math.PI) / 180
}

/** El relieve de la terminación de un material, de 0 a 1 en una repetición; null si no tiene. */
export const finishRelief = (m: MaterialDef): Relief | null => finishOf(m)?.relief(m) ?? null
const finishOf = (m: MaterialDef): Finish | null => {
  const kind = paramOf(m, 'finish')
  return kind === 'none' ? null : FINISH[kind]
}

export function finishLay(m: MaterialDef): { tile: number; lay?: Lay } | null {
  const f = finishOf(m)
  return f && (f.lay ? { tile: f.size(m)[0] / 1000, lay: f.lay } : { tile: 0 })
}

export function finishMap(m: MaterialDef, detail = PATTERN_SIZE): MaterialMap | null {
  const f = finishOf(m)
  const depth = paramOf(m, 'finishDepth')
  if (!f || !depth) return null
  const kind = paramOf(m, 'finish')
  const [w, h] = f.size(m)
  // En un torneado, U es la vuelta: el tamaño de las demás texturas no cambia el surco.
  const wide = kind === 'turned' ? 200 : w
  const flip = kind === 'turned' && paramOf(m, 'finishReverse')
  const angle = kind === 'milled' || kind === 'ground' ? (paramOf(m, 'finishAngle') * Math.PI) / 180 : 0
  const own = kind === 'milled' ? `|${paramOf(m, 'finishTool')}|${step(m)}` : ''
  return {
    key: `f:${kind}|${depth}|${wide}|${h}|${angle}${own}`,
    srgb: false,
    at: { repeat: [(flip ? -1000 : 1000) / w, 1000 / h], rotation: angle, offset: [0, 0] },
    pixels: () => {
      const at = f.relief(m)
      const height = new Float32Array(detail * detail)
      for (let y = 0, i = 0; y < detail; y++) for (let x = 0; x < detail; x++, i++) height[i] = at((x + 0.5) / detail, (y + 0.5) / detail)
      return normalMap(height, detail, detail, depth, wide, h, angle)
    },
  }
}
