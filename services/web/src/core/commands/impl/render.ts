import type { Command } from '../types'
import { addMaterial, assignMaterial, isRendered } from '../../materials/assign'
import { libraryItem, MATERIAL_LIBRARY } from '../../materials/library'

/** RENDER, MATERIALS y MATASSIGN: la vista de render, el panel de materiales y asignar uno sin panel. */
export const renderCommand: Command = {
  name: 'RENDER',
  aliases: ['RR'],
  description: 'Render view: photorealistic image or animation of the model with materials, lights, cameras and HDRI environments; it runs on your computer',
  async run(ctx) {
    if (!ctx.app.renderView) return ctx.print('The render view needs the drawing window.')
    ctx.app.renderView()
  },
}

export const materialsCommand: Command = {
  name: 'MATERIALS',
  aliases: ['MAT', 'RMAT'],
  description: 'Materials panel: choose, assign and edit the render materials of the selected objects',
  async run(ctx) {
    if (!ctx.app.materialsPanel) return ctx.print('The materials panel needs the drawing window.')
    ctx.app.materialsPanel()
  },
}

export const matassignCommand: Command = {
  name: 'MATASSIGN',
  aliases: [],
  description: 'Assign a render material by name (from the drawing or the library) to the selected objects; ByLayer removes it',
  async run(ctx) {
    const ids = await ctx.getSelection('Select objects: ')
    const ents = (ids ?? []).flatMap((id) => ctx.doc.getEntity(id) ?? []).filter(isRendered)
    if (!ents.length) return ctx.print('No objects that can have a material (solids, meshes, regions and blocks can).')
    const text = await ctx.getString('Material name or [?/ByLayer]: ')
    if (text === null) return
    const name = text.trim()
    if (name === '?') {
      for (const m of ctx.doc.materials) ctx.print(`  ${m.name} (in this drawing)`)
      return ctx.print(`Library: ${MATERIAL_LIBRARY.map((m) => m.name).join(', ')}.`)
    }
    if (!name) return
    if (/^by ?layer$/i.test(name)) return ctx.print(`${assignMaterial(ctx.doc, ents, null)} object(s) now use the material of their layer.`)
    const own = ctx.doc.materials.find((m) => m.name.toLowerCase() === name.toLowerCase())
    const item = own ? undefined : libraryItem(name)
    if (!own && !item) return ctx.print(`There is no material named "${name}" (? lists them).`)
    const m = own ?? addMaterial(ctx.doc, item!)
    ctx.print(`${m.name}: assigned to ${assignMaterial(ctx.doc, ents, m.id)} object(s).`)
  },
}
