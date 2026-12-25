import { describe, expect, it } from 'vitest'
import '../../../render/csg'
import { makeEngine } from '../../../test/engineHarness'
import { parseScript } from '../script'
import type { SolidProps } from '../../document/types'

const BOX: SolidProps = { op: 'BOX', origin: [0, 0, 0], width: 100, depth: 60, height: 20 }
const HOLE: SolidProps = { op: 'CYLINDER', base: [50, 30, 0], radius: 10, height: 20, segments: 48 }
const PLATE: SolidProps = { op: 'FILLETEDGE', solid: { op: 'SUBTRACT', operands: [BOX, HOLE] }, edges: [{ at: [50, 0, 20] }], radius: 2 }

describe('-SOLIDHISTORY', () => {
  it('List muestra las operaciones en orden; Suppress, Rollback, Forward y Unsuppress cambian el árbol', async () => {
    const h = makeEngine()
    const e = h.add('SOLID3D', structuredClone(PLATE))
    const props = () => h.doc.getEntity(e.id)!.props as SolidProps
    const run = async (s: string) => (await h.engine.runScript(parseScript(s), { finish: 'cancel' })).transcript.join('\n')

    const list = await run(`-SOLIDHISTORY ${e.id} L ""`)
    expect(list).toContain('1. Box 100 × 60 × 20 — path 0.0')
    expect(list).toContain('  1. Cylinder [tool] r 10, h 20 — path 0.1')
    expect(list).toContain('3. Fillet r 2, 1 edge — path ""')

    expect(await run(`-SOLIDHISTORY ${e.id} S 0`)).toContain('Subtract (path 0) suppressed.')
    expect((props() as { solid: SolidProps }).solid.suppressed).toBe(true)
    expect(await run(`-SOLIDHISTORY ${e.id} L ""`)).toContain('2. Subtract 1 tool — path 0 (suppressed)')

    expect(await run(`-SOLIDHISTORY ${e.id} R 0.0`)).toContain('Rolled back to Box (path 0.0): 2 operation(s)')
    expect(props().rolledBack).toBe(true)
    expect(await run(`-SOLIDHISTORY ${e.id} F`)).toContain('Rolled forward: 2 operation(s) active again.')
    expect(props().rolledBack).toBeUndefined()
    expect((props() as { solid: SolidProps }).solid.suppressed).toBe(true) // la supresión manual sigue
    expect(await run(`-SOLIDHISTORY ${e.id} U 0`)).toContain('Subtract (path 0) active again.')
    // Cada cambio es un comando (un paso de deshacer en la app; el e2e lo verifica): todo vuelve al árbol original.
    expect(JSON.stringify(props())).toBe(JSON.stringify(PLATE))
  })

  it('la base no se suprime y una opción desconocida se explica', async () => {
    const h = makeEngine()
    const e = h.add('SOLID3D', structuredClone(PLATE))
    const r = await h.engine.runScript(parseScript(`-SOLIDHISTORY ${e.id} S 0.0`), { finish: 'cancel' })
    expect(r.transcript.join('\n')).toContain('The base of the solid cannot be suppressed')
    const u = await h.engine.runScript(parseScript(`-SOLIDHISTORY ${e.id} X`), { finish: 'cancel' })
    expect(u.transcript.join('\n')).toContain('Unknown option "X". Options: [List/Suppress/Unsuppress/Rollback/Forward/Delete/Earlier/Later/Operation/Name].')
    expect(JSON.stringify(h.doc.getEntity(e.id)!.props)).toBe(JSON.stringify(PLATE))
  })

  it('SOLIDHISTORY sin ventana corre la versión de línea de comandos', async () => {
    const h = makeEngine({ solidHistory: undefined })
    const e = h.add('SOLID3D', structuredClone(PLATE))
    const r = await h.engine.runScript(parseScript(`SOLIDHISTORY ${e.id} U 0`), { finish: 'cancel' })
    expect(r.transcript.join('\n')).toContain('Subtract (path 0) is already active.')
  })
})
