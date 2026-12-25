import { describe, expect, it } from 'vitest'
import { solidVolume } from '../../../test/solidVolume'
import { combine } from './csg'
import { makeEngine } from '../../../test/engineHarness'
import { parseScript } from '../script'
import type { SolidProps } from '../../document/types'
import { historyItems, historyIssues } from '../../editing/solidHistory'
import { nodeAt } from '../../editing/solidParams'

const BOX: SolidProps = { op: 'BOX', origin: [0, 0, 0], width: 100, depth: 60, height: 20 }
const HOLE: SolidProps = { op: 'CYLINDER', base: [50, 30, 0], radius: 10, height: 20, segments: 48 }
const PLATE: SolidProps = { op: 'FILLETEDGE', solid: { op: 'SUBTRACT', operands: [BOX, HOLE] }, edges: [{ at: [50, 0, 20] }], radius: 2 }

function open(props: SolidProps = PLATE) {
  const h = makeEngine()
  const e = h.add('SOLID3D', structuredClone(props))
  return {
    h,
    id: e.id,
    props: () => h.doc.getEntity(e.id)!.props as SolidProps,
    run: async (s: string) => (await h.engine.runScript(parseScript(s), { finish: 'cancel' })).transcript.join('\n'),
  }
}
const near = (a: number, b: number, rel = 5e-3) => expect(Math.abs(a - b) / b).toBeLessThan(rel)

describe('EDITFEATURE y ENDFEATURE', () => {
  it('el boceto de la base: se agranda con sus vértices y la pieza se rehace con su agujero y su empalme', async () => {
    const { h, id, props, run } = open()
    expect(await run(`EDITFEATURE ${id} 0.0`)).toContain('Editing Box sketch')
    expect(h.doc.featureEdit).toMatchObject({ solid: id, path: '0.0', kind: 'sketch' })
    expect(h.doc.underEdit(id)).toBe(true)
    const poly = h.doc.getEntity(h.doc.featureEdit!.ids[0])!
    if (poly.type !== 'POLYLINE') throw new Error(poly.type)
    poly.props.vertices = poly.props.vertices.map(([x, y, z]) => [x > 0 ? 150 : 0, y, z])
    expect(await run('ENDFEATURE Save')).toContain('Box sketch: solid rebuilt. Edge references: 1 followed the change.')
    expect(h.doc.entities.map((e) => e.id)).toEqual([id])
    expect(h.doc.featureEdit).toBeNull()
    expect(nodeAt(props(), '0.0')).toMatchObject({ op: 'BOX', width: 150, depth: 60 })
    expect(historyIssues(props())).toEqual([])
  })
  it('STRETCH estira el boceto y no el sólido que se está editando, que tiene vértices en el mismo lugar', async () => {
    const { id, props, run } = open()
    await run(`EDITFEATURE ${id} 0.0`)
    const before = structuredClone(props())
    expect(await run('STRETCH 90,-10 110,70 0,0 20,0')).toContain('1 object(s) found.')
    expect(props()).toEqual(before)
    await run('ENDFEATURE Save')
    expect(nodeAt(props(), '0.0')).toMatchObject({ width: 120 })
  })
  it('la herramienta sale como un sólido suelto, se mueve y vuelve; lo dibujado aparte queda', async () => {
    const { h, id, props, run } = open()
    expect(await run(`EDITFEATURE ${id} 0.1 Tool`)).toContain('Editing Cylinder')
    const tool = h.doc.featureEdit!.ids[0]
    ;(h.doc.getEntity(tool)!.props as { base: number[] }).base = [20, 30, 0]
    h.add('LINE', { start: [0, 0, 0], end: [5, 0, 0] })
    expect(await run('ENDFEATURE S')).toContain('1 object(s) that are not part of it stay')
    expect(nodeAt(props(), '0.1')).toMatchObject({ op: 'CYLINDER', base: [20, 30, 0] })
    expect(h.doc.entities.map((e) => e.type).sort()).toEqual(['LINE', 'SOLID3D'])
  })
  it('un boceto que no sirve no cierra la edición; Discard deja todo como estaba', async () => {
    const { h, id, props, run } = open()
    await run(`EDITFEATURE ${id} 0.0`)
    for (const i of h.doc.featureEdit!.ids) h.doc.removeEntity(i)
    expect(await run('ENDFEATURE Save')).toContain('No closed profile found')
    expect(await run(`EDITFEATURE ${id} 0.0`)).toContain('is being edited')
    expect(await run('ENDFEATURE Discard')).toContain('discarded')
    expect(h.doc.featureEdit).toBeNull()
    expect(JSON.stringify(props())).toBe(JSON.stringify(PLATE))
    expect(await run('ENDFEATURE')).toContain('No operation is being edited')
  })
  it('las aristas de un empalme se eligen de nuevo', async () => {
    const { id, props, run } = open()
    // Saca la que estaba y pone otra.
    expect(await run(`EDITFEATURE ${id} "" 50,0,20 0,30,20 ""`)).toContain('Fillet: 1 edge(s).')
    const p = props() as Extract<SolidProps, { op: 'FILLETEDGE' }>
    expect(p.edges).toHaveLength(1)
    expect(p.edges[0].at[0]).toBeCloseTo(0)
    expect(p.solid).toEqual((PLATE as typeof p).solid)
  })
})

describe('operaciones del historial', () => {
  const TWO: SolidProps = { op: 'SUBTRACT', operands: [{ op: 'FILLETEDGE', solid: BOX, edges: [{ at: [50, 0, 20] }], radius: 2 }, HOLE] }
  it('borrar, mover y nombrar; mover antes de lo que hace falta se rechaza', async () => {
    const { id, props, run } = open(TWO)
    const steps = () => historyItems(props()).filter((i) => i.spine).map((i) => i.label)
    expect(await run(`-SOLIDHISTORY ${id} Earlier ""`)).toContain('Subtract moved one step earlier')
    expect(steps()).toEqual(['Box', 'Subtract', 'Fillet'])
    expect(await run(`-SOLIDHISTORY ${id} Later 0`)).toContain('Subtract moved one step later')
    expect(JSON.stringify(props())).toBe(JSON.stringify(TWO))
    expect(await run(`-SOLIDHISTORY ${id} Name 0 "Front edge"`)).toContain('Fillet is now Front edge.')
    expect(steps()).toEqual(['Box', 'Front edge', 'Subtract'])
    expect(await run(`-SOLIDHISTORY ${id} Delete 0`)).toContain('Front edge deleted.')
    expect(steps()).toEqual(['Box', 'Subtract'])
    expect(await run(`-SOLIDHISTORY ${id} Delete 0`)).toContain('The base of the solid cannot be deleted')
    // Sin su única herramienta la booleana desaparece.
    await run(`-SOLIDHISTORY ${id} Delete 1`)
    expect(props()).toEqual(BOX)

    const rim: SolidProps = { op: 'FILLETEDGE', solid: { op: 'SUBTRACT', operands: [BOX, HOLE] }, edges: [{ at: [60, 30, 20] }], radius: 1 }
    const b = open(rim)
    expect(await b.run(`-SOLIDHISTORY ${b.id} Earlier ""`)).toContain('Fillet cannot go before Subtract')
    expect(JSON.stringify(b.props())).toBe(JSON.stringify(rim))
  })
  it('una resta pasa a unión', async () => {
    const boss: SolidProps = { op: 'SUBTRACT', operands: [BOX, { ...HOLE, height: 40 } as SolidProps] }
    const { id, props, run } = open(boss)
    expect(await run(`-SOLIDHISTORY ${id} Operation "" Union`)).toContain('Subtract is now union.')
    near(solidVolume(props()), 120000 + Math.PI * 100 * 20)
  })
  it('una operación nueva entra donde está el retroceso, y una herramienta retrocedida queda suprimida', async () => {
    const { h, id, props, run } = open(TWO)
    await run(`-SOLIDHISTORY ${id} Rollback 0`)
    const pin = h.add('SOLID3D', { op: 'CYLINDER', base: [20, 30, 0], radius: 5, height: 20, segments: 48 })
    const rolled = h.add('SOLID3D', { ...BOX, origin: [200, 0, 0] })
    ;(h.doc.getEntity(rolled.id) as { props: SolidProps }).props = { op: 'SUBTRACT', rolledBack: true, operands: [{ ...BOX, origin: [90, 0, 0] } as SolidProps, { ...HOLE, base: [150, 30, 0] } as SolidProps] }
    const made = combine('SUBTRACT', props(), [(h.doc.getEntity(pin.id) as { props: SolidProps }).props])
    const items = historyItems(made).filter((i) => i.spine)
    expect(items.map((i) => `${i.label}:${i.state}`)).toEqual(['Box:active', 'Fillet:active', 'Subtract:active', 'Subtract:rolledBack'])
    const all = historyItems(combine('UNION', made, [(h.doc.getEntity(rolled.id) as { props: SolidProps }).props]))
    expect(all.filter((i) => i.state === 'suppressed').map((i) => i.depth)).toEqual([1])
  })
})
