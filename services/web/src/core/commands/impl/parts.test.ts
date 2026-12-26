import type { SolidEntity } from '../../document/types'
import { describe, expect, it, vi } from 'vitest'
import { makeEngine } from '../../../test/engineHarness'
import { changeParts, partOfEntity, sameParts } from '../../parts/change'
import { FAMILIES } from '../../parts/library'
import { parsePart, searchParts } from '../../parts/search'
import type { AppHooks } from '../types'
import type { InsertProps } from '../../document/types'
import type { Vec3 } from '../../math'

const PLATE = {
  op: 'SUBTRACT',
  operands: [
    { op: 'BOX', origin: [-50, -50, 0], width: 100, depth: 100, height: 20 },
    { op: 'CYLINDER', base: [0, 0, -1], axis: [0, 0, 1], radius: 4.5, height: 22 },
  ],
}
/** Una vista desde arriba o desde abajo. */
const view = { dir: [0, 0, -1] as Vec3 }
const viewRay: AppHooks['viewRay'] = (p) => ({ origin: [p.x, p.y, -1000 * view.dir[2]], dir: view.dir, tol: 1 })
const setup = (hooks: Partial<AppHooks> = {}) => {
  view.dir = [0, 0, -1]
  return makeEngine({ viewRay, ...hooks })
}
const inserts = (h: ReturnType<typeof setup>): InsertProps[] => h.ofType('INSERT').map((e) => e.props as InsertProps)

describe('PARTS y -PARTS', () => {
  it('PARTS abre el panel', async () => {
    const partsPanel = vi.fn()
    await setup({ partsPanel }).run('PARTS')
    expect(partsPanel).toHaveBeenCalledOnce()
  })

  it('pone tornillo, arandela y tuerca en un agujero, con la medida que va', async () => {
    const used: string[] = []
    const h = setup({ partUsed: (r) => void used.push(`${r.family} ${r.size} ${r.length ?? ''}`.trim()) })
    h.add('SOLID3D', PLATE)
    await h.run('-PARTS', 'washer m5', 'Match')
    await h.click(1, 0)
    await h.run('')
    await h.run('-PARTS', 'iso 4017 m20 60', 'M')
    await h.click(1, 0)
    await h.run('')
    view.dir = [0, 0, 1]
    await h.run('-PARTS', 'nut', 'M')
    await h.click(1, 0)
    await h.run('')
    expect(used).toEqual(['ISO7089 M8', 'ISO4017 M8 35', 'ISO4032 M8'])
    const [w, b, n] = inserts(h)
    expect([w.name, b.name, n.name]).toEqual(['ISO 7089 - M8', 'ISO 4017 - M8 x 35', 'ISO 4032 - M8'])
    expect(w.position[2]).toBeCloseTo(20, 3)
    expect(b.position[2]).toBeCloseTo(21.6, 3)
    expect(n.position[2]).toBeCloseTo(0, 3)
    expect([w.normal, b.normal]).toEqual([undefined, undefined])
    expect(n.normal![2]).toBeCloseTo(-1, 6)
    expect(h.prints).toContain('ISO 4032 - M8 placed on the M8 shaft.')
  })

  it('con Set trae las arandelas y la tuerca, y Undo las saca todas juntas', async () => {
    const h = setup()
    h.add('SOLID3D', PLATE)
    view.dir = [0, 0, -1]
    await h.run('-PARTS', 'iso 4017 m20 60', 'Match', 'Set')
    await h.click(1, 0)
    expect(inserts(h).map((p) => [p.name, Math.round(p.position[2] * 10) / 10 + 0])).toEqual([
      ['ISO 4017 - M8 x 35', 21.6],
      ['ISO 7089 - M8', 20],
      ['ISO 7089 - M8', 0],
      ['ISO 4032 - M8', -1.6],
    ])
    expect(h.prints).toContain('ISO 4017 - M8 x 35, ISO 7089 - M8, ISO 7089 - M8, ISO 4032 - M8 placed in the Ø9 hole.')
    await h.run('Undo')
    expect([inserts(h), h.doc.blocks]).toEqual([[], []])
    await h.run('')
  })

  it('con Hole hace el agujero donde la cara no lo tiene; Undo lo tapa', async () => {
    const h = setup()
    const { id } = h.add('SOLID3D', { op: 'BOX', origin: [-40, -40, 0], width: 80, depth: 80, height: 20 })
    const props = () => (h.doc.getEntity(id) as SolidEntity).props
    view.dir = [0, 0, -1]
    await h.run('-PARTS', 'ISO 4762 - M8 x 30', 'Match', 'Set', 'Hole', 'Through')
    await h.click(10, 5)
    // El alojamiento es de 15: la arandela común, de 16, no entra bajo la cabeza.
    expect(inserts(h).map((p) => [p.name, Math.round(p.position[2] * 10) / 10 + 0])).toEqual([
      ['ISO 4762 - M8 x 25', 11.4],
      ['ISO 7089 - M8', 0],
      ['ISO 4032 - M8', -1.6],
    ])
    expect(props()).toMatchObject({ op: 'SUBTRACT', operands: [{ op: 'BOX' }, { op: 'CYLINDER' }, { op: 'CYLINDER' }] })
    expect(h.prints).toContain('ISO 4762 - M8 x 25, ISO 7089 - M8, ISO 4032 - M8 placed in a new Ø9 hole.')
    await h.run('Undo')
    expect([inserts(h), props().op]).toEqual([[], 'BOX'])
    await h.run('')
  })

  it('con Hole por la línea de comandos, un punto tecleado; donde no hay sólido, lo dice', async () => {
    const h = setup()
    h.add('SOLID3D', { op: 'BOX', origin: [-40, -40, 0], width: 80, depth: 80, height: 40 })
    await h.run('-PARTS', 'ISO 4762 - M8 x 30', 'Hole', 'Tapped', '10,5,40', '200,0,0', '')
    expect(inserts(h).map((p) => p.name)).toEqual(['ISO 4762 - M8 x 30', 'ISO 4762 - M8 x 30'])
    expect(h.prints).toContain('ISO 4762 - M8 x 30 placed in a new M8 hole.')
    expect(h.prints.some((p) => p.startsWith('No hole was made'))).toBe(true)
  })

  it('sin Match respeta la medida pedida; una coordenada libre va parada en la UCS', async () => {
    const h = setup()
    h.add('SOLID3D', PLATE)
    await h.run('-PARTS', 'ISO 4762 - M6 x 20', '0,0,20', '200,0,5', '')
    expect(inserts(h).map((p) => [p.name, p.position.map((v) => Math.round(v))])).toEqual([
      ['ISO 4762 - M6 x 20', [0, 0, 20]],
      ['ISO 4762 - M6 x 20', [200, 0, 5]],
    ])
    expect(h.doc.blocks.map((b) => b.name)).toEqual(['ISO 4762 - M6 x 20'])
    expect(h.prints.at(-1)).toBe('2 parts placed.')
  })

  it('Undo saca la última con su bloque, y ? lista las normas', async () => {
    const h = setup()
    await h.run('-PARTS', '?', 'nut m10', '0,0', 'Undo', 'Undo', '')
    expect(inserts(h)).toEqual([])
    expect(h.doc.blocks).toEqual([])
    expect(h.prints).toContain('Nothing to undo.')
    expect(h.prints.some((p) => p.includes('ISO 4032  Hexagon nut, M3 to M36'))).toBe(true)
  })

  it('explica lo que no entiende', async () => {
    const h = setup()
    await h.run('-PARTS', 'screw m8', 'gear')
    expect(h.prints.some((p) => /matches ISO 4017, ISO 4762, ISO 10642, ISO 7380-1, .*: add the standard/.test(p))).toBe(true)
    expect(h.prints.some((p) => /No standard part matches "gear"/.test(p))).toBe(true)
  })

  it('un bloque ajeno con ese nombre no se pisa', async () => {
    const h = setup()
    h.doc.setBlock({ name: 'ISO 4032 - M8', entities: [] })
    await h.run('-PARTS', 'nut m8', '0,0')
    expect(inserts(h)).toEqual([])
    expect(h.prints.at(-1)).toMatch(/already has a block named/)
  })

  it('cambiar la medida conserva el lugar, vale para todas las iguales y no deja bloques sueltos', async () => {
    const h = setup()
    await h.run('-PARTS', 'ISO 4017 - M8 x 40', '0,0', '50,0', '100,0', '')
    const ids = h.ofType('INSERT').map((e) => e.id)
    expect(sameParts(h.doc, 'ISO 4017 - M8 x 40')).toEqual(ids)
    expect(changeParts(h.doc, [ids[0]], { length: 50 })).toBe(1)
    expect(h.doc.blocks.map((b) => b.name)).toEqual(['ISO 4017 - M8 x 40', 'ISO 4017 - M8 x 50'])
    // Un largo que la otra medida no tiene pasa al más próximo.
    expect(changeParts(h.doc, ids, { size: 'M24' })).toBe(3)
    expect(inserts(h).map((p) => [p.name, p.position[0]])).toEqual([
      ['ISO 4017 - M24 x 50', 0],
      ['ISO 4017 - M24 x 50', 50],
      ['ISO 4017 - M24 x 50', 100],
    ])
    expect(h.doc.blocks).toHaveLength(1)
    expect(changeParts(h.doc, ids, { size: 'M24' })).toBe(0)
    expect(partOfEntity(h.doc, h.doc.getEntity(ids[0]))).toEqual({ family: 'ISO4017', size: 'M24', length: 50 })
  })

  it('tocarla a mano en el editor de bloques la deja como un bloque común; descartar, no', async () => {
    const h = setup()
    await h.run('-PARTS', 'nut m8', '0,0', '')
    const name = 'ISO 4032 - M8'
    await h.run('BEDIT', name, 'LINE', '0,0', '5,5', '', 'BCLOSE', 'Discard')
    expect(h.doc.getBlock(name)!.part).toBeDefined()
    await h.run('BEDIT', name, 'LINE', '0,0', '5,5', '', 'BSAVE', 'BCLOSE')
    expect(h.doc.getBlock(name)!.part).toBeUndefined()
    expect(h.prints.some((p) => p.includes('no longer a standard part'))).toBe(true)
  })
})

describe('buscar una pieza', () => {
  const ids = (t: string): string[] => searchParts(t).families.map((f) => f.id)
  it('por norma, por nombre, en español o con un nombre de taller', () => {
    expect([ids('4014'), ids('ISO 4032'), ids('bulon hexagonal'), ids('grower'), ids('autofrenante'), ids('')]).toEqual([['ISO4014'], ['ISO4032'], ['ISO4014', 'ISO4017'], ['DIN127'], ['ISO7040'], FAMILIES.map((f) => f.id)])
    expect(ids('Tuerca')).toEqual(['ISO4032', 'ISO4035', 'ISO7040'])
  })
  it('a secas es la común; con algo más, la que se nombra', () => {
    const one = (t: string): string | undefined => searchParts(t).one?.id
    expect(['tuerca', 'nut m8', 'arandela', 'allen m8 30', 'tuerca baja', 'arandela ancha m6', 'allen fresada', 'prisionero', 'bolt'].map(one)).toEqual([
      'ISO4032', 'ISO4032', 'ISO7089', 'ISO4762', 'ISO4035', 'ISO7093', 'ISO10642', undefined, undefined,
    ])
  })
  it('con la medida y el largo', () => {
    expect(searchParts('allen m8x30')).toMatchObject({ size: 'M8', length: 30 })
    expect(searchParts('iso 4017 m10 45')).toMatchObject({ size: 'M10', length: 45 })
    expect(ids('allen m7')).toEqual([])
  })
  it('lo que no se dice sale de la última', () => {
    const last = { family: 'ISO4017', size: 'M8', length: 40 }
    expect(parsePart('m10', last)).toEqual({ family: 'ISO4017', size: 'M10', length: 40 })
    expect(parsePart('allen', last)).toEqual({ family: 'ISO4762', size: 'M8', length: 40 })
    expect(parsePart('nut', last)).toEqual({ family: 'ISO4032', size: 'M8' })
    expect(parsePart('ISO 4017 - M8 x 41', last)).toEqual(last)
    expect(parsePart('bolt', last)).toBeNull()
  })
})
