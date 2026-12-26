import type { DocumentModel } from '../document/DocumentModel'
import type { Entity, PartRecipe } from '../document/types'
import { designation, ensurePart, partFamily, partOf } from './library'
import { recipeFor } from './search'

/** Cambiar la medida de las piezas ya puestas: la inserción pasa a apuntar al bloque de la otra medida y conserva su lugar. */

type Insert = Entity & { type: 'INSERT' }

/** La pieza estándar que es un objeto del dibujo; null si no lo es. */
export function partOfEntity(doc: DocumentModel, e: Entity | undefined): PartRecipe | null {
  return e?.type === 'INSERT' ? partOf(doc.getBlock(e.props.name)) : null
}

/** Todas las inserciones del dibujo: las del modelo, las de los planos y las de adentro de otros bloques. */
const inserts = (doc: DocumentModel): Insert[] =>
  [doc.modelEntities, ...doc.layouts.map((l) => doc.layoutEntities(l.id)), ...doc.blocks.map((b) => b.entities)].flat().filter((e): e is Insert => e.type === 'INSERT')

/** Las inserciones del mismo espacio que son esa misma pieza. */
export const sameParts = (doc: DocumentModel, name: string): string[] => doc.entities.filter((e) => e.type === 'INSERT' && e.props.name === name).map((e) => e.id)

/** Quita las piezas de la lista que nadie usa: probar medidas no deja un bloque por cada una. */
export function dropUnused(doc: DocumentModel, names: Iterable<string>): void {
  const used = new Set(inserts(doc).map((e) => e.props.name))
  for (const n of new Set(names)) if (!used.has(n) && doc.getBlock(n)?.part) doc.removeBlock(n)
}

/** Cambia lo que se pide de cada pieza y deja lo demás. Devuelve cuántas cambiaron. */
export function changeParts(doc: DocumentModel, ids: string[], to: Partial<PartRecipe>): number {
  const before: string[] = []
  for (const id of ids) {
    const e = doc.getEntity(id)
    const r = partOfEntity(doc, e)
    const f = r && partFamily(to.family ?? r.family)
    if (e?.type !== 'INSERT' || !r || !f) continue
    const next = recipeFor(f, to.size ?? r.size, to.length ?? r.length)
    if (designation(next) === e.props.name) continue
    before.push(e.props.name)
    e.props.name = ensurePart(doc, next)
  }
  if (before.length) {
    dropUnused(doc, before)
    doc.touch()
  }
  return before.length
}
