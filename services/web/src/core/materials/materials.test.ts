import { describe, expect, it } from 'vitest'
import { DocumentModel } from '../document/DocumentModel'
import type { Entity } from '../document/types'
import { expandEntities } from '../editing/block'
import { makeClip, pasteClip } from '../editing/clipData'
import { cloneEntityInput } from '../editing/edit'
import { applyXrefContent, contentOfDrawing } from '../io/xrefLink'
import { matchProperties } from '../commands/impl/matchprop'
import { addMaterial, assignMaterial, describeSelection, editMap, editParam, makeUnique, materialIdOf } from './assign'
import { cleanParam, freeName, paramOf, readMaterial, sameLook, setParam } from './material'

const box = (doc: DocumentModel, layer = '0'): Entity => doc.addEntity({ type: 'SOLID3D', layer, props: { op: 'BOX', origin: [0, 0, 0], width: 10, depth: 10, height: 10 } })

function setup() {
  const doc = DocumentModel.createDefault()
  const wood = addMaterial(doc, { name: 'Oak', color: '#aa7744', roughness: 0.4 })
  const steel = addMaterial(doc, { name: 'Steel', color: '#888888', metalness: 1, roughness: 0.2 })
  const [a, b, c] = [box(doc), box(doc), box(doc)]
  assignMaterial(doc, [a, c], wood.id)
  assignMaterial(doc, [b], steel.id)
  return { doc, wood, steel, a, b, c }
}

describe('materiales: parámetros', () => {
  it('acota los números, valida los colores y descarta lo que no sirve', () => {
    expect(cleanParam('roughness', 3)).toBe(1)
    expect(cleanParam('ior', 0)).toBe(1)
    expect(cleanParam('color', '#ABCDEF')).toBe('#abcdef')
    expect(cleanParam('color', 'red')).toBeUndefined()
    expect(cleanParam('roughness', NaN)).toBeUndefined()
    expect(cleanParam('thinWalled', 1)).toBeUndefined()
    expect(cleanParam('mapProjection', 'otra')).toBeUndefined()
  })

  it('no guarda un valor igual al inicial', () => {
    const m = { id: 'M1', name: 'x', roughness: 0.2 }
    expect(setParam(m, 'roughness', 0.5)).toBe(true)
    expect(m).toEqual({ id: 'M1', name: 'x' })
    expect(setParam(m, 'roughness', 0.5)).toBe(false)
  })

  it('lee un material de un archivo sin confiar en él', () => {
    expect(readMaterial({ name: 'sin id' })).toBeNull()
    expect(readMaterial(null)).toBeNull()
    expect(readMaterial({ id: 'M1', name: ' A ', roughness: 9, color: 5, raro: 1, maps: { color: { proc: 'wood', seed: 2 }, bump: { proc: 'no' }, otro: { image: 'T1' } } })).toEqual({
      id: 'M1', name: 'A', roughness: 1, maps: { color: { proc: 'wood', seed: 2 } },
    })
  })

  it('nombres libres', () => {
    expect(freeName('Oak', [])).toBe('Oak')
    expect(freeName('Oak', ['oak', 'Oak 2'])).toBe('Oak 3')
    expect(freeName('Oak 2', ['Oak', 'Oak 2'])).toBe('Oak 3')
  })
})

describe('materiales: selección y edición en lote', () => {
  it('muestra lo común y null (*VARIES*) en lo que difiere', () => {
    const { doc, a, b } = setup()
    const s = describeSelection(doc, [a, b])
    expect([s.count, s.materials.length, s.others]).toEqual([2, 2, 1])
    expect(s.value('roughness')).toBeNull()
    expect(s.value('ior')).toBe(1.5)
    expect(s.map('color')).toBeUndefined()
  })

  it('cambia un parámetro en todos y conserva el resto de cada uno', () => {
    const { doc, a, b, wood, steel } = setup()
    expect(editParam(doc, [a, b], 'roughness', 0.9)).toBe(2)
    const [w, s] = [wood.id, steel.id].map((id) => doc.materials.find((m) => m.id === id)!)
    expect([w.roughness, w.color, s.roughness, s.color, s.metalness]).toEqual([0.9, '#aa7744', 0.9, '#888888', 1])
    expect(editParam(doc, [a, b], 'roughness', 0.9)).toBe(0)
  })

  it('no toca los objetos guardados antes: la copia para deshacer sigue igual', () => {
    const { doc, a } = setup()
    const before = doc.toJSON()
    editParam(doc, [a], 'roughness', 0.1)
    expect(before.materials![0].roughness).toBe(0.4)
    doc.load(before)
    expect(doc.materials[0].roughness).toBe(0.4)
  })

  it('50 piezas con materiales distintos: un cambio y lo demás igual', () => {
    const doc = DocumentModel.createDefault()
    const ents = Array.from({ length: 50 }, (_, i) => {
      const e = box(doc)
      assignMaterial(doc, [e], addMaterial(doc, { name: 'M', color: `#0000${(16 + i).toString(16)}`, ior: 1 + i / 100 }).id)
      return e
    })
    const before = structuredClone(doc.materials)
    expect(editParam(doc, ents, 'roughness', 0.33)).toBe(50)
    doc.materials.forEach((m, i) => expect(m).toEqual({ ...before[i], roughness: 0.33 }))
  })

  it('editar piezas sin material les crea uno compartido', () => {
    const doc = DocumentModel.createDefault()
    const [a, b] = [box(doc), box(doc)]
    editParam(doc, [a, b], 'color', '#112233')
    expect(doc.materials).toHaveLength(1)
    expect(a.material).toBe(b.material)
  })

  it('separa sólo las elegidas', () => {
    const { doc, a, c, wood } = setup()
    expect(makeUnique(doc, [a])).toBe(1)
    expect(a.material).not.toBe(wood.id)
    expect(c.material).toBe(wood.id)
    editParam(doc, [a], 'roughness', 0)
    expect(doc.materials.find((m) => m.id === wood.id)!.roughness).toBe(0.4)
    expect(makeUnique(doc, [a])).toBe(0)
  })

  it('pone y quita texturas', () => {
    const { doc, a } = setup()
    expect(editMap(doc, [a], 'color', { proc: 'wood' })).toBe(1)
    expect(describeSelection(doc, [a]).map('color')).toEqual({ proc: 'wood' })
    editMap(doc, [a], 'color', null)
    expect(doc.materials[0].maps).toBeUndefined()
  })
})

describe('materiales: precedencia y viaje con las piezas', () => {
  it('objeto > capa', () => {
    const { doc, a, wood, steel } = setup()
    doc.layers[0].material = steel.id
    expect(materialIdOf(a, doc.layers)).toBe(wood.id)
    assignMaterial(doc, [a], null)
    expect(materialIdOf(a, doc.layers)).toBe(steel.id)
  })

  it('objeto > bloque > capa, también en bloques anidados', () => {
    const { doc, wood, steel } = setup()
    const own = { ...box(doc), id: 'x1', material: wood.id } as Entity
    const bare = { ...box(doc), id: 'x2' } as Entity
    delete bare.material
    doc.setBlock({ name: 'IN', entities: [own, bare] })
    const at = { position: [0, 0, 0], scale: [1, 1, 1], rotation: 0 }
    doc.setBlock({ name: 'OUT', entities: [{ id: 'x3', type: 'INSERT', layer: '0', props: { name: 'IN', ...at } } as Entity] })
    const ins = doc.addEntity({ type: 'INSERT', layer: '0', material: steel.id, props: { name: 'OUT', ...at } as never })
    expect(expandEntities([ins], doc.blocks).map((e) => e.material)).toEqual([wood.id, steel.id])
  })

  it('COPY, MATCHPROP y guardar y abrir conservan el material', () => {
    const { doc, a, b, wood } = setup()
    expect(doc.addEntity(cloneEntityInput(a)).material).toBe(wood.id)
    expect(matchProperties(doc, a, b, ['Material'])).toBe(true)
    expect(b.material).toBe(wood.id)
    const again = DocumentModel.fromJSON(JSON.parse(doc.toFileText()))
    expect(again.getEntity(a.id)!.material).toBe(wood.id)
    expect(again.materials).toEqual(doc.materials)
  })

  it('un archivo con referencias rotas abre sin ellas', () => {
    const { doc, a } = setup()
    const d = doc.toJSON()
    d.materials = [{ id: 'M9', name: 'Otro' }]
    d.layers[0].material = 'M7'
    const m = DocumentModel.fromJSON(d)
    expect(m.getEntity(a.id)!.material).toBeUndefined()
    expect(m.layers[0].material).toBeUndefined()
  })

  it('pegar en otro dibujo lleva el material y su imagen, sin pisar el del mismo id', () => {
    const { doc, a } = setup()
    editMap(doc, [a], 'color', { image: doc.addTexture('data:image/png;base64,AA') })
    const other = DocumentModel.createDefault()
    addMaterial(other, { name: 'Oak', color: '#000000' })
    const clip = JSON.parse(JSON.stringify(makeClip(doc, [a], { x: 0, y: 0, z: 0 })))
    const r = pasteClip(other, clip, { x: 5, y: 0, z: 0 })
    const m = other.materials.find((x) => x.id === other.getEntity(r.ids[0])!.material)!
    // Una imagen de color va sobre blanco: con el color de antes se vería teñida.
    expect([m.name, paramOf(m, 'color')]).toEqual(['Oak 2', '#ffffff'])
    expect(other.texture((m.maps!.color as { image: string }).image)).toBe('data:image/png;base64,AA')
    pasteClip(other, clip, { x: 9, y: 0, z: 0 })
    expect(other.materials).toHaveLength(2) // el mismo aspecto y nombre… del original entra una sola vez
  })

  it('una referencia externa trae sus materiales', () => {
    const { doc, a } = setup()
    const host = DocumentModel.createDefault()
    addMaterial(host, { name: 'Propio', color: '#010203' })
    host.setBlock({ name: 'REF', entities: [], xref: { path: 'x.cota' } })
    applyXrefContent(host, 'REF', contentOfDrawing(doc.toJSON()))
    const e = host.getBlock('REF')!.entities[0]
    const m = host.materials.find((x) => x.id === e.material)!
    expect(sameLook(m, doc.materials.find((x) => x.id === a.material)!)).toBe(true)
  })

  it('al guardar se sueltan las imágenes sin uso', () => {
    const { doc, a } = setup()
    editMap(doc, [a], 'color', { image: doc.addTexture('data:a') })
    doc.addTexture('data:b')
    expect(JSON.parse(doc.toFileText()).textures).toEqual({ T1: 'data:a' })
  })
})
