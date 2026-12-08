import { describe, it, expect } from 'vitest'
import { DocumentModel, MODEL_TAB } from './DocumentModel'
import type { Entity } from './types'

/** El índice id → entidad de `DocumentModel` (buscar por id dejó de recorrer las listas). */

const line = (x: number) => ({ type: 'LINE' as const, layer: '0', props: { start: [x, 0, 0] as [number, number, number], end: [x + 1, 0, 0] as [number, number, number] } })

/** Cuenta las lecturas de `id` de las entidades (una búsqueda lineal lee el de cada una que recorre). */
function counted(entities: Entity[]): { reads: () => number } {
  let n = 0
  for (const e of entities) {
    let v = e.id
    Object.defineProperty(e, 'id', {
      get: () => (n++, v),
      set: (x: string) => (v = x),
      enumerable: true,
      configurable: true,
    })
  }
  return { reads: () => n }
}

describe('DocumentModel: índice por id', () => {
  it('encuentra lo agregado, lo restaurado y nada de lo quitado', () => {
    const doc = DocumentModel.createDefault()
    const a = doc.addEntity(line(0))
    const b = doc.addEntity(line(1))
    expect(doc.getEntity(a.id)).toBe(a)
    const c = doc.addEntity(line(2)) // con el índice ya armado
    expect(doc.getEntity(c.id)).toBe(c)
    doc.removeEntity(b.id)
    expect(doc.getEntity(b.id)).toBeUndefined()
    doc.restoreEntity(b)
    const back = doc.getEntity(b.id)!
    expect(back).not.toBe(b) // una copia
    expect(back.props).toEqual(b.props)
    expect(doc.entities.map((e) => e.id)).toEqual([a.id, c.id, b.id])
    expect(doc.getEntity('nope')).toBeUndefined()
  })

  it('DRAWORDER, deshacer (swap) y otra pestaña siguen encontrando la entidad correcta', () => {
    const doc = DocumentModel.createDefault()
    const ids = [0, 1, 2, 3].map((x) => doc.addEntity(line(x)).id)
    expect(doc.reorder([ids[3]], 'back')).toBe(1)
    expect(doc.entities.map((e) => e.id)).toEqual([ids[3], ids[0], ids[1], ids[2]])
    expect(doc.getEntity(ids[3])?.id).toBe(ids[3])
    const before = doc.toJSON()
    doc.removeEntity(ids[0])
    doc.swap(before)
    expect(doc.getEntity(ids[0])).toBe(doc.entities.find((e) => e.id === ids[0]))
    // En un layout, lo del papel primero; lo del modelo también se encuentra.
    const L = doc.layouts[0].id
    doc.setActiveTab(L)
    const paper = doc.addEntity(line(9))
    expect(doc.getEntity(paper.id)).toBe(paper)
    expect(doc.getEntity(ids[1])?.id).toBe(ids[1])
    doc.setActiveTab(MODEL_TAB)
    expect(doc.getEntity(paper.id)).toBe(paper)
    expect(doc.entities.some((e) => e.id === paper.id)).toBe(false)
  })

  it('un id cambiado en el lugar no devuelve la entidad vieja', () => {
    const doc = DocumentModel.createDefault()
    const a = doc.addEntity(line(0))
    const old = a.id
    expect(doc.getEntity(old)).toBe(a)
    a.id = 'renamed'
    expect(doc.getEntity(old)).toBeUndefined()
    expect(doc.getEntity('renamed')).toBe(a)
  })

  it('buscar n ids lee cada id una cantidad de veces acotada (no n²)', () => {
    const doc = DocumentModel.createDefault()
    const n = 3000
    for (let i = 0; i < n; i++) doc.addEntity(line(i))
    const ids = doc.entities.map((e) => e.id)
    const c = counted(doc.entities)
    for (const id of ids) expect(doc.getEntity(id)?.id).toBe(id)
    // Antes: ~n²/2 = 4,5 millones de lecturas. Con el índice: armarlo (n) y validar cada acierto (2 por búsqueda).
    expect(c.reads()).toBeLessThan(5 * n)
    // DRAWORDER de la mitad tampoco recorre la lista por cada id.
    const before = c.reads()
    doc.reorder(ids.slice(0, n / 2), 'front')
    expect(c.reads() - before).toBeLessThan(10 * n)
  })

  it('sin sombreados asociativos, actualizarlos no recorre los ids del dibujo', () => {
    const doc = DocumentModel.createDefault()
    for (let i = 0; i < 500; i++) doc.addEntity(line(i))
    const c = counted(doc.entities)
    expect(doc.updateAssociativeHatches()).toBe(false)
    expect(c.reads()).toBe(0)
  })
})

describe('DocumentModel.adopt', () => {
  it('abre el dibujo sin copiarlo y queda como con load', () => {
    const src = DocumentModel.createDefault('x')
    src.addEntity(line(0))
    const data = src.toJSON()
    const a = DocumentModel.createDefault()
    const b = DocumentModel.createDefault()
    a.load(data)
    b.adopt(src.toJSON())
    expect(b.toJSON()).toEqual(a.toJSON())
    const own = src.toJSON()
    b.adopt(own)
    expect(b.entities).toBe(own.entities) // el mismo arreglo: no se copió
    expect(b.nextEntityId()).toBe(a.nextEntityId()) // los ids siguen después de los del dibujo
  })
})

describe('DocumentModel.toFileText', () => {
  it('es el mismo texto que JSON.stringify(toFileJSON()) y no copia el dibujo', () => {
    const doc = DocumentModel.createDefault('x')
    for (let i = 0; i < 5; i++) doc.addEntity(line(i))
    doc.addEntity({ type: 'MESH3D', layer: '0', props: { vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], faces: [[0, 1, 2]] } })
    expect(doc.toFileText()).toBe(JSON.stringify(doc.toFileJSON()))
    const c = counted(doc.entities)
    doc.toFileText()
    expect(c.reads()).toBe(1 * doc.entities.length) // sólo el stringify lee cada id una vez (una copia leería otra más)
  })
})
