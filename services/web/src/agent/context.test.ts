import { describe, expect, it } from 'vitest'
import { makeEngine } from '../test/engineHarness'
import { approxTokens, boxAround, capTokens, DRAWING_MAX_TOKENS, drawingSummary, LARGE_SCENE, listRegions, makeBoxes, MAX_BOXES, memoryContext, queryObjects, unionBox, windowBox, type ContextBox } from './context'

/** Un dibujo con `k` círculos de radio 1 en fila (x = 0, 10, 20…) y una línea lejos. */
function drawing(k = 5) {
  const h = makeEngine()
  const layer = h.doc.currentLayer
  for (let i = 0; i < k; i++) h.doc.addEntity({ type: 'CIRCLE', layer, props: { center: [10 * i, 0, 0], radius: 1, normal: [0, 0, 1] } })
  h.doc.addEntity({ type: 'LINE', layer, props: { start: [1000, 1000, 0], end: [1100, 1000, 0] } })
  return h.doc
}
const layerOf = () => '0'
const box = (min: number[], max: number[], id = 'B1'): ContextBox => ({ id, min: min as ContextBox['min'], max: max as ContextBox['max'] })

describe('Cajas de contexto', () => {
  it('makeBoxes ordena las esquinas, numera B1…, recorta el rótulo y rechaza cajas que no sirven', () => {
    expect(makeBoxes([{ min: [10, 10, 5], max: [0, 0, 0], name: '  rueda  ' }, { min: [0, 0, 0], max: [1, 1, 0] }])).toEqual([
      { id: 'B1', min: [0, 0, 0], max: [10, 10, 5], name: 'rueda' },
      { id: 'B2', min: [0, 0, 0], max: [1, 1, 0] },
    ])
    expect(makeBoxes([])).toContain('at least one box')
    expect(makeBoxes(Array.from({ length: MAX_BOXES + 1 }, () => ({ min: [0, 0, 0], max: [1, 1, 0] })))).toBe(`At most ${MAX_BOXES} boxes.`)
    expect(makeBoxes([{ min: [0, 0, 0], max: [Infinity, 1, 0] }])).toContain('not finite')
    expect(makeBoxes([{ min: [0, 0, 0], max: [0, 0, 9] }])).toContain('no width and no height')
  })

  it('memoryContext guarda las cajas; unionBox las envuelve', () => {
    const ctx = memoryContext()
    expect(ctx.boxes()).toEqual([])
    ctx.setBoxes([box([0, 0, 0], [1, 1, 0]), box([5, -2, 0], [6, 0, 3], 'B2')])
    expect(ctx.boxes()).toHaveLength(2)
    expect(unionBox(ctx.boxes())).toEqual({ min: [0, -2, 0], max: [6, 1, 3] })
    expect(unionBox([])).toBeNull()
  })

  it('get_drawing sin cajas: todo; con cajas: cuenta adentro y afuera y muestra las dos extensiones', () => {
    const doc = drawing()
    const all = drawingSummary(doc, 'World', [])
    expect(all).toContain('Objects: CIRCLE 5, LINE 1')
    expect(all).toContain('Extents: -1,-1,0 .. 1100,1000,0')
    expect(all).not.toContain('Large drawing')
    const some = drawingSummary(doc, 'World', [box([-5, -5, 0], [15, 5, 0])])
    expect(some).toContain('Context boxes (you only see what touches them; set_context_boxes with clear: true to see everything): B1 -5,-5,0 .. 15,5,0')
    expect(some).toContain('Objects inside the boxes: CIRCLE 2')
    expect(some).toContain('Objects outside the boxes: 4 (not listed)')
    expect(some).toContain('Extents inside the boxes: -1,-1,0 .. 11,1,0')
    expect(some).toContain('Extents of the whole drawing: -1,-1,0 .. 1100,1000,0')
  })

  it('get_drawing de una escena grande sugiere regiones y no pasa el tope de tokens', () => {
    const doc = drawing(LARGE_SCENE)
    for (let i = 0; i < 300; i++) doc.layers.push({ ...doc.layers[0], id: `l${i}`, name: `Layer with a fairly long name number ${i}` })
    const text = drawingSummary(doc, null, [])
    expect(text).toContain(`Large drawing (${LARGE_SCENE + 1} objects): call list_regions and set_context_boxes`)
    expect(text).toContain('…261 more (query_objects with layer to look at one)')
    expect(approxTokens(text)).toBeLessThanOrEqual(DRAWING_MAX_TOKENS)
  })

  it('capTokens corta por líneas y avisa', () => {
    const long = Array.from({ length: 100 }, (_, i) => `line ${i} ${'x'.repeat(50)}`).join('\n')
    const cut = capTokens(long, 200, '…(cut)')
    expect(approxTokens(cut)).toBeLessThanOrEqual(200)
    expect(cut.endsWith('…(cut)')).toBe(true)
    expect(capTokens('short', 200, '…(cut)')).toBe('short')
  })

  it('query_objects usa las cajas, cuenta lo de afuera y pagina con offset', () => {
    const doc = drawing()
    expect(queryObjects(doc, {}, [], layerOf).split('\n')[0]).toBe('6 object(s):')
    const inBox = queryObjects(doc, { types: ['circle'] }, [box([-5, -5, 0], [25, 5, 0])], layerOf).split('\n')
    expect(inBox[0]).toBe('3 object(s) inside the context boxes (2 more outside, not listed):')
    expect(inBox).toHaveLength(4)
    const page = queryObjects(doc, { limit: 2, offset: 2 }, [], layerOf).split('\n')
    expect(page[0]).toBe('6 object(s); showing 3–4:')
    expect(page.at(-1)).toBe('…more: call again with offset 4')
    // El filtro `box` y las cajas se suman: sólo lo que toca las dos.
    expect(queryObjects(doc, { box: { min: [15, -5, 0], max: [100, 5, 0] } }, [box([-5, -5, 0], [25, 5, 0])], layerOf).split('\n')[0]).toContain('1 object(s)')
  })

  it('list_regions parte el dibujo en una grilla de 4 × 4 y, con una caja, sólo esa parte', () => {
    const doc = drawing()
    const text = listRegions(doc, layerOf)
    expect(text.split('\n')[0]).toBe("6 object(s), extents -1,-1,0 .. 1100,1000,0, in a 4×4 grid (row 1 is the bottom, column 1 the left). Each region's box is the tight box of its objects:")
    expect(text).toContain('R1 (row 1, column 1) | box -1,-1,0 .. 41,1,0 | 5 object(s): CIRCLE 5 | layers: 0')
    expect(text).toContain('R2 (row 4, column 4) | box 1000,1000,0 .. 1100,1000,0 | 1 object(s): LINE 1')
    const part = listRegions(doc, layerOf, { min: [-5, -5, 0], max: [45, 5, 0] })
    expect(part.split('\n')[0]).toContain('5 object(s) touching that box')
    expect(part.split('\n').filter((l) => l.startsWith('R'))).toHaveLength(4)
    expect(listRegions(doc, layerOf, { min: [500, 500, 0], max: [600, 600, 0] })).toBe('No objects in that box.')
    expect(listRegions(makeEngine().doc, layerOf)).toBe('The drawing is empty.')
  })

  it('boxAround envuelve lo elegido con margen; windowBox con el mismo z abarca la altura del dibujo', () => {
    const doc = drawing()
    expect(boxAround(doc, ['e1', 'e2'])).toEqual({ min: [-2, -2, -1], max: [12, 2, 1] })
    expect(boxAround(doc, ['nope'])).toBeNull()
    doc.addEntity({ type: 'LINE', layer: doc.currentLayer, props: { start: [0, 0, -3], end: [5, 0, -3] } })
    doc.addEntity({ type: 'CIRCLE', layer: doc.currentLayer, props: { center: [0, 0, 8], radius: 1, normal: [0, 0, 1] } })
    expect(windowBox(doc, [0, 0, 0], [10, 10, 0])).toEqual({ min: [0, 0, -3], max: [10, 10, 8] })
    expect(windowBox(doc, [0, 0, 1], [10, 10, 2])).toEqual({ min: [0, 0, 1], max: [10, 10, 2] })
  })
})
