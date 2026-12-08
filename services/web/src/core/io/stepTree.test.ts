import { describe, expect, it } from 'vitest'
import type { BlockDef, Entity, InsertProps, Layer, SolidProps } from '../document/types'
import { isRigid, stepAssemblyOf } from './stepTree'
import { locationOf } from './stepWrite'

const layer = (id: string, color: string): Layer => ({ id, name: id, color, lineWeight: 0, lineType: 'Continuous', locked: false, visible: true, printable: true })
const LAYERS = [layer('0', '#ffffff'), layer('L1', '#00ff00')]
const box = (x = 0): SolidProps => ({ op: 'BOX', origin: [x, 0, 0], width: 1, depth: 2, height: 3 })
let seq = 0
const solid = (props: SolidProps, more: Partial<Entity> = {}): Entity => ({ id: `s${++seq}`, type: 'SOLID3D', layer: '0', props, ...more }) as Entity
const insert = (name: string, p: Partial<InsertProps> = {}, more: Partial<Entity> = {}): Entity =>
  ({ id: `i${++seq}`, type: 'INSERT', layer: '0', props: { name, position: [0, 0, 0], scale: [1, 1, 1], rotation: 0, ...p }, ...more }) as Entity

describe('stepAssemblyOf', () => {
  const blocks: BlockDef[] = [
    { name: 'Caja', entities: [solid(box(), { color: '#ff0000' })] },
    { name: 'Eje', entities: [solid(box(), { color: 'BYBLOCK' })] },
    { name: 'Rotulo', entities: [{ id: 'l', type: 'LINE', layer: '0', props: { start: [0, 0, 0], end: [1, 0, 0] } } as Entity] },
    { name: 'Malla', entities: [{ id: 'm', type: 'MESH3D', layer: '0', props: { vertices: [], faces: [] } } as unknown as Entity] },
    {
      name: 'Soporte',
      entities: [solid(box(), { layer: 'L1' }), insert('Caja', { position: [5, 0, 0] }), insert('Eje', { rotation: 0.5 }, { color: '#0000ff' }), insert('Malla'), insert('Rotulo')],
    },
  ]

  it('un componente por inserción rígida, definiciones de abajo hacia arriba y compartidas, con sus colores', () => {
    const a = stepAssemblyOf(
      [insert('Soporte', { position: [100, 0, 0], normal: [1, 0, 0] }), insert('Soporte', {}, { color: '#ffff00' }), insert('Caja', { rotation: 1 }), solid(box(9)), insert('Rotulo')],
      blocks,
      LAYERS,
      'maquina',
    )
    expect(a.defs.map((d) => d.name)).toEqual(['Caja', 'Eje', 'Soporte'])
    const sop = a.defs[2]
    expect(sop.children.map((c) => [a.defs[c.def].name, c.color])).toEqual([
      ['Caja', undefined],
      ['Eje', [0, 0, 1]],
    ])
    // La placa en la capa L1 toma su color; el sólido «por bloque» del eje, ninguno; el de la caja, el suyo.
    expect(sop.solids.map((s) => s.color)).toEqual([[0, 1, 0]])
    expect(a.defs[1].solids[0].color).toBeUndefined()
    expect(a.defs[0].solids[0].color).toEqual([1, 0, 0])
    // Primer nivel: lo que no tiene color propio toma el de su capa.
    expect(a.roots.map((c) => [a.defs[c.def].name, c.color])).toEqual([
      ['Soporte', [1, 1, 1]],
      ['Soporte', [1, 1, 0]],
      ['Caja', [1, 1, 1]],
    ])
    expect(a.loose.map((s) => [s.name, s.color])).toEqual([['Solid 1', [1, 1, 1]]])
    // Las mallas quedan fuera, una por instancia; el rótulo (2D) no entra.
    expect(a).toMatchObject({ name: 'maquina', baked: 0, meshes: 2 })
    expect(a.roots.every((c) => isRigid(c.m))).toBe(true)
  })

  it('una inserción con escala o simetría se expande en su lugar (también anidada)', () => {
    const list = [insert('Caja', { scale: [2, 2, 2] }), insert('Caja', { scale: [1, 1, -1], position: [0, 0, 10] }), insert('Doble')]
    const a = stepAssemblyOf(list, [...blocks, { name: 'Doble', entities: [insert('Caja', { scale: [3, 3, 3] }), insert('Caja')] }], LAYERS, 'x')
    expect(a.baked).toBe(3)
    expect(a.loose.map((s) => [s.name, s.color])).toEqual([
      ['Caja', [1, 0, 0]],
      ['Caja', [1, 0, 0]],
    ])
    expect(a.defs.map((d) => [d.name, d.solids.length, d.children.length])).toEqual([
      ['Caja', 1, 0],
      ['Doble', 1, 1],
    ])
  })

  it('un ciclo de bloques se corta y un dibujo sin inserciones deja todo suelto', () => {
    const loop: BlockDef[] = [
      { name: 'A', entities: [solid(box()), insert('B')] },
      { name: 'B', entities: [solid(box()), insert('A')] },
    ]
    const a = stepAssemblyOf([insert('A')], loop, LAYERS, 'x')
    expect(a.defs.map((d) => [d.name, d.children.length])).toEqual([
      ['B', 0],
      ['A', 1],
    ])
    expect(stepAssemblyOf([solid(box()), solid(box(5))], [], LAYERS, 'x')).toMatchObject({ roots: [], defs: [], loose: [{ name: 'Solid 1' }, { name: 'Solid 2' }] })
  })
})

describe('locationOf', () => {
  /** Rz · Ry · Rx, como la arma el núcleo. */
  const matrix = (rx: number, ry: number, rz: number): number[] => {
    const [a, b, c] = [rx, ry, rz]
    const [ca, sa, cb, sb, cc, sc] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b), Math.cos(c), Math.sin(c)]
    return [cc * cb, cc * sb * sa - sc * ca, cc * sb * ca + sc * sa, 1, sc * cb, sc * sb * sa + cc * ca, sc * sb * ca - cc * sa, 2, -sb, cb * sa, cb * ca, 3]
  }
  it('vuelve la misma matriz, también con el giro en Y a ±90°; las traslaciones se escalan', () => {
    for (const [rx, ry, rz] of [
      [0.2, 0.3, 0.5],
      [-2.5, 1.2, 3],
      [0, Math.PI / 2, 0.7],
      [0.4, -Math.PI / 2, -1],
    ]) {
      const m = matrix(rx, ry, rz)
      const l = locationOf(m, 10)
      const back = matrix(l.rx!, l.ry!, l.rz!)
      back.forEach((v, i) => i % 4 !== 3 && expect(v, `${[rx, ry, rz]} [${i}]`).toBeCloseTo(m[i], 12))
      expect([l.tx, l.ty, l.tz]).toEqual([10, 20, 30])
    }
  })
})
