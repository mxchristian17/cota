/**
 * Estructura R2000 del DXF que escribe Cota: handles, dueños, la tabla BLOCK_RECORD, la sección BLOCKS y los
 * diccionarios y LAYOUT de OBJECTS. Los escritores de cada entidad (`dxf.ts`) no saben de handles: `ownedRecords` se
 * los agrega a todo el texto de un espacio de una vez.
 */

import { withSubclasses } from './dxfSubclass'

const p = (code: number, val: string | number): string => `${code}\n${val}\n`

/** Handles hexadecimales en orden; los primeros quedan libres (el CAD clásico reserva los bajos para lo fijo). */
export class Handles {
  private next: number

  constructor(start = 0x20) {
    this.next = start
  }

  take(): string {
    return (this.next++).toString(16).toUpperCase()
  }

  /** `$HANDSEED`: el siguiente libre, mayor que todos los usados. */
  get seed(): string {
    return this.next.toString(16).toUpperCase()
  }
}

/** Nombre de capa, bloque o estilo sin los caracteres que el formato no admite. */
// eslint-disable-next-line no-control-regex
export const dxfName = (s: string): string => s.replace(/[<>/\\":;?*=`,\u0000-\u001f]/g, '_').trim() || '_'

/** Encabezado de una tabla o de un registro de ella: handle, dueño y subclases. */
const table = (name: string, handle: string, count: number): string => p(0, 'TABLE') + p(2, name) + p(5, handle) + p(330, 0) + p(100, 'AcDbSymbolTable') + p(70, count)
const RECORD: Record<string, string> = { VPORT: 'AcDbViewportTableRecord', LTYPE: 'AcDbLinetypeTableRecord', LAYER: 'AcDbLayerTableRecord', STYLE: 'AcDbTextStyleTableRecord', APPID: 'AcDbRegAppTableRecord', DIMSTYLE: 'AcDbDimStyleTableRecord' }
export const recordHead = (type: string, handle: string, owner: string): string =>
  p(0, type) + p(type === 'DIMSTYLE' ? 105 : 5, handle) + p(330, owner) + p(100, 'AcDbSymbolTableRecord') + p(100, RECORD[type])

/** Una tabla entera, con sus registros ya escritos. */
export function symbolTable(name: string, handle: string, records: string[]): string {
  return table(name, handle, records.length) + (name === 'DIMSTYLE' ? p(100, 'AcDbDimStyleTable') : '') + records.join('') + p(0, 'ENDTAB')
}

/** VPORT `*Active`: la vista en planta que muestra `box` (sin dibujo, una hoja A3). */
export function activeViewport(handle: string, owner: string, box: { min: number[]; max: number[] } | null): string {
  const [x0, y0, x1, y1] = box ? [box.min[0], box.min[1], box.max[0], box.max[1]] : [0, 0, 420, 297]
  const aspect = 1.6
  const height = Math.max(y1 - y0, (x1 - x0) / aspect, 1e-3) * 1.1
  let s = recordHead('VPORT', handle, owner) + p(2, '*Active') + p(70, 0) + p(10, 0) + p(20, 0) + p(11, 1) + p(21, 1) + p(12, (x0 + x1) / 2) + p(22, (y0 + y1) / 2)
  s += p(13, 0) + p(23, 0) + p(14, 10) + p(24, 10) + p(15, 10) + p(25, 10) + p(16, 0) + p(26, 0) + p(36, 1) + p(17, 0) + p(27, 0) + p(37, 0)
  s += p(40, height) + p(41, aspect) + p(42, 50) + p(43, 0) + p(44, 0) + p(50, 0) + p(51, 0) + p(71, 0) + p(72, 1000) + p(73, 1) + p(74, 3) + p(75, 0) + p(76, 0) + p(77, 0) + p(78, 0)
  return s + p(281, 0) + p(65, 0) + p(146, 0)
}

/** Clases que no son del formato base: sin declararlas, el que abre el archivo no reconoce sus objetos. */
const CLASSES: Record<string, [string, string, number, number]> = {
  ACDBDICTIONARYWDFLT: ['AcDbDictionaryWithDefault', 'ObjectDBX Classes', 0, 0],
  ACDBPLACEHOLDER: ['AcDbPlaceHolder', 'ObjectDBX Classes', 0, 0],
  LAYOUT: ['AcDbLayout', 'ObjectDBX Classes', 0, 0],
  IMAGE: ['AcDbRasterImage', 'ISM', 127, 1],
  IMAGEDEF: ['AcDbRasterImageDef', 'ISM', 0, 0],
  IMAGEDEF_REACTOR: ['AcDbRasterImageDefReactor', 'ISM', 1, 0],
  WIPEOUT: ['AcDbWipeout', 'WipeOut', 127, 1],
}
/** Sección CLASSES con las clases que aparecen en `body` (el resto del archivo). */
export function classesSection(body: string): string {
  let out = p(0, 'SECTION') + p(2, 'CLASSES')
  for (const [name, [cpp, app, flags, entity]] of Object.entries(CLASSES)) {
    const count = body.split(`\n0\n${name}\n`).length - 1
    if (count) out += p(0, 'CLASS') + p(1, name) + p(2, cpp) + p(3, app) + p(90, flags) + p(91, count) + p(280, 0) + p(281, entity)
  }
  return out + p(0, 'ENDSEC')
}

/**
 * Agrega a cada record de `text` (el contenido de un bloque o de ENTITIES) su handle (5) y su dueño (330) y, en el
 * espacio papel, `67 1`. Los ATTRIB y el SEQEND que siguen a un INSERT, y los VERTEX y el SEQEND que siguen a un
 * POLYLINE, son de ese INSERT o POLYLINE (así los registra el lector DWG); el resto, de `owner`. Con `subclasses`, cada
 * entidad lleva además sus marcas de subclase. `images` junta el handle de cada IMAGE por el de su reactor (360).
 */
export function ownedRecords(text: string, owner: string, handles: Handles, opts: { paper?: boolean; subclasses?: boolean; images?: Map<string, string> } = {}): string {
  const lines = text.split('\n')
  const parts: string[] = []
  let parent: string | null = null
  let openHandle = ''
  /** La entidad que se está leyendo, con sus grupos todavía sin escribir. */
  let open: { type: string; codes: Array<[number, string]> } | null = null
  const flush = () => {
    if (open) for (const [k, v] of withSubclasses(open.type, open.codes, opts.paper)) parts.push(String(k), v)
    open = null
  }
  for (let i = 0; i + 1 < lines.length; i += 2) {
    if (opts.subclasses && lines[i] !== '0' && open) {
      open.codes.push([Number(lines[i]), lines[i + 1]])
      if (open.type === 'IMAGE' && lines[i] === '360') opts.images?.set(lines[i + 1], openHandle)
      continue
    }
    if (opts.subclasses) flush()
    parts.push(lines[i], lines[i + 1])
    if (lines[i].trim() !== '0') continue
    const type = lines[i + 1].trim()
    const h = handles.take()
    const sub = parent !== null && (type === 'ATTRIB' || type === 'VERTEX' || type === 'SEQEND')
    parts.push('5', h, '330', sub ? parent! : owner)
    if (opts.subclasses) {
      open = { type, codes: [] }
      openHandle = h
    } else if (opts.paper) parts.push('67', '1')
    if (type === 'SEQEND') parent = null
    else if (type === 'INSERT' || type === 'POLYLINE') parent = h
    else if (!sub) parent = null
  }
  flush()
  return parts.length ? parts.join('\n') + '\n' : ''
}

/** Un bloque de la sección BLOCKS: un espacio (`*Model_Space`, `*Paper_Space…`), uno de Cota o el de una cota. */
export interface DxfBlockOut {
  name: string
  /** Banderas del BLOCK (70): 1 anónimo, 2 con atributos variables, 4 referencia externa, 8 superpuesta. */
  flags: number
  /** Ruta de la referencia externa (1), con las banderas 4/8. */
  xrefPath?: string
  /** Contenido ya escrito (sin handles: se agregan al armar la sección). */
  body: string
  /** Contenido del espacio papel (67 = 1). */
  paper?: boolean
  /** Handle del LAYOUT de un espacio (340 del BLOCK_RECORD). */
  layout?: string
}

/** Handles de cada BLOCK_RECORD, por nombre, para usarlos como dueños antes de escribir la tabla. */
export function blockRecordHandles(blocks: DxfBlockOut[], handles: Handles): Map<string, string> {
  return new Map(blocks.map((b) => [b.name, handles.take()]))
}

/** Tabla BLOCK_RECORD: un registro por bloque, con su LAYOUT si es un espacio. */
export function blockRecordTable(blocks: DxfBlockOut[], records: Map<string, string>, handles: Handles): string {
  const own = handles.take()
  let out = table('BLOCK_RECORD', own, blocks.length)
  for (const b of blocks) {
    out += p(0, 'BLOCK_RECORD') + p(5, records.get(b.name)!) + p(330, own) + p(100, 'AcDbSymbolTableRecord') + p(100, 'AcDbBlockTableRecord') + p(2, b.name)
    if (b.layout) out += p(340, b.layout)
    out += p(70, 0) + p(280, 1) + p(281, 0)
  }
  return out + p(0, 'ENDTAB')
}

/** Sección BLOCKS: cada BLOCK, su contenido (con handles y dueño) y su ENDBLK. */
export function blocksSection(blocks: DxfBlockOut[], records: Map<string, string>, handles: Handles, opts: { subclasses?: boolean; images?: Map<string, string> } = {}): string {
  let out = p(0, 'SECTION') + p(2, 'BLOCKS')
  for (const b of blocks) {
    const rec = records.get(b.name)!
    const paper = b.paper ? p(67, 1) : ''
    out += p(0, 'BLOCK') + p(5, handles.take()) + p(330, rec) + p(100, 'AcDbEntity') + paper + p(8, '0') + p(100, 'AcDbBlockBegin')
    out += p(2, b.name) + p(70, b.flags) + p(10, 0) + p(20, 0) + p(30, 0) + p(3, b.name) + p(1, b.xrefPath ?? '')
    out += ownedRecords(b.body, rec, handles, { ...opts, paper: b.paper })
    out += p(0, 'ENDBLK') + p(5, handles.take()) + p(330, rec) + p(100, 'AcDbEntity') + paper + p(8, '0') + p(100, 'AcDbBlockEnd')
  }
  return out + p(0, 'ENDSEC')
}

/** Hoja del DXF: papel como se ve (mm), márgenes [arriba, derecha, abajo, izquierda] y opciones de ploteo. */
export interface DxfLayoutOut {
  name: string
  /** Handle del LAYOUT (lo apunta el 340 de su BLOCK_RECORD). */
  handle: string
  /** Nombre de su espacio (`*Model_Space`, `*Paper_Space…`). */
  block: string
  width: number
  height: number
  margins: [number, number, number, number]
  /** Orden de la pestaña (0 = Model). */
  order: number
  /** Banderas de ploteo (70 de AcDbPlotSettings) y hoja de estilos (7). */
  plotFlags: number
  styleSheet: string
  /** Handle del viewport de la propia hoja (331), si tiene. */
  viewport?: string
}

/** LAYOUT: configuración de ploteo (papel, márgenes en mm) y su espacio. Las coordenadas van desde el área imprimible. */
function layoutObject(l: DxfLayoutOut, dict: string, record: string): string {
  const [top, right, bottom, left] = l.margins
  let out = p(0, 'LAYOUT') + p(5, l.handle) + p(102, '{ACAD_REACTORS') + p(330, dict) + p(102, '}') + p(330, dict)
  out += p(100, 'AcDbPlotSettings') + p(1, '') + p(2, 'none_device') + p(4, '') + p(6, '')
  out += p(40, left) + p(41, bottom) + p(42, right) + p(43, top) + p(44, l.width) + p(45, l.height)
  out += p(46, 0) + p(47, 0) + p(48, 0) + p(49, 0) + p(140, 0) + p(141, 0) + p(142, 1) + p(143, 1)
  out += p(70, l.plotFlags) + p(72, 1) + p(73, 0) + p(74, 5) + p(7, l.styleSheet) + p(75, 16) + p(147, 1) + p(148, 0) + p(149, 0)
  out += p(100, 'AcDbLayout') + p(1, l.name) + p(70, 1) + p(71, l.order)
  out += p(10, -left) + p(20, -bottom) + p(11, l.width - left) + p(21, l.height - bottom)
  out += p(12, 0) + p(22, 0) + p(32, 0) + p(14, 0) + p(24, 0) + p(34, 0) + p(15, 0) + p(25, 0) + p(35, 0) + p(146, 0)
  out += p(13, 0) + p(23, 0) + p(33, 0) + p(16, 1) + p(26, 0) + p(36, 0) + p(17, 0) + p(27, 1) + p(37, 0) + p(76, 0)
  out += p(330, record)
  if (l.viewport) out += p(331, l.viewport)
  return out
}

/**
 * Sección OBJECTS: diccionario raíz (sin dueño) con `ACAD_LAYOUT`, que nombra cada LAYOUT, y lo que agreguen los
 * escritores (`extra`, p. ej. las definiciones de imagen).
 */
export function objectsSection(layouts: DxfLayoutOut[], records: Map<string, string>, handles: Handles, extra = '', strict?: { plotStyle: string; images: Array<{ name: string; handle: string }>; imageDict: string }): string {
  const root = handles.take()
  const dict = handles.take()
  // Los diccionarios que un lector estricto espera en la raíz: grupos, configuraciones de ploteo, el estilo de
  // ploteo «Normal» que nombran las capas (390) y las definiciones de imagen.
  const dictionary = (h: string, items: Array<[string, string]>) => p(0, 'DICTIONARY') + p(5, h) + p(330, root) + p(100, 'AcDbDictionary') + p(281, 1) + items.map(([n, x]) => p(3, n) + p(350, x)).join('')
  const more: Array<[string, string]> = []
  let extras = ''
  if (strict) {
    const [groups, plots, styles] = [handles.take(), handles.take(), handles.take()]
    more.push(['ACAD_GROUP', groups], ['ACAD_PLOTSETTINGS', plots], ['ACAD_PLOTSTYLENAME', styles])
    extras += dictionary(groups, []) + dictionary(plots, [])
    extras += p(0, 'ACDBDICTIONARYWDFLT') + p(5, styles) + p(330, root) + p(100, 'AcDbDictionary') + p(281, 1) + p(3, 'Normal') + p(350, strict.plotStyle) + p(100, 'AcDbDictionaryWithDefault') + p(340, strict.plotStyle)
    extras += p(0, 'ACDBPLACEHOLDER') + p(5, strict.plotStyle) + p(330, styles)
    if (strict.images.length) {
      more.push(['ACAD_IMAGE_DICT', strict.imageDict])
      extras += dictionary(strict.imageDict, strict.images.map((x) => [x.name, x.handle]))
    }
  }
  let out = p(0, 'SECTION') + p(2, 'OBJECTS')
  out += p(0, 'DICTIONARY') + p(5, root) + p(330, 0) + p(100, 'AcDbDictionary') + p(281, 1) + p(3, 'ACAD_LAYOUT') + p(350, dict) + more.map(([n, h]) => p(3, n) + p(350, h)).join('')
  out += p(0, 'DICTIONARY') + p(5, dict) + p(102, '{ACAD_REACTORS') + p(330, root) + p(102, '}') + p(330, root) + p(100, 'AcDbDictionary') + p(281, 1)
  for (const l of layouts) out += p(3, l.name) + p(350, l.handle)
  for (const l of layouts) out += layoutObject(l, dict, records.get(l.block)!)
  return out + extras + extra + p(0, 'ENDSEC')
}
