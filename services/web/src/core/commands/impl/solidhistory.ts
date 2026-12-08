import type { Command, CommandContext } from '../types'
import type { SolidProps } from '../../document/types'
import { historyIssues, historyLines, opLabel, rollbackTo, rollForward, setSuppressed, type HistoryEdit } from '../../editing/solidHistory'
import { nodeAt } from '../../editing/solidParams'
import { pickSolid } from './solidparam'

const OPTIONS = '[List/Suppress/Unsuppress/Rollback/Forward]'

/** Opción tipeada (o su inicial) → nombre; null si no es ninguna. */
function option(raw: string): 'List' | 'Suppress' | 'Unsuppress' | 'Rollback' | 'Forward' | null {
  const t = raw.trim().toLowerCase()
  for (const o of ['List', 'Suppress', 'Unsuppress', 'Rollback', 'Forward'] as const) if (t !== '' && o.toLowerCase().startsWith(t)) return o
  return null
}

/** Líneas de List con los errores de reconstrucción (aristas perdidas y el fallo del núcleo, si lo hubo). */
export function listHistory(ctx: CommandContext, props: SolidProps): string[] {
  return historyLines(props, historyIssues(props, ctx.app.solidKernelFailure?.(props)))
}

/**
 * -SOLIDHISTORY: el historial de un sólido por línea de comandos y scripts. `List` muestra las operaciones
 * (la base primero, las herramientas anidadas) con su ruta, estado y errores; `Suppress`/`Unsuppress` apagan o
 * prenden una operación por su ruta; `Rollback` deja activas sólo las operaciones hasta la indicada y `Forward` las
 * vuelve a activar todas. Cada cambio es un paso de deshacer. Es lo que corre el panel de historial.
 */
export const solidhistoryCliCommand: Command = {
  name: '-SOLIDHISTORY',
  aliases: [],
  description: "Show a solid's history (operations, paths, errors), suppress or unsuppress an operation, roll back to one or forward",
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
