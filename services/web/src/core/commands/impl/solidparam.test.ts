import { describe, expect, it } from 'vitest'
import '../../../render/csg'
import { makeEngine } from '../../../test/engineHarness'
import { parseScript } from '../script'
import type { SolidProps } from '../../document/types'
import { getParam, paramPaths, setParam, solidNodes, splitParamPath } from '../../editing/solidParams'

const BOX: SolidProps = { op: 'BOX', origin: [0, 0, 0], width: 100, depth: 60, height: 20 }
const HOLE: SolidProps = { op: 'CYLINDER', base: [50, 30, 0], radius: 10, height: 20, segments: 48 }
const PLATE: SolidProps = { op: 'FILLETEDGE', solid: { op: 'SUBTRACT', operands: [BOX, HOLE] }, edges: [{ at: [50, 0, 20] }], radius: 2 }

async function run(script: (id: string) => string, props: SolidProps = PLATE) {
  const h = makeEngine()
  const e = h.add('SOLID3D', structuredClone(props))
  const r = await h.engine.runScript(parseScript(script(e.id)), { finish: 'cancel' })
  return { h, id: e.id, r, text: r.transcript.join('\n'), props: () => h.doc.getEntity(e.id)!.props as SolidProps }
}

describe('rutas de parámetros de un sólido', () => {
  it('nodos en preorden, rutas y separación nodo/parámetro', () => {
    expect(solidNodes(PLATE).map((x) => `${x.path}:${x.node.op}`)).toEqual([':FILLETEDGE', '0:SUBTRACT', '0.0:BOX', '0.1:CYLINDER'])
    expect(paramPaths(PLATE)).toContain('0.1.base.x')
    expect(splitParamPath('0.1.base.x')).toEqual({ node: '0.1', param: 'base.x' })
    expect(splitParamPath('radius')).toEqual({ node: '', param: 'radius' })
    expect(getParam(PLATE, '0.0.width')).toBe(100)
    expect(getParam(PLATE, '3.width')).toBeNull()
  })

  it('setParam no toca el original; un chaflán mantiene el punto de su cara de referencia junto a la arista', () => {
    const ch: SolidProps = { op: 'CHAMFEREDGE', solid: BOX, edges: [{ at: [50, 60, 20], base: [50, 59, 20] }], d1: 2, d2: 2 }
    const r = setParam(ch, '0.depth', 80)
    expect(r.ok).toBe(true)
    if (!r.ok || r.props.op !== 'CHAMFEREDGE') return
    expect((ch as { solid: { depth: number } }).solid.depth).toBe(60)
    expect(r.props.edges[0].at[1]).toBeCloseTo(80, 6)
    expect(r.props.edges[0].base?.[1]).toBeCloseTo(79, 6)
    expect(r.refs).toEqual({ kept: 1, lost: 0 })
  })
})

describe('SOLIDPARAM', () => {
  it('por handle: List muestra el árbol y cambia el parámetro anidado', async () => {
    const { text, props } = await run((id) => `SOLIDPARAM ${id} L 0.1.radius 8`)
    expect(text).toContain('(root) FILLETEDGE radius=2')
    expect(text).toContain('    0.1 CYLINDER base.x=50 base.y=30 base.z=0 radius=10 height=20 segments=48')
    expect(text).toContain('0.1.radius: 10 → 8.')
    expect(getParam(props(), '0.1.radius')).toBe(8)
  })

  it('una ruta que no sirve se vuelve a pedir; un valor que no sirve corta el lote; Enter deja el valor', async () => {
    const { r, text, props } = await run((id) => `SOLIDPARAM ${id} 0.1.width 0.1.height -3`)
    expect(text).toContain('CYLINDER at 0.1 has no parameter "width"')
    expect(r.ok).toBe(false)
    expect(r.error).toBe('0.1.height must be greater than 0.')
    expect(getParam(props(), '0.1.height')).toBe(20)
    const keep = await run((id) => `SOLIDPARAM ${id} radius ""`)
    expect(keep.text).toContain('radius: 2 → 2.')
  })

  it('handle que no es un sólido; Enter toma la selección', async () => {
    const bad = await run(() => 'SOLIDPARAM zz')
    expect(bad.text).toContain('No editable 3D solid with handle zz.')
    const h = makeEngine()
    const e = h.add('SOLID3D', structuredClone(BOX))
    h.setSelection([e.id])
    await h.engine.runScript(parseScript('SOLIDPARAM "" height 5'), { finish: 'cancel' })
    expect(getParam(h.doc.getEntity(e.id)!.props as SolidProps, 'height')).toBe(5)
  })
})
