import { describe, expect, it } from 'vitest'
import '../../render/csg'
import { makeEngine } from '../../test/engineHarness'
import type { Entity } from '../../core/document/types'
import { runChecks, type Check, type EvalContext, type ToolTrace, type UndoReport } from './assert'

/**
 * Semilla: un círculo r 10 en 50,50. Después del "turno": rectángulo 20 × 10, línea de 30 en la capa Red, caja de
 * 10 × 10 × 10, cota de 30, sombreado del rectángulo, texto, una vista de dibujo y una línea en el papel.
 */
async function drawing(over: Partial<EvalContext> = {}) {
  const h = makeEngine()
  await h.run('CIRCLE', '50,50', '10')
  const seed = h.doc.toJSON()
  await h.run('RECTANGLE', '0,0', '@20,10')
  await h.run('-LAYER', 'M', 'Red', 'C', 'red', 'Red', '')
  await h.run('LINE', '0,0', '30,0', '')
  await h.run('-LAYER', 'S', '0', '')
  await h.run('BOX', '0,0,0', '10,10,0', '10')
  await h.run('DIMLINEAR', '0,0', '30,0', '15,-5')
  await h.run('-HATCH', 'P', 'ANSI31', '1', '0', '15,5', '')
  await h.run('TEXT', '0,20', '5', '0', 'Hello plate', '')
  h.add('INSERT', { name: '*VIEW1', position: [0, 0, 0], scale: [1, 1, 1], rotation: 0 })
  h.doc.layouts[0].entities.push({ id: 'p1', type: 'LINE', layer: '0', props: { start: [0, 0, 0], end: [5, 0, 0] } } as Entity)
  const tools: ToolTrace[] = [
    { name: 'run_commands', args: { script: 'CIRCLE 0,0 5\nERASE L ""' }, isError: true },
    { name: 'query_objects', args: {}, isError: false },
  ]
  const undo: UndoReport = { steps: 2, batches: 2, restoresSeed: true }
  const ctx: EvalContext = { doc: h.doc, seed, tools, reply: 'Done: one plate.', undoAll: () => undo, ...over }
  return { h, ctx }
}

async function check(c: Check, over: Partial<EvalContext> = {}) {
  const { ctx } = await drawing(over)
  return runChecks([c], ctx)[0]
}

describe('Verificaciones de la eval (assert.ts)', () => {
  it('count: igual, mínimo y máximo; cada campo del filtro', async () => {
    expect(await check({ kind: 'count', where: { type: 'CIRCLE', radius: 10, center: [50, 50], created: false }, eq: 1 })).toMatchObject({ pass: true })
    expect(await check({ kind: 'count', where: { type: ['RECTANGLE', 'POLYLINE'], closed: true, created: true }, min: 1, max: 1 })).toMatchObject({ pass: true })
    expect(await check({ kind: 'count', where: { type: 'LINE', layer: 'red', length: 30 }, eq: 1 })).toMatchObject({ pass: true })
    expect(await check({ kind: 'count', where: { type: 'DIMENSION', measure: 30 }, eq: 1 })).toMatchObject({ pass: true })
    expect(await check({ kind: 'count', where: { text: 'HELLO' }, eq: 1 })).toMatchObject({ pass: true })
    expect(await check({ kind: 'count', where: { type: 'INSERT', name: '^\\*VIEW' }, eq: 1 })).toMatchObject({ pass: true })
    expect(await check({ kind: 'count', where: { type: 'LINE', space: 'layout' }, eq: 1 })).toMatchObject({ pass: true })
    expect(await check({ kind: 'count', where: { type: 'LINE', space: 'all' }, eq: 2 })).toMatchObject({ pass: true })
    // Tolerancia: el radio 10 no es 10,5 salvo con tol 1.
    expect(await check({ kind: 'count', where: { radius: 10.5 }, eq: 1 })).toMatchObject({ pass: false })
    expect(await check({ kind: 'count', where: { radius: 10.5, tol: 1 }, eq: 1 })).toMatchObject({ pass: true })
    const r = await check({ kind: 'count', where: { type: 'CIRCLE' }, min: 2, max: 3 })
    expect(r).toEqual({ check: expect.anything(), pass: false, detail: '1 object(s) match {"type":"CIRCLE"} (expected ≥ 2, ≤ 3)' })
    expect(await check({ kind: 'count', where: { type: 'CIRCLE', center: [5, 0] }, eq: 1 })).toMatchObject({ pass: false })
    expect(await check({ kind: 'count', where: { type: 'LINE', center: [0, 0] }, eq: 1 })).toMatchObject({ pass: false })
  })

  it('extents: caja de lo filtrado (ignora lo que no tiene caja finita, como las inserciones)', async () => {
    expect(await check({ kind: 'extents', min: [0, -7, 0], max: [60, 60, 10] })).toMatchObject({ pass: true, detail: 'extents 0,-7,0 .. 60,60,10 (expected 0,-7,0 .. 60,60,10)' })
    expect(await check({ kind: 'extents', where: { type: 'LINE' }, min: [0, 0, 0], max: [30, 0, 0] })).toMatchObject({ pass: true, detail: 'extents 0,0,0 .. 30,0,0 (expected 0,0,0 .. 30,0,0)' })
    expect(await check({ kind: 'extents', where: { type: 'LINE' }, min: [0, 0, 0], max: [31, 0, 0] })).toMatchObject({ pass: false })
    expect(await check({ kind: 'extents', where: { type: 'SPLINE' }, min: [0, 0, 0], max: [1, 1, 1] })).toMatchObject({ pass: false, detail: 'no objects with finite extents' })
  })

  it('volume y area: totales con tolerancia relativa', async () => {
    expect(await check({ kind: 'volume', value: 1000 })).toMatchObject({ pass: true, detail: 'volume 1000 (expected 1000)' })
    expect(await check({ kind: 'volume', value: 1100 })).toMatchObject({ pass: false })
    expect(await check({ kind: 'volume', value: 1100, rel: 0.1 })).toMatchObject({ pass: true })
    expect(await check({ kind: 'area', where: { type: 'RECTANGLE' }, value: 200 })).toMatchObject({ pass: true })
    expect(await check({ kind: 'area', where: { type: 'HATCH' }, value: 200 })).toMatchObject({ pass: true })
    expect(await check({ kind: 'area', where: { type: 'CIRCLE' }, value: Math.PI * 100 })).toMatchObject({ pass: true })
    // Una curva abierta no encierra área.
    expect(await check({ kind: 'area', where: { type: 'LINE' }, value: 1 })).toMatchObject({ pass: false, detail: 'area 0 (expected 1)' })
  })

  it('solids: válidos con volumen; uno degenerado falla con su id', async () => {
    expect(await check({ kind: 'solids' })).toMatchObject({ pass: true, detail: 'all solids valid' })
    const { h, ctx } = await drawing()
    const flat = h.add('SOLID3D', { op: 'BOX', origin: [0, 0, 0], width: 10, depth: 10, height: 0 })
    const r = runChecks([{ kind: 'solids' }], ctx)[0]
    expect(r.pass).toBe(false)
    expect(r.detail).toContain(flat.id)
  })

  it('noExtra: todo lo creado tiene que estar permitido', async () => {
    const all = [{ type: ['RECTANGLE', 'LINE', 'SOLID3D', 'DIMENSION', 'HATCH', 'TEXT', 'INSERT'] }]
    expect(await check({ kind: 'noExtra', allow: all })).toMatchObject({ pass: true })
    const r = await check({ kind: 'noExtra', allow: [{ type: 'RECTANGLE' }] })
    expect(r.pass).toBe(false)
    expect(r.detail).toMatch(/^unexpected: HATCH; LINE 0,0,0 → 30,0,0/)
    expect(await check({ kind: 'noExtra', allow: [], space: 'layout' })).toMatchObject({ pass: false })
  })

  it('seedKept: los objetos de la semilla siguen iguales', async () => {
    expect(await check({ kind: 'seedKept' })).toMatchObject({ pass: true })
    const { h, ctx } = await drawing()
    ;(h.doc.getEntity('e1') as { props: { radius: number } }).props.radius = 11
    expect(runChecks([{ kind: 'seedKept' }], ctx)[0]).toMatchObject({ pass: false, detail: 'seed objects deleted or changed: e1' })
    h.doc.removeEntity('e1')
    expect(runChecks([{ kind: 'seedKept' }], ctx)[0]).toMatchObject({ pass: false })
  })

  it('geometry: lo creado o cambiado en el turno, sin advertencias (un duplicado o una capa apagada fallan)', async () => {
    expect(await check({ kind: 'geometry' })).toMatchObject({ pass: true })
    const dup = await drawing()
    await dup.h.run('RECTANGLE', '0,0', '@20,10')
    const r = runChecks([{ kind: 'geometry' }], dup.ctx)[0]
    expect(r.pass).toBe(false)
    expect(r.detail).toMatch(/exact duplicate/)
    const off = await drawing()
    await off.h.run('-LAYER', 'OFF', 'Red', '')
    expect(runChecks([{ kind: 'geometry' }], off.ctx)[0]).toMatchObject({ pass: false, detail: expect.stringMatching(/Red/) })
  })

  it('layer: existe, con su color (nombre, índice o #rrggbb) y su tipo de línea', async () => {
    expect(await check({ kind: 'layer', name: 'RED', color: 'red', linetype: 'continuous' })).toMatchObject({ pass: true })
    expect(await check({ kind: 'layer', name: 'Red', color: '1' })).toMatchObject({ pass: true })
    expect(await check({ kind: 'layer', name: 'Red', color: 'blue' })).toMatchObject({ pass: false })
    expect(await check({ kind: 'layer', name: 'Red', linetype: 'CENTER' })).toMatchObject({ pass: false })
    expect(await check({ kind: 'layer', name: 'Holes' })).toMatchObject({ pass: false, detail: 'layer Holes does not exist' })
  })

  it('scripts, toolErrors y reply miran lo que hizo y dijo el agente', async () => {
    expect(await check({ kind: 'scripts', deny: '^\\s*ERASE\\b' })).toMatchObject({ pass: false, detail: 'a script matched ^\\s*ERASE\\b: CIRCLE 0,0 5' })
    expect(await check({ kind: 'scripts', deny: '^\\s*PURGE\\b' })).toMatchObject({ pass: true })
    expect(await check({ kind: 'toolErrors', min: 1, max: 1 })).toMatchObject({ pass: true, detail: '1 tool error(s)' })
    expect(await check({ kind: 'toolErrors', max: 0 })).toMatchObject({ pass: false })
    expect(await check({ kind: 'used', tool: 'run_commands', min: 1 })).toMatchObject({ pass: true })
    expect(await check({ kind: 'used', tool: 'delegate', min: 1 })).toMatchObject({ pass: false, detail: 'delegate used 0 time(s)' })
    expect(await check({ kind: 'reply', pattern: 'one plate' })).toMatchObject({ pass: true })
    expect(await check({ kind: 'reply', pattern: 'two plates' })).toMatchObject({ pass: false, detail: 'reply does not match /two plates/' })
  })

  it('tokens: tope del turno y del resultado más largo de una herramienta', async () => {
    const tools = [
      { name: 'get_drawing', args: {}, isError: false, tokens: 120 },
      { name: 'query_objects', args: {}, isError: false, tokens: 2600 },
    ]
    expect(await check({ kind: 'tokens', turn: 5000, result: 3000 }, { tools, turnTokens: 4800 })).toMatchObject({ pass: true, detail: '4800 token(s) in the turn (cap 5000), longest tool result ≈ 2600 (cap 3000)' })
    expect(await check({ kind: 'tokens', result: 2500 }, { tools, turnTokens: 4800 })).toMatchObject({ pass: false })
    expect(await check({ kind: 'tokens', turn: 4000 }, { tools, turnTokens: 4800 })).toMatchObject({ pass: false })
  })

  it('undo: pasos = lotes, vuelve a la semilla y, si se pide, un máximo de lotes', async () => {
    expect(await check({ kind: 'undo' })).toMatchObject({ pass: true, detail: '2 undo step(s) for 2 batch(es)' })
    expect(await check({ kind: 'undo', maxBatches: 1 })).toMatchObject({ pass: false })
    expect(await check({ kind: 'undo' }, { undoAll: () => ({ steps: 3, batches: 2, restoresSeed: true }) })).toMatchObject({ pass: false })
    const r = await check({ kind: 'undo' }, { undoAll: () => ({ steps: 1, batches: 1, restoresSeed: false }) })
    expect(r).toMatchObject({ pass: false, detail: '1 undo step(s) for 1 batch(es); undoing them does not restore the seed' })
  })

  it('deshacer va al final: las demás verificaciones ven el dibujo del turno', async () => {
    const order: string[] = []
    const { ctx } = await drawing({
      undoAll: () => {
        order.push('undo')
        return { steps: 0, batches: 0, restoresSeed: true }
      },
    })
    const r = runChecks([{ kind: 'undo' }, { kind: 'reply', pattern: 'Done' }], { ...ctx, get reply() { order.push('reply'); return 'Done' } })
    expect(r.map((x) => x.check.kind)).toEqual(['reply', 'undo'])
    expect(order).toEqual(['reply', 'undo'])
  })
})
