import { describe, expect, it } from 'vitest'
import '../../render/csg'
import type { BlockDef, Entity, SolidProps } from '../document/types'
import { blockSolids, invertAffine, refAtPoint, refOnRay, refreshRef } from './jointRefs'
import { affinePoint, composeAffine, type Affine } from '../geom/affine'

const solid = (id: string, props: SolidProps): Entity => ({ id, type: 'SOLID3D', layer: '0', props }) as Entity

/** Base: caja 40×40×10 con un perno (cilindro r5, de z=10 a z=30) en (20,20). */
const blocks: BlockDef[] = [
  {
    name: 'Base',
    entities: [
      solid('b1', {
        op: 'BOX',
        origin: [0, 0, 0],
        width: 40,
        depth: 40,
        height: 10,
      }),
      solid('b2', {
        op: 'CYLINDER',
        base: [20, 20, 10],
        radius: 5,
        height: 20,
        segments: 48,
      }),
    ],
  },
  {
    name: 'Asm',
    entities: [
      {
        id: 'i1',
        type: 'INSERT',
        layer: '0',
        props: {
          name: 'Base',
          position: [100, 0, 0],
          scale: [2, 2, 2],
          rotation: 0,
        },
      } as Entity,
    ],
  },
]

const close = (a: number[], b: number[], d = 6) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], d))

describe('referencias de uniones sobre los sólidos de un componente', () => {
  it('una cara plana bajo el rayo es un plano con su normal hacia afuera', () => {
    const h = refOnRay(blocks, 'Base', [5, 30, 100], [0, 0, -1], 0.5)!
    expect(h.ref.kind).toBe('plane')
    close(h.ref.o, [5, 30, 10])
    close(h.ref.z, [0, 0, 1])
  })

  it('la cara cilíndrica es su eje, con origen en el extremo más cercano y la dirección hacia afuera', () => {
    const h = refOnRay(blocks, 'Base', [100, 20, 27], [-1, 0, 0], 0.01)!
    expect(h.ref.kind).toBe('axis')
    close(h.ref.o, [20, 20, 30])
    close(h.ref.z, [0, 0, 1])
    close(h.ref.at, [25, 20, 27], 1)
  })

  it('el borde del perno es un círculo; una arista recta, un eje; su extremo, un punto', () => {
    const c = refOnRay(blocks, 'Base', [25, 20, 100], [0, 0, -1], 0.3)!
    expect(c.ref.kind).toBe('circle')
    close(c.ref.o, [20, 20, 30], 3)
    close(c.ref.z, [0, 0, 1])
    const e = refAtPoint(blocks, 'Base', [10, 0, 10])!
    expect(e.ref.kind).toBe('axis')
    expect(Math.abs(e.ref.z[0])).toBeCloseTo(1, 9)
    const v = refAtPoint(blocks, 'Base', [40, 40, 10])!
    expect(v.ref.kind).toBe('point')
    close(v.ref.o, [40, 40, 10])
  })

  it('un punto tecleado sobre una cara la toma; en el aire, nada', () => {
    expect(refAtPoint(blocks, 'Base', [30, 5, 10])?.ref.kind).toBe('plane')
    expect(refAtPoint(blocks, 'Base', [25, 20, 15])?.ref.kind).toBe('axis')
    expect(refAtPoint(blocks, 'Base', [30, 5, 50])).toBeNull()
  })

  it('los sólidos de un bloque anidado salen en coordenadas del bloque que lo contiene', () => {
    const list = blockSolids(blocks, 'Asm')
    expect(list).toHaveLength(2)
    const h = refOnRay(blocks, 'Asm', [110, 60, 100], [0, 0, -1], 0.5)!
    close(h.ref.o, [110, 60, 20])
    close(h.ref.z, [0, 0, 1])
    const m: Affine = [2, 0, 0, 100, 0, 2, 0, 0, 0, 0, 2, 0]
    close(affinePoint(composeAffine(m, invertAffine(m)!), [3, 4, 5]), [3, 4, 5], 12)
  })

  it('una referencia se vuelve a encontrar si la cara sigue ahí, y no si ya no está', () => {
    const ref = refAtPoint(blocks, 'Base', [30, 5, 10])!.ref
    expect(refreshRef(blocks, 'Base', ref)).toEqual(ref)
    const taller: BlockDef[] = [
      {
        name: 'Base',
        entities: [
          solid('b1', {
            op: 'BOX',
            origin: [0, 0, 0],
            width: 40,
            depth: 40,
            height: 15,
          }),
        ],
      },
    ]
    expect(refreshRef(taller, 'Base', ref)).toBeNull()
    const pin = refAtPoint(blocks, 'Base', [25, 20, 27])!.ref
    const longer: BlockDef[] = [
      {
        name: 'Base',
        entities: [
          solid('b2', {
            op: 'CYLINDER',
            base: [20, 20, 10],
            radius: 5,
            height: 40,
            segments: 48,
          }),
        ],
      },
    ]
    close(refreshRef(longer, 'Base', pin)!.o, [20, 20, 10])
  })
})
