import { BASELINE_DROP, attdefText, lineSpacingOf, textAxes, textSize } from '../geom/text'
import { loopPolyline } from '../region/region'
import { decodeTextCodes, encodeTextCodes } from '../text/codes'
import type { Vec3 } from '../math'
import { shadeRegions } from '../projection/shade'
import type { AttdefProps, AttributeValue, BlockDef, LayoutDef, DimensionProps, DrawingVars, Entity, EntityProps, EntityType, ImageProps, InsertProps, Layer, TextRun, LineType, LinetypeDefData, RectangleProps, ShadeProps, TextProps } from '../document/types'
import { expandEntities, pointMap, transformEntity as transformInsertEntity } from '../editing/block'
import { ARROW_TYPES } from '../dimension/style'
import { entityOutline } from '../editing/bounds'
import { BYBLOCK, BYLAYER, CONTINUOUS, libraryLinetype, linetypeLabel, patternLength } from '../linetype/linetypes'
import { hatchDxf, parseHatch } from './dxfHatch'
import { dimDisplay } from '../dimension/dimGeometry'
import { aciToHex, hexToAci, hexToTruecolor, truecolorToHex } from './dxfColor'
import { DxfDimWriter, dimGeometryDxf, isGdtPart, parseDimension, parseDimStyle, parseTolerance } from './dxfDim'
import { parseSymbolInsert, symbolDxf } from './dxfSymbols'
import { isAnnoSymbol } from '../dimension/annoSymbols'
import { resolveDimVars, type DimStyleDef } from '../dimension/style'
import { angleFromOcs, angleToOcs, fromOcs, isWorldExtrusion, toOcs } from './dxfOcs'
import { normAngle } from '../geom/arc'
import { catmullRomBezierSpline, dxfSplineThroughPoints } from '../geom/nurbs'
import { acisEdges, acisIsEmpty, sabFromHex, satFromDxf } from './acis'
import { satDxfGroups } from './acisWrite'
import { SOLID_MESH_REF } from './acisMesh'
import { packedOf, reversePackedFaces } from './meshTransfer'
import { importedBrep, type ImportedBrep, type ImportedSolids } from './importedBrep'
import { fontLook, mtextLead, mtextRuns, type FontLook } from './dxfFont'
import { paperSizeMm } from '../layout/paper'
import { unitToMm } from '../layout/scale'
import { Handles, activeViewport, dxfName, classesSection, recordHead, symbolTable, blockRecordHandles, blockRecordTable, blocksSection, objectsSection, ownedRecords, type DxfBlockOut, type DxfLayoutOut } from './dxfStructure'
import { image, wipeout, infiniteLine, mline, multileader, oleFrame, underlay, viewBasis, type Piece } from './dxfExtra'

/**
 * DXF ASCII AC1018 (2004: el primero con color verdadero y transparencia) **sin dependencias**. Exporta/importa las
 * entidades 2D (LINE, CIRCLE, ELLIPSE, TEXT/MTEXT, RECTANGLE, LWPOLYLINE, SPLINE) y la
 * tabla de layers (nombre, color truecolor+ACI, line weight, line type). Las cotas
 * (DIMENSION) se exportan "explotadas" a líneas + flechas + texto (visibles en cualquier
 * visor). No cubre 3D (SOLID3D/MESH3D) ni DXF binario.
 */

// --- Line type ↔ DXF ---

/** Nombre de tipo de línea de una capa (cualquiera; el documento lo carga de la biblioteca o del LTYPE). */
function toLineType(name: string | undefined): LineType {
  const up = (name ?? '').trim().toUpperCase()
  return up && up !== BYLAYER && up !== BYBLOCK ? up : CONTINUOUS
}

/** Grupos 6/48/62/420/370 del objeto (tipo de línea, escala, color y grosor), sólo si no son ByLayer/1. */
function commonCodes(e: Entity): string {
  let out = ''
  const lt = e.lineType?.toUpperCase()
  if (lt && lt !== BYLAYER && !lt.startsWith(BYLAYER + ':')) out += p(6, linetypeLabel(lt) === 'ByBlock' ? 'ByBlock' : lt)
  if (e.ltScale !== undefined && e.ltScale !== 1) out += p(48, e.ltScale)
  if (e.color?.startsWith('#')) {
    const aci = hexToAci(e.color)
    out += p(62, aci)
    if (aciToHex(aci).toLowerCase() !== e.color.toLowerCase()) out += p(420, hexToTruecolor(e.color))
  } else if (e.color?.toUpperCase() === BYBLOCK) out += p(62, 0)
  if (e.lineWeight !== undefined && e.lineWeight >= 0) out += p(370, e.lineWeight === 0 ? -3 : dxfWeight(e.lineWeight))
  else if (e.lineWeight === -2) out += p(370, -2) // ByBlock
  if (e.transparency) out += p(440, 0x02000000 | Math.round((1 - Math.min(1, e.transparency)) * 255))
  return out
}

/**
 * Color, grosor y transparencia propios de un record (62/420, 370, 440); ByLayer/ByBlock/Default de color quedan sin
 * color propio. La transparencia (440) es 0x020000AA con la opacidad AA (0–255).
 */
function ownColorWeight(codes: Rec['codes'], inBlock = false): Pick<DxfEntitySpec, 'color' | 'lineWeight' | 'transparency'> {
  const out: Pick<DxfEntitySpec, 'color' | 'lineWeight' | 'transparency'> = {}
  const tr = num(codes, 440, -1)
  if (tr >= 0 && tr & 0x02000000) {
    const t = Math.round((1 - (tr & 0xff) / 255) * 1000) / 1000
    if (t > 0) out.transparency = t
  }
  const tc = codes.find(([c]) => c === 420)
  const aci = num(codes, 62, 256)
  if (tc) out.color = truecolorToHex(Number(tc[1]))
  else if (aci >= 1 && aci <= 255) out.color = aciToHex(aci)
  // Dentro de un bloque, ByBlock (62 = 0, 370 = -2) toma lo de la inserción.
  else if (inBlock && aci === 0) out.color = BYBLOCK
  const lw = num(codes, 370, -1)
  if (lw === -3) out.lineWeight = 0
  else if (lw >= 0) out.lineWeight = lw / 100
  else if (inBlock && lw === -2) out.lineWeight = -2
  return out
}

// --- Export ---

const p = (code: number, val: string | number): string => `${code}\n${val}\n`

/** Texto de un MTEXT: hasta 250 caracteres en el 1; si es más largo, tramos en grupos 3 y el final en el 1 (así lo pide el formato). */
function mtextGroups(text: string): string {
  const parts = ['']
  let size = 0
  for (const c of text) {
    const cost = c > '\x7f' ? 7 * c.length : 1 // lo no ASCII sale como `\\U+XXXX`
    if (size + cost > 250) {
      parts.push('')
      size = 0
    }
    parts[parts.length - 1] += c
    size += cost
  }
  return parts.map((s, i) => p(i === parts.length - 1 ? 1 : 3, s)).join('')
}

function entityDxf(e: Entity, layerName: string): string | null {
  const h = p(8, layerName) + commonCodes(e)
  switch (e.type) {
    case 'POINT': {
      const [x, y, z] = e.props.position
      return p(0, 'POINT') + h + p(10, x) + p(20, y) + p(30, z)
    }
    case 'LINE': {
      const { start, end, extend } = e.props
      if (extend) {
        const d = [end[0] - start[0], end[1] - start[1], end[2] - start[2]]
        const l = Math.hypot(d[0], d[1], d[2]) || 1
        return (
          p(0, extend === 'both' ? 'XLINE' : 'RAY') +
          h +
          p(10, start[0]) + p(20, start[1]) + p(30, start[2]) +
          p(11, d[0] / l) + p(21, d[1] / l) + p(31, d[2] / l)
        )
      }
      return (
        p(0, 'LINE') +
        h +
        p(10, start[0]) + p(20, start[1]) + p(30, start[2]) +
        p(11, end[0]) + p(21, end[1]) + p(31, end[2])
      )
    }
    case 'CIRCLE': {
      // Centro en el OCS de su extrusión: un círculo en un plano vertical abre en su lugar.
      const { center, radius, normal } = e.props
      const c = toOcs(center, normal)
      return p(0, 'CIRCLE') + h + p(10, c[0]) + p(20, c[1]) + p(30, c[2]) + p(40, radius) + extrusion(normal)
    }
    case 'ARC': {
      const { center, radius, startAngle, endAngle, normal } = e.props
      // DXF ARC: 10/20/30 centro y 50/51 ángulos (GRADOS) en el OCS de la extrusión 210/220/230 (la normal
      // invertida es cómo el CAD clásico guarda un arco horario).
      const c = toOcs(center, normal)
      const deg = (a: number) => ((((angleToOcs(a, normal) * 180) / Math.PI) % 360) + 360) % 360
      return (
        p(0, 'ARC') + h +
        p(10, c[0]) + p(20, c[1]) + p(30, c[2]) +
        p(40, radius) +
        p(210, normal[0]) + p(220, normal[1]) + p(230, normal[2]) +
        p(50, deg(startAngle)) + p(51, deg(endAngle))
      )
    }
    case 'ELLIPSE': {
      const { center, major, ratio, normal, startParam, endParam } = e.props
      // DXF ELLIPSE: 10/20/30 centro, 11/21/31 endpoint del semieje mayor (relativo), 40 ratio,
      // 41/42 parámetros inicio/fin (0..2π = elipse completa), 210/220/230 normal.
      return (
        p(0, 'ELLIPSE') + h +
        p(10, center[0]) + p(20, center[1]) + p(30, center[2]) +
        p(11, major[0]) + p(21, major[1]) + p(31, major[2]) +
        p(210, normal[0]) + p(220, normal[1]) + p(230, normal[2]) +
        p(40, ratio) + p(41, startParam ?? 0) + p(42, endParam ?? Math.PI * 2)
      )
    }
    case 'TEXT': {
      const { position, text, height: th, rotation, justify, normal } = e.props
      if (text.includes('\n') || e.props.kind === 'mtext') {
        // MTEXT: punto de inserción (arriba, a la izquierda/centro/derecha) en el mundo; \P = salto de renglón.
        const deg = (rotation * 180) / Math.PI
        // Fuente y ancho como formato al comienzo (\f, \W), que es como los lee el CAD clásico.
        const { font, bold, italic, widthFactor: wf } = e.props
        const lead = (font ? `\\f${font}|b${bold ? 1 : 0}|i${italic ? 1 : 0}|c0|p34;` : '') + (wf && Math.abs(wf - 1) > 1e-6 ? `\\W${wf};` : '')
        const mt = lead + encodeTextCodes(text.replace(/[\\{}]/g, (c) => '\\' + c)).split('\n').join('\\P')
        const ins = p(10, position[0]) + p(20, position[1]) + p(30, position[2]) + p(40, th) + p(50, deg)
        return p(0, 'MTEXT') + h + ins + p(71, justify === 'right' ? 3 : justify === 'center' ? 2 : 1) + mtextGroups(mt) + extrusion(normal)
      }
      // TEXT: punto de la línea base (el de los rótulos y dibujos anteriores va arriba: se baja una línea base),
      // inserción y rotación en el OCS de la extrusión. Centrado o a la derecha: el punto va en 11/21/31.
      const { u, v } = textAxes(e.props)
      const drop = e.props.kind === 'text' ? 0 : th * BASELINE_DROP
      const at: Vec3 = [0, 1, 2].map((i) => position[i] - v[i] * drop) as Vec3
      const back = justify === 'center' ? textSize(e.props).width / 2 : justify === 'right' ? textSize(e.props).width : 0
      const q = toOcs([0, 1, 2].map((i) => at[i] - u[i] * back) as Vec3, normal)
      const deg = (((angleToOcs(rotation, normal) * 180) / Math.PI) % 360 + 360) % 360
      const ins = p(10, q[0]) + p(20, q[1]) + p(30, q[2]) + p(40, th) + p(50, deg)
      const a = toOcs(at, normal)
      const jc = justify === 'left' ? '' : p(72, justify === 'center' ? 1 : 2) + p(11, a[0]) + p(21, a[1]) + p(31, a[2])
      const wf = e.props.widthFactor && Math.abs(e.props.widthFactor - 1) > 1e-6 ? p(41, e.props.widthFactor) : ''
      return p(0, 'TEXT') + h + ins + p(1, encodeTextCodes(text)) + wf + jc + extrusion(normal)
    }
    case 'RECTANGLE': {
      const [x, y, z] = e.props.corner
      const w = e.props.width
      const hgt = e.props.height
      const verts: Array<[number, number]> = [
        [x, y],
        [x + w, y],
        [x + w, y + hgt],
        [x, y + hgt],
      ]
      return lwpolyline(verts, true, h, undefined, z)
    }
    case 'POLYLINE': {
      // Vértices en el OCS de su normal, con la elevación (38) y la extrusión.
      const n = e.props.normal ?? [0, 0, 1]
      const q = e.props.vertices.map((v) => toOcs(v, n))
      return lwpolyline(
        q.map((v) => [v[0], v[1]] as [number, number]),
        e.props.closed,
        h,
        e.props.bulges,
        q[0]?.[2] ?? 0,
        n,
        e.props.widths,
      )
    }
    case 'SPLINE': {
      // Cada tramo de la Catmull-Rom de Cota es una cúbica: se escribe como Béziers encadenadas con sus nudos, la
      // misma curva en el CAD clásico (antes iban los puntos de paso como de control y sin nudos).
      if (e.props.controlPoints.length < 2) return null
      const { controlPoints: cps, knots } = catmullRomBezierSpline(e.props.controlPoints)
      let out = p(0, 'SPLINE') + h + p(70, 8) + p(71, 3) + p(72, knots.length) + p(73, cps.length) + p(74, 0)
      for (const k of knots) out += p(40, k)
      for (const v of cps) out += p(10, v[0]) + p(20, v[1]) + p(30, v[2])
      return out
    }
    case 'DIMENSION':
      // Sin equivalente nativo (ver `DxfDimWriter`): explotada a líneas, flechas rellenas (SOLID) y texto.
      return dimGeometryDxf(dimDisplay(e.props), layerName, false)
    case 'MESH3D':
      return polyfaceDxf(e.props.vertices, e.props.faces, layerName, commonCodes(e))
    // Un sólido se exporta como la malla de sus caras (`exportableEntities`, que tiene con qué calcularla).
    case 'SOLID3D':
    case 'INSERT': // las inserciones se expanden a geometría de mundo antes de exportar
    case 'VIEWPORT': // los layouts no se exportan a DXF (D2)
      return null
    case 'ATTDEF': // ATTDEF nativo fuera de alcance (D2): se exporta como TEXT con el tag
      return entityDxf({ id: e.id, type: 'TEXT', layer: e.layer, props: attdefText(e.props), lineType: e.lineType, ltScale: e.ltScale }, layerName)
    case 'HATCH':
      return e.props.wipeout ? wipeoutDxf(e.props.loops[0]?.vertices ?? [], h) : hatchDxf(e.props, h)
    case 'REGION':
      // Sin ACIS: cada lazo sale como una polilínea cerrada (se puede volver a hacer región con REGION).
      return e.props.loops.map((l) => entityDxf({ ...e, type: 'POLYLINE', props: loopPolyline(l, e.props.normal) }, layerName)).join('')
    case 'IMAGE': // necesita su definición en OBJECTS (ver `exportDxf`)
      return null
    case 'NOTE': // las notas rápidas son sólo de Cota: no van al DXF/DWG
      return null
    case 'SHADE':
      return shadeDxf(e.props, h)
  }
}

/**
 * Sombreado de una vista: cada zona de un color (una cara con todos sus triángulos, `shadeRegions`) sale como un solo
 * relleno con su color verdadero (420), en el orden de pintado: un SOLID si es un triángulo o un cuadrilátero convexo,
 * si no un HATCH sólido con su contorno y sus agujeros. Antes era un SOLID por triángulo con la profundidad de pantalla
 * en z y números de 17 cifras: la isométrica de un ensamble daba 22 500 SOLID (6,8 MB). En el plano de la vista
 * (sin la profundidad, que sólo ordena el dibujo en pantalla) y con 7 cifras significativas.
 */
function shadeDxf(props: ShadeProps, h: string): string | null {
  const regions = shadeRegions(props)
  if (!regions.length) return null
  let ext = 0
  let z = -Infinity
  for (const r of regions) for (const l of r.loops) for (const v of l) {
    ext = Math.max(ext, Math.abs(v[0]), Math.abs(v[1]))
    z = Math.max(z, v[2])
  }
  const dec = Math.max(0, Math.min(12, 7 - Math.ceil(Math.log10(Math.max(ext, 1e-9)))))
  const n = (x: number): number => Number(x.toFixed(dec))
  // El de adelante queda apenas debajo del papel (`shadeViewTriangles`): ese es el plano de la vista.
  const plane = Math.abs(z) < 0.1 ? 0 : n(z)
  const flat = (v: Vec3): Vec3 => [n(v[0]), n(v[1]), plane]
  let out = ''
  for (const r of regions) {
    const [cr, cg, cb] = r.rgb.map((c) => Math.round(Math.max(0, Math.min(1, c)) * 255))
    const head = h + p(420, cr * 65536 + cg * 256 + cb)
    if (r.nonzero) {
      // Zona sin contorno limpio: un SOLID por triángulo (el cuarto vértice repite el tercero).
      for (const l of r.loops) {
        const c = l.map(flat)
        out += p(0, 'SOLID') + head + [c[0], c[1], c[2], c[2]].map((q, i) => p(10 + i, q[0]) + p(20 + i, q[1]) + p(30 + i, q[2])).join('')
      }
      continue
    }
    const loop = r.loops.length === 1 ? r.loops[0].map(flat) : null
    if (loop && (loop.length === 3 || (loop.length === 4 && convexQuad(loop)))) {
      // SOLID: el cuarto vértice va en el lugar del tercero (el CAD clásico los recorre 1-2-4-3).
      const c = loop.length === 3 ? [loop[0], loop[1], loop[2], loop[2]] : [loop[0], loop[1], loop[3], loop[2]]
      out += p(0, 'SOLID') + head + c.map((q, i) => p(10 + i, q[0]) + p(20 + i, q[1]) + p(30 + i, q[2])).join('')
    } else {
      out += hatchDxf({ loops: r.loops.map((l) => ({ vertices: l.map(flat) })), pattern: 'SOLID', scale: 1, angle: 0, origin: [0, 0, plane], island: 'normal' }, head)
    }
  }
  return out
}

/** ¿El cuadrilátero (en orden) es convexo? Un SOLID sólo rellena bien uno convexo. */
function convexQuad(q: Vec3[]): boolean {
  let sign = 0
  for (let i = 0; i < 4; i++) {
    const [a, b, c] = [q[i], q[(i + 1) % 4], q[(i + 2) % 4]]
    const cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])
    if (Math.abs(cr) < 1e-12) continue
    if (sign && Math.sign(cr) !== sign) return false
    sign = Math.sign(cr)
  }
  return sign !== 0
}

/** Grupos 210/220/230 de la extrusión, sólo si no es la del mundo (+Z). */
function extrusion(n: Vec3): string {
  return isWorldExtrusion(n) ? '' : p(210, n[0]) + p(220, n[1]) + p(230, n[2])
}

/** Índices de un POLYLINE de caras: 16 bits con signo. */
const POLYFACE_MAX = 32767

/**
 * Una malla como un POLYLINE de caras (70 = 64): sus vértices una vez y cada cara con los índices de sus esquinas, así
 * vuelve como una sola malla (antes, un 3DFACE por cara: una malla por cara al reabrir). Una cara de más de 4 esquinas
 * va en abanico, con las aristas de adentro ocultas (índice negativo), y el lector la vuelve a unir. Una malla con más
 * vértices o caras de los que caben en los índices se parte en varias.
 */
function polyfaceDxf(vertices: Vec3[], faces: number[][], layerName: string, common: string): string | null {
  // Registros de 3 o 4 esquinas: [índice, visible] por esquina (la arista que sale de ella).
  const records: Array<Array<[number, boolean]>> = []
  for (const f of faces) {
    if (f.length < 3) continue
    if (f.length <= 4) {
      records.push(f.map((i) => [i, true]))
      continue
    }
    for (let k = 1; k + 1 < f.length; k += 2) {
      const last = k + 2 >= f.length - 1
      const ids = k + 2 < f.length ? [f[0], f[k], f[k + 1], f[k + 2]] : [f[0], f[k], f[k + 1]]
      // f0→fk es de adentro salvo en la primera; la que cierra (→ f0), salvo en la última.
      records.push(ids.map((i, j) => [i, j === 0 ? k === 1 : j === ids.length - 1 ? last : true]))
    }
  }
  if (!records.length) return null
  // Las marcas de subclase las pone `ownedRecords`; en el DXF que lee acad-ts (DXF → DWG) no van: tomaría los vértices por caras.
  const head = p(8, layerName) + common
  let out = ''
  // Si cabe, con los vértices tal cual (vuelve igual); si no, de a trozos que quepan, cada uno con los suyos.
  const whole = vertices.length <= POLYFACE_MAX && records.length <= POLYFACE_MAX
  for (let start = 0; start < records.length; ) {
    const local = new Map<number, number>(whole ? vertices.map((_, i) => [i, i + 1]) : [])
    let end = whole ? records.length : start
    for (; end < records.length && end - start < POLYFACE_MAX; end++) {
      const fresh = records[end].filter(([i]) => !local.has(i)).length
      if (local.size + fresh > POLYFACE_MAX) break
      for (const [i] of records[end]) if (!local.has(i)) local.set(i, local.size + 1)
    }
    out += p(0, 'POLYLINE') + head + p(66, 1) + p(10, 0) + p(20, 0) + p(30, 0) + p(70, 64) + p(71, local.size) + p(72, end - start)
    for (const i of local.keys()) {
      const v = vertices[i]
      out += p(0, 'VERTEX') + head + p(10, v[0]) + p(20, v[1]) + p(30, v[2]) + p(70, 192)
    }
    for (let r = start; r < end; r++) {
      out += p(0, 'VERTEX') + head + p(10, 0) + p(20, 0) + p(30, 0) + p(70, 128)
      records[r].forEach(([i, visible], j) => (out += p(71 + j, visible ? local.get(i)! : -local.get(i)!)))
    }
    out += p(0, 'SEQEND') + head
    start = end
  }
  return out
}

function lwpolyline(
  verts: Array<[number, number]>,
  closed: boolean,
  head: string,
  bulges?: number[],
  elevation = 0,
  normal?: Vec3,
  widths?: Array<[number, number]>,
): string {
  let out = p(0, 'LWPOLYLINE') + head + p(90, verts.length) + p(70, closed ? 1 : 0)
  if (Math.abs(elevation) > 1e-12) out += p(38, elevation)
  // Ancho constante (43) o por vértice (40/41), .
  const constant = widths?.length && widths.every(([a, b]) => a === widths[0][0] && b === widths[0][0]) ? widths[0][0] : null
  if (constant) out += p(43, constant)
  if (normal) out += extrusion(normal)
  verts.forEach(([x, y], i) => {
    out += p(10, x) + p(20, y)
    if (widths && constant === null) {
      const w = widths[i] ?? [0, 0]
      if (w[0] || w[1]) out += p(40, w[0]) + p(41, w[1])
    }
    // Código 42: bulge del tramo que SALE de este vértice (se omite cuando el tramo es recto).
    const b = bulges?.[i]
    if (b !== undefined && isFinite(b) && Math.abs(b) > 1e-12) out += p(42, b)
  })
  return out
}

/**
 * Serializa entidades + layers a DXF ASCII. `currentLayer` (id) se escribe como `$CLAYER` en el
 * HEADER, para que el CAD clásico abra el dibujo en la misma capa de trabajo.
 */
export interface DxfLinetypeOptions {
  /** Tipos de línea cargados (tabla LTYPE). */
  linetypes?: LinetypeDefData[]
  /** Variables del dibujo ($LTSCALE, $CELTYPE, $CELTSCALE, $PSLTSCALE, $LWDISPLAY). */
  vars?: DrawingVars
  /**
   * Sólidos que van como sólidos ACIS (3DSOLID, REGION, BODY) con su SAT, por entidad; el resto de los `SOLID3D` tiene
   * que llegar ya como sus caras (`MESH3D`).
   */
  acis?: ReadonlyMap<Entity, { kind: 'solid' | 'region' | 'body'; sat: string }>
  /**
   * Definiciones de bloque: con ellas, las inserciones salen como INSERT nativos con sus ATTRIB, los ATTDEF
   * nativos y cada definición como BLOCK. Sin ellas, las inserciones tienen que llegar ya desarmadas (`expandEntities`).
   */
  blocks?: BlockDef[]
  /** Hojas, en el orden de las pestañas: cada una con su espacio papel, su LAYOUT y sus VIEWPORT. */
  layouts?: LayoutDef[]
  /** Unidades del dibujo (`DocumentData.units`): la escala de un viewport pasa a milímetros de papel por unidad. */
  units?: string
  /**
   * El texto es para que acad-ts lo pase a DWG (`dxfTextToDwg`), no para guardarlo: va en UTF-8, sin versión y sin las
   * marcas de subclase, como lo lee bien esa librería.
   */
  forDwg?: boolean
}

/**
 * VIEWPORT de una hoja (R2000): centro y tamaño en el papel, vista (objetivo y dirección, la inversa de `viewBasis`),
 * alto de la vista en unidades del modelo (da la escala), estado (90: bloqueado 16384, apagado 131072) y las capas
 * congeladas sólo en él (331, por handle).
 */
function viewportDxf(
  layerName: string,
  id: number,
  center: Vec3,
  width: number,
  height: number,
  v: { target: Vec3; az: number; el: number; viewHeight: number; locked: boolean; on: boolean; frozen: string[] },
): string {
  const ce = Math.cos(v.el)
  const dir: Vec3 = Math.abs(ce) < 1e-12 ? [0, 0, Math.sign(Math.sin(v.el)) || 1] : [ce * Math.cos(v.az), ce * Math.sin(v.az), Math.sin(v.el)]
  const status = 32768 | (v.locked ? 16384 : 0) | (v.on ? 0 : 131072)
  let s = p(0, 'VIEWPORT') + p(100, 'AcDbEntity') + p(8, layerName) + p(100, 'AcDbViewport')
  s += p(10, center[0]) + p(20, center[1]) + p(30, 0) + p(40, width) + p(41, height) + p(68, v.on ? id : 0) + p(69, id)
  s += p(12, 0) + p(22, 0) + p(13, 0) + p(23, 0) + p(14, 10) + p(24, 10) + p(15, 10) + p(25, 10)
  s += p(16, dir[0]) + p(26, dir[1]) + p(36, dir[2]) + p(17, v.target[0]) + p(27, v.target[1]) + p(37, v.target[2])
  s += p(42, 50) + p(43, 0) + p(44, 0) + p(45, v.viewHeight) + p(50, 0) + p(51, 0) + p(72, 1000)
  for (const h of v.frozen) s += p(331, h)
  s += p(90, status) + p(1, '') + p(281, 0) + p(71, 1) + p(74, 0)
  s += p(110, 0) + p(120, 0) + p(130, 0) + p(111, 1) + p(121, 0) + p(131, 0) + p(112, 0) + p(122, 1) + p(132, 0) + p(79, 0) + p(146, 0) + p(170, 0)
  return s
}

/** Sólido ACIS (versión 1 del modelador: el SAT cifrado en el propio objeto, como en un DXF 2000). */
function acisDxf(e: Entity, layerName: string, a: { kind: 'solid' | 'region' | 'body'; sat: string }): string {
  const type = a.kind === 'solid' ? '3DSOLID' : a.kind === 'region' ? 'REGION' : 'BODY'
  return p(0, type) + p(100, 'AcDbEntity') + p(8, layerName) + commonCodes(e) + p(100, 'AcDbModelerGeometry') + p(70, 1) + satDxfGroups(a.sat)
}

/** ATTDEF/ATTRIB: el texto del atributo (un renglón, sobre la línea base o arriba como el ATTDEF) con su valor. */
function attributeTextProps(a: AttdefProps, value: string): TextProps {
  const t = attdefText(a)
  return { ...t, text: value.replace(/\r?\n/g, ' '), ...(t.kind === 'mtext' ? { kind: undefined } : {}) }
}

/**
 * Un ATTDEF o un ATTRIB: el TEXT de su texto (con la capa y las propiedades del ATTDEF) con el tag (2), el prompt (3, sólo
 * el ATTDEF) y las banderas (70: 1 invisible, 2 constante, 8 preset).
 */
function attributeDxf(type: 'ATTDEF' | 'ATTRIB', t: Entity, a: Extract<Entity, { type: 'ATTDEF' }>, layerName: string): string {
  const text = entityDxf({ ...t, lineType: a.lineType, ltScale: a.ltScale, color: a.color, lineWeight: a.lineWeight, transparency: a.transparency }, layerName)
  if (!text?.startsWith('0\nTEXT\n')) return ''
  const d = a.props
  const flags = (d.invisible ? 1 : 0) | (d.constant ? 2 : 0) | (d.preset ? 8 : 0)
  return `0\n${type}\n` + text.slice('0\nTEXT\n'.length) + p(2, d.tag) + (type === 'ATTDEF' ? p(3, d.prompt) : '') + p(70, flags)
}

/**
 * Referencias externas a un DWG/DXF: se escriben como referencias (el que abre el archivo las resuelve con su
 * ruta), sin su contenido ni sus capas y bloques dependientes (`NOMBRE|…`). Las de un `.cota` o un STEP, que otros
 * programas no leen, van como bloques comunes con su contenido.
 */
export const isLinkedXref = (b: BlockDef): boolean => !!b.xref && /\.(dwg|dxf)$/i.test(b.xref.path || b.xref.file || '')

/** Qué se omite al escribir las referencias externas: sus bloques dependientes y las capas dependientes sin uso. */
function xrefOmissions(entities: Entity[], layers: Layer[], lt: DxfLinetypeOptions): { linked: Set<string>; dependent: (name: string) => boolean; skipLayers: Set<string> } {
  const linked = new Set((lt.blocks ?? []).filter(isLinkedXref).map((b) => b.name))
  const prefixes = [...linked].map((n) => `${n}|`.toLowerCase())
  const dependent = (name: string) => prefixes.some((x) => name.toLowerCase().startsWith(x))
  const skipLayers = new Set<string>()
  if (!linked.size) return { linked, dependent, skipLayers }
  // Capas que usa lo que sí se escribe (también lo de un bloque dependiente insertado afuera, que sale desarmado).
  const used = new Set<string>()
  const byName = new Map((lt.blocks ?? []).map((b) => [b.name, b]))
  const seen = new Set<string>()
  const walk = (list: Entity[]) => {
    for (const e of list) {
      used.add(e.layer)
      if (e.type !== 'INSERT' || !dependent(e.props.name) || seen.has(e.props.name)) continue
      seen.add(e.props.name)
      walk(byName.get(e.props.name)?.entities ?? [])
    }
  }
  walk(entities)
  for (const l of lt.layouts ?? []) walk(l.entities)
  for (const b of lt.blocks ?? []) if (!linked.has(b.name) && !dependent(b.name)) walk(b.entities)
  for (const l of layers) if (prefixes.some((x) => l.name.toLowerCase().startsWith(x)) && !used.has(l.id)) skipLayers.add(l.id)
  return { linked, dependent, skipLayers }
}

/** Programa que escribió el archivo (`$LASTSAVEDBY`): al reabrir uno de Cota, su vista y su estilo de texto de relleno no cuentan. */
const WRITER = 'COTA'
const INSUNITS: Record<string, number> = { in: 1, ft: 2, mm: 4, cm: 5, m: 6 }
/** Lo que no entra en ASCII va con su código (`\\U+00ED`): un DXF anterior a 2007 no es UTF-8 y los acentos salían rotos. */
// eslint-disable-next-line no-control-regex
const toAscii = (s: string): string => s.replace(/[^\x00-\x7f]/g, (c) => `\\U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`)

/** Nombres válidos en un DXF y sin repetir (sin distinguir mayúsculas): los de Cota admiten cualquier carácter. */
function dxfNames(names: string[], dependent: (name: string) => boolean = () => false): Map<string, string> {
  const out = new Map<string, string>()
  const used = new Set<string>()
  // Primero los que ya son válidos: conservan su nombre.
  // `ref|nombre` sólo existe si `ref` es una referencia externa del archivo; si su contenido viaja, como al enlazarla.
  const clean = (n: string) => dxfName(dependent(n) ? n : n.replace(/\|/g, '$0$'))
  for (const n of [...names].sort((a, b) => Number(clean(a) !== a) - Number(clean(b) !== b))) {
    if (out.has(n)) continue
    let x = clean(n)
    for (let i = 1; used.has(x.toUpperCase()); i++) x = `${clean(n)}_${i}`
    used.add(x.toUpperCase())
    out.set(n, x)
  }
  return out
}

export function exportDxf(entities: Entity[], allLayers: Layer[], currentLayer?: string, dimStyles?: DimStyleDef[], lt: DxfLinetypeOptions = {}): string {
  const strict = !lt.forDwg
  const hs = new Handles()
  const xr = xrefOmissions(entities, allLayers, lt)
  const layers = xr.skipLayers.size ? allLayers.filter((l) => !xr.skipLayers.has(l.id)) : [...allLayers]
  // La capa 0 y los tipos de línea que se nombran tienen que existir.
  if (strict && !layers.some((l) => l.name === '0')) layers.unshift({ id: '', name: '0', color: '#ffffff', lineWeight: 0.25, lineType: CONTINUOUS, visible: true, locked: false, printable: true })
  const layerNames = dxfNames(['0', ...allLayers.map((l) => l.name)], (x) => lt.forDwg || xr.dependent(x))
  const nameById = new Map(allLayers.map((l) => [l.id, layerNames.get(l.name)!]))
  const blockNames = dxfNames((lt.blocks ?? []).map((b) => b.name), (x) => lt.forDwg || xr.dependent(x))
  const clayer = currentLayer ? nameById.get(currentLayer) : undefined
  const v = lt.vars ?? {}
  let hv = strict ? p(9, '$ACADVER') + p(1, 'AC1018') + p(9, '$DWGCODEPAGE') + p(3, 'ANSI_1252') + p(9, '$LASTSAVEDBY') + p(1, WRITER) : ''
  if (strict) hv += p(9, '$INSUNITS') + p(70, INSUNITS[lt.units ?? 'mm'] ?? 0) + p(9, '$MEASUREMENT') + p(70, lt.units === 'in' || lt.units === 'ft' ? 0 : 1)
  if (clayer) hv += p(9, '$CLAYER') + p(8, clayer)
  if (v.LTSCALE !== undefined) hv += p(9, '$LTSCALE') + p(40, v.LTSCALE)
  if (v.CELTYPE !== undefined) hv += p(9, '$CELTYPE') + p(6, linetypeLabel(v.CELTYPE))
  if (v.CELTSCALE !== undefined) hv += p(9, '$CELTSCALE') + p(40, v.CELTSCALE)
  if (v.PSLTSCALE !== undefined) hv += p(9, '$PSLTSCALE') + p(70, v.PSLTSCALE)
  if (v.LWDISPLAY !== undefined) hv += p(9, '$LWDISPLAY') + p(290, v.LWDISPLAY)

  // Tabla LTYPE: ByBlock, ByLayer, Continuous y los cargados, con su patrón.
  const loaded = (lt.linetypes ?? []).filter((d) => d.name !== CONTINUOUS)
  if (strict) {
    const have = new Set([...loaded.map((d) => d.name.toUpperCase()), CONTINUOUS, BYLAYER, BYBLOCK])
    const used = [...layers.map((l) => l.lineType), v.CELTYPE, ...[entities, ...(lt.blocks ?? []).map((b) => b.entities), ...(lt.layouts ?? []).map((l) => l.entities)].flatMap((list) => list.map((e) => e.lineType))]
    for (const name of used) {
      const up = name?.toUpperCase()
      if (!up || have.has(up) || up.startsWith(BYLAYER + ':')) continue
      have.add(up)
      loaded.push(libraryLinetype(up, lt.units) ?? { name: up, description: '', pattern: [] })
    }
  }
  const ltypeTable = hs.take()
  const ltype = (name: string, desc: string, pattern: number[]): string => {
    let s = recordHead('LTYPE', hs.take(), ltypeTable) + p(2, name) + p(70, 0) + p(3, desc) + p(72, 65) + p(73, pattern.length) + p(40, patternLength(pattern))
    for (const x of pattern) s += p(49, x) + p(74, 0)
    return s
  }
  let tables = p(0, 'SECTION') + p(2, 'TABLES')
  if (strict) {
    const t = hs.take()
    tables += symbolTable('VPORT', t, [activeViewport(hs.take(), t, modelBox(entities, lt.blocks))])
  }
  tables += symbolTable('LTYPE', ltypeTable, [ltype('ByBlock', '', []), ltype('ByLayer', '', []), ltype('Continuous', 'Solid line', []), ...loaded.map((d) => ltype(d.name, d.description, d.pattern))])
  // Capas con handle: los viewports nombran por handle las capas congeladas en ellos (331).
  const layerTable = hs.take()
  const layerHandle = new Map(layers.map((l) => [l.id, hs.take()]))
  const plotStyle = strict ? hs.take() : ''
  const layerRecords = layers.map(
    (l) =>
      recordHead('LAYER', layerHandle.get(l.id)!, layerTable) +
      p(2, layerNames.get(l.name)!) +
      p(70, (l.locked ? 4 : 0) | (l.frozen ? 1 : 0)) +
      p(62, l.visible ? hexToAci(l.color) : -hexToAci(l.color)) +
      p(420, hexToTruecolor(l.color)) +
      p(6, l.lineType.toUpperCase() === CONTINUOUS ? 'Continuous' : l.lineType) +
      p(290, l.printable ? 1 : 0) + // plot flag: capa no imprimible
      p(370, dxfWeight(l.lineWeight)) +
      (strict ? p(390, plotStyle) : ''),
  )
  tables += symbolTable('LAYER', layerTable, layerRecords)
  if (strict) {
    const [style, view, ucs] = [hs.take(), hs.take(), hs.take()]
    tables += symbolTable('STYLE', style, [recordHead('STYLE', hs.take(), style) + p(2, 'Standard') + p(70, 0) + p(40, 0) + p(41, 1) + p(50, 0) + p(71, 0) + p(42, 2.5) + p(3, 'arial.ttf') + p(4, '')])
    tables += symbolTable('VIEW', view, []) + symbolTable('UCS', ucs, [])
  }

  // Cotas nativas: DIMENSION + bloque *Dn + tabla DIMSTYLE.
  const dims = new DxfDimWriter(dimStyles, strict)
  // Imágenes: la entidad apunta (340) a su definición (IMAGEDEF, en OBJECTS) con el archivo; los píxeles no viajan.
  const imageDefs = new Map<string, { handle: string; p: ImageProps; reactors: string[] }>()
  const images = new Map<string, string>()
  // Bloques nativos: con las definiciones, cada inserción es un INSERT con sus ATTRIB.
  const defs = new Map((lt.blocks ?? []).map((b) => [b.name, b]))
  const insertDxf = (e: Extract<Entity, { type: 'INSERT' }>, layerName: string): string => {
    const def = defs.get(e.props.name)
    if (!def) return '' // sin definición no se dibuja nada (como al desarmarla)
    if (xr.dependent(e.props.name)) return body(expandEntities([e], lt.blocks)) // un bloque de una referencia, afuera: desarmado
    const { name, position, scale, rotation, normal } = e.props
    const n: Vec3 = normal ?? [0, 0, 1]
    const plan = isWorldExtrusion(n)
    const q = plan ? position : toOcs(position, n)
    const deg = ((((plan ? rotation : angleToOcs(rotation, n)) * 180) / Math.PI) % 360 + 360) % 360
    let attribs = ''
    for (const a of def.entities) {
      if (a.type !== 'ATTDEF' || a.props.constant) continue
      const value = e.props.attributes?.find((x) => x.tag === a.props.tag)?.value
      if (value === undefined) continue
      const t = transformInsertEntity({ id: a.id, type: 'TEXT', layer: a.layer, props: attributeTextProps(a.props, value) } as Entity, e.props)
      attribs += attributeDxf('ATTRIB', t, a, nameById.get(a.layer) ?? '0')
    }
    let s = p(0, 'INSERT') + p(8, layerName) + commonCodes(e) + (attribs ? p(66, 1) : '') + p(2, blockNames.get(name)!)
    s += p(10, q[0]) + p(20, q[1]) + p(30, q[2]) + p(41, scale[0]) + p(42, scale[1]) + p(43, scale[2]) + p(50, deg) + extrusion(n)
    return attribs ? s + attribs + p(0, 'SEQEND') + p(8, layerName) : s
  }
  /** Una cota: TOLERANCE nativa, símbolo de fabricación en bloque o DIMENSION nativa; null = explotada. */
  const dimDxf = (e: Extract<Entity, { type: 'DIMENSION' }>, layerName: string): string | null =>
    dims.gdt(e, layerName, commonCodes(e)) ?? symbolDxf(dims, e, layerName, commonCodes(e)) ?? dims.dimension(e, layerName, commonCodes(e))
  const body = (list: Entity[]): string => {
    let out = ''
    for (const e of list) {
      const layerName = nameById.get(e.layer) ?? '0'
      if (e.type === 'IMAGE') {
        const key = `${e.props.file}|${e.props.size.join('x')}`
        const def = imageDefs.get(key) ?? { handle: hs.take(), p: e.props, reactors: [] }
        imageDefs.set(key, def)
        const reactor = strict ? hs.take() : ''
        if (reactor) def.reactors.push(reactor)
        out += imageDxf(e.props, p(8, layerName) + commonCodes(e), def.handle, reactor)
        continue
      }
      if (lt.blocks && e.type === 'INSERT') {
        out += insertDxf(e, layerName)
        continue
      }
      if (lt.blocks && e.type === 'ATTDEF') {
        out += attributeDxf('ATTDEF', { id: e.id, type: 'TEXT', layer: e.layer, props: attributeTextProps(e.props, e.props.value) } as Entity, e, layerName)
        continue
      }
      const solid = lt.acis?.get(e)
      if (solid) {
        out += acisDxf(e, layerName, solid)
        continue
      }
      const dxf = (e.type === 'DIMENSION' ? dimDxf(e, layerName) : null) ?? entityDxf(e, layerName)
      if (dxf) out += dxf
    }
    return out
  }

  /**
   * Contenido de una hoja: el papel de Cota va en mm desde la esquina de la hoja y el del DXF desde la esquina del área
   * imprimible (la convención del importador). Primero el VIEWPORT de la propia hoja (id 1), después todo en su orden.
   */
  const mmPerUnit = unitToMm(lt.units ?? 'mm')
  const paperBody = (list: Entity[], l: DxfLayoutOut): string => {
    const [left, bottom] = [l.margins[3], l.margins[2]]
    const shift: InsertProps = { name: '', position: [-left, -bottom, 0], scale: [1, 1, 1], rotation: 0 }
    const sheetCenter: Vec3 = [l.width / 2 - left, l.height / 2 - bottom, 0]
    let out = viewportDxf('0', 1, sheetCenter, l.width, l.height, { target: [l.width / 2, l.height / 2, 0], az: -Math.PI / 2, el: Math.PI / 2, viewHeight: l.height, locked: false, on: true, frozen: [] })
    let id = 2
    for (const e of list) {
      if (e.type !== 'VIEWPORT') {
        out += body([transformInsertEntity(e, shift)])
        continue
      }
      const v = e.props
      const frozen = v.frozenLayers.flatMap((x) => layerHandle.get(x) ?? [])
      const viewHeight = v.height / ((v.scale || 1) * mmPerUnit)
      out += viewportDxf(nameById.get(e.layer) ?? '0', id++, [v.center[0] - left, v.center[1] - bottom, 0], v.width, v.height, { target: v.target, az: v.az, el: v.el, viewHeight, locked: v.locked, on: v.on, frozen })
    }
    return out
  }

  const modelBody = body(entities)
  const own: DxfBlockOut[] = (lt.blocks ?? [])
    .filter((b) => !xr.dependent(b.name))
    .map((b) =>
      xr.linked.has(b.name)
        ? { name: blockNames.get(b.name)!, flags: 4 | (b.xref!.overlay ? 8 : 0), body: '', xrefPath: b.xref!.path }
        : { name: blockNames.get(b.name)!, flags: b.entities.some((x) => x.type === 'ATTDEF' && !x.props.constant) ? 2 : 0, body: body(b.entities) },
    )
  // Los espacios con su LAYOUT: el modelo y cada hoja (la primera es `*Paper_Space`, en ENTITIES; las demás,
  // `*Paper_Space0…` en BLOCKS). Sin hojas, el papel lleva una vacía, como cualquier DWG.
  const layouts: DxfLayoutOut[] = [{ name: 'Model', handle: hs.take(), block: '*Model_Space', width: 420, height: 297, margins: [0, 0, 0, 0], order: 0, plotFlags: 1024 + 688, styleSheet: '' }]
  const spaces: DxfBlockOut[] = [{ name: '*Model_Space', flags: 0, body: '', layout: layouts[0].handle }]
  let activePaper = ''
  const sheets = lt.layouts?.length ? lt.layouts : [null]
  sheets.forEach((sheet, i) => {
    const block = i === 0 ? '*Paper_Space' : `*Paper_Space${i - 1}`
    const ps = sheet?.pageSetup
    const { width, height } = ps ? paperSizeMm(ps) : { width: 420, height: 297 }
    const margins: [number, number, number, number] = ps ? [...ps.marginsMm] : [0, 0, 0, 0]
    const plotFlags = 16 | 32 | (ps?.plotLineweights !== false ? 128 : 0) | (ps?.paperspaceLast ? 512 : 0) | (ps?.hidePaperspaceObjects ? 8 : 0)
    const styleSheet = ps?.plotStyle === 'monochrome' ? 'monochrome.ctb' : ps?.plotStyle === 'grayscale' ? 'grayscale.ctb' : ''
    const l: DxfLayoutOut = { name: sheet?.name ?? 'Layout1', handle: hs.take(), block, width, height, margins, order: i + 1, plotFlags, styleSheet }
    layouts.push(l)
    const text = sheet ? paperBody(sheet.entities, l) : ''
    if (i === 0) activePaper = text
    spaces.push({ name: block, flags: 0, body: i === 0 ? '' : text, paper: true, layout: l.handle })
  })
  const have = new Set(own.map((b) => b.name.toUpperCase()))
  const blocks: DxfBlockOut[] = [...spaces, ...own, ...dims.blocks, ...(strict ? dims.arrowBlocks().filter((b) => !have.has(b.name)) : [])]
  const records = blockRecordHandles(blocks, hs)
  const recordOf = new Map([...records].map(([n, h]) => [n.toUpperCase(), h]))
  tables += dims.appidTable(() => hs.take(), strict) + (strict ? dims.strictTable(() => hs.take(), recordOf) : dims.table()) + blockRecordTable(blocks, records, hs) + p(0, 'ENDSEC')
  const opts = { subclasses: strict, images }
  const blocksText = blocksSection(blocks, records, hs, opts)
  const ents = p(0, 'SECTION') + p(2, 'ENTITIES') + ownedRecords(modelBody, records.get('*Model_Space')!, hs, opts) + ownedRecords(activePaper, records.get('*Paper_Space')!, hs, { ...opts, paper: true }) + p(0, 'ENDSEC')
  let imageText = ''
  const imageDict = strict ? hs.take() : ''
  for (const { handle, p: ip, reactors } of imageDefs.values()) {
    const owner = strict ? p(102, '{ACAD_REACTORS') + p(330, imageDict) + reactors.map((r) => p(330, r)).join('') + p(102, '}') + p(330, imageDict) : ''
    imageText += p(0, 'IMAGEDEF') + p(5, handle) + owner + p(100, 'AcDbRasterImageDef') + p(90, 0) + p(1, ip.file) + p(10, ip.size[0]) + p(20, ip.size[1])
    imageText += p(11, Math.hypot(...ip.u)) + p(21, Math.hypot(...ip.v)) + p(280, 1) + p(281, 0)
    for (const r of reactors) imageText += p(0, 'IMAGEDEF_REACTOR') + p(5, r) + p(330, images.get(r) ?? 0) + p(100, 'AcDbRasterImageDefReactor') + p(90, 2) + p(330, images.get(r) ?? 0)
  }
  const files = dxfNames([...imageDefs.keys()])
  const objects = objectsSection(layouts, records, hs, imageText, strict ? { plotStyle, imageDict, images: [...imageDefs].map(([k, d]) => ({ name: files.get(k)!, handle: d.handle })) } : undefined)
  const header = p(0, 'SECTION') + p(2, 'HEADER') + hv + p(9, '$HANDSEED') + p(5, hs.seed) + p(0, 'ENDSEC')
  const rest = tables + blocksText + ents + objects + p(0, 'EOF')
  return strict ? toAscii(header + classesSection(rest) + rest) : header + rest
}

/** Caja del modelo en planta, para que otro programa abra el archivo mostrando el dibujo. */
function modelBox(entities: Entity[], blocks?: BlockDef[]): { min: number[]; max: number[] } | null {
  const min = [Infinity, Infinity]
  const max = [-Infinity, -Infinity]
  for (const e of expandEntities(entities, blocks ?? [])) {
    if (e.type === 'SOLID3D') continue // evaluarlo cuesta (y puede fallar) sólo para encuadrar
    for (const line of entityOutline(e))
      for (const q of line) {
        if (!isFinite(q.x) || !isFinite(q.y)) continue
        ;[min[0], min[1]] = [Math.min(min[0], q.x), Math.min(min[1], q.y)]
        ;[max[0], max[1]] = [Math.max(max[0], q.x), Math.max(max[1], q.y)]
      }
  }
  return isFinite(min[0]) ? { min, max } : null
}

/** Grosores que admite el formato (370, en centésimas de mm): cualquier otro invalida el archivo; va el más cercano. */
const WEIGHTS = [0, 5, 9, 13, 15, 18, 20, 25, 30, 35, 40, 50, 53, 60, 70, 80, 90, 100, 106, 120, 140, 158, 200, 211]
function dxfWeight(mm: number): number {
  const w = Math.round(mm * 100)
  return WEIGHTS.reduce((a, b) => (Math.abs(b - w) < Math.abs(a - w) ? b : a))
}

/** Máscara: WIPEOUT con su contorno como recorte de una "imagen" de 1 × 1 que cubre su caja. */
function wipeoutDxf(ring: Vec3[], head: string): string | null {
  if (ring.length < 3) return null
  const xs = ring.map((q) => q[0])
  const ys = ring.map((q) => q[1])
  const [x0, y0] = [Math.min(...xs), Math.min(...ys)]
  const [w, hh] = [Math.max(...xs) - x0 || 1, Math.max(...ys) - y0 || 1]
  const z = ring[0][2]
  let s = p(0, 'WIPEOUT') + head + p(100, 'AcDbWipeout') + p(90, 0) + p(10, x0) + p(20, y0) + p(30, z) + p(11, w) + p(21, 0) + p(31, 0) + p(12, 0) + p(22, hh) + p(32, 0)
  s += p(13, 1) + p(23, 1) + p(340, 0) + p(70, 7) + p(280, 1) + p(281, 50) + p(282, 50) + p(283, 0) + p(71, 2) + p(91, ring.length + 1)
  for (const q of [...ring, ring[0]]) s += p(14, (q[0] - x0) / w - 0.5) + p(24, 0.5 - (q[1] - y0) / hh)
  return s
}

function imageDxf(ip: ImageProps, head: string, def: string, reactor = ''): string {
  const v3 = (c: number, v: Vec3) => p(c, v[0]) + p(c + 10, v[1]) + p(c + 20, v[2])
  let s = p(0, 'IMAGE') + head + p(100, 'AcDbRasterImage') + p(90, 0) + v3(10, ip.origin) + v3(11, ip.u) + v3(12, ip.v) + p(13, ip.size[0]) + p(23, ip.size[1]) + p(340, def)
  s += p(70, ip.clip ? 7 : 3) + p(280, ip.clip ? 1 : 0) + p(281, 50) + p(282, 50) + p(283, ip.fade ?? 0) + (reactor ? p(360, reactor) : '')
  if (ip.clip) {
    s += p(71, ip.clip.length === 2 ? 1 : 2) + p(91, ip.clip.length)
    for (const [x, y] of ip.clip) s += p(14, x) + p(24, y)
  } else if (reactor) s += p(71, 1) + p(91, 2) + p(14, -0.5) + p(24, -0.5) + p(14, ip.size[0] - 0.5) + p(24, ip.size[1] - 0.5) // la imagen entera
  return s
}

// --- Import ---

export interface DxfLayerSpec {
  name: string
  color: string
  lineWeight: number
  lineType: LineType
  visible: boolean
  locked: boolean
  printable: boolean
  frozen: boolean
}

export interface DxfEntitySpec {
  type: EntityType
  layerName: string
  props: EntityProps
  /** Tipo de línea del objeto (código 6; ausente = ByLayer) y su escala (48). */
  lineType?: string
  ltScale?: number
  /** Color propio (62/420; ausente = ByLayer), grosor en mm (370; ausente = ByLayer) y transparencia (440, 0–1). */
  color?: string
  lineWeight?: number
  transparency?: number
}

export interface DxfImportResult {
  /** Capa actual del dibujo (`$CLAYER` del HEADER), si viene. */
  currentLayer?: string
  layers: DxfLayerSpec[]
  entities: DxfEntitySpec[]
  /** Estilos de cota de la tabla DIMSTYLE (las cotas importadas los referencian por nombre). */
  dimStyles: DimStyleDef[]
  /** Tipos de línea de la tabla LTYPE. */
  linetypes: LinetypeDefData[]
  /** Variables del HEADER: $LTSCALE, $CELTYPE, $CELTSCALE, $PSLTSCALE, $LWDISPLAY. */
  vars: DrawingVars
  /**
   * Vista con que se guardó el dibujo (VPORT `*Active`; con varios visores, el primero, que es el activo): dirección
   * hacia el observador, punto mirado, centro de la vista relativo a él (en el plano de la vista), alto visible y
   * proporción. El CAD clásico abre el dibujo ahí; sin ella (o girada) se encuadra todo.
   */
  view?: { center: [number, number]; height: number; aspect: number; direction: Vec3; target: Vec3 }
  /** (DWG) Sólidos, regiones y cuerpos ACIS que se trajeron como sus aristas guardadas (sin caras). */
  wireSolids?: number
  /** Sólidos, regiones y cuerpos ACIS que se trajeron con sus caras (como sólidos importados). */
  meshedSolids?: number
  /**
   * Modelos de los sólidos importados (hojas `BREP`), por `ref`: sus bytes sin comprimir, su caja y lo que se dibuja
   * mientras no los calcula el núcleo exacto. Viajan del hilo de lectura como buffers transferidos.
   */
  breps?: Record<string, ImportedBrep>
  unsupported: string[]
  /** Entidades que entraron simplificadas o sin una parte (se avisa al abrir): tipo → cantidad. */
  simplified?: Record<string, number>
  /**
   * Objetos vacíos que se omitieron: sin nada que dibujar, tampoco en el CAD clásico (un sólido sin caras ni aristas,
   * una directriz de un solo vértice). No son «no soportados»: tipo → cantidad.
   */
  empty?: Record<string, number>
  /** Espacio papel: las hojas con contenido, en mm del papel. */
  layouts?: DxfLayoutSpec[]
  /**
   * Definiciones de bloque que pasan a ser bloques de Cota (las con nombre, ni anónimas ni de referencias externas),
   * con su contenido relativo al punto base. Las inserciones del modelo que Cota dibuja igual las referencian; las
   * demás (anónimas de cotas, tablas y sombreados, bloques dinámicos, referencias externas, atributos que no caen
   * donde los pondría su definición) se desarman como antes.
   */
  blocks?: DxfBlockSpec[]
}

/** Bloque del archivo como bloque de Cota: su contenido (con sus ATTDEF y bloques anidados) relativo al punto base. */
export interface DxfBlockSpec {
  name: string
  entities: DxfEntitySpec[]
  /** Referencia externa: el contenido es el modelo de otro archivo (ruta como se guardó); llega vacía. */
  xref?: { path: string; overlay?: boolean; file?: string }
}

/** VIEWPORT de una hoja: su rectángulo en el papel (mm) y la vista del modelo que muestra. */
export interface DxfViewportSpec {
  layerName: string
  center: Vec3
  width: number
  height: number
  target: Vec3
  az: number
  el: number
  /** Milímetros de papel por unidad del modelo. */
  mmPerUnit: number
  locked: boolean
  on: boolean
  /** Capas congeladas sólo en este viewport (331), por nombre. */
  frozenLayers?: string[]
}

export interface DxfLayoutSpec {
  name: string
  /** Tamaño de la hoja tal como se ve, en mm. */
  width: number
  height: number
  /** Márgenes no imprimibles en mm: arriba, derecha, abajo, izquierda. */
  margins: [number, number, number, number]
  entities: DxfEntitySpec[]
  viewports: DxfViewportSpec[]
}

/** Contenido de un bloque o de un espacio papel. */
interface BlockItem {
  spec?: DxfEntitySpec
  insert?: Rec
  viewport?: Rec
  /** ATTDEF de la definición: el bloque de Cota lo trae como atributo; al desarmar sólo se dibuja si es constante. */
  attdef?: Rec
  /** Handle del objeto (orden de dibujo). */
  h?: string
}

/** Definición de la sección BLOCKS: punto base, contenido, nombre como viene y banderas (70: anónimo, xref…). */
interface BlockDefRec {
  base: Vec3
  items: BlockItem[]
  name: string
  flags: number
  /** Referencia externa (70 & 4): ruta del archivo como se guardó (código 1). */
  xrefPath?: string
}

/** Color, grosor y tipo de línea propios de una inserción para lo ByBlock de su bloque (ausente = ByLayer). */
interface ByBlockOwn {
  color?: string
  lineWeight?: number
  lineType?: string
}

/** ATTRIB/ATTDEF como TEXT: su justificación vertical va en el 74 (el 73 es el largo del campo). */
const attribAsText = (c: Rec['codes']): Rec => ({ type: 'TEXT', codes: c.filter(([k]) => k !== 73).map(([k, v]): [number, string] => (k === 74 ? [73, v] : [k, v])) })

/**
 * ¿Dos textos se ven igual? Para decidir si Cota dibuja el atributo de una inserción (el ATTDEF ubicado por la
 * inserción) donde el archivo tiene su ATTRIB. Tolerancia: una milésima del alto.
 */
function sameText(a: TextProps, b: TextProps): boolean {
  const h = Math.max(Math.abs(a.height), Math.abs(b.height))
  const tol = Math.max(1e-9, 1e-3 * h) + 1e-12 * Math.max(...a.position.map(Math.abs))
  const d = Math.hypot(a.position[0] - b.position[0], a.position[1] - b.position[1], a.position[2] - b.position[2])
  const turn = Math.abs(normAngle(a.rotation - b.rotation + Math.PI) - Math.PI)
  // Sin normalizar: la de un texto de una inserción escalada viene escalada.
  const n = (a.normal[0] * b.normal[0] + a.normal[1] * b.normal[1] + a.normal[2] * b.normal[2]) / (Math.hypot(...a.normal) * Math.hypot(...b.normal) || 1)
  return (
    d <= tol &&
    Math.abs(a.height - b.height) <= 1e-4 * h &&
    turn <= 1e-4 &&
    a.justify === b.justify &&
    n >= 1 - 1e-9 &&
    Math.abs((a.widthFactor ?? 1) - (b.widthFactor ?? 1)) <= 1e-4 &&
    (a.font ?? '') === (b.font ?? '') &&
    !!a.bold === !!b.bold &&
    !!a.italic === !!b.italic &&
    !!a.stroke === !!b.stroke
  )
}

/** Dueño de un objeto (código 330 fuera de los grupos 102, p. ej. el bloque de un espacio). */
function ownerOf(rec: Rec): string | undefined {
  let inGroup = false
  for (const [k, v] of rec.codes) {
    if (k === 102) inGroup = v.trim().startsWith('{')
    else if (k === 330 && !inGroup) return v.trim().toUpperCase()
  }
  return undefined
}

/**
 * Orden de dibujo del CAD clásico: los objetos de un espacio o bloque se dibujan en el orden del archivo, salvo que su
 * SORTENTSTABLE les dé otro handle de orden; entonces van por handle de orden (el suyo propio si no está en la tabla).
 */
function byDrawOrder<T>(list: T[], table: Map<string, string> | undefined, handleOf: (x: T) => string | undefined): T[] {
  if (!table?.size) return list
  let last = 0n
  const keyed = list.map((x, i) => {
    const h = handleOf(x)
    const s = h ? (table.get(h) ?? h) : undefined
    if (s && /^[0-9A-F]+$/.test(s)) last = BigInt('0x' + s)
    return { x, i, k: last }
  })
  return keyed.sort((a, b) => (a.k < b.k ? -1 : a.k > b.k ? 1 : a.i - b.i)).map((q) => q.x)
}

interface Rec {
  type: string
  codes: Array<[number, string]>
  /** POLYLINE "pesada": sus VERTEX (hasta el SEQEND). */
  children?: Rec[]
}

/**
 * Texto plano de un MTEXT: sin los códigos de formato (fuente, alto, color, ancho, apilado…), con sus saltos de
 * renglón y los caracteres escapados o Unicode (`\U+2205`).
 */
export function plainMtext(raw: string): string {
  return raw
    .replace(/\\U\+([0-9a-f]{4})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
    // \p…; son las propiedades del párrafo (sangrías, tabulaciones); sólo \P (mayúscula) es un salto de renglón.
    .replace(/\\p[^;]*;/g, '')
    .replace(/\\P/g, '\n')
    .replace(/\\S([^;]*);/g, (_, s: string) => s.replace(/[#^]/, '/'))
    .replace(/\\[ACcFfHhQTW][^;]*;/g, '')
    .replace(/\\[LlOoKkNX]/g, '')
    .replace(/\\~/g, ' ')
    .replace(/\\([\\{}])|[{}]/g, (_, e?: string) => e ?? '')
    // Caracteres de control escritos con circunflejo: ^J salto de renglón, ^I tabulación, ^M retorno; "^ " es un ^.
    .replace(/\^([IJM ])/g, (_, k: string) => (k === 'J' ? '\n' : k === 'I' ? '    ' : k === ' ' ? '^' : ''))
}

/** Sangría al comienzo de un MTEXT (`\pxi1.5,l2;`): la del primer renglón (`i`) y la izquierda (`l`), en altos de texto. */
export function mtextIndent(raw: string): { first: number; left: number } {
  const m = /^\{?\\p([^;]*);/.exec(raw)
  const out = { first: 0, left: 0 }
  if (!m) return out
  for (const t of m[1].replace(/^x/, '').split(',')) {
    const v = Number(t.slice(1))
    if (!Number.isFinite(v)) continue
    if (t[0] === 'i') out.first = v
    else if (t[0] === 'l') out.left = v
  }
  return out
}

/**
 * Tramos con formato de un MTEXT, si su formato cambia dentro del texto (si no, alcanza con el del texto entero). `base`
 * es el alto del código 40 y `height` el del texto ya con el formato del comienzo; los tramos guardan su alto relativo.
 */
function textRuns(raw: string, base: number, height: number, text: string): TextRun[] | undefined {
  const runs = mtextRuns(raw, base).map((r): TextRun => {
    const h = Math.round((r.height / height) * 1000) / 1000
    const c = typeof r.color === 'number' ? (r.color === 7 ? undefined : aciToHex(r.color)) : r.color
    const f = r.font ? fontLook(r.font).font : undefined
    return { s: decodeTextCodes(r.s), ...(r.bold ? { b: true } : {}), ...(r.italic ? { i: true } : {}), ...(r.underline ? { u: true } : {}), ...(f ? { f } : {}), ...(h !== 1 ? { h } : {}), ...(c ? { c } : {}) }
  })
  if (runs.map((r) => r.s).join('') !== text) return undefined
  const key = (r: TextRun) => JSON.stringify({ ...r, s: undefined })
  const styled = new Set(runs.filter((r) => r.s.trim()).map(key))
  return styled.size > 1 ? runs.filter((r) => r.s) : undefined
}

/** Decimales con que un texto muestra una medida (`32.90` → 2), o null si el texto no es esa medida. */
export function shownDecimals(shown: string, measured: number): number | null {
  const m = /(\d+)(?:[.,](\d+))?/.exec(shown)
  if (!m || !isFinite(measured)) return null
  const n = m[2]?.length ?? 0
  const v = Number(`${m[1]}.${m[2] ?? '0'}`)
  return Math.abs(v - Number(measured.toFixed(n))) < 1e-9 ? n : null
}

/**
 * Estilos de texto del archivo que se está leyendo (tabla STYLE, por nombre en mayúsculas): fuente, ancho y altura fija
 * (0 = sin altura fija; la usan las cotas).
 */
let textStyles = new Map<string, { look: FontLook; widthFactor: number; height?: number }>()
/** Handle → nombre de cada estilo de texto (las cotas lo nombran por handle: DIMTXSTY). */
let styleHandles = new Map<string, string>()

function styleOf(c: Array<[number, string]>): { look: FontLook; widthFactor: number } {
  return textStyles.get((str(c, 7) ?? 'STANDARD').toUpperCase()) ?? { look: { narrow: 1 }, widthFactor: 1 }
}

/** Fuente y ancho de un texto, sólo los que difieren de los de Cota (para no escribir lo que no hace falta). */
function lookProps(look: FontLook, widthFactor: number): Pick<TextProps, 'font' | 'bold' | 'italic' | 'widthFactor' | 'stroke'> {
  const w = widthFactor * look.narrow
  return {
    ...(look.shx ? { stroke: true } : {}),
    ...(look.font ? { font: look.font } : {}),
    ...(look.bold ? { bold: true } : {}),
    ...(look.italic ? { italic: true } : {}),
    ...(w > 0 && isFinite(w) && Math.abs(w - 1) > 1e-6 ? { widthFactor: Math.round(w * 1e4) / 1e4 } : {}),
  }
}

function num(codes: Array<[number, string]>, code: number, def = 0): number {
  const f = codes.find((c) => c[0] === code)
  return f ? Number(f[1]) : def
}
function str(codes: Array<[number, string]>, code: number): string | undefined {
  const f = codes.find((c) => c[0] === code)
  return f ? f[1].trim() : undefined
}

/**
 * Records del DXF por cada par (0, TYPE), de a uno: se recorre el texto de a dos líneas (código, valor) sin partirlo
 * entero, y quien los lee guarda sólo los que necesita después (bloques, inserciones). Juntarlos todos antes de
 * interpretarlos costaba más de 150 MB con el DXF de un ensamble 3D grande (en un teléfono, más de lo que hay). Una
 * POLYLINE sale completa, con sus VERTEX como hijos, al empezar el record siguiente a su SEQEND.
 */
function* dxfRecords(text: string): Generator<Rec> {
  let pos = 0
  const line = (): string | null => {
    if (pos >= text.length) return null
    let end = text.indexOf('\n', pos)
    if (end < 0) end = text.length
    const v = text.slice(pos, end > pos && text.charCodeAt(end - 1) === 13 ? end - 1 : end)
    pos = end + 1
    return v
  }
  let cur: Rec | null = null
  // POLYLINE abierta: los VERTEX que siguen son suyos hasta el SEQEND.
  let poly: Rec | null = null
  /** El último record de primer nivel: está completo cuando empieza el siguiente. */
  let ready: Rec | null = null
  for (;;) {
    const c = line()
    const val = line()
    if (c === null || val === null) break
    const code = parseInt(c.trim(), 10)
    if (Number.isNaN(code)) continue
    if (code === 0) {
      const type = val.trim()
      cur = { type, codes: [] }
      if (poly && type === 'VERTEX') poly.children!.push(cur)
      else if (poly && type === 'SEQEND') poly = null
      else {
        if (ready) yield ready
        poly = type === 'POLYLINE' ? Object.assign(cur, { children: [] }) : null
        ready = cur
      }
    } else if (cur) {
      // Los caracteres fuera de ASCII pueden venir con su código en cualquier texto (también el nombre de una capa).
      cur.codes.push([code, val.includes('\\U+') ? val.replace(/\\U\+([0-9a-f]{4})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16))) : val])
    }
  }
  if (ready) yield ready
}

/** Parsea DXF ASCII a specs de layers/entidades. Robusto ante DXF malformado. */
export function importDxf(text: string, opts: { light?: boolean; solids?: ImportedSolids; proxyShapes?: Map<string, Array<{ pts: Vec3[] } | { vertices: Vec3[]; faces: number[][] }>> } = {}): DxfImportResult {
  // Los records se leen y se procesan de a uno (ver `dxfRecords`). Los de OBJECTS que hacen falta antes (los modelos
  // ACIS binarios y los archivos de imágenes), en una pasada previa sólo si el texto los tiene.
  textStyles = new Map()
  styleHandles = new Map()
  const layers: DxfLayerSpec[] = []
  const entities: DxfEntitySpec[] = []
  const unsupported = new Set<string>()

  let section = ''
  let table = ''
  let currentLayer: string | undefined
  /** Lo escribió Cota. */
  let own = false
  let view: DxfImportResult['view']
  const dimStyles: DimStyleDef[] = []
  const linetypes: LinetypeDefData[] = []
  const vars: DrawingVars = {}
  const dimStyleRecs: Rec[] = []
  /** Handle → nombre de BLOCK_RECORD (flechas de DIMSTYLE en R2000+). */
  const blockNames = new Map<string, string>()
  /** Handle → nombre de capa (los VIEWPORT nombran por handle las capas congeladas en ellos, 331). */
  const layerNames = new Map<string, string>()
  /** Definiciones de la sección BLOCKS (punto base + contenido) e inserciones a expandir. */
  const blocks = new Map<string, BlockDefRec>()
  let block: BlockDefRec | null = null
  /** Los ATTRIB de cada inserción (vienen después de ella, hasta el SEQEND), del modelo o de un bloque. */
  const attribsOf = new Map<Rec, Rec[]>()
  let lastInsert: Rec | null = null
  /** Lo que mostraba una cota según su bloque (el texto, ya armado) y su medida real (42): ver `styled`. */
  const dimShown = (rec: Rec): { shownText?: string; measured?: number } => {
    const b = blocks.get((str(rec.codes, 2) ?? '').toUpperCase())
    const t = b?.items.find((it) => it.spec?.type === 'TEXT')?.spec?.props as TextProps | undefined
    const m = rec.codes.find((x) => x[0] === 42)
    // Estilo de texto propio de la cota (DSTYLE: 340 → handle 1005).
    const i = rec.codes.findIndex(([k, v], j) => k === 1070 && v.trim() === '340' && rec.codes[j + 1]?.[0] === 1005)
    const textStyle = i >= 0 ? rec.codes[i + 1][1].trim().toUpperCase() : undefined
    return { ...(t && m ? { shownText: t.text, measured: Number(m[1]) } : {}), ...(textStyle ? { textStyle } : {}) }
  }
  /** Contenido de cada espacio papel, por el nombre de su bloque (`*Paper_Space…`). */
  const paper = new Map<string, BlockItem[]>()
  const paperItems = (name: string): BlockItem[] => {
    const k = name.toUpperCase()
    let list = paper.get(k)
    if (!list) paper.set(k, (list = []))
    return list
  }
  const layoutRecs: Rec[] = []
  const inserts: Rec[] = []
  // Orden de dibujo: el dueño de cada lista (bloque o espacio) y sus tablas SORTENTSTABLE (handle → handle de orden).
  const sortTables = new Map<string, Map<string, string>>()
  const listOwner = new Map<BlockItem[], string>()
  let modelOwner: string | undefined
  /** Del modelo: posición en el archivo y handle de cada objeto (lo expandido de un INSERT toma los del INSERT). */
  const drawTag = new Map<object, { fi: number; h?: string }>()
  let fileIndex = 0
  let lastInsertTag: { fi: number; h?: string } | undefined
  const simplified: Record<string, number> = {}
  let wireSolids = 0
  /** Modelos ACIS binarios de un DXF 2013+: por el handle de su entidad. */
  const asmData = new Map<string, string[]>()
  /** Archivos de las imágenes y referencias externas (sección OBJECTS, que viene después): por el handle de su definición. */
  const externalFiles = new Map<string, string>()
  const hasAsm = text.includes('ACDSRECORD')
  const hasFiles = /\n(IMAGEDEF|PDFDEFINITION|DWFDEFINITION|DGNDEFINITION)\r?\n/.test(text)
  if (hasAsm || hasFiles)
    for (const r of dxfRecords(text)) {
      if (r.type === 'ACDSRECORD') {
        const id = r.codes.find(([k]) => k === 320)?.[1].trim().toUpperCase()
        const hex = r.codes.filter(([k]) => k === 310).map(([, v]) => v.trim())
        if (id && hex.length) asmData.set(id, hex)
      } else if (/^(IMAGEDEF|PDFDEFINITION|DWFDEFINITION|DGNDEFINITION)$/.test(r.type)) {
        const h = str(r.codes, 5)
        const f = str(r.codes, 1)
        if (h && f) externalFiles.set(h.toUpperCase(), f)
      }
    }
  const noteSimplified = (type: string) => (simplified[type] = (simplified[type] ?? 0) + 1)
  const empty: Record<string, number> = {}
  /** Objeto vacío: no se dibuja ni se avisa como no soportado. */
  const noteEmpty = (type: string): Piece[] => {
    empty[type] = (empty[type] ?? 0) + 1
    return []
  }
  /** Entidades con varias piezas o que no son una sola entidad de Cota. */
  const piecesOf = (rec: Rec): Piece[] | null => {
    const c = rec.codes
    switch (rec.type) {
      case 'XLINE':
        return [infiniteLine(c, 'both')]
      case 'RAY':
        return [infiniteLine(c, 'end')]
      case 'MLINE':
        return mline(c)
      case 'MULTILEADER':
      case 'MLEADER':
        return multileader(c, plainMtext)
      case 'TOLERANCE': {
        // Cuadro de control nativo: una cota TOLERANCE con el estilo que nombra.
        const t = parseTolerance(c)
        return [{ type: 'DIMENSION', props: { ...t.props, styleName: t.styleName } as unknown as EntityProps }]
      }
      case '3DLINE': {
        const line = parseEntity({ type: 'LINE', codes: c })
        return line ? [line] : null
      }
      case 'ATTDEF': {
        // Fuera de un bloque se ve su etiqueta.
        const tag = str(c, 2) ?? ''
        const t = parseEntity(attribAsText([...c.filter(([k]) => k !== 1), [1, tag]]))
        return t ? [t] : null
      }
      case 'HELIX': {
        // Es una spline con datos extra: sus puntos de control vienen antes de los del eje.
        const cut = c.findIndex(([k, v]) => k === 100 && v.trim() === 'AcDbHelix')
        const s = parseEntity({ type: 'SPLINE', codes: cut > 0 ? c.slice(0, cut) : c })
        return s && ((s.props as { controlPoints?: Vec3[] }).controlPoints?.length ?? 2) >= 2 ? [s] : null
      }
      case 'IMAGE':
        return image(c, externalFiles)
      case 'PDFUNDERLAY':
      case 'DWFUNDERLAY':
      case 'DGNUNDERLAY':
        noteSimplified(rec.type)
        return underlay(c, externalFiles, rec.type.slice(0, 3))
      case 'OLE2FRAME':
        noteSimplified('OLE2FRAME')
        return oleFrame(c)
      case 'WIPEOUT':
        return wipeout(c)
      case 'SHAPE': {
        // Su dibujo está en un archivo de formas externo: queda un punto donde va.
        noteSimplified('SHAPE')
        const p = parseEntity({ type: 'POINT', codes: c })
        return p ? [p] : null
      }
      case 'LIGHT':
      case 'SUN':
        return [] // no son dibujo
      case 'LEADER':
        // Llega acá sin dos vértices (ver `parseEntity`): no hay trazo que dibujar.
        return noteEmpty('LEADER')
      case 'ACAD_PROXY_ENTITY': {
        // Su dibujo de reemplazo, ya interpretado (ver `dxfProxyShapes`).
        const shapes = opts.proxyShapes?.get((str(c, 5) ?? '').toUpperCase())
        if (!shapes) return null
        return shapes.map((s): Piece => ('pts' in s ? (s.pts.length === 2 ? { type: 'LINE', props: { start: s.pts[0], end: s.pts[1] } } : { type: 'POLYLINE', props: { vertices: s.pts, closed: false } }) : { type: 'MESH3D', props: { vertices: s.vertices, faces: s.faces } as EntityProps }))
      }
      case '3DSOLID':
      case 'REGION':
      case 'BODY':
      case 'SURFACE':
      case 'EXTRUDEDSURFACE':
      case 'LOFTEDSURFACE':
      case 'REVOLVEDSURFACE':
      case 'SWEPTSURFACE':
      case 'PLANESURFACE': {
        // Modelo ACIS: en el propio registro (hasta 2010) o en la sección ACDSDATA (2013 en adelante), que viene después.
        const handle = (str(c, 5) ?? '').toUpperCase()
        const stored = asmData.get(handle)
        const model = stored ? sabFromHex(stored) : satFromDxf(c)
        const solid = importedBrep(model, opts.light, breps)
        if (solid) {
          meshedSolids++
          breps[solid.ref] = solid.brep
          return [{ type: 'SOLID3D', props: { op: 'BREP', ref: solid.ref, box: solid.brep.box } as EntityProps }]
        }
        const edges = acisEdges(model)
        if (!edges.length) return acisIsEmpty(model) ? noteEmpty(rec.type) : null
        wireSolids++
        return edges.map((v): Piece => (v.length === 2 ? { type: 'LINE', props: { start: v[0], end: v[1] } } : { type: 'POLYLINE', props: { vertices: v, closed: false } }))
      }
      default:
        return null
    }
  }
  let meshedSolids = 0
  /** Modelos de los sólidos importados (los del DWG y los de este texto). */
  const breps: Record<string, ImportedBrep> = { ...opts.solids?.breps }
  /** La MESH que nombra un sólido leído del DWG (ver `SOLID_MESH_REF`): el sólido importado. */
  const solidMesh = (rec: Rec): { type: EntityType; props: EntityProps } | null => {
    if (rec.type !== 'MESH' || num(rec.codes, 20, 0) !== SOLID_MESH_REF || num(rec.codes, 30, 0) !== SOLID_MESH_REF) return null
    const ref = opts.solids?.refs[num(rec.codes, 10, -1)]
    const brep = ref ? breps[ref] : undefined
    if (!ref || !brep) return null
    meshedSolids++
    return { type: 'SOLID3D', props: { op: 'BREP', ref, box: brep.box } as EntityProps }
  }
  /** Entidades (tipo de línea por objeto incluido) de un record; null si no se soporta. */
  const specsOf = (rec: Rec, inBlock = false): DxfEntitySpec[] | null => {
    // Un atributo invisible (70 bit 1) no se dibuja, como en el CAD clásico.
    if ((rec.type === 'ATTRIB' || rec.type === 'ATTDEF') && num(rec.codes, 70, 0) & 1) return []
    // Directriz o triángulo de un cuadro de tolerancia de Cota: lo rehace su TOLERANCE.
    if ((rec.type === 'LINE' || rec.type === 'SOLID') && isGdtPart(rec.codes)) return []
    const one = rec.type === 'HATCH' ? hatchSpec(rec) : rec.type === 'ATTRIB' ? parseEntity(attribAsText(rec.codes)) : (solidMesh(rec) ?? parseEntity(rec))
    const pieces = one ? [one] : piecesOf(rec)
    if (!pieces) return null
    const lt = str(rec.codes, 6)
    const lts = num(rec.codes, 48, 1)
    return pieces.map((spec) => ({
      ...spec,
      layerName: str(rec.codes, 8) ?? '0',
      ...(lt && lt.toUpperCase() !== BYLAYER ? { lineType: lt.toUpperCase() } : {}),
      ...(lts !== 1 && lts > 0 ? { ltScale: lts } : {}),
      ...ownColorWeight(rec.codes, inBlock),
    }))
  }
  /** Cota nativa, con su color, grosor y transparencia propios (las partes ByBlock de su bloque los toman). */
  const dimSpec = (rec: Rec): DxfEntitySpec | null => {
    const d = parseDimension(rec.codes)
    if (!d) return null
    const props = { ...d.props, styleName: d.styleName, ...dimShown(rec) } as unknown as EntityProps
    return { type: 'DIMENSION', layerName: str(rec.codes, 8) ?? '0', props, ...ownColorWeight(rec.codes) }
  }
  /** Símbolo de fabricación de Cota: un INSERT con su XDATA vuelve como la cota (su bloque no se usa). */
  const symSpec = (rec: Rec): DxfEntitySpec | null => {
    const d = rec.type === 'INSERT' ? parseSymbolInsert(rec.codes) : null
    if (!d) return null
    return { type: 'DIMENSION', layerName: str(rec.codes, 8) ?? '0', props: { ...d.props, styleName: d.styleName } as unknown as EntityProps, ...ownColorWeight(rec.codes) }
  }
  /** Cota sin formato propio (de arco, de radio grande): se dibuja con su bloque anónimo. */
  const blockDim = (rec: Rec): Rec | null => {
    if (rec.type !== 'ARC_DIMENSION' && rec.type !== 'LARGE_RADIAL_DIMENSION') return null
    const keep = rec.codes.filter(([k]) => [2, 8, 62, 420, 370, 440].includes(k))
    return keep.some(([k]) => k === 2) ? { type: 'INSERT', codes: keep } : null
  }

  for (const rec of dxfRecords(text)) {
    if (rec.type === 'SECTION') {
      section = str(rec.codes, 2) ?? ''
      if (section === 'HEADER') {
        // Las variables del HEADER viajan como pares 9/<valor> dentro del mismo record.
        const hv = (name: string): [number, string] | undefined => {
          const i = rec.codes.findIndex((c) => c[0] === 9 && c[1].trim() === name)
          return i >= 0 ? rec.codes[i + 1] : undefined
        }
        own = hv('$LASTSAVEDBY')?.[1].trim() === WRITER
        const v = hv('$CLAYER')
        if (v && v[0] === 8) currentLayer = v[1].trim()
        const lts = hv('$LTSCALE')
        if (lts && Number(lts[1]) > 0) vars.LTSCALE = Number(lts[1])
        const cel = hv('$CELTYPE')
        if (cel && cel[1].trim()) vars.CELTYPE = cel[1].trim().toUpperCase()
        const cels = hv('$CELTSCALE')
        if (cels && Number(cels[1]) > 0) vars.CELTSCALE = Number(cels[1])
        const ps = hv('$PSLTSCALE')
        if (ps) vars.PSLTSCALE = Number(ps[1]) ? 1 : 0
        const lwd = hv('$LWDISPLAY')
        if (lwd) vars.LWDISPLAY = Number(lwd[1]) ? 1 : 0
      }
      continue
    }
    if (rec.type === 'ENDSEC') {
      section = ''
      continue
    }
    if (rec.type === 'TABLE') {
      table = str(rec.codes, 2) ?? ''
      continue
    }
    if (rec.type === 'ENDTAB') {
      table = ''
      continue
    }
    if (table === 'BLOCK_RECORD' && rec.type === 'BLOCK_RECORD') {
      const h = str(rec.codes, 5)
      const name = str(rec.codes, 2)
      if (h && name !== undefined) blockNames.set(h.toUpperCase(), name)
      continue
    }
    if (table === 'DIMSTYLE' && rec.type === 'DIMSTYLE') {
      dimStyleRecs.push(rec) // se interpretan al final (las flechas R2000 referencian BLOCK_RECORD)
      continue
    }

    if (own && (table === 'VPORT' || table === 'STYLE')) continue // relleno de `exportDxf`: no dice nada del dibujo
    if (table === 'VPORT' && rec.type === 'VPORT') {
      // La vista activa del modelo (en planta o en 3D), sin giro: lo que se puede reproducir.
      const direction: Vec3 = [num(rec.codes, 16, 0), num(rec.codes, 26, 0), num(rec.codes, 36, 1)]
      const target: Vec3 = [num(rec.codes, 17, 0), num(rec.codes, 27, 0), num(rec.codes, 37, 0)]
      const height = num(rec.codes, 40, 0)
      const center: [number, number] = [num(rec.codes, 12, 0), num(rec.codes, 22, 0)]
      const usable =
        Math.hypot(...direction) > 1e-12 && Math.abs(num(rec.codes, 51, 0)) < 1e-9 && height > 0 && [...direction, ...target, ...center, height].every((v) => isFinite(v))
      if ((str(rec.codes, 2) ?? '').toUpperCase() === '*ACTIVE' && !view && usable) {
        const aspect = num(rec.codes, 41, 1)
        view = { center, height, aspect: aspect > 0 && isFinite(aspect) ? aspect : 1, direction, target }
      }
      continue
    }

    if (table === 'STYLE' && rec.type === 'STYLE') {
      // Fuente (3: archivo; la familia y negrita/itálica de una TrueType también van en el XDATA, 1000/1071) y ancho (41).
      const name = (str(rec.codes, 2) ?? '').toUpperCase()
      const flags = num(rec.codes, 1071, 0)
      const family = rec.codes.find((c) => c[0] === 1000)?.[1].trim()
      const look = fontLook(str(rec.codes, 3) || family)
      if (flags & 0x2000000) look.bold = true
      if (flags & 0x1000000) look.italic = true
      if (name) textStyles.set(name, { look, widthFactor: num(rec.codes, 41, 1) || 1, height: num(rec.codes, 40, 0) })
      const h = str(rec.codes, 5)
      if (name && h) styleHandles.set(h.toUpperCase(), name)
      continue
    }

    if (table === 'LTYPE' && rec.type === 'LTYPE') {
      const name = (str(rec.codes, 2) ?? '').toUpperCase()
      if (name && name !== BYLAYER && name !== BYBLOCK && name !== CONTINUOUS) {
        // Sólo tipos simples (los complejos traen formas/texto: 74 ≠ 0): esos elementos se toman como huecos.
        const pattern = rec.codes.filter((c) => c[0] === 49).map((c) => Number(c[1]))
        linetypes.push({ name, description: str(rec.codes, 3) ?? '', pattern: pattern.filter((x) => isFinite(x)) })
      }
      continue
    }

    if (table === 'LAYER' && rec.type === 'LAYER') {
      const name = str(rec.codes, 2) ?? '0'
      const lh = str(rec.codes, 5)
      if (lh) layerNames.set(lh.toUpperCase(), name)
      const tc = rec.codes.find((c) => c[0] === 420)
      const aci = num(rec.codes, 62, 7)
      const color = tc ? truecolorToHex(Number(tc[1])) : aciToHex(Math.abs(aci) || 7)
      layers.push({
        name,
        color,
        lineWeight: Math.max(0, num(rec.codes, 370, 25)) / 100,
        lineType: toLineType(str(rec.codes, 6)),
        visible: aci >= 0,
        locked: (num(rec.codes, 70, 0) & 4) !== 0,
        frozen: (num(rec.codes, 70, 0) & 1) !== 0,
        printable: num(rec.codes, 290, 1) !== 0,
      })
      continue
    }

    // Los ATTRIB y su SEQEND siguen a su INSERT; cualquier otro record lo cierra.
    if (rec.type === 'ATTRIB' && lastInsert) {
      let list = attribsOf.get(lastInsert)
      if (!list) attribsOf.set(lastInsert, (list = []))
      list.push(rec)
      continue
    }
    // También en el papel: sus inserciones quedan como inserciones con sus atributos.
    if (rec.type !== 'SEQEND') lastInsert = rec.type === 'INSERT' ? rec : null

    if (section === 'BLOCKS') {
      const n0 = block?.items.length ?? 0
      if (rec.type === 'BLOCK') {
        const name = str(rec.codes, 2) ?? ''
        const bflags = num(rec.codes, 70, 0)
        block = { base: [num(rec.codes, 10), num(rec.codes, 20), num(rec.codes, 30)], items: [], name, flags: bflags, ...(bflags & 4 ? { xrefPath: str(rec.codes, 1) ?? '' } : {}) }
        // Los anónimos de sombreados (*X) y el espacio modelo no se insertan a mano. Los de cotas (*D), sí: los usan las
        // cotas de arco y de radio grande, que se dibujan con su bloque.
        if (!name.startsWith('*') || /^\*[UTD]/i.test(name)) blocks.set(name.toUpperCase(), block)
        // Cada espacio papel (salvo el activo, que suele venir en ENTITIES) guarda su contenido en su bloque.
        if (/^\*PAPER_SPACE/i.test(name)) block.items = paperItems(name)
        const own = ownerOf(rec)
        if (own) listOwner.set(block.items, own)
      } else if (rec.type === 'ENDBLK') block = null
      else if (block && rec.type === 'INSERT') {
        const sym = symSpec(rec)
        block.items.push(sym ? { spec: sym } : { insert: rec })
      }
      else if (block && rec.type === 'VIEWPORT') block.items.push({ viewport: rec })
      else if (block && rec.type === 'ATTDEF') block.items.push({ attdef: rec })
      else if (block) {
        const dim = blockDim(rec)
        if (dim) block.items.push({ insert: dim })
        else if (rec.type === 'DIMENSION') {
          const d = dimSpec(rec)
          if (d) block.items.push({ spec: d })
        } else for (const spec of specsOf(rec, true) ?? []) block.items.push({ spec })
      }
      if (block && rec.type !== 'BLOCK') for (let k = n0; k < block.items.length; k++) block.items[k].h = str(rec.codes, 5)?.toUpperCase()
      continue
    }
    if (section === 'OBJECTS' && rec.type === 'LAYOUT') layoutRecs.push(rec)
    if (section === 'OBJECTS' && rec.type === 'SORTENTSTABLE') {
      // Dueño: el 330 que sigue a AcDbSortentsTable; luego pares 331 (objeto) → 5 (handle de orden).
      const at = rec.codes.findIndex(([k, v]) => k === 100 && v.trim() === 'AcDbSortentsTable')
      const own = rec.codes.slice(at + 1).find(([k]) => k === 330)?.[1].trim().toUpperCase()
      const table = new Map<string, string>()
      let ent: string | undefined
      for (const [k, v] of rec.codes.slice(at + 1)) {
        if (k === 331) ent = v.trim().toUpperCase()
        else if (k === 5 && ent) {
          table.set(ent, v.trim().toUpperCase())
          ent = undefined
        }
      }
      if (own && at >= 0) sortTables.set(own, table)
    }
    if (section !== 'ENTITIES') continue

    // Lo que está en el espacio papel no es parte del modelo: va a su hoja.
    if (num(rec.codes, 67, 0) === 1) {
      const items = paperItems('*Paper_Space')
      const n0 = items.length
      const own = ownerOf(rec)
      if (own) listOwner.set(items, own)
      const sym = symSpec(rec)
      if (rec.type === 'VIEWPORT') items.push({ viewport: rec })
      else if (sym) items.push({ spec: sym })
      else if (rec.type === 'INSERT') items.push({ insert: rec })
      else if (rec.type === 'DIMENSION') {
        const d = dimSpec(rec)
        if (d) items.push({ spec: d })
      } else if (blockDim(rec)) items.push({ insert: blockDim(rec)! })
      else if (rec.type === 'ACAD_TABLE') items.push({ insert: tableInsert(rec) })
      else {
        const specs = specsOf(rec)
        if (specs) for (const spec of specs) items.push({ spec })
        else if (!['SEQEND', 'VERTEX'].includes(rec.type)) unsupported.add(rec.type)
      }
      for (let k = n0; k < items.length; k++) items[k].h = str(rec.codes, 5)?.toUpperCase()
      continue
    }
    modelOwner ??= ownerOf(rec)
    const tag = { fi: fileIndex++, h: str(rec.codes, 5)?.toUpperCase() }
    const sym = symSpec(rec)
    if (sym) {
      entities.push(sym)
      drawTag.set(sym, tag)
      continue
    }
    const insertRec = rec.type === 'INSERT' ? rec : (blockDim(rec) ?? (rec.type === 'ACAD_TABLE' ? tableInsert(rec) : null))
    if (insertRec) {
      inserts.push(insertRec)
      drawTag.set(insertRec, tag)
      lastInsertTag = tag
      continue
    }
    const n0 = entities.length
    if (rec.type === 'ATTRIB') {
      // Un ATTRIB suelto (sin su INSERT antes): como texto, en su lugar del orden de dibujo.
      for (const spec of specsOf(rec) ?? []) entities.push(spec)
    } else if (rec.type === 'DIMENSION') {
      const dim = dimSpec(rec)
      if (dim) entities.push(dim)
      else unsupported.add('DIMENSION (type)')
    } else {
      const specs = specsOf(rec)
      if (specs) entities.push(...specs)
      else if (!['SEQEND', 'VERTEX'].includes(rec.type)) unsupported.add(rec.type)
    }
    for (let k = n0; k < entities.length; k++) drawTag.set(entities[k], rec.type === 'ATTRIB' ? (lastInsertTag ?? tag) : tag)
  }

  for (const r of dimStyleRecs) dimStyles.push(parseDimStyle(r.codes, blockNames))
  /** Estilo de cota → handle de su estilo de texto (DIMTXSTY, 340). */
  const dimTextStyles = new Map(dimStyleRecs.map((r) => [str(r.codes, 2) ?? '', (str(r.codes, 340) ?? '').toUpperCase()]))
  // Estilo de texto de altura fija (STYLE 40 ≠ 0): el CAD clásico dibuja el texto de la cota con esa altura, sin DIMTXT ni
  // DIMSCALE (las flechas sí siguen DIMSCALE). En Cota el texto mide DIMTXT × DIMSCALE: DIMTXT = altura / DIMSCALE.
  // Va en el estilo, así las cotas nuevas de ese estilo también la respetan.
  const fixedHeight = (styleName: string | undefined): number => (styleName ? (textStyles.get(styleName.toUpperCase())?.height ?? 0) : 0)
  const fixedDimtxt = (h: number, scale: number | undefined, annotative: boolean | undefined): number | null =>
    h > 0 && !annotative && scale !== undefined && scale > 0 ? h / scale : null
  /** Estilos de cota cuyo DIMTXT se ajustó a la altura fija → su DIMTXT del archivo. */
  const fileDimtxt = new Map<string, number>()
  dimStyles.forEach((s, i) => {
    const t = fixedDimtxt(fixedHeight(styleHandles.get((str(dimStyleRecs[i].codes, 340) ?? '').toUpperCase())), s.vars.DIMSCALE, s.vars.ANNOTATIVE)
    if (t === null) return
    fileDimtxt.set(s.name, s.vars.DIMTXT)
    s.vars.DIMTXT = t
  })
  // Cada cota con las variables de su estilo (el documento las vuelve a resolver al agregar los estilos).
  const styled = (e: DxfEntitySpec) => {
    if (e.type !== 'DIMENSION') return
    const dp = e.props as unknown as DimensionProps & { shownText?: string; measured?: number; textStyle?: string }
    const vars = dimStyles.find((s) => s.name === dp.styleName)?.vars
    const { shownText, measured } = dp
    delete dp.shownText
    delete dp.measured
    // Fuente del texto: la del estilo de texto de la cota (o el de su estilo de cota) si es TrueType.
    const ts = styleHandles.get(dp.textStyle ?? dimTextStyles.get(dp.styleName ?? 'Standard') ?? '')
    delete dp.textStyle
    // Cuadro de tolerancia o símbolo de referencia o de fabricación: sólo el estilo; su texto es el del símbolo, sin
    // formato de MTEXT.
    if (dp.dimType === 'TOLERANCE' || dp.dimType === 'DATUM' || isAnnoSymbol(dp.dimType)) {
      dp.style = resolveDimVars(vars, dp.overrides)
      return
    }
    const font = ts ? textStyles.get(ts.toUpperCase())?.look.font : undefined
    if (font) dp.textFont = font
    // Altura fija de su estilo de texto: si su estilo de texto o su DIMSCALE propios cambian el resultado del estilo de
    // cota, el DIMTXT va como override (el CAD clásico ignora el DIMTXT propio en ese caso).
    const fixed = fixedDimtxt(fixedHeight(ts), dp.overrides?.DIMSCALE ?? vars?.DIMSCALE, dp.overrides?.ANNOTATIVE ?? vars?.ANNOTATIVE)
    const fileTxt = fileDimtxt.get(dp.styleName ?? '')
    if (fixed !== null && Math.abs(fixed - (dp.overrides?.DIMTXT ?? vars?.DIMTXT ?? 2.5)) > 1e-9 * fixed) dp.overrides = { ...dp.overrides, DIMTXT: fixed }
    // Su propio estilo de texto no tiene altura fija: vale el DIMTXT del archivo, no el ajustado del estilo de cota.
    else if (fileTxt !== undefined && fixedHeight(ts) <= 0 && dp.overrides?.DIMTXT === undefined) dp.overrides = { ...dp.overrides, DIMTXT: fileTxt }
    // Texto propio con formato de MTEXT (p. ej. `{\H22.2x;90.00}`): el texto plano, y su alto pasa a la cota.
    if (dp.textOverride && /[\\{}]/.test(dp.textOverride)) {
      const lead = mtextLead(dp.textOverride)
      dp.textOverride = decodeTextCodes(plainMtext(dp.textOverride))
      const k = (lead.height ?? 0) > 0 ? lead.height! / (dp.overrides?.DIMTXT ?? vars?.DIMTXT ?? 2.5) : (lead.heightScale ?? 1)
      if (Math.abs(k - 1) > 1e-6) dp.overrides = { ...dp.overrides, DIMTXT: (dp.overrides?.DIMTXT ?? vars?.DIMTXT ?? 2.5) * k }
    }
    // La precisión con que el plano mostraba la medida (el texto del bloque de la cota, que el CAD clásico regenera): si
    // es la misma medida con otra cantidad de decimales que la del estilo, la cota la conserva.
    const n = shownText !== undefined && measured !== undefined && !dp.textOverride ? shownDecimals(shownText, Math.abs(measured * (dp.overrides?.DIMLFAC ?? vars?.DIMLFAC ?? 1))) : null
    if (n !== null && n !== (dp.overrides?.DIMDEC ?? vars?.DIMDEC) && /^(LINEAR|ALIGNED|RADIUS|DIAMETER|ORDINATE)$/.test(dp.dimType)) dp.overrides = { ...dp.overrides, DIMDEC: n }
    dp.style = resolveDimVars(vars, dp.overrides)
  }
  // Las de los bloques y hojas, antes de ubicarlas: transformar una cota necesita su estilo.
  for (const b of [...blocks.values(), ...[...paper.values()].map((items) => ({ items }))]) for (const it of b.items) if (it.spec) styled(it.spec)

  // Bloques: cada inserción se expande a su geometría en el dibujo (anidadas incluidas). Lo que está en la capa 0
  // dentro del bloque toma la capa de la inserción, como en el CAD clásico.
  const insertOf = (rec: Rec): InsertProps => {
    const n: Vec3 = [num(rec.codes, 210, 0), num(rec.codes, 220, 0), num(rec.codes, 230, 1)]
    const plan = Math.abs(n[2] - 1) <= 1e-9
    const p: Vec3 = [num(rec.codes, 10), num(rec.codes, 20), num(rec.codes, 30)]
    const rot = (num(rec.codes, 50, 0) * Math.PI) / 180
    // Fuera de planta, el punto y el giro vienen en el OCS de la inserción (como los de un círculo): se pasan al mundo y
    // a la base con que Cota mide los ángulos. Sin esto, un bloque insertado de costado quedaba corrido y girado.
    return {
      name: str(rec.codes, 2) ?? '',
      position: plan ? p : fromOcs(p, n),
      scale: [num(rec.codes, 41, 1), num(rec.codes, 42, 1), num(rec.codes, 43, 1)],
      rotation: plan ? rot : angleFromOcs(rot, n),
      ...(plan ? {} : { normal: n }),
    }
  }
  const shift = (b: Vec3): InsertProps => ({ name: '', position: [-b[0], -b[1], -b[2]], scale: [1, 1, 1], rotation: 0 })
  /** Caras invertidas de las mallas de bloques insertados espejados (una vez por malla). */
  const flipped = new Map<Uint32Array, Uint32Array>()
  // Capas congeladas: en el CAD clásico una inserción en una capa congelada se oculta entera, aunque su contenido esté
  // en otras capas. Lo que se desarma de esa inserción pasa a su capa congelada (los bloques de Cota hacen lo mismo).
  const frozenNames = new Set(layers.filter((l) => l.frozen).map((l) => l.name.toUpperCase()))
  for (const b of blocks.values()) b.items = byDrawOrder(b.items, sortTables.get(listOwner.get(b.items) ?? ''), (it) => it.h)
  for (const [k, items] of paper) paper.set(k, byDrawOrder(items, sortTables.get(listOwner.get(items) ?? ''), (it) => it.h))

  /**
   * Celdas de un MINSERT (70 columnas × 71 filas, separadas 44/45 en el plano de la inserción, giradas con ella): una
   * inserción por celda. La primera es la original (con sus atributos).
   */
  const cells = (rec: Rec): Rec[] => {
    const cols = Math.max(1, Math.round(num(rec.codes, 70, 1)))
    const rows = Math.max(1, Math.round(num(rec.codes, 71, 1)))
    if (cols * rows <= 1 || cols * rows > 100_000) return [rec]
    const [dc, dr] = [num(rec.codes, 44, 0), num(rec.codes, 45, 0)]
    const rot = (num(rec.codes, 50, 0) * Math.PI) / 180
    const [c, s] = [Math.cos(rot), Math.sin(rot)]
    const [x, y] = [num(rec.codes, 10), num(rec.codes, 20)]
    const out: Rec[] = []
    for (let r = 0; r < rows; r++)
      for (let k = 0; k < cols; k++) {
        if (!r && !k) {
          out.push(rec)
          continue
        }
        const [u, v] = [k * dc, r * dr]
        const at = (code: number, val: number): [number, string] => [code, String(val)]
        out.push({ type: 'INSERT', codes: [...rec.codes.filter(([q]) => q !== 10 && q !== 20 && q !== 70 && q !== 71), at(10, x + u * c - v * s), at(20, y + u * s + v * c)] })
      }
    return out
  }

  /** Lo ByBlock de un objeto del bloque toma lo de la inserción (o queda ByBlock si la inserción también lo es). */
  const byBlockOf = (spec: DxfEntitySpec, own: ByBlockOwn): DxfEntitySpec => {
    if (spec.color !== BYBLOCK && spec.lineWeight !== -2 && spec.lineType !== BYBLOCK) return spec
    const out = { ...spec }
    if (spec.color === BYBLOCK) {
      if (own.color) out.color = own.color
      else delete out.color
    }
    if (spec.lineWeight === -2) {
      if (own.lineWeight !== undefined) out.lineWeight = own.lineWeight
      else delete out.lineWeight
    }
    if (spec.lineType === BYBLOCK) {
      if (own.lineType) out.lineType = own.lineType
      else delete out.lineType
    }
    return out
  }
  /** Color, grosor y tipo de línea propios de una inserción; los ByBlock, los de la que la contiene. */
  const ownOf = (rec: Rec, outer: ByBlockOwn): ByBlockOwn => {
    const own = ownColorWeight(rec.codes, true)
    const lt = str(rec.codes, 6)?.toUpperCase()
    return {
      color: own.color === BYBLOCK ? outer.color : own.color,
      lineWeight: own.lineWeight === -2 ? outer.lineWeight : own.lineWeight,
      lineType: lt === BYBLOCK ? outer.lineType : lt && lt !== BYLAYER ? lt : undefined,
    }
  }
  /** Un objeto del bloque llevado a otro sistema (el del dibujo o el del punto base); las mallas, punto por punto. */
  const placed = (spec: DxfEntitySpec, chain: InsertProps[]): DxfEntitySpec => {
    const packed = packedOf(spec.props)
    if (packed) {
      // Malla de un sólido (empaquetada): se ubica punto por punto, sin armar listas; las caras son las del bloque.
      const maps = chain.map(pointMap)
      const pos = new Float64Array(packed.pos.length)
      for (let i = 0; i < pos.length; i += 3) {
        let q: Vec3 = [packed.pos[i], packed.pos[i + 1], packed.pos[i + 2]]
        for (const P of maps) q = P(q)
        pos[i] = q[0]
        pos[i + 1] = q[1]
        pos[i + 2] = q[2]
      }
      // Una inserción espejada (escala negativa) da vuelta el sentido de las caras: se corrige.
      const flip = chain.reduce((sg, t) => sg * Math.sign(t.scale[0] * t.scale[1] * t.scale[2] || 1), 1) < 0
      let faces = packed.faces
      if (flip) {
        faces = flipped.get(packed.faces) ?? reversePackedFaces(packed.faces)
        flipped.set(packed.faces, faces)
      }
      return { ...spec, props: { packed: { pos, faces } } as unknown as EntityProps }
    }
    let e = { id: '', type: spec.type, layer: '', props: spec.props } as unknown as Entity
    for (const t of chain) e = transformInsertEntity(e, t)
    // El tipo puede cambiar al transformar (un RECTANGLE girado o fuera de planta pasa a POLYLINE).
    return { ...spec, type: e.type, props: e.props as EntityProps }
  }

  /** ATTDEF de una definición como atributo de Cota, relativo al punto base; null si no se puede leer. */
  const attdefSpec = (rec: Rec, def: BlockDefRec): DxfEntitySpec | null => {
    const t = parseEntity(attribAsText(rec.codes))
    if (!t) return null
    const text = placed({ type: 'TEXT', layerName: '', props: t.props }, [shift(def.base)]).props as TextProps
    const flags = num(rec.codes, 70, 0)
    const { text: value, ...rest } = text
    const props: AttdefProps = {
      ...rest,
      tag: str(rec.codes, 2) ?? '',
      prompt: str(rec.codes, 3) ?? '',
      value,
      ...(flags & 1 ? { invisible: true } : {}),
      ...(flags & 2 ? { constant: true } : {}),
      ...(flags & 8 ? { preset: true } : {}),
    }
    const lt = str(rec.codes, 6)
    return { type: 'ATTDEF', layerName: str(rec.codes, 8) ?? '0', props: props as unknown as EntityProps, ...(lt && lt.toUpperCase() !== BYLAYER ? { lineType: lt.toUpperCase() } : {}), ...ownColorWeight(rec.codes, true) }
  }
  /** ATTDEF de cada definición por tag (el primero de cada uno), ya relativos al punto base. */
  const attdefCache = new Map<BlockDefRec, Map<string, DxfEntitySpec & { props: AttdefProps }>>()
  const attdefsOf = (def: BlockDefRec): Map<string, DxfEntitySpec & { props: AttdefProps }> => {
    let m = attdefCache.get(def)
    if (m) return m
    m = new Map()
    for (const it of def.items) {
      if (!it.attdef) continue
      const a = attdefSpec(it.attdef, def) as (DxfEntitySpec & { props: AttdefProps }) | null
      if (a && !m.has(a.props.tag.toUpperCase())) m.set(a.props.tag.toUpperCase(), a)
    }
    attdefCache.set(def, m)
    return m
  }
  /**
   * Bloques que pasan a ser bloques de Cota: con nombre, ni anónimos (70 & 1) ni dependientes de una referencia externa
   * (16, `|`) ni los de los espacios de un DXF R12 (`$MODEL_SPACE`, `$PAPER_SPACE`). Una referencia externa (70 & 4)
   * pasa vacía, con su ruta: su contenido es el del otro archivo, que se pide al abrir (ver `xrefs`).
   */
  const keeps = (def: BlockDefRec | undefined): def is BlockDefRec =>
    !!def &&
    !def.name.startsWith('*') &&
    !/^\$(MODEL|PAPER)_SPACE/i.test(def.name) &&
    !def.name.includes('|') &&
    (def.flags & 4 ? true : !(def.flags & 125))

  /**
   * Inserción de Cota para un INSERT (una celda), con los valores de sus atributos; null si Cota no la dibujaría igual
   * y hay que desarmarla: bloque anónimo, de referencia externa o que falta, MINSERT con atributos, o algún ATTRIB que
   * no corresponde a un ATTDEF del bloque o no cae donde lo pondría su definición (movido, de otro estilo, en una
   * inserción espejada o de escala no uniforme).
   */
  const insertSpec = (rec: Rec, attribs: Rec[], multi: boolean, inBlock: boolean): DxfEntitySpec | null => {
    const def = blocks.get((str(rec.codes, 2) ?? '').toUpperCase())
    if (!keeps(def) || (multi && attribs.length)) return null
    const props: InsertProps = { ...insertOf(rec), name: def.name }
    const defs = attdefsOf(def)
    const values: AttributeValue[] = []
    const seen = new Set<string>()
    for (const a of attribs) {
      const tag = (str(a.codes, 2) ?? '').toUpperCase()
      const spec = defs.get(tag)
      const d = spec?.props
      if (!spec || !d || seen.has(tag) || !!(num(a.codes, 70, 0) & 1) !== !!d.invisible) return null
      seen.add(tag)
      // En la capa, el color y el grosor de su ATTDEF (Cota dibuja el atributo con los del ATTDEF).
      const own = ownColorWeight(a.codes, true)
      if ((str(a.codes, 8) ?? '0').toUpperCase() !== spec.layerName.toUpperCase() || own.color !== spec.color || own.lineWeight !== spec.lineWeight) return null
      const t = parseEntity(attribAsText(a.codes))?.props as TextProps | undefined
      if (!t) return null
      // Cota lo dibuja con el ATTDEF ubicado por la inserción: tiene que caer donde el archivo tiene el ATTRIB.
      const want = transformInsertEntity({ id: '', type: 'TEXT', layer: '', props: { ...attdefText(d), text: t.text } } as Entity, props).props as TextProps
      if (!sameText(want, t)) return null
      if (!d.constant) values.push({ tag: d.tag, value: t.text })
    }
    if (values.length) props.attributes = values
    const lt = str(rec.codes, 6)
    const lts = num(rec.codes, 48, 1)
    return {
      type: 'INSERT',
      layerName: str(rec.codes, 8) ?? '0',
      props: props as unknown as EntityProps,
      ...(lt && lt.toUpperCase() !== BYLAYER ? { lineType: lt.toUpperCase() } : {}),
      ...(lts !== 1 && lts > 0 ? { ltScale: lts } : {}),
      ...ownColorWeight(rec.codes, inBlock),
    }
  }

  /**
   * Desarma una inserción en su geometría (anidadas incluidas), llevada por `after` al sistema de quien la contiene.
   * Lo que está en la capa 0 dentro del bloque toma la capa de la inserción y lo ByBlock, su color, grosor y tipo de
   * línea, como en el CAD clásico. Sus atributos (ATTRIB, en el sistema de quien la contiene) quedan como textos, y los
   * constantes de la definición también.
   */
  const expand = (rec: Rec, after: InsertProps[], layer: string, depth: number, frozenAs: string | null = null, out: DxfEntitySpec[] = entities, outer: ByBlockOwn = {}): void => {
    const def = blocks.get((str(rec.codes, 2) ?? '').toUpperCase())
    if (!def || depth > 8) {
      if (!def) unsupported.add('INSERT')
      return
    }
    const here = (str(rec.codes, 8) ?? '0') === '0' ? layer : (str(rec.codes, 8) ?? '0')
    const frozen = frozenAs ?? (frozenNames.has(here.toUpperCase()) ? here : null)
    const own = ownOf(rec, outer)
    const chain = [shift(def.base), insertOf(rec), ...after]
    const put = (spec: DxfEntitySpec, base: InsertProps[]) => {
      const layerName = frozen ?? (spec.layerName === '0' ? here : spec.layerName)
      out.push({ ...placed(byBlockOf(spec, own), base), layerName })
    }
    for (const it of def.items) {
      if (it.insert) for (const cell of cells(it.insert)) expand(cell, chain, here, depth + 1, frozen, out, own)
      else if (it.spec) put(it.spec, chain)
      else if (it.attdef && (num(it.attdef.codes, 70, 0) & 3) === 2) {
        // Atributo constante y visible: se ve su valor en cada inserción.
        const t = parseEntity(attribAsText(it.attdef.codes))
        if (t && (t.props as TextProps).text) put({ ...t, layerName: str(it.attdef.codes, 8) ?? '0', ...ownColorWeight(it.attdef.codes, true) }, chain)
      }
    }
    for (const a of attribsOf.get(rec) ?? []) for (const spec of specsOf(a) ?? []) out.push({ ...placed(spec, after), layerName: frozen ?? spec.layerName })
  }
  /** Una inserción (con sus celdas, si es un MINSERT) como inserciones de Cota o, si no se puede, desarmada. */
  const place = (rec: Rec, out: DxfEntitySpec[], toDef: InsertProps[] = [], outer: ByBlockOwn = {}, inBlock = toDef.length > 0): void => {
    const list = cells(rec)
    for (const cell of list) {
      const ins = insertSpec(cell, cell === rec ? (attribsOf.get(rec) ?? []) : [], list.length > 1, inBlock)
      if (ins) out.push(toDef.length ? placed(ins, toDef) : ins)
      else expand(cell, toDef, inBlock ? '0' : (str(cell.codes, 8) ?? '0'), inBlock ? 1 : 0, null, out, outer)
    }
  }
  for (const rec of inserts) {
    const from = entities.length
    place(rec, entities)
    for (let k = from; k < entities.length; k++) drawTag.set(entities[k], drawTag.get(rec)!)
  }
  // Las definiciones que pasan a Cota: su contenido relativo al punto base. Lo anidado que no puede ser una inserción de
  // Cota queda desarmado adentro; lo ByBlock queda ByBlock (lo resuelve cada inserción al dibujarse).
  const keepByBlock: ByBlockOwn = { color: BYBLOCK, lineWeight: -2, lineType: BYBLOCK }
  const blockSpecs: DxfBlockSpec[] = []
  // Las flechas de cota que agrega `exportDxf` (`_DOT`, `_OPEN30`…) no son bloques del dibujo, salvo que alguien los inserte.
  const inserted = new Set(own ? [...inserts, ...[...blocks.values()].flatMap((b) => b.items.flatMap((it) => it.insert ?? []))].map((r) => str(r.codes, 2)?.toUpperCase()) : [])
  const arrow = (name: string) => own && (ARROW_TYPES as readonly string[]).includes(name) && !inserted.has(name)
  for (const def of blocks.values()) {
    if (!keeps(def) || arrow(def.name)) continue
    const toDef = [shift(def.base)]
    const list: DxfEntitySpec[] = []
    for (const it of def.items) {
      if (it.insert) place(it.insert, list, toDef, keepByBlock)
      else if (it.spec) list.push(placed(it.spec, toDef))
      else if (it.attdef) {
        const a = attdefSpec(it.attdef, def)
        if (a) list.push(a)
      }
    }
    blockSpecs.push(def.flags & 4 ? { name: def.name, entities: [], xref: { path: def.xrefPath ?? '', ...(def.flags & 8 ? { overlay: true } : {}) } } : { name: def.name, entities: list })
  }
  // El modelo en su orden de dibujo: el del archivo (las inserciones en su lugar) y, si hay, el de su SORTENTSTABLE.
  const tagOf = (e: DxfEntitySpec) => drawTag.get(e) ?? { fi: Infinity }
  const inFileOrder = entities.map((e, i) => ({ e, i })).sort((a, b) => tagOf(a.e).fi - tagOf(b.e).fi || a.i - b.i).map((q) => q.e)
  const drawn = byDrawOrder(inFileOrder, sortTables.get(modelOwner ?? ''), (e) => tagOf(e).h)
  drawn.forEach((e, i) => (entities[i] = e))

  // Las inserciones del espacio papel (el rótulo…) quedan como inserciones con el mismo criterio que las del modelo;
  // las que Cota no dibujaría igual se desarman, como antes.
  const layouts = buildLayouts(paper, layoutRecs, blockNames, layerNames, (it, toPaper, out) => {
    if (it.insert) place(it.insert, out, [toPaper], {}, false)
    else if (it.spec) {
      const e = transformInsertEntity({ id: '', type: it.spec.type, layer: '', props: it.spec.props } as unknown as Entity, toPaper)
      out.push({ ...it.spec, type: e.type, props: e.props as EntityProps })
    }
  })

  for (const e of entities) styled(e)

  return {
    currentLayer,
    layers,
    entities,
    dimStyles,
    linetypes,
    vars,
    ...(view ? { view } : {}),
    unsupported: [...unsupported],
    ...(wireSolids ? { wireSolids } : {}),
    ...(meshedSolids ? { meshedSolids } : {}),
    ...(Object.keys(breps).length ? { breps } : {}),
    ...(Object.keys(simplified).length ? { simplified } : {}),
    ...(Object.keys(empty).length ? { empty } : {}),
    ...(layouts.length ? { layouts } : {}),
    ...(blockSpecs.length ? { blocks: blockSpecs } : {}),
  }
}

/** Una tabla se dibuja con su bloque anónimo (*T…): se inserta en su punto, girada según su dirección (11/21). */
function tableInsert(rec: Rec): Rec {
  const deg = (Math.atan2(num(rec.codes, 21, 0), num(rec.codes, 11, 1)) * 180) / Math.PI
  const keep = rec.codes.filter(([k]) => k === 2 || k === 8 || k === 10 || k === 20 || k === 30 || k === 210 || k === 220 || k === 230)
  return { type: 'INSERT', codes: [...keep, [50, String(deg)]] }
}

/**
 * Hojas del dibujo: cada LAYOUT (OBJECTS) con su bloque de espacio papel. Sólo las que tienen contenido; el VIEWPORT con
 * id 1 es la propia hoja y no se trae. Las coordenadas del papel van desde la esquina del área imprimible, en las
 * unidades de papel del LAYOUT: se pasan a mm desde la esquina de la hoja.
 */
function buildLayouts(
  paper: Map<string, BlockItem[]>,
  layoutRecs: Rec[],
  blockNames: Map<string, string>,
  layerNames: Map<string, string>,
  place: (it: BlockItem, toPaper: InsertProps, out: DxfEntitySpec[]) => void,
): DxfLayoutSpec[] {
  const out: DxfLayoutSpec[] = []
  const used = new Set<string>()
  const defs = layoutRecs
    .map((rec) => {
      const c = rec.codes
      const i = c.findIndex(([k, v]) => k === 100 && v.trim() === 'AcDbLayout')
      const own = i >= 0 ? c.slice(i) : c
      return { c, name: str(own, 1) ?? 'Layout', order: num(own, 71, 0), space: blockNames.get((str(own, 330) ?? '').toUpperCase()) ?? '' }
    })
    .filter((d) => d.name.toUpperCase() !== 'MODEL')
    .sort((a, b) => a.order - b.order)
  const entries: Array<{ name: string; items: BlockItem[]; c: Rec['codes'] }> = defs.flatMap((d) => {
    const key = d.space.toUpperCase()
    if (!paper.has(key)) return []
    used.add(key)
    return [{ name: d.name, items: paper.get(key)!, c: d.c }]
  })
  // Sin LAYOUT que los nombre (DXF viejos): cada espacio papel es una hoja más.
  for (const [key, items] of paper) if (!used.has(key)) entries.push({ name: `Layout${entries.length + 1}`, items, c: [] })
  for (const { name, items, c } of entries) {
    // La propia hoja es un VIEWPORT con id 1 (69); si el archivo no trae el id, es el primero.
    const sheet = items.find((it) => it.viewport && num(it.viewport.codes, 69, 1) === 1)
    if (!items.some((it) => it !== sheet)) continue
    const rot = num(c, 73, 0)
    const swap = rot === 1 || rot === 3
    let [a, b] = [num(c, 44, 0), num(c, 45, 0)]
    const k = c.length && num(c, 72, 1) === 0 ? 25.4 : 1 // 0 = pulgadas
    if (!(a > 0 && b > 0)) [a, b] = [420, 297]
    const [ml, mb, mr, mt] = [num(c, 40, 0), num(c, 41, 0), num(c, 42, 0), num(c, 43, 0)]
    const margins: [number, number, number, number] = swap ? [mr, mt, ml, mb] : [mt, mr, mb, ml]
    const left = margins[3]
    const bottom = margins[2]
    const toPaper: InsertProps = { name: '', position: [left, bottom, 0], scale: [k, k, k], rotation: 0 }
    const spec: DxfLayoutSpec = { name, width: swap ? b : a, height: swap ? a : b, margins, entities: [], viewports: [] }
    for (const it of items) {
      if (!it.viewport) {
        place(it, toPaper, spec.entities)
        continue
      }
      if (it === sheet) continue
      const v = it.viewport.codes
      const [w, h, vh] = [num(v, 40, 0), num(v, 41, 0), num(v, 45, 0)]
      if (!(w > 0 && h > 0 && vh > 0)) continue
      const { az, el, right, up } = viewBasis([num(v, 16, 0), num(v, 26, 0), num(v, 36, 1)])
      const [cx, cy] = [num(v, 12, 0), num(v, 22, 0)]
      const t: Vec3 = [num(v, 17, 0), num(v, 27, 0), num(v, 37, 0)]
      const status = num(v, 90, 0)
      spec.viewports.push({
        layerName: str(v, 8) ?? '0',
        center: [num(v, 10) * k + left, num(v, 20) * k + bottom, 0],
        width: w * k,
        height: h * k,
        target: [0, 1, 2].map((i) => t[i] + cx * right[i] + cy * up[i]) as Vec3,
        az,
        el,
        mmPerUnit: (h * k) / vh,
        locked: (status & 16384) !== 0,
        on: (status & 131072) === 0,
        frozenLayers: v.flatMap(([code, h]) => (code === 331 ? (layerNames.get(h.trim().toUpperCase()) ?? []) : [])),
      })
    }
    if (spec.entities.length || spec.viewports.length) out.push(spec)
  }
  return out
}

function hatchSpec(rec: Rec): { type: EntityType; props: EntityProps } | null {
  const h = parseHatch(rec.codes)
  return h ? { type: 'HATCH', props: h } : null
}

/** Devuelve {corner,width,height} si los vértices forman un rectángulo alineado a los ejes; si no, null. */
function asRectangle(verts: Vec3[]): RectangleProps | null {
  if (verts.length !== 4) return null
  const xs = verts.map((v) => v[0])
  const ys = verts.map((v) => v[1])
  const minX = Math.min(...xs)
  const maxX = Math.max(...xs)
  const minY = Math.min(...ys)
  const maxY = Math.max(...ys)
  const w = maxX - minX
  const h = maxY - minY
  if (w <= 1e-9 || h <= 1e-9) return null
  const corners = [
    [minX, minY],
    [maxX, minY],
    [maxX, maxY],
    [minX, maxY],
  ]
  // Cada vértice debe coincidir con una esquina distinta (en cualquier orden de recorrido).
  const eps = 1e-6 * Math.max(w, h)
  const used = new Set<number>()
  for (const [vx, vy] of verts) {
    const i = corners.findIndex(([cx, cy], k) => !used.has(k) && Math.abs(cx - vx) <= eps && Math.abs(cy - vy) <= eps)
    if (i < 0) return null
    used.add(i)
  }
  return { corner: [minX, minY, verts[0][2]], width: w, height: h }
}

/** Extrusión (210/220/230) de un registro; +Z si no está. */
function extrusionOf(c: Rec['codes']): Vec3 {
  return [num(c, 210, 0), num(c, 220, 0), num(c, 230, 1)]
}

/** Polilínea plana (LWPOLYLINE o POLYLINE 2D): vértices en el OCS de `normal`, con bulges y anchos. */
function planarPolyline(verts: Vec3[], bulges: number[], widths: Array<[number, number]>, closed: boolean, normal: Vec3): { type: EntityType; props: EntityProps } {
  const wide = widths.some(([a, b]) => a > 0 || b > 0)
  const curved = bulges.some((b) => isFinite(b) && Math.abs(b) > 1e-12)
  const plan = isWorldExtrusion(normal)
  // Un polígono cerrado de 4 vértices rectos alineado a los ejes (en planta) vuelve a ser RECTANGLE.
  if (closed && !curved && plan && !wide) {
    const rect = asRectangle(verts)
    if (rect) return { type: 'RECTANGLE', props: rect }
  }
  // Vértices del OCS al mundo.
  const world = plan ? verts : verts.map((v) => fromOcs(v, normal))
  return { type: 'POLYLINE', props: { vertices: world, closed, ...(curved ? { bulges } : {}), ...(plan ? {} : { normal }), ...(wide ? { widths } : {}) } }
}

/** Puntos (x, y, z) de los códigos `code`, `code + 10`, `code + 20` en el orden en que aparecen. */
function triples(c: Array<[number, string]>, code: number): Vec3[] {
  const out: Vec3[] = []
  for (let i = 0; i < c.length; i++) {
    if (c[i][0] !== code) continue
    const y = c[i + 1]?.[0] === code + 10 ? Number(c[i + 1][1]) : 0
    const z = c[i + 2]?.[0] === code + 20 ? Number(c[i + 2][1]) : 0
    out.push([Number(c[i][1]), y, z])
  }
  return out
}

/**
 * MESH (malla de subdivisión): 92 = cantidad de vértices (10/20/30 a continuación); 93 = largo de la lista de caras,
 * que siguen como 90: cantidad de vértices de la cara y sus índices. Se trae la malla base (sin subdividir).
 */
function subdivisionMesh(c: Array<[number, string]>): { type: EntityType; props: EntityProps } | null {
  const iv = c.findIndex(([k]) => k === 92)
  if (iv < 0) return null
  const nv = Number(c[iv][1])
  const if93 = c.findIndex(([k], j) => j > iv && k === 93)
  if (if93 < 0) return null
  const vertices = triples(c.slice(iv + 1, if93), 10).slice(0, nv)
  const total = Number(c[if93][1])
  const list: number[] = []
  for (let j = if93 + 1; j < c.length && list.length < total; j++) if (c[j][0] === 90) list.push(Number(c[j][1]))
  const faces: number[][] = []
  for (let j = 0; j < list.length; ) {
    const k = list[j++]
    const f = list.slice(j, j + k)
    j += k
    if (f.length >= 3 && f.every((x) => x >= 0 && x < vertices.length)) faces.push(f)
  }
  return faces.length ? { type: 'MESH3D', props: { vertices, faces } as EntityProps } : null
}

/**
 * POLYLINE "pesada" (con VERTEX): según su 70, malla de caras (polyface, 64), malla de M×N vértices (16), polilínea
 * 3D (8) o polilínea 2D con curvas y anchos. Las mallas pasan a MESH3D; las polilíneas, a POLYLINE.
 */
function heavyPolyline(rec: Rec): { type: EntityType; props: EntityProps } | null {
  const c = rec.codes
  const flags = num(c, 70, 0)
  const vs = (rec.children ?? []).filter((v) => v.type === 'VERTEX')
  const vflag = (v: Rec) => num(v.codes, 70, 0)
  const at = (v: Rec): Vec3 => [num(v.codes, 10), num(v.codes, 20), num(v.codes, 30)]
  if (flags & 64) {
    // Primero los vértices (128 + 64); después las caras (sólo 128) con 71–74: índices desde 1, negativo = arista oculta.
    const vertices = vs.filter((v) => (vflag(v) & 192) === 192).map(at)
    const faces: number[][] = []
    // Una cara en abanico (la que cierra la anterior y la primera de ésta, ocultas, desde la misma esquina) vuelve a ser
    // un polígono, como la escriben Cota y otros programas para las de más de 4 esquinas.
    let open = false
    for (const v of vs) {
      if ((vflag(v) & 192) !== 128) continue
      const raw = [71, 72, 73, 74].map((k) => num(v.codes, k, 0)).filter((i) => i !== 0 && Math.abs(i) <= vertices.length)
      if (raw.length < 3) continue
      const idx = raw.map((i) => Math.abs(i) - 1)
      const prev = faces.at(-1)
      if (open && prev && raw[0] < 0 && prev[0] === idx[0] && prev.at(-1) === idx[1]) prev.push(...idx.slice(2))
      else faces.push(idx)
      open = raw.at(-1)! < 0
    }
    return faces.length ? { type: 'MESH3D', props: { vertices, faces } as EntityProps } : null
  }
  if (flags & 16) {
    // M filas de N vértices (71, 72); cerrada en M (bit 1) o en N (bit 32).
    const m = num(c, 71, 0)
    const n = num(c, 72, 0)
    const vertices = vs.map(at)
    if (m < 2 || n < 2 || vertices.length < m * n) return null
    const cm = (flags & 1) !== 0
    const cn = (flags & 32) !== 0
    const faces: number[][] = []
    for (let i = 0; i < (cm ? m : m - 1); i++)
      for (let j = 0; j < (cn ? n : n - 1); j++) {
        const i2 = (i + 1) % m
        const j2 = (j + 1) % n
        faces.push([i * n + j, i * n + j2, i2 * n + j2, i2 * n + j])
      }
    return { type: 'MESH3D', props: { vertices: vertices.slice(0, m * n), faces } as EntityProps }
  }
  const closed = (flags & 1) !== 0
  // Los vértices de control de un ajuste spline (16) no se dibujan: sí los que genera el ajuste.
  const pts = vs.filter((v) => !(vflag(v) & 16))
  if (pts.length < 2) return null
  if (flags & 8) return { type: 'POLYLINE', props: { vertices: pts.map(at), closed } as EntityProps }
  // 2D: en el OCS de la extrusión, a la elevación del POLYLINE (su 30).
  const z = num(c, 30, 0)
  const sw = num(c, 40, 0)
  const ew = num(c, 41, 0)
  return planarPolyline(
    pts.map((v) => [num(v.codes, 10), num(v.codes, 20), z] as Vec3),
    pts.map((v) => num(v.codes, 42, 0)),
    pts.map((v) => [num(v.codes, 40, sw), num(v.codes, 41, ew)] as [number, number]),
    closed,
    extrusionOf(c),
  )
}

function parseEntity(rec: Rec): { type: EntityType; props: EntityProps } | null {
  const c = rec.codes
  switch (rec.type) {
    case 'POINT':
      return { type: 'POINT', props: { position: [num(c, 10), num(c, 20), num(c, 30)] } }
    case 'LINE':
      return {
        type: 'LINE',
        props: {
          start: [num(c, 10), num(c, 20), num(c, 30)],
          end: [num(c, 11), num(c, 21), num(c, 31)],
        },
      }
    case 'CIRCLE': {
      // Centro en el OCS de la extrusión.
      const normal = extrusionOf(c)
      return {
        type: 'CIRCLE',
        props: { center: fromOcs([num(c, 10), num(c, 20), num(c, 30)], normal), radius: num(c, 40), normal },
      }
    }
    case 'ARC': {
      const normal = extrusionOf(c)
      const rad = (code: number) => normAngle(angleFromOcs((num(c, code) * Math.PI) / 180, normal))
      return {
        type: 'ARC',
        props: { center: fromOcs([num(c, 10), num(c, 20), num(c, 30)], normal), radius: num(c, 40), startAngle: rad(50), endAngle: rad(51), normal },
      }
    }
    case 'ELLIPSE': {
      const startParam = num(c, 41, 0)
      const endParam = num(c, 42, Math.PI * 2)
      const full = Math.abs(endParam - startParam - Math.PI * 2) < 1e-9
      return {
        type: 'ELLIPSE',
        props: {
          center: [num(c, 10), num(c, 20), num(c, 30)],
          major: [num(c, 11), num(c, 21), num(c, 31)],
          ratio: num(c, 40, 1),
          normal: [num(c, 210, 0), num(c, 220, 0), num(c, 230, 1)],
          // Sólo se guardan los parámetros si recortan la elipse (así los dibujos previos no cambian).
          ...(full ? {} : { startParam, endParam }),
        },
      }
    }
    case 'TEXT': {
      // Punto de la línea base: 10/20/30, o el de alineación 11/21/31 si el texto está justificado (72/73).
      const normal = extrusionOf(c)
      const h72 = num(c, 72)
      const v73 = num(c, 73)
      const aligned = (h72 === 1 || h72 === 2 || h72 === 4 || v73 > 0) && c.some(([code]) => code === 11)
      const height = num(c, 40, 2.5)
      const props: TextProps = {
        position: fromOcs(aligned ? [num(c, 11), num(c, 21), num(c, 31)] : [num(c, 10), num(c, 20), num(c, 30)], normal),
        text: decodeTextCodes(str(c, 1) ?? ''),
        height,
        rotation: angleFromOcs((num(c, 50) * Math.PI) / 180, normal),
        justify: aligned && (h72 === 1 || h72 === 4) ? 'center' : aligned && h72 === 2 ? 'right' : 'left',
        normal,
        kind: 'text',
        // El ancho propio del texto (41) manda sobre el de su estilo.
        ...(() => {
          const st = styleOf(c)
          return lookProps(st.look, c.some(([code]) => code === 41) ? num(c, 41, 1) || 1 : st.widthFactor)
        })(),
      }
      // Arriba (73 = 3) o al medio (73 = 2, o 72 = 4 "Middle") del alto: se baja a la línea base.
      const down = !aligned ? 0 : v73 === 3 ? height : v73 === 2 || h72 === 4 ? height / 2 : 0
      if (down) {
        const { v } = textAxes(props)
        props.position = [0, 1, 2].map((i) => props.position[i] - v[i] * down) as Vec3
      }
      return { type: 'TEXT', props }
    }
    case 'MTEXT': {
      // El texto de MTEXT puede venir partido en códigos 3 (continuación) + 1 (final); \P = salto.
      const raw = c.filter(([code]) => code === 3 || code === 1).map(([, v]) => v).join('')
      const j71 = num(c, 71) || 1
      const text = decodeTextCodes(plainMtext(raw))
      // El formato del comienzo (fuente, alto, ancho) vale para todo el texto; si no, el del estilo.
      const lead = mtextLead(raw)
      const st = styleOf(c)
      const leadLook = lead.font ? fontLook(lead.font) : null
      const look: FontLook = leadLook ? { ...leadLook, bold: lead.bold || leadLook.bold, italic: lead.italic || leadLook.italic } : st.look
      const height = (lead.height ?? num(c, 40, 2.5)) * (lead.heightScale ?? 1)
      const rotation = c.some(([code]) => code === 50) || !c.some(([code]) => code === 11) ? (num(c, 50) * Math.PI) / 180 : Math.atan2(num(c, 21), num(c, 11, 1))
      const props: TextProps = {
        position: [num(c, 10), num(c, 20), num(c, 30)],
        text,
        height,
        rotation,
        justify: (['left', 'center', 'right'] as const)[(j71 - 1) % 3],
        normal: extrusionOf(c),
        kind: 'mtext',
        ...lookProps(look, st.widthFactor * (lead.width ?? 1)),
        // Interlineado del CAD clásico: 5/3 del alto por el factor del texto (44).
        lineSpacing: Math.round(((num(c, 44, 1) || 1) * 5000) / 3) / 1000,
      }
      const runs = textRuns(raw, num(c, 40, 2.5), height, text)
      if (runs) {
        props.runs = runs
        delete props.stroke // con formato propio se dibuja como texto con sus fuentes
      }
      // Sangría del párrafo (`\pxi…,l…;` al principio, en altos de texto): corre el texto alineado a la izquierda. La del
      // primer renglón sólo cuenta si hay uno (el rótulo de una celda); el margen izquierdo, siempre.
      const indent = mtextIndent(raw)
      if (props.justify === 'left' && (indent.first || indent.left)) {
        const k = (text.includes('\n') ? indent.left : indent.first + indent.left) * height
        const { u } = textAxes(props)
        props.position = [0, 1, 2].map((i) => props.position[i] + u[i] * k) as Vec3
      }
      // Anclado al medio o abajo (71 = 4…9): el punto de Cota es el de arriba.
      const row = Math.floor((j71 - 1) / 3)
      if (row > 0) {
        const up = (text.split('\n').length * height * lineSpacingOf(props) * row) / 2
        const { v } = textAxes(props)
        props.position = [0, 1, 2].map((i) => props.position[i] + v[i] * up) as Vec3
      }
      return { type: 'TEXT', props }
    }
    case 'LWPOLYLINE': {
      const verts: Vec3[] = []
      const bulges: number[] = []
      const widths: Array<[number, number]> = []
      let x: number | null = null
      const z = num(c, 38) // elevación opcional
      const cw = num(c, 43, 0) // ancho constante
      for (const [code, val] of c) {
        if (code === 10) x = Number(val)
        else if (code === 20 && x !== null) {
          verts.push([x, Number(val), z])
          bulges.push(0)
          widths.push([cw, cw])
          x = null
        } else if (code === 42 && verts.length > 0) {
          // El bulge aparece después del vértice del que sale el tramo.
          bulges[verts.length - 1] = Number(val)
        } else if ((code === 40 || code === 41) && verts.length > 0) {
          widths[verts.length - 1][code - 40] = Number(val)
        }
      }
      return planarPolyline(verts, bulges, widths, (num(c, 70) & 1) !== 0, extrusionOf(c))
    }
    case 'POLYLINE':
      return heavyPolyline(rec)
    case '3DFACE': {
      // Cara 3D de 3 o 4 esquinas (la 4ª repite la 3ª en un triángulo): una malla de una cara.
      const pts = [0, 1, 2, 3].map((i) => [num(c, 10 + i), num(c, 20 + i), num(c, 30 + i)] as Vec3)
      const tri = pts[3].every((v, k) => Math.abs(v - pts[2][k]) < 1e-12)
      return { type: 'MESH3D', props: { vertices: tri ? pts.slice(0, 3) : pts, faces: [tri ? [0, 1, 2] : [0, 1, 2, 3]] } as EntityProps }
    }
    case 'SOLID':
    case 'TRACE': {
      // Relleno 2D de 3 o 4 esquinas en el OCS, en orden "de moño" (1-2-3 y 2-3-4): el contorno es 1, 2, 4, 3.
      const n = extrusionOf(c)
      const q = [0, 1, 2, 3].map((i) => fromOcs([num(c, 10 + i), num(c, 20 + i), num(c, 30 + i)], n))
      const tri = q[3].every((v, k) => Math.abs(v - q[2][k]) < 1e-12)
      const ring = tri ? [q[0], q[1], q[2]] : [q[0], q[1], q[3], q[2]]
      return {
        type: 'HATCH',
        props: { loops: [{ vertices: ring }], pattern: 'SOLID', scale: 1, angle: 0, origin: ring[0], island: 'outer', ...(isWorldExtrusion(n) ? {} : { normal: n }) } as EntityProps,
      }
    }
    case 'MESH':
      return subdivisionMesh(c)
    case 'LEADER': {
      // Directriz del formato viejo: sus vértices como polilínea (la flecha no se dibuja).
      const vertices = triples(c, 10)
      return vertices.length >= 2 ? { type: 'POLYLINE', props: { vertices, closed: false } as EntityProps } : null
    }
    case 'SPLINE': {
      // Puntos de control (10/20/30) o, si la curva se definió por los puntos por donde pasa, ésos (11/21/31): así
      // la guardan algunos programas y el lector de DWG, sin los de control. Cota dibuja la curva pasando por ellos.
      const points = (base: number): Vec3[] => {
        const out: Vec3[] = []
        let x: number | null = null
        let y: number | null = null
        const flush = (z = 0) => {
          if (x !== null && y !== null) out.push([x, y, z])
          x = y = null
        }
        for (const [code, val] of c) {
          if (code === base) {
            flush()
            x = Number(val)
          } else if (code === base + 10) y = Number(val)
          else if (code === base + 20) flush(Number(val))
        }
        flush()
        return out
      }
      const cps = points(10)
      const degree = num(c, 71, 3)
      // Con nudos, los 10/20/30 son de control: la curva real se evalúa y se guardan sus puntos de paso.
      const values = (code: number) => c.filter(([k]) => k === code).map(([, v]) => Number(v))
      const real = cps.length >= 2 ? dxfSplineThroughPoints(degree, cps, values(40), values(41)) : null
      if (real === 'polyline') return { type: 'POLYLINE', props: { vertices: cps, closed: false } as EntityProps }
      return { type: 'SPLINE', props: { controlPoints: real ?? (cps.length >= 2 ? cps : points(11)), degree } }
    }
    default:
      return null
  }
}
