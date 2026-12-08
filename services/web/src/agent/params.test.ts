import { describe, expect, it } from 'vitest'
import '../render/csg'
import type { Entity, SolidProps } from '../core/document/types'
import type { Vec3 } from '../core/math'
import { makeEngine } from '../test/engineHarness'
import { parseScript } from '../core/commands/script'
import { solidTopology } from '../core/editing/topology'
import { describeSolid, paramProblem, pickEdges, profileText, MAX_NODES } from './params'
import { runTool, toolScript, type AgentHost } from './tools'

const BOX: SolidProps = { op: 'BOX', origin: [0, 0, 0], width: 100, depth: 60, height: 20 }
const HOLE: SolidProps = { op: 'CYLINDER', base: [50, 30, 0], radius: 10, height: 20, segments: 48 }
/** Placa con agujero y la arista superior delantera redondeada: FILLETEDGE(SUBTRACT(BOX, CYLINDER)). */
const PLATE: SolidProps = { op: 'FILLETEDGE', solid: { op: 'SUBTRACT', operands: [BOX, HOLE] }, edges: [{ at: [50, 0, 20] }], radius: 2 }

function setup() {
  const h = makeEngine()
  const host: AgentHost = {
    doc: h.doc,
    runScript: (t, o) => h.engine.runScript(parseScript(t), { finish: 'cancel', guard: o?.guard }),
    select: (ids) => h.setSelection(ids),
    setProperties: () => 0,
    undo: () => {},
    commands: () => h.engine.getCommands(),
    ucsName: () => 'World',
  }
  const solid = (props: SolidProps): Extract<Entity, { type: 'SOLID3D' }> => h.add('SOLID3D', structuredClone(props)) as Extract<Entity, { type: 'SOLID3D' }>
  return { h, host, solid }
}

describe('describe_object paramétrico', () => {
  it('un nodo por línea con su ruta: empalme con su arista, booleana, primitivas', () => {
    const { solid } = setup()
    const e = solid(PLATE)
    const lines = describeSolid(e, '0').split('\n')
    expect(lines[0]).toMatch(new RegExp(`^${e.id} SOLID3D layer 0 box 0,0,0\\.\\.100,60,20$`))
    expect(lines.slice(1)).toEqual([
      'FILLETEDGE radius=2 edges=line@50,0,20',
      '  0 SUBTRACT',
      '    0.0 BOX origin=0,0,0 width=100 depth=60 height=20',
      '    0.1 CYLINDER base=50,30,0 radius=10 height=20',
    ])
  })

  it('una referencia que ya no toca una arista se marca lost', () => {
    const { solid } = setup()
    const e = solid({ ...PLATE, edges: [{ at: [50, 30, 50] }] })
    expect(describeSolid(e, '0')).toContain('edges=lost@50,30,50')
  })

  it('EXTRUDE: el perfil con sus arcos resumidos (no los puntos del teselado); REVOLVE en grados', () => {
    const arc: Vec3[] = Array.from({ length: 9 }, (_, k) => {
      const a = (-Math.PI / 2) * (1 - k / 8)
      return [40 + 10 * Math.cos(a), 10 + 10 * Math.sin(a), 0]
    })
    const profile: Vec3[] = [[0, 0, 0], ...arc, [50, 30, 0], [0, 30, 0]]
    expect(profileText(profile, [[1, 9]])).toBe('profile=0,0 40,0 arc r10 50,10 50,30 0,30 at z=0')
    const { solid } = setup()
    const rev = solid({ op: 'REVOLVE', base: [0, 0, 0], profile: [[0, 0], [10, 0], [10, 30], [0, 30]], segments: 48, angle: Math.PI })
    expect(describeSolid(rev, '0').split('\n')[1]).toBe('REVOLVE base=0,0,0 angle=180 profile(r,h)=0,0 10,0 10,30 0,30')
  })

  it('perfil largo: cantidad de puntos y caja, nunca la lista', () => {
    const many: Vec3[] = Array.from({ length: 200 }, (_, k) => [Math.cos(k / 31.8) * 5, Math.sin(k / 31.8) * 5, 2])
    const t = profileText(many)
    expect(t).toMatch(/^profile=200 points, box -5,-[\d.]+\.\.5,5 at z=2$/)
  })

  it('sólido importado (BREP): caja y caras, sin vértices', () => {
    const { solid } = setup()
    const e = solid({ op: 'BREP', ref: 'r1', box: [[0, 0, 0], [10, 20, 30]] })
    const t = describeSolid(e, '0')
    expect(t).toContain('BREP imported box=0,0,0..10,20,30')
    // Ningún número suelto más allá de la caja: a lo sumo dos puntos y conteos.
    expect((t.split('\n')[1].match(/-?\d+(\.\d+)?,-?\d+(\.\d+)?,-?\d+(\.\d+)?/g) ?? []).length).toBeLessThanOrEqual(2)
  })

  it('un árbol enorme se corta con aviso', () => {
    const { solid } = setup()
    const operands: SolidProps[] = Array.from({ length: 80 }, (_, k) => ({ ...BOX, origin: [k * 200, 0, 0] as Vec3 }))
    const t = describeSolid(solid({ op: 'UNION', operands }), '0')
    expect(t.split('\n')).toHaveLength(MAX_NODES + 2)
    expect(t).toContain('more nodes not shown (81 in all)')
  })
})

describe('pick_edges', () => {
  it('filtra por cara, eje, tipo y radio; la referencia es el punto medio', () => {
    const { h, solid } = setup()
    const e = solid({ op: 'SUBTRACT', operands: [BOX, HOLE] })
    const top = pickEdges(h.doc, e.id, { face: '+Z' }).text.split('\n')
    expect(top[0]).toMatch(/^5 of \d+ edges match/)
    expect(top).toContain('50,0,20 line len 100 along X faces +Z|-Y')
    const alongY = pickEdges(h.doc, e.id, { face: '+Z', along: 'Y' }).text.split('\n').slice(1)
    expect(alongY.map((l) => l.split(' ')[0]).sort()).toEqual(['0,30,20', '100,30,20'])
    const rim = pickEdges(h.doc, e.id, { kind: 'circle', radius: 10, face: '+Z' }).text.split('\n')
    expect(rim).toHaveLength(2)
    expect(rim[1]).toMatch(/circle r10 center 50,30,20 faces/)
    expect(pickEdges(h.doc, e.id, { limit: 2 }).text).toContain('(first 2 shown)')
  })

  it('una referencia de pick_edges sirve para FILLETEDGE tecleada', async () => {
    const { h, host, solid } = setup()
    const e = solid(BOX)
    const ref = pickEdges(h.doc, e.id, { face: '+Z', along: 'X', box: { min: [0, -1, 0], max: [100, 1, 30] } }).text.split('\n')[1].split(' ')[0]
    const r = await host.runScript(`FILLETEDGE R 3 ${ref} "" ""`)
    expect(r.ok).toBe(true)
    const p = h.doc.getEntity(e.id)!.props as SolidProps
    expect(p.op).toBe('FILLETEDGE')
  })

  it('errores: no existe, no es un sólido', () => {
    const { h } = setup()
    const l = h.add('LINE', { start: [0, 0, 0], end: [1, 0, 0] })
    expect(pickEdges(h.doc, 'zz').isError).toBe(true)
    expect(pickEdges(h.doc, l.id).text).toContain('not a 3D solid')
  })
})

describe('set_params', () => {
  it('cambia un parámetro anidado con SOLIDPARAM, en un lote, y el empalme sigue su arista', async () => {
    const { h, host, solid } = setup()
    const e = solid(PLATE)
    const r = await runTool(host, 'set_params', { id: e.id, path: '0.0.depth', value: 80 })
    expect(r.isError).toBeFalsy()
    expect(r.text).toContain('0.0.depth: 60 → 80.')
    expect(r.text).toContain('Now: 0.0 BOX origin=0,0,0 width=100 depth=80 height=20')
    const p = h.doc.getEntity(e.id)!.props as Extract<SolidProps, { op: 'FILLETEDGE' }>
    // La arista delantera superior sigue en y=0, z=20 (no se perdió).
    expect(p.edges[0].at[1]).toBeCloseTo(0, 6)
    expect(p.edges[0].at[2]).toBeCloseTo(20, 6)
    expect(r.text).toContain('Edge references: 1 followed the change.')
  })

  it('el empalme sobre una cara que se mueve: la referencia se vuelve a anclar donde quedó la arista', async () => {
    const { h, host, solid } = setup()
    // Empalme en la arista superior trasera (y = 60): al pasar depth a 80 la arista se va a y = 80.
    const e = solid({ ...PLATE, edges: [{ at: [50, 60, 20] }] })
    const r = await runTool(host, 'set_params', { id: e.id, path: '0.0.depth', value: 80 })
    expect(r.text).toContain('1 followed the change')
    const p = h.doc.getEntity(e.id)!.props as Extract<SolidProps, { op: 'FILLETEDGE' }>
    expect(p.edges[0].at[1]).toBeCloseTo(80, 6)
    const topo = solidTopology(p.solid)!
    expect(topo.edges.some((x) => x.pts.some((q) => Math.abs(q[1] - 80) < 1e-6 && Math.abs(q[2] - 20) < 1e-6))).toBe(true)
  })

  it('raíz sin prefijo, ángulo en grados y valores fuera de regla', async () => {
    const { h, host, solid } = setup()
    const e = solid(PLATE)
    expect((await runTool(host, 'set_params', { id: e.id, path: 'radius', value: 4 })).text).toContain('radius: 2 → 4.')
    const bad = await runTool(host, 'set_params', { id: e.id, path: '0.1.radius', value: 0 })
    expect(bad.isError).toBe(true)
    expect(bad.text).toContain('must be greater than 0')
    const wrong = await runTool(host, 'set_params', { id: e.id, path: '0.1.width', value: 3 })
    expect(wrong.text).toContain('CYLINDER at 0.1 has no parameter "width"')
    expect(wrong.text).toContain('0.1.radius')
    const rev = solid({ op: 'REVOLVE', base: [0, 0, 0], profile: [[0, 0], [10, 0], [10, 30], [0, 30]], segments: 48 })
    await runTool(host, 'set_params', { id: rev.id, path: 'angle', value: 90 })
    expect((h.doc.getEntity(rev.id)!.props as { angle: number }).angle).toBeCloseTo(Math.PI / 2, 9)
  })

  it('paramProblem y toolScript: sólo un sólido editable y una ruta válida piden aprobación', () => {
    const { h, solid } = setup()
    const e = solid(PLATE)
    const l = h.add('LINE', { start: [0, 0, 0], end: [1, 0, 0] })
    expect(paramProblem(h.doc, l.id, 'radius', 1)).toContain('not a 3D solid')
    expect(paramProblem(h.doc, e.id, 'radius; ERASE', 1)).toContain('not a parameter path')
    expect(paramProblem(h.doc, e.id, 'radius', Number.NaN)).toContain('finite number')
    expect(toolScript('set_params', { id: e.id, path: '0.1.radius', value: 8 }, h.doc)).toBe(`SOLIDPARAM ${e.id} 0.1.radius 8`)
    expect(toolScript('set_params', { id: e.id, path: 'nope', value: 8 }, h.doc)).toBeNull()
    expect(toolScript('run_commands', { script: 'LINE 0,0 1,1 ""' }, h.doc)).toBe('LINE 0,0 1,1 ""')
    expect(toolScript('get_drawing', {}, h.doc)).toBeNull()
  })

  it('los chequeos de geometría vuelven con el resultado (una resta que deja el sólido vacío)', async () => {
    const { host, solid } = setup()
    const e = solid({ op: 'SUBTRACT', operands: [BOX, { ...BOX }] })
    const r = await runTool(host, 'set_params', { id: e.id, path: '1.height', value: 25 })
    expect(r.warnings?.some((w) => w.rule === 'empty_solid')).toBe(true)
  })
})
