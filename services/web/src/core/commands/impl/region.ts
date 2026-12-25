import type { Entity } from '../../document/types'
import type { Command } from '../types'
import { commonOf } from '../../document/common'
import { extractLoops } from '../../region/loops'

/**
 * REGION (REG) como el CAD clásico: cada contorno cerrado de los objetos elegidos se convierte en una región. Sirven
 * los objetos cerrados (polilíneas, círculos, elipses, rectángulos, splines) y las cadenas de líneas, arcos y
 * polilíneas abiertas que se cierran punta con punta en un mismo plano. Los objetos de origen se borran (DELOBJ).
 * Trabaja en el plano XY de la UCS actual.
 */
export const regionCommand: Command = {
  name: 'REGION',
  planar: true,
  aliases: ['REG'],
  description: 'Convert closed objects and closed chains of lines and arcs into regions',
  async run(ctx) {
    const ids = await ctx.getSelection('Select objects: ')
    if (!ids?.length) return
    const ents = ids.map((id) => ctx.doc.getEntity(id)).filter((e): e is Entity => !!e)
    const found = extractLoops(ents)
    ctx.print(`${found.length} loop${found.length === 1 ? '' : 's'} extracted.`)
    for (const f of found) {
      ctx.doc.addEntity({ type: 'REGION', layer: f.source.layer, props: { loops: [f.loop] }, ...commonOf(f.source) })
      for (const id of f.ids) ctx.doc.removeEntity(id)
    }
    ctx.print(`${found.length} Region${found.length === 1 ? '' : 's'} created.`)
    ctx.app.clearSelection()
    if (found.length) ctx.doc.touch()
  },
}
