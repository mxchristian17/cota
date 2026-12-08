import { describe, expect, it } from 'vitest'
import type { AttdefProps, BlockDef, Entity, InsertProps, Layer } from '../document/types'
import { exportDxf, importDxf, type DxfEntitySpec, type DxfImportResult } from './dxf'
import { dwgToDxfText, dxfTextToDwg } from './dwg'
import { dxfHandleIssues } from '../../test/dxfHandles'

/** Dibujo con bloques: atributos (uno constante, uno vacío), un bloque anidado, BYBLOCK y escalas raras. */
const layer = (id: string, name: string): Layer => ({ id, name, color: '#ffffff', visible: true, locked: false, frozen: false, printable: true, lineWeight: 0.25, lineType: 'CONTINUOUS' }) as Layer
const layers: Layer[] = [layer('l0', '0'), layer('l1', 'Ejes'), layer('l2', 'Textos')]

const attdef = (id: string, tag: string, value: string, y: number, more: Partial<AttdefProps> = {}): Entity =>
  ({ id, type: 'ATTDEF', layer: 'l2', props: { position: [0, y, 0], height: 2.5, rotation: 0, justify: 'left', normal: [0, 0, 1], kind: 'text', tag, prompt: `${tag}?`, value, ...more } }) as Entity

const blocks: BlockDef[] = [
  {
    name: 'PERNO',
    entities: [
      { id: 'p1', type: 'CIRCLE', layer: 'l0', color: 'BYBLOCK', props: { center: [0, 0, 0], radius: 3, normal: [0, 0, 1] } } as Entity,
      { id: 'p2', type: 'LINE', layer: 'l1', props: { start: [-4, 0, 0], end: [4, 0, 0] } } as Entity,
      attdef('p3', 'CODIGO', 'M8', -5),
      attdef('p4', 'NORMA', 'ISO 4017', -8, { constant: true }),
      attdef('p5', 'OBS', '', -11, { invisible: true }),
      attdef('p6', 'LARGO', '40', -14, { kind: undefined, justify: 'center' }),
    ],
  },
  {
    name: 'PLACA',
    entities: [
      { id: 'q1', type: 'LINE', layer: 'l0', props: { start: [-20, -10, 0], end: [20, -10, 0] } } as Entity,
      { id: 'q2', type: 'INSERT', layer: 'l0', props: { name: 'PERNO', position: [10, 0, 0], scale: [1, 1, 1], rotation: 0, attributes: [{ tag: 'CODIGO', value: 'M6' }, { tag: 'OBS', value: '' }, { tag: 'LARGO', value: '20' }] } } as Entity,
      { id: 'q3', type: 'INSERT', layer: 'l0', props: { name: 'PERNO', position: [-10, 0, 0], scale: [1, 1, 1], rotation: 0 } } as Entity,
    ],
  },
  { name: 'SIN_USO', entities: [{ id: 'u1', type: 'LINE', layer: 'l0', props: { start: [0, 0, 0], end: [1, 1, 0] } } as Entity] },
]

const ins = (id: string, props: Partial<InsertProps> & { name: string }, more: Partial<Entity> = {}): Entity =>
  ({ id, type: 'INSERT', layer: 'l1', props: { position: [0, 0, 0], scale: [1, 1, 1], rotation: 0, ...props }, ...more }) as Entity

const model: Entity[] = [
  ins('a', { name: 'PLACA', position: [100, 50, 0], rotation: Math.PI / 6 }, { color: '#ff0000' }),
  ins('b', { name: 'PERNO', scale: [2, 2, 2], attributes: [{ tag: 'CODIGO', value: 'M10' }, { tag: 'OBS', value: 'galvanizado' }, { tag: 'LARGO', value: '60' }] }),
  ins('c', { name: 'PERNO', position: [5, 5, 5], normal: [1, 0, 0], rotation: 0.3, attributes: [{ tag: 'CODIGO', value: 'M12' }, { tag: 'OBS', value: '' }, { tag: 'LARGO', value: '80' }] }),
  ins('d', { name: 'PLACA', position: [-200, 0, 0], scale: [2, -1, 1] }),
]

const inserts = (list: DxfEntitySpec[]) => list.filter((e) => e.type === 'INSERT').map((e) => e.props as InsertProps)
const close = (a: number[], b: number[], tol = 1e-9) => a.every((x, i) => Math.abs(x - b[i]) <= tol)

/** Lo que la ida y vuelta tiene que conservar (DXF o DWG). */
function expectSameBlocks(r: DxfImportResult): void {
  expect(r.blocks?.map((b) => b.name).sort()).toEqual(['PERNO', 'PLACA', 'SIN_USO'])
  // Las inserciones del modelo vuelven como inserciones (no desarmadas) y sin textos sueltos de los atributos.
  expect(r.entities.map((e) => e.type)).toEqual(['INSERT', 'INSERT', 'INSERT', 'INSERT'])
  const [a, b, c, d] = inserts(r.entities)
  expect(a.name).toBe('PLACA')
  expect(close(a.position, [100, 50, 0])).toBe(true)
  expect(a.rotation).toBeCloseTo(Math.PI / 6, 9)
  expect(r.entities[0].color).toBe('#ff0000')
  expect(close(b.scale, [2, 2, 2])).toBe(true)
  expect(b.attributes).toEqual([{ tag: 'CODIGO', value: 'M10' }, { tag: 'OBS', value: 'galvanizado' }, { tag: 'LARGO', value: '60' }])
  expect(close(c.position, [5, 5, 5])).toBe(true)
  expect(close(c.normal!, [1, 0, 0])).toBe(true)
  expect(c.rotation).toBeCloseTo(0.3, 9)
  expect(c.attributes).toEqual([{ tag: 'CODIGO', value: 'M12' }, { tag: 'OBS', value: '' }, { tag: 'LARGO', value: '80' }])
  expect(close(d.scale, [2, -1, 1])).toBe(true)
  // Definiciones: ATTDEF nativos (constante, invisible), BYBLOCK y el bloque anidado con su atributo.
  const perno = r.blocks!.find((x) => x.name === 'PERNO')!.entities
  const defs = perno.filter((e) => e.type === 'ATTDEF').map((e) => e.props as AttdefProps)
  expect(defs.map((x) => [x.tag, x.prompt, x.value, !!x.constant, !!x.invisible])).toEqual([
    ['CODIGO', 'CODIGO?', 'M8', false, false],
    ['NORMA', 'NORMA?', 'ISO 4017', true, false],
    ['OBS', 'OBS?', '', false, true],
    ['LARGO', 'LARGO?', '40', false, false],
  ])
  expect(perno.find((e) => e.type === 'CIRCLE')?.color).toBe('BYBLOCK')
  expect(perno.find((e) => e.type === 'LINE')?.layerName).toBe('Ejes')
  const placa = r.blocks!.find((x) => x.name === 'PLACA')!.entities
  const nested = inserts(placa)
  expect(nested.map((x) => x.name)).toEqual(['PERNO', 'PERNO'])
  expect(nested[0].attributes).toEqual([{ tag: 'CODIGO', value: 'M6' }, { tag: 'OBS', value: '' }, { tag: 'LARGO', value: '20' }])
  expect(close(nested[1].position, [-10, 0, 0])).toBe(true)
}

describe('bloques nativos en DXF y DWG', () => {
  const dxf = exportDxf(model, layers, 'l0', undefined, { blocks })

  it('las inserciones salen como INSERT con sus ATTRIB y las definiciones como BLOCK con sus ATTDEF', () => {
    expect(dxf.match(/\n0\nINSERT\n/g)).toHaveLength(6) // 4 del modelo y 2 anidadas
    expect(dxf.match(/\n0\nATTRIB\n/g)).toHaveLength(9) // 3 + 3 (modelo) y 3 (anidada); el constante no
    expect(dxf.match(/\n0\nATTDEF\n/g)).toHaveLength(4)
    expect(dxf).not.toMatch(/\n0\nTEXT\n/)
    expect(dxf).toMatch(/\n0\nBLOCK_RECORD\n5\n[0-9A-F]+\n330\n[0-9A-F]+\n100\nAcDbSymbolTableRecord\n100\nAcDbBlockTableRecord\n2\nSIN_USO\n/)
  })

  it('handles únicos, dueños que existen y $HANDSEED mayor que todos', () => {
    expect(dxfHandleIssues(dxf)).toEqual([])
  })

  it('ida y vuelta por DXF: bloques, inserciones y valores de atributos', () => {
    expectSameBlocks(importDxf(dxf))
  })

  it('ida y vuelta por DWG (acad-ts): lo mismo', async () => {
    expectSameBlocks(importDxf(await dwgToDxfText(await dxfTextToDwg(dxf))))
  })

  it('un bloque con el nombre de una capa: sus inserciones (del modelo y anidadas) vuelven del DWG con su bloque', async () => {
    // acad-ts buscaba el nombre en todas las tablas (capas primero): la inserción quedaba sin bloque y no se escribía.
    const same = [...layers, layer('l3', 'PERNO'), layer('l4', 'PLACA')]
    expectSameBlocks(importDxf(await dwgToDxfText(await dxfTextToDwg(exportDxf(model, same, 'l0', undefined, { blocks })))))
  })

  it('sin las definiciones todo sale como antes (sin INSERT ni ATTDEF nativos)', () => {
    const flat = exportDxf([{ id: 't', type: 'ATTDEF', layer: 'l2', props: (blocks[0].entities[2] as Extract<Entity, { type: 'ATTDEF' }>).props } as Entity], layers)
    expect(flat).toMatch(/\n0\nTEXT\n/)
    expect(flat).not.toMatch(/\n0\n(INSERT|ATTDEF)\n/)
    expect(dxfHandleIssues(flat)).toEqual([])
  })
})
