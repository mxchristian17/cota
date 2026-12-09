import { decodeTextCodes } from '../text/codes'
import { imageClip, imagePoint } from '../geom/image'
import type { Vec3 } from '../math'
import type { EntityProps, EntityType, ImageProps } from '../document/types'

/**
 * Entidades de DWG/DXF que Cota dibuja con sus piezas simples: multilíneas, multidirectrices, marcos de imágenes y de
 * referencias externas. Lo que se ve es lo mismo (salvo lo que se avisa al abrir), y al exportar sale como esas piezas.
 * Las tolerancias geométricas (TOLERANCE) entran como cotas nativas (`parseTolerance` en `dxfDim.ts`).
 */
type Codes = Array<[number, string]>
export interface Piece {
  type: EntityType
  props: EntityProps
}

const num = (c: Codes, code: number, def = 0): number => {
  const f = c.find((x) => x[0] === code)
  return f ? Number(f[1]) : def
}
const str = (c: Codes, code: number): string | undefined => c.find((x) => x[0] === code)?.[1].trim()
const add = (a: Vec3, b: Vec3, k = 1): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a: Vec3): Vec3 => {
  const l = Math.hypot(...a)
  return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : [1, 0, 0]
}
const point = (c: Codes, i: number): Vec3 => [
  Number(c[i][1]),
  c[i + 1]?.[0] === c[i][0] + 10 ? Number(c[i + 1][1]) : 0,
  c[i + 2]?.[0] === c[i][0] + 20 ? Number(c[i + 2][1]) : 0,
]
const pointOf = (c: Codes, code: number): Vec3 => {
  const i = c.findIndex((x) => x[0] === code)
  return i >= 0 ? point(c, i) : [0, 0, 0]
}

const polyline = (vertices: Vec3[], closed = false): Piece => ({ type: 'POLYLINE', props: { vertices, closed } })
const text = (position: Vec3, value: string, height: number, rotation = 0, normal: Vec3 = [0, 0, 1], justify: 'left' | 'center' = 'left'): Piece => ({
  type: 'TEXT',
  props: { position, text: value, height, rotation, justify, normal, kind: 'text' },
})

/** XLINE / RAY: punto (10) y dirección (11). Son una LINE que se prolonga (`extend`), así se editan como cualquier línea. */
export function infiniteLine(c: Codes, extend: 'both' | 'end'): Piece {
  const start = pointOf(c, 10)
  return { type: 'LINE', props: { start, end: add(start, unit(pointOf(c, 11))), extend } }
}

/**
 * MLINE: cada vértice (11) trae la dirección del tramo (12), la del inglete (13) y, por elemento, su lista de parámetros
 * (74 = cuántos, 41 = valores): el primero es la distancia sobre el inglete y el segundo, sobre el tramo. Cada elemento
 * es una polilínea (sin las tapas del estilo, que el archivo no trae en la entidad).
 */
export function mline(c: Codes): Piece[] {
  const closed = (num(c, 71, 1) & 2) !== 0
  const nElems = num(c, 73, 0)
  const paths: Vec3[][] = Array.from({ length: nElems }, () => [])
  for (let i = 0; i < c.length; i++) {
    if (c[i][0] !== 11) continue
    const v = point(c, i)
    const iDir = c.findIndex((x, k) => k > i && x[0] === 12)
    const iMit = c.findIndex((x, k) => k > i && x[0] === 13)
    if (iDir < 0 || iMit < 0) break
    const dir = point(c, iDir)
    const mit = point(c, iMit)
    let k = iMit + 3
    for (let el = 0; el < nElems; el++) {
      while (k < c.length && c[k][0] !== 74 && c[k][0] !== 11) k++
      if (k >= c.length || c[k][0] !== 74) break
      const n = Number(c[k][1])
      const params: number[] = []
      for (let j = k + 1; j < c.length && params.length < n && c[j][0] === 41; j++) params.push(Number(c[j][1]))
      paths[el].push(add(add(v, mit, params[0] ?? 0), dir, params[1] ?? 0))
      k++
    }
  }
  return paths.filter((p) => p.length >= 2).map((p) => polyline(p, closed))
}

/** Flecha rellena en la punta `tip` de un tramo que viene de `from`. */
export function arrow(tip: Vec3, from: Vec3, size: number): Piece | null {
  if (!(size > 0) || Math.hypot(...sub(from, tip)) < 1e-9) return null
  const d = unit(sub(from, tip))
  const n = unit(cross([0, 0, 1], d))
  const base = add(tip, d, size)
  const ring = [tip, add(base, n, size / 6), add(base, n, -size / 6)]
  return { type: 'HATCH', props: { loops: [{ vertices: ring }], pattern: 'SOLID', scale: 1, angle: 0, origin: tip, island: 'outer' } as EntityProps }
}

/**
 * MULTILEADER: dentro de CONTEXT_DATA, el texto (304) con su punto (12) y alto (41), el tamaño de flecha (140) y cada
 * LEADER{…}: el punto de conexión (10) y sus LEADER_LINE{…} con los vértices (10) desde la flecha.
 */
export function multileader(c: Codes, plainText: (raw: string) => string): Piece[] {
  const out: Piece[] = []
  const open = c.findIndex(([k, v]) => k === 300 && v.trim() === 'CONTEXT_DATA{')
  const end = c.findIndex(([k, v], i) => i > open && k === 301 && v.trim() === '}')
  const ctx = open >= 0 ? c.slice(open + 1, end > open ? end : c.length) : c
  const size = num(ctx, 140, 0)
  for (let i = 0; i < ctx.length; i++) {
    if (ctx[i][0] !== 302) continue
    const close = ctx.findIndex(([k], j) => j > i && k === 303)
    const root = ctx.slice(i + 1, close > i ? close : ctx.length)
    const connection = pointOf(root, 10)
    for (let j = 0; j < root.length; j++) {
      if (root[j][0] !== 304 || root[j][1].trim() !== 'LEADER_LINE{') continue
      const pts: Vec3[] = []
      for (let k = j + 1; k < root.length && root[k][0] !== 305; k++) if (root[k][0] === 10) pts.push(point(root, k))
      pts.push(connection)
      if (pts.length < 2) continue
      out.push(polyline(pts))
      const a = arrow(pts[0], pts[1], size)
      if (a) out.push(a)
    }
    i = close > i ? close : i
  }
  const label = ctx.find(([k, v]) => k === 304 && !v.trim().startsWith('LEADER_LINE'))?.[1]
  if (label !== undefined && label.trim() && label.trim() !== 'LEADER') {
    const height = num(ctx, 41, 2.5)
    const at = pointOf(ctx.slice(0, Math.max(0, ctx.findIndex(([k]) => k === 302))), 12)
    out.push({ type: 'TEXT', props: { position: at, text: decodeTextCodes(plainText(label)), height, rotation: 0, justify: 'left', normal: [0, 0, 1], kind: 'mtext' } })
  }
  return out
}

/** Marco de una imagen (o de un objeto incrustado) con el nombre del archivo: el contenido vive fuera del dibujo. */
function frame(corners: Vec3[], label: string): Piece[] {
  const w = Math.hypot(...sub(corners[1], corners[0]))
  const h = Math.hypot(...sub(corners[3], corners[0]))
  const u = sub(corners[1], corners[0])
  const size = Math.max(Math.min(w, h) / 20, 1e-6)
  const pieces: Piece[] = [polyline(corners, true)]
  if (label) pieces.push(text(add(add(corners[0], [size, size, 0]), [0, 0, 0]), label, size, Math.atan2(u[1], u[0])))
  return pieces
}

/**
 * IMAGE: 10 = esquina, 11/12 = vectores de un píxel, 13/23 = tamaño en píxeles, 340 = definición con el archivo,
 * 280 = recorte activo con su contorno en píxeles (14/24), 283 = desvanecido. Los píxeles viven en el archivo: se
 * adjuntan después (ver `attachImages`).
 */
export function image(c: Codes, files: Map<string, string>): Piece[] {
  const size: [number, number] = [Math.max(1, num(c, 13, 1)), Math.max(1, num(c, 23, 1))]
  const xs = c.filter(([k]) => k === 14).map(([, x]) => Number(x))
  const ys = c.filter(([k]) => k === 24).map(([, y]) => Number(y))
  const clip = num(c, 280, 0) === 1 && xs.length >= 2 ? xs.map((x, i): [number, number] => [x, ys[i] ?? 0]) : undefined
  const fade = num(c, 283, 0)
  const props: ImageProps = { origin: pointOf(c, 10), u: pointOf(c, 11), v: pointOf(c, 12), size, file: files.get((str(c, 340) ?? '').toUpperCase()) ?? '', ...(clip ? { clip } : {}), ...(fade > 0 ? { fade } : {}) }
  return [{ type: 'IMAGE', props }]
}

/**
 * WIPEOUT: una máscara con la forma de una imagen (10/11/12/13/23) y su contorno de recorte (14/24, rectángulo o
 * polígono): un relleno del color del fondo que tapa lo de abajo.
 */
export function wipeout(c: Codes): Piece[] {
  const p = image(c, new Map())[0].props as ImageProps
  const xs = c.filter(([k]) => k === 14).map(([, x]) => Number(x))
  const ys = c.filter(([k]) => k === 24).map(([, y]) => Number(y))
  const clip = xs.length >= 2 ? xs.map((x, i): [number, number] => [x, ys[i] ?? 0]) : undefined
  const ring = imageClip({ ...p, ...(clip ? { clip } : {}) }).map(([x, y]) => imagePoint(p, x, y))
  if (ring.length < 3) return []
  return [{ type: 'HATCH', props: { loops: [{ vertices: ring }], pattern: 'SOLID', scale: 1, angle: 0, origin: ring[0], island: 'outer', wipeout: true } as EntityProps }]
}

/** PDFUNDERLAY / DWFUNDERLAY / DGNUNDERLAY: el archivo vive fuera; se marca el punto de inserción con su nombre. */
export function underlay(c: Codes, files: Map<string, string>, kind: string): Piece[] {
  const name = baseName(files.get((str(c, 340) ?? '').toUpperCase()))
  const scale = Math.abs(num(c, 41, 1)) || 1
  const rot = (num(c, 50, 0) * Math.PI) / 180
  return [text(pointOf(c, 10), `[${kind}${name ? `: ${name}` : ''}]`, scale, rot)]
}

/** OLE2FRAME: 10 = esquina superior izquierda, 11 = inferior derecha. */
export function oleFrame(c: Codes): Piece[] {
  const [a, b] = [pointOf(c, 10), pointOf(c, 11)]
  if (Math.hypot(...sub(a, b)) < 1e-9) return []
  return frame([[a[0], b[1], a[2]], [b[0], b[1], a[2]], [b[0], a[1], a[2]], [a[0], a[1], a[2]]], 'OLE')
}

const baseName = (path?: string): string => (path ?? '').split(/[\\/]/).pop() ?? ''

/** Ejes de la vista guardada en un VIEWPORT (dirección hacia el observador, sin giro). */
export function viewBasis(direction: Vec3): { az: number; el: number; right: Vec3; up: Vec3 } {
  const d = unit(direction)
  const plan = Math.hypot(d[0], d[1]) < 1e-9
  const az = plan ? -Math.PI / 2 : Math.atan2(d[1], d[0])
  const el = Math.atan2(d[2], Math.hypot(d[0], d[1]))
  const right: Vec3 = [-Math.sin(az), Math.cos(az), 0]
  return { az, el, right, up: cross(d, right) }
}
