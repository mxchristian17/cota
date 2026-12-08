import { describe, expect, it } from 'vitest'
import type { BlockDef, Entity, InsertProps } from '../document/types'
import { assemblyIndex, billOfMaterials, blockCounts, bomCsv, childNodes, topNodes } from './structure'

let seq = 0
const solid = (): Entity => ({ id: `s${++seq}`, type: 'SOLID3D', layer: '0', props: { op: 'BOX', origin: [0, 0, 0], width: 1, depth: 1, height: 1 } }) as Entity
const insert = (name: string, p: Partial<InsertProps> = {}): Entity => ({ id: `i${++seq}`, type: 'INSERT', layer: '0', props: { name, position: [0, 0, 0], scale: [1, 1, 1], rotation: 0, ...p } }) as Entity
const line = (): Entity => ({ id: `l${++seq}`, type: 'LINE', layer: '0', props: { start: [0, 0, 0], end: [1, 0, 0] } }) as Entity

/** El ensamble de referencia: Soporte (un sólido propio, una Caja, un Eje) ×2, 3 Caja, un sólido suelto. */
const blocks: BlockDef[] = [
  { name: 'Caja', entities: [solid()] },
  { name: 'Eje', entities: [solid()] },
  { name: 'Rotulo', entities: [line()] },
  { name: 'Soporte', entities: [solid(), insert('Caja'), insert('Eje'), insert('Rotulo')] },
]
const entities = [insert('Soporte'), insert('Soporte'), insert('Caja'), insert('Caja'), insert('Caja'), solid(), insert('Rotulo'), line()]

describe('estructura de un ensamble', () => {
  it('BCOUNT: las anidadas multiplicadas por las de su padre (5 Caja, 9 inserciones 3D), los bloques 2D también', () => {
    expect([...blockCounts(entities, blocks)]).toEqual([
      ['Soporte', 2],
      ['Caja', 5],
      ['Rotulo', 3],
      ['Eje', 2],
    ])
    expect([...blockCounts(entities, blocks, true)]).toEqual([
      ['Soporte', 2],
      ['Caja', 5],
      ['Eje', 2],
    ])
  })

  it('árbol: un nodo por componente de primer nivel, los hijos agrupados con su cantidad y los sólidos por unidad', () => {
    const index = assemblyIndex(blocks)
    const top = topNodes(entities, index)
    expect(top.map((n) => [n.name, n.kind, n.qty, n.solids, n.expandable])).toEqual([
      ['Soporte', 'assembly', 1, 3, true],
      ['Soporte', 'assembly', 1, 3, true],
      ['Caja', 'part', 1, 1, false],
      ['Caja', 'part', 1, 1, false],
      ['Caja', 'part', 1, 1, false],
      ['Loose solids', 'loose', 1, 1, false],
    ])
    const kids = childNodes(top[1], index)
    expect(kids.map((n) => [n.name, n.qty, n.ids])).toEqual([
      ['Caja', 1, [entities[1].id]],
      ['Eje', 1, [entities[1].id]],
    ])
    expect(new Set([...top, ...kids].map((n) => n.key)).size).toBe(8)
  })

  it('anidados con repetición, un ciclo y una vista de dibujo', () => {
    const more: BlockDef[] = [
      ...blocks,
      { name: 'Linea', entities: [insert('Soporte'), insert('Soporte'), insert('Soporte'), insert('Vista', { view: {} as InsertProps['view'] })] },
      { name: 'Vista', entities: [solid()] },
      { name: 'A', entities: [solid(), insert('B')] },
      { name: 'B', entities: [solid(), insert('A')] },
    ]
    const list = [insert('Linea'), insert('Linea'), insert('A')]
    expect(Object.fromEntries(blockCounts(list, more))).toEqual({ Linea: 2, Soporte: 6, Caja: 6, Eje: 6, Rotulo: 6, A: 1, B: 1 })
    const index = assemblyIndex(more)
    const [linea] = topNodes(list, index)
    expect([linea.solids, childNodes(linea, index).map((n) => [n.name, n.qty])]).toEqual([9, [['Soporte', 3]]])
  })

  it('lista de piezas y CSV: las mismas cantidades que BCOUNT, una fila por bloque 3D y los sueltos', () => {
    const rows = billOfMaterials(entities, blocks)
    expect(rows.map((r) => [r.item, r.name, r.kind, r.qty, r.solids])).toEqual([
      [1, 'Soporte', 'assembly', 2, 3],
      [2, 'Caja', 'part', 5, 1],
      [3, 'Eje', 'part', 2, 1],
      [4, 'Loose solids', 'loose', 1, 1],
    ])
    const csv = bomCsv([...rows, { item: 5, name: 'Tapa, "B"', kind: 'part', qty: 1, solids: 1 }])
    expect(csv.split('\n')).toEqual([
      'Item,Name,Type,Quantity,Solids per unit',
      '1,Soporte,assembly,2,3',
      '2,Caja,part,5,1',
      '3,Eje,part,2,1',
      '4,Loose solids,loose,1,1',
      '5,"Tapa, ""B""",part,1,1',
      '',
    ])
  })
})
