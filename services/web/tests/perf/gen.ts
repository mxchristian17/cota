/**
 * Modelos grandes generados para el banco de pruebas de rendimiento. Sin archivos privados: todo sale de acá.
 *
 * Se usa desde el navegador (el banco lo importa por el servidor de Vite: `/tests/perf/gen.ts`) y desde Node (tests
 * unitarios de complejidad). Determinista: la misma llamada da el mismo dibujo.
 */
import type { DocumentData, Entity, Layer, SolidProps } from '../../src/core/document/types'
import type { Vec3 } from '../../src/core/math'
import { translateEntity } from '../../src/core/editing/edit'
import { plainClone } from '../../src/core/document/cloneShared'

/** Objetos de cada baldosa 2D de 100 × 100 (mezcla típica de un plano). */
export const TILE_2D = 20
const TILE = 100

const LAYERS: Array<[string, string]> = [
  ['MUROS', '#ffffff'],
  ['EJES', '#ff0000'],
  ['TEXTOS', '#00ff00'],
  ['COTAS', '#00ffff'],
  ['RELLENOS', '#808080'],
]

/** Capas del banco (además de la `0`). */
export function benchLayers(): Layer[] {
  return LAYERS.map(([name, color]) => ({ id: name, name, color, lineWeight: 0.25, lineType: 'CONTINUOUS', locked: false, visible: true, printable: true }))
}

type Input = Omit<Entity, 'id'>

/**
 * Una baldosa con origen en (0, 0): 8 líneas, 3 polilíneas (una con arcos), 2 arcos, 2 círculos, 2 textos, 2 cotas y
 * un sombreado. `dim` es una cota lineal de (0, 0) a (10, 0) hecha por la app (trae su estilo completo).
 */
export function tile2d(dim: Entity): Input[] {
  const z = 0
  const p = (x: number, y: number): Vec3 => [x, y, z]
  const out: Input[] = []
  const line = (a: Vec3, b: Vec3, layer = 'MUROS') => out.push({ type: 'LINE', layer, props: { start: a, end: b } } as Input)
  // Marco y diagonales.
  line(p(0, 0), p(90, 0))
  line(p(90, 0), p(90, 90))
  line(p(90, 90), p(0, 90))
  line(p(0, 90), p(0, 0))
  line(p(5, 5), p(40, 40), 'EJES')
  line(p(50, 5), p(85, 40), 'EJES')
  line(p(5, 50), p(40, 85), 'EJES')
  line(p(50, 50), p(85, 85), 'EJES')
  const pl = (vertices: Vec3[], closed: boolean, bulges?: number[]) =>
    out.push({ type: 'POLYLINE', layer: 'MUROS', props: { vertices, closed, ...(bulges ? { bulges } : {}) } } as Input)
  pl([p(10, 60), p(30, 60), p(30, 70), p(10, 70)], true)
  pl([p(45, 60), p(55, 65), p(65, 60), p(75, 65), p(85, 60), p(85, 75)], false)
  pl([p(10, 20), p(25, 20), p(25, 35), p(10, 35)], true, [0, 0.4, 0, 0.4])
  out.push({ type: 'ARC', layer: 'MUROS', props: { center: p(60, 20), radius: 8, startAngle: 0, endAngle: Math.PI, normal: [0, 0, 1] } } as Input)
  out.push({ type: 'ARC', layer: 'EJES', props: { center: p(70, 75), radius: 5, startAngle: Math.PI / 2, endAngle: (3 * Math.PI) / 2, normal: [0, 0, 1] } } as Input)
  out.push({ type: 'CIRCLE', layer: 'MUROS', props: { center: p(45, 45), radius: 6, normal: [0, 0, 1] } } as Input)
  out.push({ type: 'CIRCLE', layer: 'EJES', props: { center: p(20, 45), radius: 3, normal: [0, 0, 1] } } as Input)
  const text = (x: number, y: number, s: string) =>
    out.push({ type: 'TEXT', layer: 'TEXTOS', props: { position: p(x, y), text: s, height: 2.5, rotation: 0, justify: 'left', normal: [0, 0, 1] } } as Input)
  text(5, 92, 'LOCAL 12')
  text(50, 92, 'Sup. 24,5 m2')
  const d1 = plainClone(dim) as Entity
  const d2 = plainClone(dim) as Entity
  translateEntity(d1, 2, -6)
  translateEntity(d2, 60, 52)
  for (const d of [d1, d2]) {
    const { id: _id, ...rest } = d
    void _id
    out.push({ ...rest, layer: 'COTAS' } as Input)
  }
  out.push({
    type: 'HATCH',
    layer: 'RELLENOS',
    props: { loops: [{ vertices: [p(55, 30), p(80, 30), p(80, 45), p(55, 45)] }], pattern: 'ANSI31', scale: 1, angle: 0, origin: p(0, 0) },
  } as Input)
  return out
}

/** Lado de la grilla de `n` baldosas (cuadrada). */
const side = (n: number) => Math.max(1, Math.ceil(Math.sqrt(n)))

/** Copia `items` en una grilla de `count` celdas de `step` (con ids `e1`, `e2`…, desde `from`). */
function grid(items: Input[], count: number, step: number, from = 0): Entity[] {
  const cols = side(count)
  const out: Entity[] = []
  let id = from
  for (let t = 0; t < count; t++) {
    const dx = (t % cols) * step
    const dy = Math.floor(t / cols) * step
    for (const it of items) {
      const e = plainClone(it) as Entity
      e.id = 'e' + ++id
      if (dx || dy) translateEntity(e, dx, dy)
      out.push(e)
    }
  }
  return out
}

/** Dibujo 2D de unos `n` objetos (múltiplo de `TILE_2D`) en baldosas. */
export function model2d(base: DocumentData, n: number, dim: Entity): DocumentData {
  const tiles = Math.max(1, Math.round(n / TILE_2D))
  return { ...base, layers: [...base.layers, ...benchLayers()], entities: grid(tile2d(dim), tiles, TILE) }
}

/** `inserts` inserciones de un bloque de una baldosa (rotadas y escaladas un poco), más el marco de cada una. */
export function modelBlocks(base: DocumentData, inserts: number, dim: Entity): DocumentData {
  const block = { name: 'BANCO', entities: grid(tile2d(dim), 1, TILE).map((e, i) => ({ ...e, id: 'b' + (i + 1) })) }
  const cols = side(inserts)
  const entities: Entity[] = []
  for (let i = 0; i < inserts; i++) {
    const position: Vec3 = [(i % cols) * 120, Math.floor(i / cols) * 120, 0]
    entities.push({ id: 'e' + (i + 1), type: 'INSERT', layer: '0', props: { name: 'BANCO', position, scale: [1, 1, 1], rotation: (i % 4) * 0.05 } } as Entity)
  }
  return { ...base, layers: [...base.layers, ...benchLayers()], entities, blocks: [block] }
}

/** Pieza CSG: placa con dos refuerzos (unión) y tres agujeros (resta). Árbol de 7 nodos. */
export function csgPart(): SolidProps {
  const box = (origin: Vec3, width: number, depth: number, height: number): SolidProps => ({ op: 'BOX', origin, width, depth, height }) as SolidProps
  const cyl = (base: Vec3, radius: number, height: number): SolidProps => ({ op: 'CYLINDER', base, radius, height, segments: 32 }) as SolidProps
  return {
    op: 'SUBTRACT',
    operands: [
      { op: 'UNION', operands: [box([0, 0, 0], 60, 40, 8), box([0, 0, 8], 8, 40, 20), box([52, 0, 8], 8, 40, 20)] } as SolidProps,
      cyl([20, 20, -1], 5, 12),
      cyl([30, 20, -1], 5, 12),
      cyl([40, 20, -1], 5, 12),
    ],
  } as SolidProps
}

/** `n` piezas CSG en grilla. */
export function modelCsg(base: DocumentData, n: number): DocumentData {
  const part: Input = { type: 'SOLID3D', layer: '0', props: csgPart() } as Input
  return { ...base, entities: grid([part], n, 80) }
}

/** Copias de `src` (entidades ya del dibujo) en grilla de `count` celdas de `step`, con ids desde `from`. */
export function replicate(src: Entity[], count: number, step: number, from: number): Entity[] {
  return grid(
    src.map(({ id: _id, ...rest }) => {
      void _id
      return rest as Input
    }),
    count,
    step,
    from,
  )
}
