import { describe, expect, it } from 'vitest'
import { makeEngine } from '../../../test/engineHarness'

describe('BCOUNT', () => {
  it('cuenta las inserciones por bloque (anidadas incluidas) en todo el dibujo o en la selección', async () => {
    const h = makeEngine()
    const solid = { op: 'BOX', origin: [0, 0, 0], width: 1, depth: 1, height: 1 }
    h.doc.setBlock({ name: 'Caja', entities: [{ id: 'c1', type: 'SOLID3D', layer: '0', props: solid } as never] })
    h.doc.setBlock({ name: 'Soporte', entities: [{ id: 's1', type: 'INSERT', layer: '0', props: { name: 'Caja', position: [0, 0, 0], scale: [1, 1, 1], rotation: 0 } } as never] })
    const ins = (name: string, x: number) => h.add('INSERT', { name, position: [x, 0, 0], scale: [1, 1, 1], rotation: 0 })
    const a = ins('Soporte', 0)
    ins('Soporte', 10)
    ins('Caja', 20)
    await h.run('BCOUNT', '')
    expect(h.prints.slice(-5)).toEqual(['Block    Count', '-------  -----', 'Soporte  2', 'Caja     3', '2 block(s), 5 reference(s) in all.'])
    await h.run('BCOUNT')
    await h.click(0, 0, a.id)
    await h.run('')
    expect(h.prints.slice(-3)).toEqual(['Soporte  1', 'Caja     1', '2 block(s), 2 reference(s) in all.'])
  })

  it('sin inserciones lo dice', async () => {
    const h = makeEngine()
    h.add('LINE', { start: [0, 0, 0], end: [1, 0, 0] })
    await h.run('BCOUNT', '')
    expect(h.prints.at(-1)).toBe('No block references found.')
  })
})
