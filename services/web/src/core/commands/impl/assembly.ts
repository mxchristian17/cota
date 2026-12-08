import type { Command } from '../types'
import { blockCounts } from '../../assembly/structure'

/** ASSEMBLY: abre el diálogo con la estructura del ensamble y la lista de piezas. */
export const assemblyCommand: Command = {
  name: 'ASSEMBLY',
  aliases: ['ASM'],
  description: 'Assembly browser: the component tree with quantities, the parts list (CSV) and select, isolate or hide a component',
  async run(ctx) {
    if (!ctx.app.assembly) return ctx.print('The assembly browser needs the drawing window.')
    ctx.app.assembly()
  },
}

/**
 * BCOUNT (el nombre del CAD clásico): cuenta las inserciones de cada bloque en la selección (Enter =
 * todo el espacio actual), con las anidadas multiplicadas por las de su padre.
 */
export const bcountCommand: Command = {
  name: 'BCOUNT',
  aliases: [],
  description: 'Count the block references by name, nested ones included, in the selection or the whole drawing',
  async run(ctx) {
    let list = ctx.doc.entities
    for (;;) {
      const sel = await ctx.getSelectionOrKeyword('Select objects or [All] <All>: ', ['All'])
      if (sel === null) return
      if (sel.kind === 'selection' && sel.ids.length) {
        const ids = new Set(sel.ids)
        list = list.filter((e) => ids.has(e.id))
      } else if (sel.kind === 'selection' && sel.tried) {
        ctx.print('Nothing selected. Select objects, or press Enter for the whole drawing.')
        continue
      }
      break
    }
    const counts = blockCounts(list, ctx.doc.blocks)
    if (!counts.size) return ctx.print('No block references found.')
    const w = Math.max(5, ...[...counts.keys()].map((n) => n.length))
    ctx.print(`${'Block'.padEnd(w)}  Count`)
    ctx.print(`${'-'.repeat(w)}  -----`)
    for (const [name, n] of counts) ctx.print(`${name.padEnd(w)}  ${n}`)
    ctx.print(`${counts.size} block(s), ${[...counts.values()].reduce((a, b) => a + b, 0)} reference(s) in all.`)
  },
}
