import { describe, expect, it } from 'vitest'
import { DocumentModel } from '../document/DocumentModel'
import { addMaterial } from './assign'
import { addLibrary, patchLibrary, readLibraries, readLibraryFile, removeLibrary, saveToLibrary, writeLibraryFile } from './libraries'
import { LIBRARY_FAMILIES, libraryItem, MATERIAL_LIBRARY } from './library'
import { withUsedTextures } from './transfer'

const PNG = 'data:image/png;base64,AAAA'
const oak = { id: 'M1', name: 'Oak', color: '#aa7744' }

describe('biblioteca de fábrica', () => {
  it('cada material está en una subfamilia que existe, con un nombre único y ninguna queda vacía', () => {
    for (const m of MATERIAL_LIBRARY) expect(LIBRARY_FAMILIES[m.category as keyof typeof LIBRARY_FAMILIES], m.name).toContain(m.group)
    expect(new Set(MATERIAL_LIBRARY.map((m) => m.name.toLowerCase())).size).toBe(MATERIAL_LIBRARY.length)
    for (const [family, groups] of Object.entries(LIBRARY_FAMILIES)) for (const g of groups) expect(MATERIAL_LIBRARY.some((m) => m.category === family && m.group === g), `${family} ${g}`).toBe(true)
  })
  it('trae 24 melaminas y 4 tableros crudos', () => {
    const boards = MATERIAL_LIBRARY.filter((m) => m.category === 'Melamine & boards')
    expect(boards.filter((m) => m.group === 'Raw boards')).toHaveLength(4)
    expect(boards.filter((m) => m.group !== 'Raw boards')).toHaveLength(24)
  })
  it('al pasar al dibujo no lleva la subfamilia', () => {
    expect(addMaterial(DocumentModel.createDefault(), libraryItem('osb')!)).not.toHaveProperty('group')
  })
})

describe('bibliotecas propias', () => {
  it('guarda, actualiza por nombre y carpeta, renombra y borra', () => {
    const doc = DocumentModel.createDefault()
    const { id } = addLibrary(doc, ' Kitchen ')
    saveToLibrary(doc, id, oak, 'Doors')
    saveToLibrary(doc, id, oak)
    saveToLibrary(doc, id, { ...oak, color: '#112233' }, 'Doors')
    expect(doc.libraries).toEqual([{ id, name: 'Kitchen', materials: [{ name: 'Oak', color: '#112233', group: 'Doors' }, { name: 'Oak', color: '#aa7744' }] }])
    patchLibrary(doc, id, { name: 'Bath' })
    expect(addLibrary(doc, 'bath').name).toBe('bath 2')
    removeLibrary(doc, id)
    expect(doc.libraries.map((l) => l.name)).toEqual(['bath 2'])
  })
  it('sus imágenes se guardan con el dibujo aunque ninguna pieza las use', () => {
    const doc = DocumentModel.createDefault()
    const image = doc.addTexture(PNG)
    doc.addTexture('data:image/png;base64,BBBB')
    saveToLibrary(doc, addLibrary(doc, 'A').id, { ...oak, maps: { color: { image } } } as typeof oak)
    const kept = withUsedTextures(JSON.parse(JSON.stringify({ textures: { [image]: PNG, T2: 'x' }, materialLibraries: doc.libraries })))
    expect(kept.textures).toEqual({ [image]: PNG })
  })
  it('de un archivo toma sólo lo que se entiende', () => {
    expect(readLibraries('x')).toEqual([])
    expect(readLibraries([null, { name: '' }, { id: 'a', name: 'A', materials: [{ name: 'Oak', roughness: 9, foo: 1 }, { color: '#fff' }, null] }, { id: 'a', name: 'B' }])).toEqual([
      { id: 'a', name: 'A', materials: [{ name: 'Oak', roughness: 1 }] },
      { id: 'ML1', name: 'B', materials: [] },
    ])
  })
})

describe('.cotamat', () => {
  const lib = { id: 'ML1', name: 'Kitchen', materials: [{ name: 'Oak', group: 'Doors', maps: { color: { image: 'T7' } } }] }
  it('va y vuelve con sus imágenes, con la clave del dibujo nuevo', () => {
    const doc = DocumentModel.createDefault()
    const back = readLibraryFile(writeLibraryFile(lib, () => PNG), (u) => doc.addTexture(u))!
    expect(back).toEqual({ name: 'Kitchen', materials: [{ name: 'Oak', group: 'Doors', maps: { color: { image: 'T1' } } }] })
    expect(doc.texture('T1')).toBe(PNG)
  })
  it.each(['https://example.com/a.png', 'data:text/html;base64,AAAA', 'data:image/svg+xml;base64,AAAA', 5])('no acepta %j como imagen', (url) => {
    const added: string[] = []
    const back = readLibraryFile(JSON.stringify({ format: 'cotamat', name: 'A', materials: lib.materials, textures: { T7: url } }), (u) => (added.push(u), 'T1'))!
    expect(added).toEqual([])
    expect(back.materials[0].maps?.color).toBeUndefined()
  })
  it('rechaza otro archivo', () => {
    for (const x of ['', 'null', '{}', '[1]', '{"format":"otro","materials":[]}']) expect(readLibraryFile(x, () => '')).toBeNull()
  })
})
