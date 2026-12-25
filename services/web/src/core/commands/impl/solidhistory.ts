import type { Command, CommandContext } from '../types'
import type { SolidProps } from '../../document/types'
import {
  deleteOperation,
  historyIssues,
  historyLines,
  moveOperation,
  opLabel,
  renameOperation,
  rollbackTo,
  rollForward,
  setOperation,
  setSuppressed,
  type BooleanOp,
  type HistoryChange,
  type HistoryEdit,
} from '../../editing/solidHistory'
import { nodeAt, refsNote } from '../../editing/solidParams'
import { pickSolid } from './solidparam'

const NAMES = ['List', 'Suppress', 'Unsuppress', 'Rollback', 'Forward', 'Delete', 'Earlier', 'Later', 'Operation', 'Name'] as const
type Option = (typeof NAMES)[number]
const OPTIONS = `[${NAMES.join('/')}]`

/** Opción tipeada (o su comienzo; gana la primera) → nombre; null si no es ninguna. */
function option(raw: string): Option | null {
  const t = raw.trim().toLowerCase()
  for (const o of NAMES) if (t !== '' && o.toLowerCase().startsWith(t)) return o
  return null
}

/** Líneas de List con los errores de reconstrucción (aristas perdidas y el fallo del núcleo, si lo hubo). */
export function listHistory(ctx: CommandContext, props: SolidProps): string[] {
  return historyLines(props, historyIssues(props, ctx.app.solidKernelFailure?.(props)))
}

const BOOLEANS: Record<string, BooleanOp> = { u: 'UNION', s: 'SUBTRACT', i: 'INTERSECT' }

/** Borrar, mover, cambiar el tipo de booleana o nombrar una operación; null = cancelado. */
async function change(ctx: CommandContext, props: SolidProps, opt: Option, path: string): Promise<{ edit: HistoryChange; done: string } | null> {
  const node = nodeAt(props, path)
  const was = node ? opLabel(node) : ''
  if (opt === 'Delete') return { edit: deleteOperation(props, path), done: `${was} deleted.` }
  if (opt === 'Earlier' || opt === 'Later') return { edit: moveOperation(props, path, opt === 'Earlier'), done: `${was} moved one step ${opt.toLowerCase()}.` }
  if (opt === 'Name') {
    const name = await ctx.getString('Name <the type of operation>: ', { default: '' })
    return name === null ? null : { edit: renameOperation(props, path, name), done: name.trim() ? `${was} is now ${name.trim()}.` : `${was} has its own type as name again.` }
  }
  const raw = await ctx.getString('Operation [Union/Subtract/Intersect]: ', { word: true })
  if (raw === null) return null
  const op = BOOLEANS[raw.trim()[0]?.toLowerCase() ?? '']
  if (!op) return { edit: { ok: false, error: `Unknown operation "${raw.trim()}". Options: [Union/Subtract/Intersect].` }, done: '' }
  return { edit: setOperation(props, path, op), done: `${was} is now ${op.toLowerCase()}.` }
}

/**
 * -SOLIDHISTORY: el historial de un sólido por línea de comandos y scripts. `List` muestra las operaciones
 * (la base primero, las herramientas anidadas) con su ruta, estado y errores; `Suppress`/`Unsuppress` apagan o
 * prenden una operación por su ruta; `Rollback` deja activas sólo las operaciones hasta la indicada y `Forward` las
 * vuelve a activar todas; `Delete`, `Earlier`, `Later`, `Operation` y `Name` borran, mueven, cambian el tipo de booleana y nombran. Cada cambio es un paso de deshacer. Es lo que corre el panel de historial.
 */
export const solidhistoryCliCommand: Command = {
  name: '-SOLIDHISTORY',
  aliases: [],
  description: "Show a solid's history (operations, paths, errors); suppress, delete, move, rename or change an operation; roll back to one or forward",
  async run(ctx) {
    const solid = await pickSolid(ctx)
    if (!solid) return
    ctx.markPicked([solid.id])
    for (;;) {
      const raw = await ctx.getString(`Enter an option ${OPTIONS} <List>: `, { default: 'List', word: true })
      if (raw === null) return
      const opt = option(raw)
      if (!opt) {
        ctx.print(`Unknown option "${raw.trim()}". Options: ${OPTIONS}.`)
        continue
      }
      if (opt === 'List') {
        for (const line of listHistory(ctx, solid.props)) ctx.print(line)
        continue
      }
      if (opt === 'Delete' || opt === 'Earlier' || opt === 'Later' || opt === 'Operation' || opt === 'Name') {
        const path = await ctx.getString('Node path: ', { default: '', word: true })
        if (path === null) return
        const r = await change(ctx, solid.props, opt, path.trim())
        if (!r) return
        if (!r.edit.ok) {
          ctx.print(r.edit.error)
          continue
        }
        solid.props = r.edit.props
        ctx.doc.touch()
        ctx.print(`${r.done}${refsNote(r.edit.refs)}`)
        return
      }
      let edit: HistoryEdit
      let what = ''
      if (opt === 'Forward') edit = rollForward(solid.props)
      else {
        const path = await ctx.getString(opt === 'Rollback' ? 'Roll back to node path: ' : 'Node path: ', { default: '', word: true })
        if (path === null) return
        const node = nodeAt(solid.props, path.trim())
        what = node ? `${opLabel(node)} (path ${path.trim() === '' ? '""' : path.trim()})` : ''
        edit = opt === 'Rollback' ? rollbackTo(solid.props, path) : setSuppressed(solid.props, path, opt === 'Suppress')
      }
      if (!edit.ok) {
        ctx.print(edit.error)
        continue
      }
      if (!edit.changed) return ctx.print(opt === 'Forward' ? 'Nothing is rolled back.' : `${what} is already ${opt === 'Unsuppress' ? 'active' : opt === 'Suppress' ? 'suppressed' : 'the last active operation'}.`)
      solid.props = edit.props
      ctx.doc.touch()
      if (opt === 'Forward') ctx.print(`Rolled forward: ${edit.changed} operation(s) active again.`)
      else if (opt === 'Rollback') ctx.print(`Rolled back to ${what}: ${edit.changed} operation(s) after it are not built until Forward.`)
      else ctx.print(`${what} ${opt === 'Suppress' ? 'suppressed' : 'active again'}.`)
      return
    }
  },
}

/** SOLIDHISTORY: abre el panel de historial del sólido seleccionado (sin ventana, la versión de línea). */
export const solidhistoryCommand: Command = {
  name: 'SOLIDHISTORY',
  aliases: ['SHISTORY'],
  description: 'History panel of the selected solid: its operations in order, edit their parameters, suppress, roll back and see rebuild errors',
  async run(ctx) {
    if (!ctx.app.solidHistory) return solidhistoryCliCommand.run(ctx)
    ctx.app.solidHistory()
  },
}
