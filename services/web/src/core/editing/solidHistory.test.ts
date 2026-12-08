import { describe, expect, it } from 'vitest'
import '../../render/csg'
import type { SolidProps } from '../document/types'
import { activePathMap, activeSolid } from './solidActive'
import { historyIssues, historyItems, historyLines, rollbackTo, rollForward, rolledBackCount, setSuppressed } from './solidHistory'
import { nodeAt } from './solidParams'
import { solidMesh } from '../../render/csg'
import { solidTopology } from './topology'

const BOX: SolidProps = { op: 'BOX', origin: [0, 0, 0], width: 100, depth: 60, height: 20 }
const BOSS: SolidProps = { op: 'CYLINDER', base: [20, 30, 20], radius: 8, height: 10, segments: 48 }
const HOLE: SolidProps = { op: 'CYLINDER', base: [70, 30, 0], radius: 10, height: 20, segments: 48 }
const PART: SolidProps = {
  op: 'FILLETEDGE',
  solid: { op: 'SUBTRACT', operands: [{ op: 'UNION', operands: [BOX, BOSS] }, HOLE] },
  edges: [{ at: [50, 0, 20] }],
  radius: 2,
}

const ok = <T extends { ok: boolean }>(r: T): Extract<T, { ok: true }> => {
  if (!r.ok) throw new Error(JSON.stringify(r))
  return r as Extract<T, { ok: true }>
}

describe('historial de un sólido', () => {
  it('la columna de abajo hacia arriba, con las herramientas debajo de su operación', () => {
    const items = historyItems(PART)
    expect(items.map((i) => `${i.step}:${i.label}:${i.path}:${i.depth}${i.tool ? ':tool' : ''}`)).toEqual([
      '1:Box:0.0.0:0',
      '2:Union:0.0:0',
      '1:Cylinder:0.0.1:1:tool',
      '3:Subtract:0:0',
      '1:Cylinder:0.1:1:tool',
      '4:Fillet::0',
    ])
    expect(items[0].canSuppress).toBe(false)
    expect(items.slice(1).every((i) => i.canSuppress)).toBe(true)
    expect(items.find((i) => i.path === '')?.summary).toBe('r 2, 1 edge')
    expect(items[0].summary).toBe('100 × 60 × 20')
  })

  it('sin marcas, el árbol activo es el mismo objeto para todos los tipos de nodo', () => {
    const leaves: SolidProps[] = [
      BOX,
      HOLE,
      { op: 'CONE', base: [0, 0, 0], radius: 5, radiusTop: 1, height: 9, segments: 24 },
      { op: 'SPHERE', center: [0, 0, 0], radius: 4, segments: 24 },
      { op: 'PRISM', center: [0, 0, 0], radius: 5, sides: 6, height: 3 },
      { op: 'TORUS', center: [0, 0, 0], radius: 9, tube: 2, segments: 24 },
      { op: 'EXTRUDE', profile: [[0, 0, 0], [5, 0, 0], [0, 5, 0]], height: 4 },
      { op: 'REVOLVE', base: [0, 0, 0], profile: [[1, 0], [2, 0], [2, 3]], segments: 24 },
      { op: 'SWEEP', profile: [[0, 0], [1, 0], [0, 1]], path: [[0, 0, 0], [0, 0, 9]] },
      { op: 'LOFT', sections: [[[0, 0, 0], [1, 0, 0], [0, 1, 0]], [[0, 0, 5], [1, 0, 5], [0, 1, 5]]] },
      { op: 'BREP', ref: 'x', box: [[0, 0, 0], [1, 1, 1]] },
    ]
    const nodes: SolidProps[] = [
      ...leaves,
      { op: 'UNION', operands: [BOX, HOLE] },
      { op: 'INTERSECT', operands: [BOX, HOLE] },
      { op: 'SHELL', solid: BOX, thickness: 2 },
      { op: 'CHAMFEREDGE', solid: BOX, edges: [], d1: 1, d2: 1 },
      PART,
    ]
    for (const n of nodes) expect(activeSolid(n)).toBe(n)
  })

  it('suprimir la resta deja el empalme sobre la unión; activarla devuelve el árbol idéntico', () => {
    const off = ok(setSuppressed(PART, '0', true))
    expect(off.changed).toBe(1)
    expect(JSON.stringify(PART)).not.toContain('suppressed') // el original no se toca
    expect(activeSolid(off.props)).toEqual({ ...PART, solid: { op: 'UNION', operands: [BOX, BOSS] } })
    expect(historyItems(off.props).map((i) => i.state)).toEqual(['active', 'active', 'active', 'suppressed', 'off', 'active'])
    const on = ok(setSuppressed(off.props, '0', false))
    expect(JSON.stringify(on.props)).toBe(JSON.stringify(PART))
    // El mapa de rutas lleva cada nodo activo a su ruta del árbol completo.
    expect([...activePathMap(off.props)]).toEqual([['', ''], ['0', '0.0'], ['0.0', '0.0.0'], ['0.1', '0.0.1']])
  })

  it('la base de la raíz no se suprime; una herramienta sale de su booleana, y una compuesta entera', () => {
    const r = setSuppressed(PART, '0.0.0', true)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toMatch(/base of the solid/)
    expect(setSuppressed(PART, '7', true).ok).toBe(false)
    const tool = ok(setSuppressed(PART, '0.1', true))
    expect(activeSolid(tool.props)).toEqual({ ...PART, solid: { op: 'UNION', operands: [BOX, BOSS] } })
    // Herramienta compuesta: un empalme sobre un cilindro; suprimir su base quita la herramienta entera.
    const nested: SolidProps = { op: 'SUBTRACT', operands: [BOX, HOLE, { op: 'FILLETEDGE', solid: BOSS, edges: [], radius: 1 }] }
    const gone = ok(setSuppressed(nested, '2.0', true))
    expect(activeSolid(gone.props)).toEqual({ op: 'SUBTRACT', operands: [BOX, HOLE] })
    expect(historyItems(gone.props).map((i) => `${i.path}:${i.state}`)).toEqual(['0:active', ':active', '1:active', '2.0:suppressed', '2:off'])
    // Sin herramientas, la booleana queda como su base (y las roscas de la raíz pasan a la nueva raíz).
    const lone = ok(setSuppressed({ op: 'SUBTRACT', operands: [BOX, HOLE], threads: [{ a: [0, 0, 0], b: [0, 0, 1], rim: [1, 0, 0] }] } as SolidProps, '1', true))
    expect(activeSolid(lone.props)).toEqual({ ...BOX, threads: [{ a: [0, 0, 0], b: [0, 0, 1], rim: [1, 0, 0] }] })
  })

  it('retroceder y avanzar conservan la supresión manual', () => {
    const sup = ok(setSuppressed(PART, '0.1', true)).props
    const back = ok(rollbackTo(sup, '0.0'))
    expect(back.changed).toBe(2)
    expect(rolledBackCount(back.props)).toBe(2)
    expect(activeSolid(back.props)).toEqual({ op: 'UNION', operands: [BOX, BOSS] })
    expect(historyItems(back.props).map((i) => i.state)).toEqual(['active', 'active', 'active', 'rolledBack', 'suppressed', 'rolledBack'])
    expect(rollbackTo(PART, '0.1').ok).toBe(false) // una herramienta no es un punto de retroceso
    const fwd = ok(rollForward(back.props))
    expect(fwd.changed).toBe(2)
    expect(nodeAt(fwd.props, '0.1')?.suppressed).toBe(true)
    expect(JSON.stringify(fwd.props)).toBe(JSON.stringify(sup))
  })

  it('un empalme sobre el borde de un agujero suprimido informa la arista perdida; el fallo del núcleo va a su nodo', () => {
    const rim: SolidProps = { op: 'FILLETEDGE', solid: { op: 'SUBTRACT', operands: [BOX, HOLE] }, edges: [{ at: [80, 30, 20] }], radius: 1 }
    expect(historyIssues(rim)).toEqual([])
    const off = ok(setSuppressed(rim, '0', true)).props
    const issues = historyIssues(off)
    expect(issues).toHaveLength(1)
    expect(issues[0].path).toBe('')
    expect(issues[0].message).toMatch(/^1 of 1 edge not found/)
    expect(historyIssues(ok(setSuppressed(off, '0', false)).props)).toEqual([])
    // El núcleo recibió el árbol activo (sin la resta): su nodo '0.1' es el cilindro de la unión, '0.0.1' en el completo.
    const sup = ok(setSuppressed(PART, '0', true)).props
    const k = historyIssues(sup, { op: 'UNION', message: 'boom', path: '0.0' })
    expect(k.map((i) => i.path)).toContain('0.0')
    expect(historyIssues(PART, { op: 'CYLINDER', message: 'x', path: '0.0.1' }).find((i) => i.message.includes('CYLINDER'))?.path).toBe('0.1')
    expect(historyLines(off, issues)[3]).toMatch(/^3\. Fillet r 1, 1 edge — path "" ERROR: 1 of 1 edge not found/)
  })

  it('la malla, la topología y la clave del núcleo usan el árbol activo', () => {
    const vol = (p: SolidProps): number => {
      const { vertices: V, faces } = solidMesh(p)
      let v = 0
      for (const f of faces)
        for (let i = 1; i + 1 < f.length; i++) {
          const [a, b, c] = [V[f[0]], V[f[i]], V[f[i + 1]]]
          v += a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])
        }
      return Math.abs(v / 6)
    }
    const plate: SolidProps = { op: 'SUBTRACT', operands: [{ op: 'UNION', operands: [BOX, BOSS] }, HOLE] }
    const union = vol({ op: 'UNION', operands: [BOX, BOSS] })
    const off = ok(setSuppressed(plate, '', true)).props
    expect(Math.abs(vol(off) / union - 1)).toBeLessThan(0.005)
    expect(vol(plate)).toBeLessThan(union * 0.95)
    expect(solidTopology(off)).toBe(solidTopology({ op: 'UNION', operands: [BOX, BOSS] }))
  })
})
