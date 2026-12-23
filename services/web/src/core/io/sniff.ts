import { DRAWING_EXT, DRAWING_EXTS, extensionOf } from './paths'

/**
 * Qué hay de verdad en un archivo, sin mirar su extensión: un dibujo guardado con otra extensión (al bajarlo,
 * el navegador deja cambiarla) abría en blanco como si fuera un DXF vacío.
 */
export type FileContent = 'drawing' | 'dxf' | 'dwg' | 'step' | 'unknown'

/** Cuánto se mira del comienzo: alcanza para las marcas de los formatos, también con comentarios adelante. */
export const SNIFF_BYTES = 65_536

const BINARY_DXF = 'AutoCAD Binary DXF'

export function sniffContent(head: Uint8Array): FileContent {
  const text = new TextDecoder().decode(head.subarray(0, SNIFF_BYTES)) // saca también la marca BOM
  if (/^AC\d{4}/.test(text)) return 'dwg'
  if (text.startsWith(BINARY_DXF)) return 'dxf'
  if (/^\s*ISO-10303-21\s*;/.test(text)) return 'step'
  // Un dibujo empieza con su versión de esquema (`toJSON`); otro JSON (una plantilla, un tema) no es un dibujo.
  if (/^\s*\{\s*"schemaVersion"\s*:/.test(text)) return 'drawing'
  // DXF de texto: pares código/valor con al menos una sección (los comentarios 999 pueden ir antes).
  if (/^\s*\d+[ \t]*\r?\n/.test(text) && /(^|\n)[ \t]*0[ \t]*\r?\n[ \t]*SECTION[ \t]*(\r?\n|$)/.test(text)) return 'dxf'
  return 'unknown'
}

const EXT: Record<Exclude<FileContent, 'unknown'>, string> = { drawing: DRAWING_EXT, dxf: '.dxf', dwg: '.dwg', step: '.step' }
/** Extensiones que ya le corresponden a cada contenido (no hay nada que avisar). */
const FITS: Record<Exclude<FileContent, 'unknown'>, string[]> = { drawing: [...DRAWING_EXTS, '.bak', '.sv$'], dxf: ['.dxf'], dwg: ['.dwg'], step: ['.step', '.stp'] }
const WHAT: Record<Exclude<FileContent, 'unknown'>, string> = { drawing: `a drawing (${DRAWING_EXT})`, dxf: 'a DXF', dwg: 'a DWG', step: 'a STEP model' }

/**
 * Extensión con la que hay que leer un archivo y, si no es la de su nombre, el aviso para el usuario. Un contenido que
 * no se reconoce se lee por su extensión (y el lector de ese formato dirá si no lo entiende).
 */
export function readAs(fileName: string, head: Uint8Array): { ext: string; note?: string } {
  const ext = extensionOf(fileName)
  const content = sniffContent(head)
  if (content === 'unknown' || FITS[content].includes(ext)) return { ext }
  const how = content === 'drawing' && (ext === '.dxf' || ext === '.dwg') ? ` To get a real ${ext.slice(1).toUpperCase()} of it, type SAVE and a name ending in ${ext}.` : ''
  return { ext: EXT[content], note: `"${fileName}" is not what its extension says: it contains ${WHAT[content]} and it was read as such.${how}` }
}

/** Comienzo de un archivo del navegador (o de una carpeta en memoria, que sólo da texto). */
export async function fileHead(f: { slice?: (a: number, b: number) => { arrayBuffer(): Promise<ArrayBuffer> }; text(): Promise<string> }): Promise<Uint8Array> {
  if (typeof f.slice === 'function') return new Uint8Array(await f.slice(0, SNIFF_BYTES).arrayBuffer())
  return new TextEncoder().encode((await f.text()).slice(0, SNIFF_BYTES))
}
