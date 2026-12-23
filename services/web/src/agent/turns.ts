import type { DocumentModel } from '../core/document/DocumentModel'
import type { ChatMessage, ToolResultMsg } from './providers'
import { warningLines, type GeometryWarning } from './checks'
import { MAX_BUDGET, type EvalCase } from './eval/cases/types'

/**
 * Tarjeta de cada turno del agente: qué creó, cambió y borró (por tipo), las advertencias que quedan,
 * llamadas al modelo, tokens y duración. Y la exportación de una conversación a JSON, sin keys, lista para volverla un caso de la eval.
 */
export interface TurnSummary {
  /** Objetos creados y cambiados, por tipo. */
  created: Record<string, number>
  changed: Record<string, number>
  deleted: number
  /** Lo creado o cambiado que sigue en el dibujo (para "Show" y el resaltado). */
  touched: string[]
  /** Advertencias de la geometría al cerrar el turno. */
  warnings: string[]
  /** Llamadas al modelo que respondieron en el turno. */
  calls: number
  tokens: { input: number; output: number }
  ms: number
  /** Sub-agentes que corrieron en el turno; sus llamadas y tokens están en `calls` y `tokens`. */
  subagents?: number
  /** Lo que cambió fuera de los objetos: la escena del render, materiales, bibliotecas y animaciones. */
  scene?: string[]
}

/** Lo que gastó un turno: llamadas al modelo que respondieron y sus tokens. */
export interface TurnUsage {
  calls: number
  input: number
  output: number
  subagents?: number
}

/** Ids y tipos del espacio actual al empezar el turno (sin copiar objetos). */
export const spaceTypes = (doc: DocumentModel): Map<string, string> => new Map(doc.entities.map((e) => [e.id, e.type]))

/** La escena del render, en partes que se comparan: qué se dice de cada una y cómo estaba. */
export const sceneState = (doc: DocumentModel): Array<[string, string]> => [
  ['the render scene', JSON.stringify([doc.renderSetup, doc.environments.map((e) => e.id)])],
  ['materials', JSON.stringify([doc.materials, doc.layers.map((l) => l.material)])],
  ['material libraries', JSON.stringify(doc.libraries)],
  ['animations', JSON.stringify(doc.animations)],
]

const bump = (rec: Record<string, number>, k: string) => (rec[k] = (rec[k] ?? 0) + 1)

/** El resumen de un turno: compara el espacio actual con el de antes y cuenta lo tocado que sigue en el dibujo. */
export function summarizeTurn(doc: DocumentModel, before: Map<string, string>, touched: string[], warnings: GeometryWarning[], usage: TurnUsage, ms: number, sceneBefore: Array<[string, string]> = []): TurnSummary {
  const now = new Map(doc.entities.map((e) => [e.id, e.type]))
  const created: Record<string, number> = {}
  const changed: Record<string, number> = {}
  const alive = [...new Set(touched)].filter((id) => now.has(id))
  for (const id of alive) bump(before.has(id) ? changed : created, now.get(id)!)
  const deleted = [...before.keys()].filter((id) => !now.has(id)).length
  const sceneNow = sceneBefore.length ? sceneState(doc) : []
  const scene = sceneBefore.flatMap(([what, was], i) => (sceneNow[i][1] === was ? [] : [what]))
  const tokens = { input: usage.input, output: usage.output }
  return { created, changed, deleted, touched: alive, warnings: warningLines(warnings, 5), calls: usage.calls, tokens, ms, ...(usage.subagents ? { subagents: usage.subagents } : {}), ...(scene.length ? { scene } : {}) }
}

const byType = (rec: Record<string, number>) =>
  Object.entries(rec)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([t, n]) => `${n} ${t}`)
    .join(', ')

/** Las líneas de lo que hizo el turno, o una sola si no tocó el dibujo. */
export function summaryLines(t: TurnSummary): string[] {
  const out = [
    ...(Object.keys(t.created).length ? [`Created: ${byType(t.created)}`] : []),
    ...(Object.keys(t.changed).length ? [`Changed: ${byType(t.changed)}`] : []),
    ...(t.deleted ? [`Deleted: ${t.deleted}`] : []),
    ...(t.scene?.length ? [`Changed ${t.scene.join(', ')}`] : []),
  ]
  return out.length ? out : ['No changes to the drawing.']
}

const count = (n: number) => n.toLocaleString('en-US')

/** «2 calls · 1.2 s · 3,456 tokens» (llamadas al modelo, duración y entrada + salida del turno), y los sub-agentes. */
export function usageLine(t: TurnSummary): string {
  const s = t.ms < 10000 ? (t.ms / 1000).toFixed(1) : String(Math.round(t.ms / 1000))
  const subs = t.subagents ? ` · ${t.subagents} ${t.subagents === 1 ? 'sub-agent' : 'sub-agents'}` : ''
  return `${count(t.calls)} ${t.calls === 1 ? 'call' : 'calls'} · ${s} s · ${count(t.tokens.input + t.tokens.output)} tokens${subs}`
}

/** El detalle de `usageLine` (título de la tarjeta): tokens de entrada y de salida por separado. */
export function usageTitle(t: TurnSummary): string {
  return `${count(t.calls)} model ${t.calls === 1 ? 'call' : 'calls'}: ${count(t.tokens.input)} input + ${count(t.tokens.output)} output tokens, ${(t.ms / 1000).toFixed(2)} s`
}

/** Formato de la exportación (lo lee quien arma un caso de la eval). */
export const EXPORT_FORMAT = 'cota-agent-conversation'

export interface ConversationExport {
  format: typeof EXPORT_FORMAT
  version: 1
  title: string
  exportedAt: string
  provider: string
  model: string
  messages: ChatMessage[]
  /** Borrador de caso de eval: el primer pedido, sin verificaciones (las agrega quien lo mantiene). */
  evalCase: EvalCase
}

const REDACTED = '[redacted]'

/** Id en kebab-case a partir del título (como los de la eval). */
export const slug = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'conversation'

/**
 * La conversación en JSON. Nunca lleva keys: las conocidas se tachan en todo el texto, y no se exportan los ajustes del
 * proveedor (la URL de un servidor compatible puede llevar un token). Las imágenes de `capture_view` tampoco viajan.
 */
export function exportConversation(c: { title: string; messages: ChatMessage[] }, meta: { provider: string; model: string }, secrets: string[], now = new Date()): string {
  const withoutImage = (r: ToolResultMsg): ToolResultMsg => ({ id: r.id, name: r.name, text: r.text, ...(r.isError === undefined ? {} : { isError: r.isError }) })
  const messages = c.messages.map((m): ChatMessage => (m.role === 'tool' ? { ...m, results: m.results.map(withoutImage) } : m))
  const first = messages.find((m) => m.role === 'user')
  const steps = messages.filter((m) => m.role === 'assistant').length
  const out: ConversationExport = {
    format: EXPORT_FORMAT,
    version: 1,
    title: c.title,
    exportedAt: now.toISOString(),
    provider: meta.provider,
    model: meta.model,
    messages,
    evalCase: {
      id: slug(c.title),
      category: 'edit',
      title: c.title,
      prompt: first?.role === 'user' ? first.text : '',
      checks: [],
      budget: Math.max(1, Math.min(MAX_BUDGET, steps || 1)),
      video: false,
      note: 'Exported from a conversation: set the category, add the checks and, if it started from a drawing, a seed script.',
    },
  }
  let json = JSON.stringify(out, null, 2)
  for (const k of secrets.filter((x) => x.trim().length >= 8)) for (const form of new Set([k, JSON.stringify(k).slice(1, -1)])) json = json.split(form).join(REDACTED)
  return json
}
