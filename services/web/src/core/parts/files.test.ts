import { describe, expect, it } from 'vitest'
import '../../render/csg'
import { DocumentModel } from '../document/DocumentModel'
import { stepAssemblyOf } from '../io/stepTree'
import { partDocument, partSolids } from './files'
import { designation, partOf } from './library'

describe('La pieza sola, para verla o descargarla', () => {
  it('es un dibujo en milímetros con el bloque y su receta, que se vuelve a abrir igual', () => {
    const r = { family: 'ISO4762', size: 'M6', length: 25 }
    const doc = DocumentModel.fromJSON(JSON.parse(JSON.stringify(partDocument(r).toJSON())))
    expect(doc.units).toBe('mm')
    expect(doc.modelEntities).toMatchObject([{ type: 'INSERT', props: { name: designation(r), position: [0, 0, 0] } }])
    expect(partOf(doc.getBlock(designation(r)))).toEqual(r)
    expect(partSolids(r).length).toBeGreaterThan(0)
    const asm = stepAssemblyOf([...doc.modelEntities], doc.blocks, doc.layers, designation(r))
    expect(JSON.stringify(asm)).toContain(designation(r))
  })
})
