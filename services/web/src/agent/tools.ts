import type { DocumentModel } from '../core/document/DocumentModel'
import type { Entity } from '../core/document/types'
import type { Command } from '../core/commands/types'
import type { CommandGuard, ScriptResult } from '../core/commands/CommandEngine'
import type { Vec3 } from '../core/math'
import { CATEGORIES } from '../core/ui/menus'
import { GUIDES } from './docs'
import { parseScript } from '../core/commands/script'
import { data, describe, n, objectLine } from './describe'
import { boxText, drawingSummary, inBoxes, listRegions, makeBoxes, MAX_BOXES, queryObjects, unionBox, type AgentContext, type BoxInput, type ContextBox } from './context'
import { checkEntities, currentSpaceIds, measureText, warningLines, type GeometryWarning } from './checks'
import { validateArgs } from './validate'
import { commandGuard } from './policy'
import { describeSolid, paramProblem, paramResult, paramScript, pickEdges, type EdgeFilter } from './params'
import { runSceneTool, SCENE_TOOLS, type PictureArgs } from './sceneTools'
import type { EnvironmentImage } from '../core/render/environments'
import type { RenderEditKind } from '../store/render'
import { getParam } from '../core/editing/solidParams'

/**
 * Herramientas del agente: un único catálogo (JSON Schema) que usan el modo navegador y el modo Docker (AG-UI: el
 * backend las declara y el navegador las ejecuta). Todo devuelve texto corto: es lo que paga tokens.
 */
export interface ToolDef {
  name: string
  description: string
  parameters: { type: 'object'; properties: Record<string, unknown>; required?: string[] }
}

const ids = { type: 'array', items: { type: 'string' }, description: 'Object ids (from query_objects).' }
const vec = { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 }
const boxArg = (description: string) => ({ type: 'object', properties: { min: vec, max: vec }, required: ['min', 'max'], description })

/** Herramienta de los sub-agentes: no está en el catálogo fijo; la ofrece el ciclo (`subagents.ts`). */
export const DELEGATE = 'delegate'

export const AGENT_TOOLS: ToolDef[] = [
  {
    name: 'run_commands',
    description:
      'Run a script of Cota commands and inputs (see the system prompt for the syntax). One undo step. Returns the transcript, the first rejected input if any, the objects created, changed or deleted, and geometry warnings about the created or changed ones.',
    parameters: { type: 'object', properties: { script: { type: 'string' } }, required: ['script'] },
  },
  {
    name: 'get_drawing',
    description:
      'Summary of the drawing (at most about 2000 tokens): units, current space, UCS, layers, object counts by type and extents. With context boxes, it summarizes what touches them and only counts the rest.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'query_objects',
    description:
      'List objects (id, layer, 3D bounding box and a one-line parametric description), optionally only those inside a box, of some types or on a layer. With context boxes, only what touches them. Pages: limit and offset.',
    parameters: {
      type: 'object',
      properties: {
        box: boxArg('Only objects whose bounding box touches this box.'),
        types: { type: 'array', items: { type: 'string' }, description: 'e.g. ["CIRCLE","LINE"]' },
        layer: { type: 'string' },
        limit: { type: 'number', description: 'Default 100, at most 500.' },
        offset: { type: 'number', description: 'Skip this many matches (next page). Default 0.' },
      },
    },
  },
  {
    name: 'describe_object',
    description: 'All parameters of some objects (JSON). A 3D solid: its history, one node per line, each with its set_params path.',
    parameters: { type: 'object', properties: { ids }, required: ['ids'] },
  },
  {
    name: 'pick_edges',
    description: 'Edges of a 3D solid, each with a reference point to type at FILLETEDGE/CHAMFEREDGE. Optional filters.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        kind: { type: 'string', enum: ['line', 'circle', 'curve'] },
        face: { type: 'string', enum: ['+X', '-X', '+Y', '-Y', '+Z', '-Z'], description: 'Next to a planar face with this normal.' },
        along: { type: 'string', enum: ['X', 'Y', 'Z'] },
        radius: { type: 'number' },
      },
      required: ['id'],
    },
  },
  {
    name: 'set_params',
    description: 'Change one parameter of a 3D solid by its describe_object path ("0.1.radius", root: "radius", one axis: "0.1.base.x"). One undo step.',
    parameters: { type: 'object', properties: { id: { type: 'string' }, path: { type: 'string' }, value: { type: 'number' } }, required: ['id', 'path', 'value'] },
  },
  {
    name: 'select',
    description:
      'Set the current selection. The next command that asks for objects takes it WITHOUT showing its "Select objects" prompt, so your script must go straight to the prompt that follows (e.g. after select: MOVE 0,0 @10,0). An empty list clears it.',
    parameters: { type: 'object', properties: { ids }, required: ['ids'] },
  },
  {
    name: 'set_properties',
    description: 'Change layer, color (#rrggbb or BYLAYER), linetype (name or BYLAYER) or lineweight (mm, -1 = ByLayer) of objects. One undo step.',
    parameters: {
      type: 'object',
      properties: { ids, layer: { type: 'string' }, color: { type: 'string' }, linetype: { type: 'string' }, lineweight: { type: 'number' } },
      required: ['ids'],
    },
  },
  {
    name: 'check_geometry',
    description:
      'Check objects for problems: coordinates that are not finite, zero length, radius or area, invalid or empty solids, exact duplicates, size or position out of scale, objects on layers that are off or frozen, text of height 0. Without ids it checks every object in the current space. run_commands and set_properties already check what they create or change.',
    parameters: { type: 'object', properties: { ids } },
  },
  {
    name: 'measure',
    description: 'Measure objects: bounding box and size, length of curves, area of closed curves and hatches, surface and volume of solids, and the totals of all of them.',
    parameters: { type: 'object', properties: { ids }, required: ['ids'] },
  },
  {
    name: 'capture_view',
    description: 'An image of the active view, to check visually what was built. With context boxes, the image frames them.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'set_context_boxes',
    description:
      'Limit what you see to some boxes of a large drawing: get_drawing then summarizes what touches them and counts the rest, query_objects lists only what touches them, capture_view frames them and run_commands lists only what it created, changed or deleted inside them. They do not limit what commands do (ALL, W and C still reach the whole drawing). The user can set them too; get_drawing shows the current ones. clear: true removes them.',
    parameters: {
      type: 'object',
      properties: {
        boxes: { type: 'array', maxItems: MAX_BOXES, items: { type: 'object', properties: { min: vec, max: vec, name: { type: 'string' } }, required: ['min', 'max'] }, description: 'Two opposite corners each (replaces the current boxes).' },
        clear: { type: 'boolean' },
      },
    },
  },
  {
    name: 'list_regions',
    description:
      'The drawing split in a 4×4 grid over its extents: for each part with objects, its tight box, object counts by type and layers. On a large drawing, use it to choose context boxes without reading the objects; with a box, it splits that part.',
    parameters: { type: 'object', properties: { box: boxArg('Only this part of the drawing.') } },
  },
  ...SCENE_TOOLS,
  {
    name: 'read_doc',
    description: 'Read a guide: coordinates, selection, draw-2d, modify-2d, annotate, properties, solids-3d, layouts, blocks-groups, inquiry, render, or commands/<menu> (draw, modify, dimension, view, insert, format, tools, edit, file).',
    parameters: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
  },
  {
    name: 'undo',
    description: 'Undo the last steps (each call that changed the drawing is one step).',
    parameters: { type: 'object', properties: { steps: { type: 'number' } } },
  },
]

/** Lo que el agente necesita de la app (el navegador lo implementa sobre el store; los tests, sobre el motor). */
export interface AgentHost {
  doc: DocumentModel
  /** Corre un lote; `guard` (política de sensibles) rechaza los comandos que el agente no puede correr. */
  runScript(text: string, opts?: { guard?: CommandGuard }): Promise<ScriptResult>
  select(ids: string[]): void
  setProperties(ids: string[], patch: { layer?: string; color?: string; linetype?: string; lineweight?: number }): number
  undo(steps: number): void
  commands(): Command[]
  ucsName(): string | null
  /**
   * PNG de la vista activa (data URL); null si no hay vista. Sin el método (sin WebGL), capture_view da una nota.
   * `frame`: la caja a encuadrar (las cajas de contexto); la vista del usuario no cambia.
   */
  captureView?(frame?: { min: Vec3; max: Vec3 } | null): string | null
  /** Cajas de contexto de la conversación; sin él, `set_context_boxes` no está disponible. */
  context?: AgentContext
  /** Cambia la escena del render, los materiales o las animaciones, en un paso de deshacer. */
  editRender?(label: string, kind: RenderEditKind, fn: (doc: DocumentModel) => void): void
  /** Baja uno de los entornos que trae la app; null si no se pudo. */
  environment?(source: string): Promise<EnvironmentImage | null>
  /** Una imagen rápida para el agente, y la imagen o la animación final en la vista de Render. Sin gráficos, no están. */
  renderPreview?(args: PictureArgs, signal?: AbortSignal): Promise<ToolResult>
  renderImage?(args: PictureArgs, signal?: AbortSignal): Promise<ToolResult>
  /** Por qué el dibujo no puede cambiar ahora (se está renderizando una animación), o null. */
  locked?(): string | null
}

export interface ToolResult {
  text: string
  /** Imagen (data URL, PNG o JPEG) para los modelos que la aceptan. */
  image?: string
  isError?: boolean
  /** Objetos creados o cambiados por la herramienta (el ciclo los vuelve a chequear al cerrar el turno). */
  touched?: string[]
  /** Advertencias de la geometría de lo que creó o cambió (también van en `text`); se muestran en el panel. */
  warnings?: GeometryWarning[]
}

/** Lo que se le manda al modelo (o al puente MCP) de un resultado, sin lo que usan sólo el ciclo y el panel. */
export const modelPart = (r: ToolResult): Pick<ToolResult, 'text' | 'image' | 'isError'> => ({ text: r.text, ...(r.image ? { image: r.image } : {}), ...(r.isError === undefined ? {} : { isError: r.isError }) })

const layerName = (doc: DocumentModel, id: string) => doc.layers.find((l) => l.id === id)?.name ?? id
/** Encabezado de las advertencias en el texto de un resultado (el panel lo busca al rearmar una conversación). */
export const WARNINGS_HEAD = 'Geometry warnings (fix them, or tell the user why they are intended):'

/** Lo que tocó una herramienta, con sus advertencias en el texto. */
function withChecks(doc: DocumentModel, out: string[], touched: string[]): Pick<ToolResult, 'touched' | 'warnings'> {
  const warnings = checkEntities(doc, touched)
  if (warnings.length) out.push(WARNINGS_HEAD, ...warningLines(warnings))
  return { touched, ...(warnings.length ? { warnings } : {}) }
}
const MAX_TRANSCRIPT = 60
const NO_IMAGES = 'Images are not available here (no 3D view). Check the result with query_objects or describe_object instead.'

/** Comienzo del resultado de una llamada con argumentos que no cumplen el esquema (clase `bad_args`). */
export const BAD_ARGS_HEAD = 'Invalid arguments for'

/** Las que sólo miran: andan también mientras el dibujo no puede cambiar. */
const READS: ReadonlySet<string> = new Set(['get_drawing', 'query_objects', 'describe_object', 'pick_edges', 'select', 'check_geometry', 'measure', 'capture_view', 'set_context_boxes', 'list_regions', 'get_render_scene', 'read_doc'])

/** Ejecuta una herramienta y devuelve su resultado en texto. Antes valida los argumentos contra su JSON Schema. */
export async function runTool(host: AgentHost, name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<ToolResult> {
  const def = AGENT_TOOLS.find((t) => t.name === name)
  const problems = def ? validateArgs(def.parameters, args) : []
  if (problems.length) return { text: `${BAD_ARGS_HEAD} ${name}: ${problems.join('; ')}. Call it again with arguments that match its schema.`, isError: true }
  const locked = READS.has(name) ? null : host.locked?.()
  if (locked) return { text: locked, isError: true }
  const scene = await runSceneTool(host, name, args, signal)
  if (scene) return scene
  const doc = host.doc
  const boxes = host.context?.boxes() ?? []
  const layerOf = (id: string) => layerName(doc, id)
  switch (name) {
    case 'run_commands': {
      const before = new Map(doc.entities.map((e) => [e.id, JSON.stringify(e, noPixels)]))
      // Con cajas de contexto sólo se lista lo de adentro (lo borrado, por dónde estaba antes del lote).
      const insideBefore = boxes.length ? new Set(doc.entities.filter((e) => inBoxes(e, boxes)).map((e) => e.id)) : null
      const script = String(args.script ?? '')
      const r = await host.runScript(script, { guard: commandGuard() })
      const inputs = parseScript(script)
      const after = doc.entities
      const created = after.filter((e) => !before.has(e.id))
      const changed = after.filter((e) => before.has(e.id) && before.get(e.id) !== JSON.stringify(e, noPixels))
      const alive = new Set(after.map((e) => e.id))
      const deleted = [...before.keys()].filter((id) => !alive.has(id))
      const t = r.transcript.length > MAX_TRANSCRIPT ? ['…', ...r.transcript.slice(-MAX_TRANSCRIPT)] : r.transcript
      const bad = r.failedAt !== undefined ? inputs[r.failedAt] : undefined
      const where = r.failedPrompt ? ` at the prompt "${r.failedPrompt}"` : ' (no command was running: it was taken as a command name)'
      const out = [r.ok ? 'OK' : `STOPPED at input ${(r.failedAt ?? 0) + 1} (${bad === '' ? '""' : JSON.stringify(bad)})${where}: ${r.error ?? 'rejected'}`, ...(r.cancelledAt ? [`The last command was still waiting at "${r.cancelledAt.trim()}" and was cancelled.`] : []), 'Transcript:', ...t]
      listTouched(out, { created, changed, deleted }, boxes, insideBefore, layerOf)
      const checked = withChecks(doc, out, [...created, ...changed].map((e) => e.id))
      return { text: out.join('\n'), isError: !r.ok, ...checked }
    }
    case 'get_drawing':
      return { text: drawingSummary(doc, host.ucsName(), boxes) }
    case 'query_objects':
      return { text: queryObjects(doc, args, boxes, layerOf) }
    case 'set_context_boxes':
      return setContextBoxes(host, args)
    case 'list_regions':
      return { text: listRegions(doc, layerOf, args.box as BoxInput | undefined) }
    case 'describe_object': {
      const list = ((args.ids as string[]) ?? []).map((id) => doc.getEntity(id))
      const out = list.map((e, i) => {
        if (!e) return `${(args.ids as string[])[i]}: not found`
        if (e.type === 'SOLID3D') return describeSolid(e, layerOf(e.layer))
        return e.type === 'INSERT' && e.props.view ? viewGeometry(doc, e) : compact(e)
      })
      return { text: out.join('\n') }
    }
    case 'pick_edges': {
      const { id, ...filter } = args as unknown as { id: string } & EdgeFilter
      return pickEdges(doc, id, filter)
    }
    case 'set_params':
      return setParams(host, args as { id: string; path: string; value: number })
    case 'select': {
      const valid = ((args.ids as string[]) ?? []).filter((id) => doc.getEntity(id))
      host.select(valid)
      return { text: valid.length ? `${valid.length} object(s) selected.` : 'Selection cleared.' }
    }
    case 'set_properties': {
      const { ids: list, ...patch } = args as { ids: string[]; layer?: string; color?: string; linetype?: string; lineweight?: number }
      if (patch.layer && !doc.layers.some((l) => l.name.toLowerCase() === patch.layer!.toLowerCase())) return { text: `Layer "${patch.layer}" does not exist (create it with -LAYER M).`, isError: true }
      const k = host.setProperties(list ?? [], patch)
      const out = [`${k} object(s) changed.`]
      const checked = k ? withChecks(doc, out, (list ?? []).filter((id) => doc.getEntity(id))) : {}
      return { text: out.join('\n'), ...checked }
    }
    case 'check_geometry': {
      const want = args.ids as string[] | undefined
      const list = want?.length ? want : currentSpaceIds(doc)
      const missing = list.filter((id) => !doc.getEntity(id))
      const ws = checkEntities(doc, list)
      const head = `Checked ${list.length - missing.length} object(s): ${ws.length ? `${ws.length} warning(s):` : 'no problems found.'}`
      return { text: [head, ...warningLines(ws, 50), ...(missing.length ? [`Not found: ${missing.join(', ')}`] : [])].join('\n') }
    }
    case 'measure':
      return { text: measureText(doc, (args.ids as string[] | undefined) ?? []) }
    case 'capture_view': {
      // Sin vistas (harness de la evaluación, sin WebGL): una nota, no un error, para que el agente siga con los datos.
      if (!host.captureView) return { text: NO_IMAGES }
      const frame = unionBox(boxes)
      const img = host.captureView(frame)
      return img ? { text: frame ? 'Image of the active view, framed on the context boxes.' : 'Image of the active view.', image: img } : { text: 'No view to capture.', isError: true }
    }
    case 'read_doc':
      return readDoc(host, String(args.id ?? ''))
    case 'undo': {
      const k = Math.max(1, Math.min(20, Number(args.steps ?? 1)))
      host.undo(k)
      return { text: `Undid ${k} step(s).` }
    }
    default:
      return { text: `Unknown tool ${name}.`, isError: true }
  }
}

/**
 * Lote de comandos de una herramienta que cambia el dibujo por comandos: lo que se aprueba en *Ask* y se previsualiza.
 * `set_params` corre `SOLIDPARAM`; con argumentos que no sirven, null: no se pregunta y el error vuelve solo.
 */
export function toolScript(name: string, args: Record<string, unknown>, doc: DocumentModel): string | null {
  if (name === 'run_commands') return String(args.script ?? '')
  if (name !== 'set_params') return null
  const [id, path] = [String(args.id ?? ''), String(args.path ?? '')]
  return paramProblem(doc, id, path, args.value) ? null : paramScript(id, path, args.value as number)
}

/** `set_params`: valida, corre `SOLIDPARAM` (un paso de deshacer) y devuelve el cambio, el nodo como quedó y los chequeos. */
async function setParams(host: AgentHost, a: { id: string; path: string; value: number }): Promise<ToolResult> {
  const doc = host.doc
  const bad = paramProblem(doc, a.id, a.path, a.value)
  if (bad) return { text: bad, isError: true }
  const e0 = doc.getEntity(a.id)
  const before = e0?.type === 'SOLID3D' ? getParam(e0.props, a.path) : null
  const r = await host.runScript(paramScript(a.id, a.path, a.value), { guard: commandGuard() })
  const e = doc.getEntity(a.id)
  if (!r.ok || e?.type !== 'SOLID3D') return { text: `set_params failed: ${r.error ?? 'rejected'}`, isError: true }
  const refs = r.transcript.find((l) => l.includes('Edge references:'))
  const out = [paramResult(e, a.path, before), ...(refs ? [refs.slice(refs.indexOf('Edge references:'))] : [])]
  const checked = withChecks(doc, out, [a.id])
  return { text: out.join('\n'), ...checked }
}

/** Lo creado, cambiado y borrado por un lote; con cajas de contexto, sólo lo de adentro y la cuenta del resto. */
function listTouched(
  out: string[],
  t: { created: Entity[]; changed: Entity[]; deleted: string[] },
  boxes: readonly ContextBox[],
  insideBefore: ReadonlySet<string> | null,
  layerOf: (id: string) => string,
): void {
  const inside = (e: Entity) => !boxes.length || inBoxes(e, boxes)
  const created = t.created.filter(inside)
  const changed = t.changed.filter(inside)
  const deleted = insideBefore ? t.deleted.filter((id) => insideBefore.has(id)) : t.deleted
  if (created.length) out.push('Created:', ...created.slice(0, 50).map((e) => objectLine(e, layerOf(e.layer))), ...(created.length > 50 ? [`…and ${created.length - 50} more`] : []))
  if (changed.length) out.push('Changed:', ...changed.slice(0, 30).map((e) => objectLine(e, layerOf(e.layer))))
  if (deleted.length) out.push(`Deleted: ${deleted.join(', ')}`)
  const hidden = t.created.length - created.length + t.changed.length - changed.length + t.deleted.length - deleted.length
  if (hidden) out.push(`Outside the context boxes (not listed): ${t.created.length - created.length} created, ${t.changed.length - changed.length} changed, ${t.deleted.length - deleted.length} deleted.`)
}

/** `set_context_boxes`: fija o quita las cajas de la conversación y dice qué quedó adentro. */
function setContextBoxes(host: AgentHost, args: Record<string, unknown>): ToolResult {
  if (!host.context) return { text: 'Context boxes are not available here.', isError: true }
  if (args.clear === true) {
    host.context.setBoxes([])
    return { text: `Context boxes cleared: you see the whole drawing again (${host.doc.entities.length} objects).` }
  }
  const boxes = makeBoxes((args.boxes as BoxInput[] | undefined) ?? [])
  if (typeof boxes === 'string') return { text: boxes, isError: true }
  host.context.setBoxes(boxes)
  const inside = host.doc.entities.filter((e) => inBoxes(e, boxes)).length
  return { text: [`Context boxes set: ${boxes.map(boxText).join('; ')}`, `${inside} object(s) touch them; ${host.doc.entities.length - inside} are outside (not listed).`].join('\n') }
}

const MAX_VIEW_ITEMS = 250

/**
 * Geometría de una vista de dibujo en coordenadas de la HOJA (lo que hace falta para acotarla): líneas, círculos y
 * arcos de su bloque, llevados por la posición y la escala de la vista. Las ocultas y las finas (roscas) se marcan.
 */
function viewGeometry(doc: DocumentModel, e: Entity): string {
  if (e.type !== 'INSERT' || !e.props.view) return compact(e)
  const block = doc.blocks.find((b) => b.name === e.props.name)
  const [px, py] = e.props.position
  const k = e.props.scale[0]
  const rot = ((e.props.rotation ?? 0) * Math.PI) / 180
  const [c, sn] = [Math.cos(rot), Math.sin(rot)]
  const P = (v: number[]) => `${n(px + k * (v[0] * c - v[1] * sn))},${n(py + k * (v[0] * sn + v[1] * c))}`
  const hiddenLayer = doc.layers.find((l) => l.name === 'MD_Hidden')?.id
  const b = e.props.view.basis
  const axis = (v: number[]) => ['X', 'Y', 'Z'].map((name, i) => (Math.abs(v[i]) > 0.999 ? `${v[i] > 0 ? '+' : '-'}${name}` : '')).join('') || `(${v.map(n).join(',')})`
  const lines = [`Drawing view ${e.id} at ${n(px)},${n(py)} scale ${n(k)} (1 model unit = ${n(k)} sheet mm); sheet right = model ${axis(b.right)}, sheet up = model ${axis(b.up)}. Geometry in sheet coordinates:`]
  for (const g of block?.entities ?? []) {
    if (lines.length > MAX_VIEW_ITEMS) {
      lines.push('…more geometry not shown')
      break
    }
    const tag = `${g.layer === hiddenLayer ? ' hidden' : ''}${g.lineWeight !== undefined && g.lineWeight < 0.25 ? ' thin' : ''}`
    if (g.type === 'LINE') lines.push(`line ${P(g.props.start)} → ${P(g.props.end)}${tag}`)
    else if (g.type === 'CIRCLE') lines.push(`circle center ${P(g.props.center)} r ${n(g.props.radius * k)}${tag}`)
    else if (g.type === 'ARC') lines.push(`arc center ${P(g.props.center)} r ${n(g.props.radius * k)}${g.props.thread ? ` thread ${g.props.thread.designation}` : ''}${tag}`)
  }
  return lines.join('\n')
}

/** Los píxeles de una imagen (megas de data URL) no se comparan ni se le muestran al modelo: queda su largo. */
const noPixels = (k: string, v: unknown): unknown => (k === 'data' && typeof v === 'string' && v.startsWith('data:') ? `(${v.length} chars of pixels)` : v)

/** Claves de los parámetros con texto del dibujo: van marcadas como dato (`data`). */
const DATA_KEYS = new Set(['text', 'textOverride', 'value', 'prompt', 'tag', 's'])

/**
 * Propiedades de un objeto en JSON compacto (números cortos). Antes de la descripción por parámetros era también la
 * de los sólidos (por geometría); la medición de tokens la usa como línea de base.
 */
export function compact(e: Entity): string {
  const field = (k: string, x: unknown): unknown => (DATA_KEYS.has(k) && typeof x === 'string' ? data(x, 1000) : round(noPixels(k, x)))
  const round = (v: unknown): unknown =>
    typeof v === 'number' ? Number(n(v)) : Array.isArray(v) ? v.map(round) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k]) => k !== 'style').map(([k, x]) => [k, field(k, x)])) : v
  const s = JSON.stringify({ id: e.id, type: e.type, layer: e.layer, ...(e.color ? { color: e.color } : {}), props: round(e.props) })
  return s.length > 4000 ? `${describe(e)} (parameters too long to show: ${s.length} chars)` : s
}

/** Ids de menú que usa el agente (en inglés) → rótulos de la interfaz (también los de la versión en español). */
const MENU_IDS: Record<string, string[]> = {
  file: ['file', 'archivo'],
  edit: ['edit', 'edición'],
  view: ['view', 'vista'],
  insert: ['insert', 'insertar'],
  format: ['format', 'formato'],
  tools: ['tools', 'herramientas'],
  draw: ['draw', 'dibujar'],
  dimension: ['dimension', 'acotar'],
  modify: ['modify', 'modificar'],
  help: ['help', 'ayuda'],
}

/** Guía o listado de comandos de un menú. */
function readDoc(host: AgentHost, id: string): ToolResult {
  const key = id.trim().toLowerCase()
  if (GUIDES[key]) return { text: GUIDES[key] }
  const m = /^commands\/(.+)$/.exec(key)
  if (m) {
    const want = MENU_IDS[m[1]] ?? [m[1]]
    const cat = CATEGORIES.find((c) => want.includes(c.label.toLowerCase()))
    if (!cat) return { text: `No menu "${m[1]}". Menus: ${Object.keys(MENU_IDS).join(', ')}.`, isError: true }
    const byName = new Map(host.commands().map((c) => [c.name, c]))
    const lines = cat.names
      .filter((x) => !x.startsWith('@'))
      .map((x) => (x.startsWith('§') ? (x.length > 1 ? `## ${x.slice(1)}` : '') : byName.get(x) ? `${x}${byName.get(x)!.aliases.length ? ` (${byName.get(x)!.aliases.join(', ')})` : ''} — ${byName.get(x)!.description}` : ''))
      .filter(Boolean)
    return { text: `# Commands: ${cat.label}\n${lines.join('\n')}` }
  }
  return { text: `No guide "${id}". Guides: ${Object.keys(GUIDES).join(', ')}, commands/<menu>.`, isError: true }
}
