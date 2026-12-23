import { BUILTIN_DIM_VARS, type DimStyleDef, type DimVars } from '../core/dimension/style'
import { DIM_TYPES, type BlockDef, type DimensionProps, type DimType, type Entity, type Layer, type LayoutDef } from '../core/document/types'
import type { Vec3 } from '../core/math'
import type { DxfLinetypeOptions } from '../core/io/dxf'

/**
 * Dibujo sintético con cada tipo de entidad que Cota exporta: todas las variantes de cota, bloques anidados con
 * atributos, imágenes, máscara, layout con viewports, y capas y bloques con nombres que un DXF no admite tal cual.
 */
const layer = (id: string, name: string, more: Partial<Layer> = {}): Layer => ({ id, name, color: '#ffffff', lineWeight: 0.25, lineType: 'CONTINUOUS', locked: false, visible: true, printable: true, ...more })
export const EVERY_LAYERS: Layer[] = [
  layer('l0', '0'),
  layer('l1', 'Línea de eje ñ', { color: '#ff8040', lineType: 'CENTER', lineWeight: 0.33 }),
  layer('l2', 'A/B: corte?', { visible: false, printable: false }),
  layer('l3', 'A_B_ corte_', { locked: true }),
]

let n = 0
const mk = (type: string, props: unknown, more: Partial<Entity> = {}): Entity => ({ id: `e${n++}`, type, layer: 'l0', props, ...more }) as Entity
const S = BUILTIN_DIM_VARS['ISO-25']
const ARCH: DimVars = { ...S, DIMBLK1: '_ARCHTICK', DIMBLK2: '_ARCHTICK' }
const DOTS: DimVars = { ...S, DIMBLK1: '_DOT', DIMBLK2: '_OPEN30', DIMLDRBLK: '_DOTSMALL' }
const UP: Vec3 = [0, 0, 1]

const DIMS: Record<DimType, Partial<DimensionProps>> = {
  LINEAR: { points: [[0, 0, 0], [40, 5, 0]], textPos: [20, -10, 0] },
  ALIGNED: { points: [[0, 0, 0], [40, 20, 0]], textPos: [20, 25, 0] },
  ANGULAR: { points: [[0, 0, 0], [30, 0, 0], [0, 30, 0]], textPos: [15, 15, 0] },
  RADIUS: { points: [[0, 0, 0], [10, 0, 0]], textPos: [20, 5, 0] },
  DIAMETER: { points: [[0, 0, 0], [10, 0, 0]], textPos: [20, 5, 0] },
  JOGGED: { points: [[0, 0, 0], [30, 0, 0], [15, 5, 0]], textPos: [20, 5, 0] },
  ARCLEN: { points: [[0, 0, 0], [20, 0, 0], [0, 20, 0]], textPos: [20, 20, 0] },
  ORDINATE: { points: [[0, 0, 0], [10, 10, 0]], textPos: [30, 10, 0], axis: 'Y' },
  LEADER: { points: [[0, 0, 0], [10, 10, 0]], textPos: [20, 10, 0], textOverride: 'Ver detalle Ø' },
  CENTER: { points: [[0, 0, 0], [10, 0, 0]], textPos: [0, 0, 0] },
  MLEADER: { points: [[0, 0, 0], [10, 10, 0]], textPos: [20, 10, 0], textOverride: 'Nota' },
  CENTERLINE: { points: [[0, 0, 0], [40, 0, 0]], textPos: [0, 0, 0] },
  TOLERANCE: { points: [], textPos: [0, 0, 0], textOverride: '{\\Fgdt;j}%%v{\\Fgdt;n}0.2%%vA' },
  DATUM: { points: [[0, 0, 0]], textPos: [0, -20, 0], textOverride: 'A' },
  SURFACE: { points: [], textPos: [0, 0, 0], textOverride: 'MRR|Ra 3,2' },
  WELD: { points: [[0, 0, 0]], textPos: [20, 20, 0], textOverride: 'ARROW=a5 FILLET' },
  EDGE: { points: [], textPos: [0, 0, 0], textOverride: '-0,3' },
}
const move = (q: Vec3, x: number, y: number): Vec3 => [q[0] + x, q[1] + y, q[2]]
const dims = DIM_TYPES.map((dimType, i) => {
  const d = DIMS[dimType]
  const [styleName, style] = i % 3 === 0 ? ['ISO-25', S] : i % 3 === 1 ? ['Arq. ñ', ARCH] : ['PUNTOS', DOTS]
  return mk('DIMENSION', { dimType, ...d, style, styleName, points: d.points!.map((q) => move(q, i * 60, -200)), textPos: move(d.textPos!, i * 60, -200) })
})

const text = { position: [0, 0, 0], text: 'Año «ñandú» 90° Ø', height: 3, rotation: 0.3, justify: 'center', normal: UP }
const attdef = (tag: string, y: number) => mk('ATTDEF', { position: [0, y, 0], height: 2, rotation: 0, justify: 'left', normal: UP, tag, prompt: `¿${tag}?`, value: 'x', kind: 'text' })
const square: Vec3[] = [[0, 0, 0], [30, 0, 0], [30, 20, 0], [0, 20, 0]]
const loops = [{ vertices: square, bulges: [0, 0.4, 0, 0] }, { vertices: [[5, 5, 0], [10, 5, 0], [10, 10, 0]] as Vec3[] }]
const image = { origin: [400, 0, 0], u: [0.1, 0, 0], v: [0, 0.1, 0], size: [640, 480], file: 'fotos\\señal.png' }

const cube = {
  vertices: [[0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0], [0, 0, 10], [10, 0, 10], [10, 10, 10], [0, 10, 10]],
  faces: [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]],
}

export const EVERY_ENTITIES: Entity[] = [
  mk('POINT', { position: [1, 2, 3] }),
  mk('LINE', { start: [0, 0, 0], end: [100, 50, 0] }, { layer: 'l1', color: '#123456', lineWeight: 0.27, transparency: 0.4, lineType: 'HIDDEN', ltScale: 2 }),
  mk('LINE', { start: [0, 0, 0], end: [1, 1, 0], extend: 'both' }, { layer: 'l2' }),
  mk('LINE', { start: [0, 0, 0], end: [1, 0, 0], extend: 'end' }, { layer: 'l3' }),
  mk('CIRCLE', { center: [50, 50, 0], radius: 20, normal: UP }),
  mk('ARC', { center: [50, 0, 50], radius: 20, startAngle: 0.2, endAngle: 2, normal: [0, -1, 0] }),
  mk('ELLIPSE', { center: [100, 0, 0], major: [20, 0, 0], ratio: 0.5, normal: UP }),
  mk('ELLIPSE', { center: [100, 0, 0], major: [20, 0, 0], ratio: 0.5, normal: UP, startParam: 0, endParam: 2 }),
  mk('TEXT', { ...text, kind: 'text' }),
  mk('TEXT', { ...text, kind: 'text', justify: 'left' }),
  mk('TEXT', { ...text, kind: 'mtext', text: 'Renglón 1\nRenglón {2} \\ fin', font: 'Arial', bold: true }),
  mk('POLYLINE', { vertices: [[0, 0, 0], [10, 0, 0], [10, 10, 0]], bulges: [0, 0.5, 0], closed: true, widths: [[1, 2], [0, 0], [1, 1]] }),
  mk('POLYLINE', { vertices: [[0, 0, 0], [10, 0, 5], [10, 10, 9]], closed: false }),
  mk('POLYLINE', { vertices: [[0, 0, 0], [10, 0, 0], [10, 0, 10]], closed: true, normal: [0, -1, 0] }),
  mk('RECTANGLE', { corner: [0, 0, 0], width: 30, height: 20 }),
  mk('SPLINE', { controlPoints: [[0, 0, 0], [10, 20, 0], [20, -20, 0], [30, 0, 0], [40, 10, 0]], degree: 3 }),
  mk('MESH3D', cube),
  mk('SOLID3D', { op: 'BOX', origin: [0, 0, 0], width: 10, depth: 20, height: 30 }),
  mk('HATCH', { loops, pattern: 'SOLID', scale: 1, angle: 0, origin: [0, 0, 0], island: 'normal' }),
  mk('HATCH', { loops, pattern: 'ANSI31', scale: 1, angle: 0.5, origin: [0, 0, 0], island: 'outer' }, { layer: 'l1' }),
  mk('HATCH', { loops: [{ vertices: square }], pattern: 'SOLID', scale: 1, angle: 0, origin: [0, 0, 0], island: 'normal', wipeout: true }),
  mk('SHADE', { tris: [0, 0, 0, 10, 0, 0, 10, 10, 0], colors: [1, 0.5, 0] }),
  mk('IMAGE', image),
  mk('IMAGE', { ...image, clip: [[10, 10], [200, 20], [100, 300]], fade: 30 }),
  mk('IMAGE', { ...image, file: 'fotos/otra.png', clip: [[10, 10], [200, 200]] }),
  mk('REGION', { loops }),
  mk('NOTE', { origin: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], size: [40, 40], text: 'Revisar señal', color: 'yellow', leaders: [{ at: [0, 0.5], to: [-20, 0, 0] }] }),
  mk('INSERT', { name: 'Señal 1/2', position: [200, 0, 0], scale: [1, 2, 1], rotation: 0.5, attributes: [{ tag: 'CÓDIGO', value: 'Ñ-7' }, { tag: 'NOTA', value: 'y' }] }),
  mk('INSERT', { name: 'simple', position: [200, 0, 0], scale: [1, 1, 1], rotation: 0, normal: [0, -1, 0] }),
  attdef('SUELTO', 90),
  ...dims,
]

export const EVERY_BLOCKS: BlockDef[] = [
  { name: 'Señal 1/2', entities: [mk('CIRCLE', { center: [0, 0, 0], radius: 5, normal: UP }, { color: 'BYBLOCK' }), attdef('CÓDIGO', 0), attdef('NOTA', 4), mk('INSERT', { name: 'simple', position: [0, 0, 0], scale: [1, 1, 1], rotation: 0 })] },
  { name: 'simple', entities: [mk('LINE', { start: [0, 0, 0], end: [5, 5, 0] }), mk('IMAGE', image)] },
]

const setup = { paper: 'A3', orientation: 'landscape', marginsMm: [5, 5, 5, 5], plotStyle: 'color', plotLineweights: true, paperspaceLast: false, hidePaperspaceObjects: false } as const
const vp = { center: [150, 150, 0], width: 200, height: 150, target: [50, 50, 0], az: -Math.PI / 2, el: Math.PI / 2, scale: 0.5, locked: false, on: true, visualStyle: 'wireframe', shadePlot: 'asDisplayed', frozenLayers: ['l1'] }
export const EVERY_LAYOUTS: LayoutDef[] = [
  { id: 'a', name: 'Lámina ñ', pageSetup: { ...setup, marginsMm: [5, 5, 5, 5] }, entities: [mk('VIEWPORT', vp), mk('TEXT', { ...text, kind: 'text' }), mk('IMAGE', image)], initialized: true },
  { id: 'b', name: 'Hoja 2', pageSetup: { ...setup, marginsMm: [5, 5, 5, 5], paper: 'A4', orientation: 'portrait' }, entities: [mk('VIEWPORT', { ...vp, clip: [[60, 80], [240, 80], [150, 220]] }), mk('RECTANGLE', { corner: [10, 10, 0], width: 100, height: 50 }), dims[0]], initialized: true },
]

export const EVERY_STYLES: DimStyleDef[] = [{ name: 'ISO-25', vars: S }, { name: 'Arq. ñ', vars: ARCH }, { name: 'PUNTOS', vars: DOTS }]
export const EVERY_OPTIONS: DxfLinetypeOptions = { blocks: EVERY_BLOCKS, layouts: EVERY_LAYOUTS, units: 'mm', vars: { LTSCALE: 2, CELTYPE: 'DASHDOT' } }
