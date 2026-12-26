import { DocumentModel } from '../document/DocumentModel'
import type { DocumentData, Entity, PartRecipe } from '../document/types'
import { partBlock } from './library'

/** Una pieza sola en un dibujo nuevo, en milímetros: para verla y para descargarla. */
export function partDocument(r: PartRecipe): DocumentModel {
  const doc = DocumentModel.createDefault()
  const def = partBlock(r)
  doc.setBlock(def)
  doc.addEntity({ type: 'INSERT', layer: '0', props: { name: def.name, position: [0, 0, 0], scale: [1, 1, 1], rotation: 0 } })
  return doc
}

/** Sus sólidos sueltos, para lo que no entiende de bloques. */
export const partSolids = (r: PartRecipe): Array<Entity & { type: 'SOLID3D' }> => partBlock(r).entities.filter((e): e is Entity & { type: 'SOLID3D' } => e.type === 'SOLID3D')

export const partJson = (r: PartRecipe): DocumentData => partDocument(r).toJSON()
