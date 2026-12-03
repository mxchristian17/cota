import type { DocumentModel } from '../core/document/DocumentModel'
import type { Entity } from '../core/document/types'
import type { ScriptResult } from '../core/commands/CommandEngine'
import { parseScript } from '../core/commands/script'
import type { Command } from '../core/commands/types'
import { SENSITIVE, commandIndex, tokenName } from './policy'

/**
 * Vista previa de un lote en *Ask*: una transacción que corre el lote sobre una copia del dibujo, anota lo
 * creado, cambiado y borrado, y vuelve al dibujo original intacto (los mismos objetos: la vista no rehace nada). De
 * la copia sólo quedan los objetos tocados, para dibujarlos como fantasma; el resto se descarta. Lo que vive fuera
 * del dibujo (deshacer, selección, guardado, sesión del motor) lo guarda y lo devuelve quien corre el lote (`hold`).
 */

/** Topes de la vista previa: por encima, el lote se muestra sólo como texto. */
export interface PreviewLimits {
  /** Entradas del lote. */
  inputs: number
  /** Objetos del dibujo (modelo, hojas y bloques): la copia pesaría demasiado. */
  objects: number
  /** Objetos creados o cambiados: más que esto no se dibuja como fantasma. */
  ghosts: number
}
export const PREVIEW_LIMITS: PreviewLimits = { inputs: 400, objects: 20000, ghosts: 2000 }
/** Tiempo máximo de la vista previa: un comando que espera un diálogo no la cuelga. */
export const PREVIEW_TIMEOUT_MS = 5000

/**
 * Comandos que no se prueban: actúan fuera del dibujo (archivos, impresión, portapapeles, cuenta), cambian la vista,
 * la UCS o los ajustes, abren diálogos o editores, o son del propio agente. Con uno de ellos el lote se muestra sólo
 * como texto, igual que con uno de la política de sensibles (`policy.ts`), que además los bloquea o pide OK siempre.
 */
export const NO_PREVIEW = new Set([
  'NEW', 'OPEN', 'OPENFOLDER', 'SAVE', 'SAVEAS', 'QSAVE', 'CLOSE', 'CLOUD', 'IMPORT', 'EXPORT', 'PLOT', 'PUBLISH', 'PAGESETUP',
  'TEMPLATE', 'PURGE', 'LOGIN', 'LOGOUT', 'DWGPROPS', 'XREF', 'IMAGE', 'SCRIPT', 'AGENT', 'COMPACT', 'PROMPT', 'AI', 'TRACEBACK',
  'HELP', 'DOCS', 'UNDO', 'U', 'REDO', 'CUTCLIP', 'COPYCLIP', 'COPYBASE', 'PASTECLIP', 'PASTEORIG', 'ZOOM', 'PAN', 'VIEW', 'PLAN',
  '3DORBIT', '3DFORBIT', '3DCORBIT', '3DPAN', '3DZOOM', 'PERSPECTIVE', 'ORTHOGRAPHIC', 'VPORTS', 'MVIEW', 'MSPACE', 'PSPACE',
  'VPMAX', 'VPMIN', 'VSCURRENT', 'SHADEMODE', 'FULLSCREEN', 'CLEANSCREENON', 'CLEANSCREENOFF', 'COMMANDLINE',
  'COMMANDLINEHIDE', 'NAVVCUBE', 'MOBILEVIEW', 'UCS', 'UCSICON', 'OPTIONS', 'OSNAP', 'GRID', 'SNAP', 'ORTHO', 'POLAR',
  'TOOLBAR', 'LAYOUT', 'BEDIT', 'BCLOSE', 'BSAVE', 'NOTE', 'ISOLATEOBJECTS', 'HIDEOBJECTS', 'UNISOLATEOBJECTS', 'LAYISO',
  'LAYUNISO', 'SETVAR', 'UNITS', 'FLATSHOT',
])

/** Lo que el lote haría: copias de lo creado y de lo cambiado (como quedaría) e ids de lo borrado. */
export interface PreviewCapture {
  created: Entity[]
  changed: Entity[]
  deleted: string[]
  /** Resultado del lote (si se cortaría, en qué entrada). */
  result: ScriptResult
}

export type BatchPreview = ({ kind: 'ghost' } & PreviewCapture) | { kind: 'text'; reason: string }

/** Lo que la vista previa necesita de quien corre los lotes (el store en la app, el motor en los tests). */
export interface PreviewTx {
  doc: DocumentModel
  /** Corre el lote sin dejar paso de deshacer ni salida en la línea de comandos. */
  run(script: string): Promise<ScriptResult>
  /** Guarda lo que vive fuera del dibujo y devuelve la función que lo deja como estaba. */
  hold(): () => void
  /** Hay un comando del usuario en curso (la vista previa no lo cancela). */
  busy?(): boolean
  /** Registro de comandos, para resolver alias (`EXP`, `PU`…) antes de decidir si se puede probar. */
  commands?(): readonly Command[]
}

/** Objetos del dibujo en todos los espacios (modelo, hojas y definiciones de bloque). */
export function drawingSize(doc: DocumentModel): number {
  return doc.modelEntities.length + doc.layouts.reduce((n, l) => n + l.entities.length, 0) + doc.blocks.reduce((n, b) => n + b.entities.length, 0)
}

/** Por qué un lote se muestra sólo como texto, o null si se puede probar. */
export function previewBlocker(script: string, doc: DocumentModel, limits: PreviewLimits = PREVIEW_LIMITS, commands: readonly Command[] = []): string | null {
  const inputs = parseScript(script)
  if (inputs.length > limits.inputs) return `The batch is too long to preview (${inputs.length} inputs).`
  const index = commandIndex(commands)
  const sensitive = inputs
    .map(tokenName)
    .flatMap((t) => [t, index.get(t) ?? t])
    .find((t) => NO_PREVIEW.has(t) || Object.hasOwn(SENSITIVE, t))
  if (sensitive) return `${sensitive} acts outside the drawing or on the view: no preview.`
  const size = drawingSize(doc)
  if (size > limits.objects) return `The drawing is too large to preview (${size} objects).`
  return null
}

/**
 * Firma para comparar un objeto con su copia. Los vértices y caras de las mallas se comparten entre el dibujo y la copia
 * y una edición reemplaza la lista entera: se comparan por identidad, sin escribirlos. Los píxeles, por su largo.
 */
const shared = new WeakMap<object, number>()
let sharedSeq = 0
const idOf = (o: object): number => shared.get(o) ?? (shared.set(o, ++sharedSeq), sharedSeq)
const light = (k: string, v: unknown): unknown => {
  if ((k === 'vertices' || k === 'faces') && Array.isArray(v) && v.length > 64) return `#${idOf(v)}`
  return k === 'data' && typeof v === 'string' && v.startsWith('data:') ? v.length : v
}
const sig = (e: Entity): string => JSON.stringify(e, light)

/** Corre el lote en una transacción y devuelve lo que haría (o por qué sólo se muestra el texto). */
export async function previewBatch(tx: PreviewTx, script: string, limits: PreviewLimits = PREVIEW_LIMITS): Promise<BatchPreview> {
  if (tx.busy?.()) return { kind: 'text', reason: 'A command is in progress: no preview.' }
  const blocked = previewBlocker(script, tx.doc, limits, tx.commands?.())
  if (blocked) return { kind: 'text', reason: blocked }
  const doc = tx.doc
  const before = new Map(doc.entities.map((e) => [e.id, e]))
  const release = tx.hold()
  // El lote corre sobre una copia (las mallas y las imágenes se comparten); el original no se toca y vuelve tal cual.
  const original = doc.swap(doc.toJSON(), true)
  let capture: PreviewCapture | null = null
  let failure: string | null = null
  try {
    const result = await tx.run(script)
    const after = doc.entities
    const created = after.filter((e) => !before.has(e.id))
    const changed = after.filter((e) => before.has(e.id) && sig(before.get(e.id)!) !== sig(e))
    const alive = new Set(after.map((e) => e.id))
    capture = { created, changed, deleted: [...before.keys()].filter((id) => !alive.has(id)), result }
  } catch (err) {
    failure = `The preview failed (${(err as Error).message}).`
  } finally {
    doc.swap(original, true)
    release()
  }
  if (!capture) return { kind: 'text', reason: failure ?? 'The preview failed.' }
  if (capture.created.length + capture.changed.length > limits.ghosts) return { kind: 'text', reason: `The batch touches too many objects to preview (${capture.created.length + capture.changed.length}).` }
  return { kind: 'ghost', ...capture }
}

/** Una línea con lo que haría el lote, para la tarjeta de aprobación. */
export function previewLine(p: BatchPreview): string {
  if (p.kind === 'text') return p.reason
  const parts = [p.created.length && `${p.created.length} created`, p.changed.length && `${p.changed.length} changed`, p.deleted.length && `${p.deleted.length} deleted`].filter(Boolean)
  const what = parts.length ? parts.join(', ') : 'no change to the drawing'
  const r = p.result
  return r.ok ? `Preview: ${what}.` : `Preview: ${what}; it would stop at input ${(r.failedAt ?? 0) + 1}: ${r.error ?? 'rejected'}`
}
