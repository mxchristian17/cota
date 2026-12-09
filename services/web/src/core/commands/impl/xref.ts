import { askKeyword } from '../ask'
import type { XrefPathType } from '../../document/types'
import { matchXrefNames } from '../../io/xref'
import { detachXref } from '../../io/xrefLink'
import { XREF_STATUS_TEXT, type Command, type CommandContext, type XrefAttachOptions, type XrefHooks, type XrefPick } from '../types'

/**
 * Piezas vinculadas: XATTACH y -XATTACH vinculan un dibujo (`.cota`, DWG, DXF) o una pieza STEP como
 * referencia externa; XREF abre el administrador y -XREF lo hace por línea de comandos (Bind, Detach, Path, Unload,
 * Reload, lista). Leer archivos y saber dónde está cada fuente es del controlador del store (`ctx.app.xrefs`); la
 * inserción la agrega el comando, como INSERT (en una UCS se apoya en su plano XY).
 */

const PATH_LABEL: Record<XrefPathType, string> = { full: 'Full', relative: 'Relative', none: 'None' }
const PATH_OF: Record<string, XrefPathType> = { Full: 'full', Relative: 'relative', None: 'none' }

const noHooks = (ctx: CommandContext): null => {
  ctx.print('External references are not available here.')
  return null
}

/** Escala (Enter = `def`; distinta de cero). */
async function askScale(ctx: CommandContext, def: number): Promise<number | null> {
  for (;;) {
    const s = await ctx.getString(`Enter scale factor <${Number(def.toFixed(6))}>: `, { default: '', word: true })
    if (s === null) return null
    if (!s.trim()) return def
    const n = Number(s.trim().replace(',', '.'))
    if (isFinite(n) && n !== 0) return n
    ctx.print('Requires a nonzero number.')
  }
}

/**
 * Define la referencia (o reusa la de esa fuente), pide lo que falte y agrega la inserción. Si se cancela el punto, la
 * definición recién creada se quita (no queda una referencia sin inserciones).
 */
async function place(ctx: CommandContext, x: XrefHooks, pick: XrefPick, opts: XrefAttachOptions, given: { point: [number, number, number] | null; scale: number | null; rotation: number | null }): Promise<void> {
  const def = await x.define(pick, opts)
  if (typeof def === 'string') return ctx.print(def)
  if (!def.created) ctx.print(`"${pick.fileName}" is already attached as ${def.name}: another reference to it is inserted.`)
  const drop = () => {
    if (def.created) detachXref(ctx.doc, def.name)
  }
  let point = given.point
  if (!point) {
    const r = await ctx.getPoint('Specify insertion point: ')
    if (r.kind !== 'point') return drop()
    point = [r.point.x, r.point.y, r.point.z]
  }
  let scale = given.scale !== null ? given.scale * def.unitFactor : null
  if (scale === null) {
    scale = await askScale(ctx, def.unitFactor)
    if (scale === null) return drop()
  }
  let deg = given.rotation
  if (deg === null) {
    const s = await ctx.getString('Specify rotation angle <0>: ', { default: '0', word: true })
    if (s === null) return drop()
    const v = Number(s.trim().replace(',', '.') || '0')
    deg = isFinite(v) ? v : 0
  }
  ctx.doc.addEntity({ type: 'INSERT', layer: ctx.currentLayerId(), props: { name: def.name, position: point, scale: [scale, scale, scale], rotation: (deg * Math.PI) / 180 } })
  const link = ctx.doc.getBlock(def.name)?.xref
  if (def.created) ctx.print(`Attached "${pick.fileName}" as ${def.name} (${link?.overlay ? 'Overlay' : 'Attachment'}, path "${link?.path ?? ''}")${def.unitFactor !== 1 ? `, unit scale ${Number(def.unitFactor.toFixed(6))}` : ''}.`)
}

/** -XATTACH (y -XREF Attach/Overlay): archivo, tipo, tipo de ruta, punto, escala y giro por línea de comandos. */
async function attachByPrompts(ctx: CommandContext, overlay?: boolean): Promise<void> {
  const x = ctx.app.xrefs ?? noHooks(ctx)
  if (!x) return
  const typed = (await ctx.getString('Path to file to attach (~ to browse): ', { default: '' }))?.trim()
  if (!typed) return
  const pick = typed === '~' ? await x.browse() : await x.locate(typed)
  if (!pick) {
    if (typed !== '~')
      ctx.print(ctx.app.workspaceName() ? `"${typed}" was not found from the drawing's folder in the working folder.` : 'Choose a working folder (OPENFOLDER) to attach its files by path, or type ~ to pick a file from this device.')
    return
  }
  const d = x.defaults(pick)
  let isOverlay = overlay
  if (isOverlay === undefined) {
    const kind = await askKeyword(ctx, 'Reference type [Attachment/Overlay] <Attachment>: ', ['Attachment', 'Overlay'], 'Attachment')
    if (!kind) return
    isOverlay = kind === 'Overlay'
  }
  let pathType = d.pathType
  if (d.pathTypes.length > 1) {
    const kw = await askKeyword(ctx, `Path type [Full/Relative/None] <${PATH_LABEL[d.pathType]}>: `, ['Full', 'Relative', 'None'], PATH_LABEL[d.pathType])
    if (!kw) return
    pathType = PATH_OF[kw]
  }
  await place(ctx, x, pick, { name: d.name, overlay: isOverlay, pathType }, { point: null, scale: null, rotation: null })
}

export const xattachCommand: Command = {
  name: 'XATTACH',
  aliases: ['XA'],
  planar: true,
  description: 'Attach a drawing (.cota, DWG, DXF) or a STEP part as a linked external reference',
  async run(ctx) {
    const x = ctx.app.xrefs ?? noHooks(ctx)
    if (!x) return
    // Sin diálogo (lotes, agentes) va por la línea de comandos, como -XATTACH.
    if (!x.dialog) return attachByPrompts(ctx)
    const c = await x.dialog()
    if (!c) return
    await place(ctx, x, c.pick, c, { point: c.point, scale: c.scale, rotation: c.rotation })
  },
}

export const xattachPromptCommand: Command = {
  name: '-XATTACH',
  aliases: ['-XA'],
  planar: true,
  description: 'Attach an external reference from the command line: path, Attachment/Overlay, path type, point, scale and rotation',
  run: (ctx) => attachByPrompts(ctx),
}

export const xrefCommand: Command = {
  name: 'XREF',
  aliases: ['XR', 'EXTERNALREFERENCES', 'ER'],
  description: 'External References manager: status, Reload, Unload, Detach, Bind, path and Open of each linked file',
  async run(ctx) {
    const x = ctx.app.xrefs ?? noHooks(ctx)
    if (!x) return
    if (x.manager) return x.manager()
    list(ctx, x, '*')
  },
}

function list(ctx: CommandContext, x: XrefHooks, pattern: string): void {
  const rows = x.rows()
  if (!rows.length) return ctx.print('The drawing has no external references.')
  const shown = rows.filter((r) => matchXrefNames(pattern, [r.name]).length)
  if (!shown.length) return ctx.print(`No external reference matches "${pattern}".`)
  ctx.print('Xref name         Status           Type     Instances  Path')
  for (const r of shown) ctx.print(`${r.name.padEnd(18)}${XREF_STATUS_TEXT[r.status].padEnd(17)}${(r.overlay ? 'Overlay' : 'Attach').padEnd(9)}${String(r.instances).padEnd(11)}${r.path}${r.found ? `  (found: ${r.found})` : ''}`)
  ctx.print(`Total Xref(s): ${shown.length}`)
}

/** Nombres tecleados (comas y comodines) que son referencias del dibujo; null si se canceló. */
async function askNames(ctx: CommandContext, x: XrefHooks, prompt: string): Promise<string[] | null> {
  const typed = (await ctx.getString(prompt, { default: '' }))?.trim()
  if (!typed) return null
  const names = matchXrefNames(typed, x.rows().map((r) => r.name))
  if (!names.length) {
    ctx.print(`No external reference matches "${typed}".`)
    return null
  }
  return names
}

export const xrefPromptCommand: Command = {
  name: '-XREF',
  aliases: ['-XR'],
  description: 'External references from the command line: ? (list), Bind, Detach, Path, Unload, Reload, Overlay, Attach',
  async run(ctx) {
    const x = ctx.app.xrefs ?? noHooks(ctx)
    if (!x) return
    const kw = await askKeyword(ctx, 'Enter an option [?/Bind/Detach/Path/Unload/Reload/Overlay/Attach] <Attach>: ', ['?', 'Bind', 'Detach', 'Path', 'Unload', 'Reload', 'Overlay', 'Attach'], 'Attach')
    if (!kw) return
    if (kw === 'Attach' || kw === 'Overlay') return attachByPrompts(ctx, kw === 'Overlay')
    if (kw === '?') {
      const typed = await ctx.getString('Enter xref(s) to list <*>: ', { default: '*' })
      if (typed === null) return
      return list(ctx, x, typed.trim() || '*')
    }
    if (kw === 'Path') {
      const names = await askNames(ctx, x, 'Edit path for which xref(s): ')
      if (!names) return
      for (const name of names) {
        const row = x.rows().find((r) => r.name === name)
        ctx.print(`Xref name: ${name}`)
        ctx.print(`Old path: ${row?.path ?? ''}`)
        const path = (await ctx.getString('Enter new path: ', { default: '' }))?.trim()
        if (path === undefined) return
        if (!path) continue
        ctx.print(await x.setPath(name, path))
      }
      return
    }
    const op = kw === 'Bind' ? 'bind' : kw === 'Detach' ? 'detach' : kw === 'Unload' ? 'unload' : 'reload'
    const names = await askNames(ctx, x, `Enter xref name(s) to ${kw.toLowerCase()}: `)
    if (!names) return
    for (const line of await x.run(op, names)) ctx.print(line)
  },
}
