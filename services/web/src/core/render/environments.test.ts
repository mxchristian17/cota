import { describe, expect, it } from 'vitest'
import { DocumentModel } from '../document/DocumentModel'
import type { DocumentData } from '../document/types'
import { addEnvironment, INCLUDED_ENVIRONMENTS, lightingPatch, readEnvironments, removeEnvironment, type EnvironmentImage } from './environments'
import { patchSetup, readSetup } from './setup'
import { existsSync, readFileSync } from 'node:fs'

const PNG = 'data:image/png;base64,iVBORw0KGgo='
const image = (name: string, more: Partial<EnvironmentImage> = {}): Omit<EnvironmentImage, 'id'> => ({ name, width: 1024, height: 512, color: `data:image/jpeg;base64,${Buffer.from(name).toString('base64')}`, gain: PNG, stops: 9, light: [120, 30], ...more })
const drawing = (): DocumentModel =>
  new DocumentModel({ entities: [], layers: [{ id: '0', name: '0', color: '#fff', lineWeight: 0.25, lineType: 'CONTINUOUS', locked: false, visible: true, printable: true }], currentLayer: '0' } as unknown as DocumentData)
const reopen = (d: DocumentModel): DocumentModel => new DocumentModel(JSON.parse(d.toFileText()) as DocumentData)

describe('HDRI del dibujo', () => {
  it('se guarda y se abre idéntico, con la escena que lo usa', () => {
    const d = drawing()
    const id = addEnvironment(d, image('Taller'))
    d.setRenderSetup({ lighting: 'image', envImage: id, backdrop: 'ground', envHeight: 2200, envRotation: -40 })
    const again = reopen(d)
    expect(again.environments).toEqual(d.environments)
    expect(again.renderSetup).toEqual(d.renderSetup)
  })
  it('la misma imagen no se guarda dos veces, y otra nunca toma su id', () => {
    const d = drawing()
    const a = addEnvironment(d, image('a'))
    expect(addEnvironment(d, image('a'))).toBe(a)
    expect(addEnvironment(d, image('b'))).not.toBe(a)
    expect(d.environments).toHaveLength(2)
  })
  it('los propios quedan aunque no se usen; de los incluidos, sólo el que se usa', () => {
    const d = drawing()
    addEnvironment(d, image('mío'))
    const g = addEnvironment(d, image('Garden', { source: 'garden' }))
    d.setRenderSetup({ lighting: 'image', envImage: g })
    expect(reopen(d).environments.map((e) => e.name)).toEqual(['mío', 'Garden'])
    addEnvironment(d, image('Night', { source: 'night' }))
    expect(d.environments.map((e) => e.name)).toEqual(['mío', 'Night'])
    d.setRenderSetup({ lighting: 'studio' })
    expect(reopen(d).environments.map((e) => e.name)).toEqual(['mío'])
    removeEnvironment(d, d.environments[0].id)
    expect(d.environments.map((e) => e.name)).toEqual(['Night'])
  })
  it('descarta lo que no es una imagen incluida en el archivo', () => {
    const ok = { ...image('a'), id: 'X' }
    expect(readEnvironments([ok, { ...ok }, { ...ok, id: 'Y', color: 'https://example.com/a.jpg' }, { ...ok, id: 'Z', width: 1e9 }, null, 3])).toEqual([ok])
    expect(readEnvironments('nada')).toEqual([])
  })
  it('sin foto no hay luz ni suelo de foto', () => {
    expect(readSetup({ lighting: 'image', backdrop: 'ground' })).toMatchObject({ lighting: 'studio', backdrop: 'floor' })
    expect(readSetup({ lighting: 'sun', envImage: 'X', backdrop: 'ground' }).backdrop).toBe('floor')
  })
  it('cambiar de luz ajusta el fondo que ya no le va', () => {
    expect(patchSetup(readSetup({}), lightingPatch(readSetup({}), 'sun'))).toMatchObject({ lighting: 'sun', showSky: true })
    const sun = patchSetup(readSetup({}), lightingPatch(readSetup({}), 'sun'))
    expect(patchSetup(sun, lightingPatch(sun, 'studio'))).toMatchObject({ lighting: 'studio', showSky: false })
  })
  it('los de fábrica están todos y se pueden leer', () => {
    for (const { source } of INCLUDED_ENVIRONMENTS) {
      const file = `public/render/hdri/${source}`
      expect(existsSync(`${file}.jpg`)).toBe(true)
      expect(readEnvironments([{ ...(JSON.parse(readFileSync(`${file}.json`, 'utf8')) as object), id: 'x' }])).toHaveLength(1)
    }
  })
})
