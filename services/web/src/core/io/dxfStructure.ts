/**
 * Estructura R2000 del DXF que escribe Cota: handles, dueños, la tabla BLOCK_RECORD, la sección BLOCKS y los
 * diccionarios y LAYOUT de OBJECTS. Los escritores de cada entidad (`dxf.ts`) no saben de handles: `ownedRecords` se
 * los agrega a todo el texto de un espacio de una vez.
 */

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

/**
 * Agrega a cada record de `text` (el contenido de un bloque o de ENTITIES) su handle (5) y su dueño (330) y, en el
 * espacio papel, `67 1`. Los ATTRIB y el SEQEND que siguen a un INSERT, y los VERTEX y el SEQEND que siguen a un
 * POLYLINE, son de ese INSERT o POLYLINE (así los registra el lector DWG); el resto, de `owner`.
 */
export function ownedRecords(text: string, owner: string, handles: Handles, opts: { paper?: boolean } = {}): string {
  const lines = text.split('\n')
  const parts: string[] = []
  let parent: string | null = null
  for (let i = 0; i + 1 < lines.length; i += 2) {
    parts.push(lines[i], lines[i + 1])
    if (lines[i].trim() !== '0') continue
    const type = lines[i + 1].trim()
    const h = handles.take()
    const sub = parent !== null && (type === 'ATTRIB' || type === 'VERTEX' || type === 'SEQEND')
    parts.push('5', h, '330', sub ? parent! : owner)
    if (opts.paper) parts.push('67', '1')
    if (type === 'SEQEND') parent = null
    else if (type === 'INSERT' || type === 'POLYLINE') parent = h
    else if (!sub) parent = null
  }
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
  const table = handles.take()
  let out = p(0, 'TABLE') + p(2, 'BLOCK_RECORD') + p(5, table) + p(330, 0) + p(100, 'AcDbSymbolTable') + p(70, blocks.length)
  for (const b of blocks) {
    out += p(0, 'BLOCK_RECORD') + p(5, records.get(b.name)!) + p(330, table) + p(100, 'AcDbSymbolTableRecord') + p(100, 'AcDbBlockTableRecord') + p(2, b.name)
    if (b.layout) out += p(340, b.layout)
    out += p(70, 0) + p(280, 1) + p(281, 0)
  }
  return out + p(0, 'ENDTAB')
}

/** Sección BLOCKS: cada BLOCK, su contenido (con handles y dueño) y su ENDBLK. */
export function blocksSection(blocks: DxfBlockOut[], records: Map<string, string>, handles: Handles): string {
  let out = p(0, 'SECTION') + p(2, 'BLOCKS')
  for (const b of blocks) {
    const rec = records.get(b.name)!
    const paper = b.paper ? p(67, 1) : ''
    out += p(0, 'BLOCK') + p(5, handles.take()) + p(330, rec) + p(100, 'AcDbEntity') + paper + p(8, '0') + p(100, 'AcDbBlockBegin')
    out += p(2, b.name) + p(70, b.flags) + p(10, 0) + p(20, 0) + p(30, 0) + p(3, b.name) + p(1, b.xrefPath ?? '')
    out += ownedRecords(b.body, rec, handles, { paper: b.paper })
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
export function objectsSection(layouts: DxfLayoutOut[], records: Map<string, string>, handles: Handles, extra = ''): string {
  const root = handles.take()
  const dict = handles.take()
  let out = p(0, 'SECTION') + p(2, 'OBJECTS')
  out += p(0, 'DICTIONARY') + p(5, root) + p(330, 0) + p(100, 'AcDbDictionary') + p(281, 1) + p(3, 'ACAD_LAYOUT') + p(350, dict)
  out += p(0, 'DICTIONARY') + p(5, dict) + p(102, '{ACAD_REACTORS') + p(330, root) + p(102, '}') + p(330, root) + p(100, 'AcDbDictionary') + p(281, 1)
  for (const l of layouts) out += p(3, l.name) + p(350, l.handle)
  for (const l of layouts) out += layoutObject(l, dict, records.get(l.block)!)
  return out + extra + p(0, 'ENDSEC')
}
