import type { Command, CommandContext } from '../types'
import type { Entity } from '../../document/types'
import { selectableEntities } from '../selectionSets'
import { getParam, paramNames, resolveParam, setParam, short, solidNodes, type RefReport } from '../../editing/solidParams'

type Solid = Extract<Entity, { type: 'SOLID3D' }>

/** Líneas de List: cada nodo con sus parámetros y valores, sangrado por profundidad. */
function listLines(s: Solid): string[] {
  return solidNodes(s.props, 60).map(({ path, node, depth }) => {
    const ps = paramNames(node).map((k) => `${k}=${short(getParam(node, k) ?? 0)}`)
    return `${'  '.repeat(depth)}${path === '' ? '(root)' : path} ${node.op}${ps.length ? ` ${ps.join(' ')}` : ''}`
  })
}

/** El sólido por su handle (el de LIST) o, con Enter, por selección. null = cancelado o no es un sólido editable. */
export async function pickSolid(ctx: CommandContext): Promise<Solid | null> {
  const h = await ctx.getString('Solid handle or <Select>: ', { default: '', word: true })
  if (h === null) return null
  const ok = (e: Entity | undefined): e is Solid => e?.type === 'SOLID3D'
  if (h.trim() !== '') {
    const e = selectableEntities(ctx.doc).find((x) => x.id === h.trim())
    if (!ok(e)) ctx.print(`No editable 3D solid with handle ${h.trim()}.`)
    return ok(e) ? e : null
  }
  const pre = ctx.app.preselection?.() ?? []
  const ids = pre.length ? pre : await ctx.getSelection('Select a solid: ')
  const e = ids?.length === 1 ? ctx.doc.getEntity(ids[0]) : undefined
  if (ids && !ok(e)) ctx.print('Select one 3D solid.')
  return ok(e) ? e : null
}

/** Qué pasó con las aristas de los empalmes y chaflanes de encima (nada si no hay). */
function refsNote({ kept, lost }: RefReport): string {
  if (!kept && !lost) return ''
  return ` Edge references: ${kept} followed the change${lost ? `, ${lost} lost (pick those edges again)` : ''}.`
}

/** Pide el valor hasta que sirva (Enter deja el actual); null = cancelado. */
async function askValue(ctx: CommandContext, solid: Solid, path: string, now: number): Promise<Extract<ReturnType<typeof setParam>, { ok: true }> | null> {
  for (;;) {
    const raw = await ctx.getString(`New value <${short(now)}>: `, { default: String(now), word: true })
    if (raw === null) return null
    const value = Number(raw)
    const edit = setParam(solid.props, path, value)
    if (edit.ok) return edit
    ctx.print(Number.isNaN(value) ? `${raw.trim()} is not a number.` : edit.error)
  }
}

/**
 * SOLIDPARAM: cambia un parámetro del historial de un sólido por su ruta (la medida de una primitiva, la
 * posición de un agujero, el radio de un empalme…) en un solo paso de deshacer. Los empalmes y chaflanes que están
 * encima vuelven a encontrar sus aristas. Es lo que corre la herramienta `set_params` del agente.
 */
export const solidparamCommand: Command = {
  name: 'SOLIDPARAM',
  aliases: [],
  description: "Change one parameter of a solid's history by its path (a primitive size, a hole position, a fillet radius); fillet and chamfer edges follow the change",
  async run(ctx) {
    const solid = await pickSolid(ctx)
    if (!solid) return
    ctx.markPicked([solid.id])
    for (;;) {
      const path = await ctx.getString('Parameter path or [List]: ', { word: true })
      if (path === null || path.trim() === '') return
      if (/^l(ist)?$/i.test(path.trim())) {
        for (const line of listLines(solid)) ctx.print(line)
        continue
      }
      const r = resolveParam(solid.props, path)
      if (!r.ok) {
        ctx.print(r.error)
        continue
      }
      const now = getParam(solid.props, path) ?? 0
      const edit = await askValue(ctx, solid, path, now)
      if (!edit) return
      solid.props = edit.props
      ctx.doc.touch()
      ctx.print(`${path.trim()}: ${short(edit.before)} → ${short(edit.after)}.${refsNote(edit.refs)}`)
      return
    }
  },
}
