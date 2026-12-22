import { describe, expect, it, vi } from 'vitest'
import { makeEngine } from '../../../test/engineHarness'
import type { AppHooks } from '../types'

const box = { op: 'BOX', origin: [0, 0, 0], width: 40, depth: 40, height: 10 }

describe('RENDER, MATERIALS y MATASSIGN', () => {
  it('RENDER y su alias abren la vista; MATERIALS, el panel', async () => {
    const [renderView, materialsPanel] = [vi.fn(), vi.fn()]
    const h = makeEngine({ renderView, materialsPanel } as Partial<AppHooks>)
    await h.run('RENDER')
    await h.run('RR')
    await h.run('MATERIALS')
    expect(renderView).toHaveBeenCalledTimes(2)
    expect(materialsPanel).toHaveBeenCalledTimes(1)
  })

  it('MATASSIGN trae el material de la biblioteca una sola vez, y ByLayer lo saca', async () => {
    const h = makeEngine()
    const [a, b] = [h.add('SOLID3D', box), h.add('SOLID3D', { ...box, origin: [100, 0, 0] })]
    const line = h.add('LINE', { start: [0, 0, 0], end: [1, 1, 0] })
    await h.run('MATASSIGN')
    await h.click(0, 0, a.id)
    await h.click(0, 0, line.id)
    await h.run('', 'walnut')
    expect(h.prints.at(-1)).toBe('Walnut: assigned to 1 object(s).')
    await h.run('MATASSIGN')
    await h.click(0, 0, b.id)
    await h.run('', 'Walnut')
    expect(h.doc.materials.map((m) => m.name)).toEqual(['Walnut'])
    expect(h.doc.getEntity(a.id)!.material).toBe(h.doc.getEntity(b.id)!.material)
    expect(h.doc.getEntity(line.id)!.material).toBeUndefined()
    await h.run('MATASSIGN')
    await h.click(0, 0, a.id)
    await h.run('', 'ByLayer')
    expect(h.doc.getEntity(a.id)!.material).toBeUndefined()
  })
})
