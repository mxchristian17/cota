import type { Command, CommandContext } from '../types'
import type { Entity, EntityInput, FeatureEdit, SolidProps } from '../../document/types'
import type { Vec3 } from '../../math'
import { opLabel, isSpinePath } from '../../editing/solidHistory'
import { nodeAt, refsNote, replaceNode } from '../../editing/solidParams'
import { applySketch, sketchOf, type SolidSketch } from '../../editing/solidSketch'
import { normalizeUcs, ucsToDef } from '../../ucs'
import { entityOutline } from '../../editing/bounds'
import { editBlendEdges } from './filletEdge'
import { pickSolid } from './solidparam'

type Solid = Extract<Entity, { type: 'SOLID3D' }>
type Mode = 'Sketch' | 'Tool' | 'Edges'

/** ¿Es la herramienta de una booleana (toda su cadena)? */
const isTool = (path: string): boolean => path !== '' && !isSpinePath(path) && !path.endsWith('.0')

/** Qué se puede editar de una operación, lo más propio primero. */
export function editModes(root: SolidProps, path: string): Mode[] {
  const node = nodeAt(root, path)
  if (!node) return []
  const out: Mode[] = []
  if (node.op === 'FILLETEDGE' || node.op === 'CHAMFEREDGE') out.push('Edges')
  if (sketchOf(node)) out.push('Sketch')
  if (isTool(path)) out.push('Tool')
  return out
}

/** Pone la UCS en el plano del boceto y lo mira de frente; uno con partes fuera de ese plano (un recorrido) se deja en la vista que había. */
function lookAt(ctx: CommandContext, sketch: SolidSketch, frame: Entity[]): void {
  if (!sketch.plane) return
  ctx.app.setUcs(sketch.plane)
  if (!sketch.flat) return
  ctx.app.planView?.(sketch.plane)
  const pts = frame.flatMap(entityOutline).flat()
  const side = (f: (...n: number[]) => number): Vec3 => [f(...pts.map((p) => p.x)), f(...pts.map((p) => p.y)), f(...pts.map((p) => p.z))]
  if (!pts.length) return
  const [min, max] = [side(Math.min), side(Math.max)]
  // Se encuadra la pieza entera, con aire alrededor: el boceto se ubica respecto de ella y puede crecer hacia afuera.
  const air = 0.15 * Math.hypot(...max.map((v, k) => v - min[k]))
  ctx.app.zoomBox?.(min.map((v) => v - air) as Vec3, max.map((v) => v + air) as Vec3)
}

function begin(ctx: CommandContext, solid: Solid, path: string, kind: FeatureEdit['kind']): void {
  const node = nodeAt(solid.props, path) as SolidProps
  const sketch = kind === 'sketch' ? sketchOf(node) : null
  const before = ctx.doc.entities.map((e) => e.id)
  const shapes: EntityInput[] = sketch ? sketch.shapes.map((s) => ({ ...s, layer: solid.layer }) as EntityInput) : [{ type: 'SOLID3D', layer: solid.layer, props: structuredClone(node) }]
  const added = shapes.map((s) => ctx.doc.addEntity(s))
  const ucs = ctx.app.getUcs?.()
  const view = ctx.app.getViewState?.()
  const label = `${opLabel(node)}${kind === 'sketch' ? ' sketch' : ''}`
  ctx.doc.setFeatureEdit({ solid: solid.id, path, kind, ids: added.map((e) => e.id), before, label, ...(ucs ? { ucs: ucsToDef(ucs) } : {}), ...(view ? { view } : {}), ...(sketch?.plane ? { plane: ucsToDef(sketch.plane) } : {}) })
  ctx.app.clearSelection()
  if (sketch) lookAt(ctx, sketch, [solid, ...added])
  else ctx.app.selectIds?.(added.map((e) => e.id))
  ctx.doc.touch()
  ctx.print(`Editing ${label}: change it with any command, then ENDFEATURE to rebuild the solid (or Discard to leave it as it was).`)
}

/**
 * EDITFEATURE: abre una operación de un sólido para editarla como cuando se la creó. `Sketch` saca su boceto como objetos 2D, `Tool` saca la herramienta de una booleana como un
 * sólido suelto y `Edges` vuelve a elegir las aristas de un empalme o chaflán. Las dos primeras terminan con ENDFEATURE.
 */
export const editFeatureCommand: Command = {
  name: 'EDITFEATURE',
  aliases: [],
  description: 'Edit an operation of a solid: its sketch, the tool of a boolean, or the edges of a fillet or chamfer',
  async run(ctx) {
    if (ctx.doc.featureEdit) return ctx.print(`${ctx.doc.featureEdit.label} is being edited: finish it first with ENDFEATURE.`)
    const solid = await pickSolid(ctx)
    if (!solid) return
    const raw = await ctx.getString('Node path: ', { default: '', word: true })
    if (raw === null) return
    const path = raw.trim()
    const node = nodeAt(solid.props, path)
    if (!node) return ctx.print(`No node "${path}" in this solid. Use -SOLIDHISTORY List to see the paths.`)
    const modes = editModes(solid.props, path)
    if (!modes.length) return ctx.print(`${opLabel(node)} has no sketch, tool or edges to edit: change its parameters.`)
    const answer = modes.length > 1 ? await ctx.getString(`Edit [${modes.join('/')}] <${modes[0]}>: `, { default: modes[0], word: true }) : modes[0]
    if (answer === null) return
    const mode = modes.find((m) => m.toLowerCase().startsWith(answer.trim().toLowerCase()))
    if (!mode) return ctx.print(`Unknown option "${answer.trim()}". Options: [${modes.join('/')}].`)
    if (mode === 'Edges') return editBlendEdges(ctx, solid, path)
    begin(ctx, solid, path, mode === 'Sketch' ? 'sketch' : 'tool')
  },
}

/** La operación rehecha con lo que hay en el dibujo. */
function rebuilt(node: SolidProps, f: FeatureEdit, ents: Entity[]): ReturnType<typeof applySketch> {
  if (f.kind === 'sketch') return applySketch(node, ents)
  const solids = ents.filter((e): e is Solid => e.type === 'SOLID3D')
  if (!solids.length) return { error: 'The tool is gone: draw another solid, or Discard.' }
  return { node: solids.length === 1 ? solids[0].props : { op: 'UNION', operands: solids.map((s) => s.props) }, used: solids.map((s) => s.id) }
}

/** ENDFEATURE: termina lo que abrió EDITFEATURE y rehace el sólido (`Save`), o lo deja como estaba (`Discard`). */
export const endFeatureCommand: Command = {
  name: 'ENDFEATURE',
  aliases: [],
  description: 'Finish editing an operation of a solid: rebuild the solid with the changes, or discard them',
  async run(ctx) {
    const f = ctx.doc.featureEdit
    if (!f) return ctx.print('No operation is being edited (start with EDITFEATURE).')
    const raw = await ctx.getString('Enter an option [Save/Discard] <Save>: ', { default: 'Save', word: true })
    if (raw === null) return
    const discard = /^d/i.test(raw.trim())
    const solid = ctx.doc.getEntity(f.solid)
    const node = solid?.type === 'SOLID3D' ? nodeAt(solid.props, f.path) : null
    const known = new Set(f.before)
    const own = new Set(f.ids)
    // Lo que se sacó del sólido, en su orden, y lo que se dibujó después.
    const ents = [...f.ids.map((id) => ctx.doc.getEntity(id)).filter((e): e is Entity => !!e), ...ctx.doc.entities.filter((e) => !known.has(e.id) && !own.has(e.id))]
    let gone = ents.map((e) => e.id)
    let note = `${f.label}: changes discarded.`
    if (!discard) {
      if (solid?.type !== 'SOLID3D' || !node) return ctx.print('The solid is not in the drawing any more: use Discard to clean up, or UNDO.')
      const r = rebuilt(node, f, ents)
      if ('error' in r) return ctx.print(`${r.error} The edit stays open.`)
      const edit = replaceNode(solid.props, f.path, r.node)!
      solid.props = edit.props
      const used = new Set([...r.used, ...f.ids])
      gone = gone.filter((id) => used.has(id))
      const left = ents.length - gone.length
      note = `${f.label}: solid rebuilt.${refsNote(edit.refs)}${left ? ` ${left} object(s) that are not part of it stay in the drawing.` : ''}`
    }
    for (const id of gone) ctx.doc.removeEntity(id)
    ctx.doc.setFeatureEdit(null)
    if (f.ucs) ctx.app.setUcs(normalizeUcs(f.ucs))
    if (f.view) ctx.app.restoreViewState?.(f.view)
    if (solid) ctx.app.selectIds?.([solid.id])
    ctx.doc.touch()
    ctx.print(note)
  },
}
