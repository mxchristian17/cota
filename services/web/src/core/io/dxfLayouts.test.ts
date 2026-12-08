import { describe, expect, it } from 'vitest'
import type { BlockDef, Entity, InsertProps, Layer, LayoutDef, ViewportProps } from '../document/types'
import { defaultPageSetup } from '../layout/paper'
import { newViewportProps, viewAngles } from '../layout/viewport'
import { exportDxf, importDxf, type DxfImportResult } from './dxf'
import { dwgToDxfText, dxfTextToDwg } from './dwg'
import { dxfHandleIssues } from '../../test/dxfHandles'

/** Dibujo con 2 hojas: rótulo con atributos, geometría del papel y viewports de distinta escala y estado. */
const layer = (id: string, name: string, printable = true): Layer => ({ id, name, color: '#ffffff', visible: true, locked: false, frozen: false, printable, lineWeight: 0.25, lineType: 'CONTINUOUS' }) as Layer
const layers = [layer('l0', '0'), layer('lv', 'VPORTS', false), layer('lm', 'Muros'), layer('lc', 'Cotas')]

const rotulo: BlockDef = {
  name: 'ROTULO',
  entities: [
    { id: 'r1', type: 'LINE', layer: 'l0', props: { start: [-180, 0, 0], end: [0, 0, 0] } } as Entity,
    { id: 'r2', type: 'ATTDEF', layer: 'l0', props: { position: [-175, 5, 0], height: 3.5, rotation: 0, justify: 'left', normal: [0, 0, 1], kind: 'text', tag: 'TITULO', prompt: 'Título', value: '' } } as Entity,
    { id: 'r3', type: 'ATTDEF', layer: 'l0', props: { position: [-40, 5, 0], height: 2.5, rotation: 0, justify: 'left', normal: [0, 0, 1], kind: 'text', tag: 'ESCALA', prompt: 'Escala', value: '1:1' } } as Entity,
  ],
}

const vp = (id: string, over: Partial<ViewportProps>): Entity => ({ id, type: 'VIEWPORT', layer: 'lv', props: { ...newViewportProps([0, 0, 0], 10, 10), ...over } }) as Entity
const iso = { az: -Math.PI / 4, el: Math.atan(1 / Math.SQRT2) }
const sheet = (id: string, name: string, paper: string, orientation: 'landscape' | 'portrait', margins: [number, number, number, number], entities: Entity[]): LayoutDef => ({
  id,
  name,
  pageSetup: { ...defaultPageSetup(paper), orientation, marginsMm: margins, plotStyle: 'monochrome' },
  entities,
  initialized: true,
})

const layouts: LayoutDef[] = [
  sheet('L1', 'Planta', 'A3', 'landscape', [10, 10, 10, 20], [
    { id: 'f1', type: 'LINE', layer: 'l0', props: { start: [20, 10, 0], end: [410, 10, 0] } } as Entity,
    { id: 'f2', type: 'TEXT', layer: 'lc', props: { position: [30, 280, 0], text: 'Nota en papel', height: 3, rotation: 0, justify: 'left', normal: [0, 0, 1], kind: 'text' } } as Entity,
    { id: 'f3', type: 'INSERT', layer: 'l0', props: { name: 'ROTULO', position: [410, 10, 0], scale: [1, 1, 1], rotation: 0, attributes: [{ tag: 'TITULO', value: 'Planta baja' }, { tag: 'ESCALA', value: '1:50' }] } } as Entity,
    vp('v1', { center: [150, 150, 0], width: 200, height: 120, target: [10, 20, 0], ...viewAngles('TOP'), scale: 1 / 50, frozenLayers: ['lc'] }),
    vp('v2', { center: [330, 100, 0], width: 120, height: 80, target: [5, 5, 3], ...iso, scale: 1 / 20, locked: true, on: false }),
  ]),
  sheet('L2', 'Detalle', 'A4', 'portrait', [5, 5, 5, 5], [
    { id: 'g1', type: 'INSERT', layer: 'l0', props: { name: 'ROTULO', position: [205, 5, 0], scale: [1, 1, 1], rotation: 0, attributes: [{ tag: 'TITULO', value: 'Detalle A' }, { tag: 'ESCALA', value: '2:1' }] } } as Entity,
    vp('v3', { center: [105, 160, 0], width: 180, height: 200, target: [0, 0, 0], ...viewAngles('TOP'), scale: 2 }),
  ]),
]
const model: Entity[] = [{ id: 'm1', type: 'LINE', layer: 'lm', props: { start: [0, 0, 0], end: [5000, 0, 0] } } as Entity]

const close = (a: number[], b: number[], tol = 1e-6) => a.every((x, i) => Math.abs(x - b[i]) <= tol)

function expectSameLayouts(r: DxfImportResult): void {
  expect(r.entities.map((e) => e.type)).toEqual(['LINE']) // el papel no se mezcla con el modelo
  expect(r.layouts?.map((l) => [l.name, l.width, l.height, l.margins])).toEqual([
    ['Planta', 420, 297, [10, 10, 10, 20]],
    ['Detalle', 210, 297, [5, 5, 5, 5]],
  ])
  const [planta, detalle] = r.layouts!
  // Geometría del papel en mm desde la esquina de la hoja, y el rótulo como inserción con sus valores.
  const line = planta.entities.find((e) => e.type === 'LINE')!.props as { start: number[]; end: number[] }
  expect(close(line.start, [20, 10, 0]) && close(line.end, [410, 10, 0])).toBe(true)
  const text = planta.entities.find((e) => e.type === 'TEXT')!
  expect([text.layerName, (text.props as { text: string }).text]).toEqual(['Cotas', 'Nota en papel'])
  const titles = [planta, detalle].map((l) => l.entities.filter((e) => e.type === 'INSERT').map((e) => e.props as InsertProps))
  expect(titles.map((t) => t.map((i) => [i.name, i.attributes]))).toEqual([
    [['ROTULO', [{ tag: 'TITULO', value: 'Planta baja' }, { tag: 'ESCALA', value: '1:50' }]]],
    [['ROTULO', [{ tag: 'TITULO', value: 'Detalle A' }, { tag: 'ESCALA', value: '2:1' }]]],
  ])
  expect(close(titles[0][0].position, [410, 10, 0]) && close(titles[1][0].position, [205, 5, 0])).toBe(true)
  expect(planta.entities.some((e) => e.type === 'ATTDEF' || (e.type === 'TEXT' && (e.props as { text: string }).text === 'Planta baja'))).toBe(false)
  // Viewports: sin el de la propia hoja, con centro, tamaño, escala, vista, estado y capas congeladas.
  expect(planta.viewports).toHaveLength(2)
  expect(detalle.viewports).toHaveLength(1)
  const [a, b] = planta.viewports
  const [c] = detalle.viewports
  expect(close(a.center, [150, 150, 0]) && close([a.width, a.height], [200, 120])).toBe(true)
  expect(close(b.center, [330, 100, 0]) && close([b.width, b.height], [120, 80])).toBe(true)
  expect(close(c.center, [105, 160, 0]) && close([c.width, c.height], [180, 200])).toBe(true)
  expect([a.mmPerUnit * 50, b.mmPerUnit * 20, c.mmPerUnit / 2].map((x) => Math.abs(x - 1) < 1e-9)).toEqual([true, true, true])
  expect(close(a.target, [10, 20, 0]) && close(b.target, [5, 5, 3]) && close(c.target, [0, 0, 0])).toBe(true)
  expect(close([a.az, a.el], [viewAngles('TOP').az, viewAngles('TOP').el], 1e-9)).toBe(true)
  expect(close([b.az, b.el], [iso.az, iso.el], 1e-9)).toBe(true)
  expect([a.locked, a.on, b.locked, b.on, c.locked, c.on]).toEqual([false, true, true, false, false, true])
  expect([a.frozenLayers, b.frozenLayers, c.frozenLayers]).toEqual([['Cotas'], [], []])
  expect([a.layerName, b.layerName]).toEqual(['VPORTS', 'VPORTS'])
}

describe('layouts en DXF y DWG', () => {
  const dxf = exportDxf(model, layers, 'l0', undefined, { blocks: [rotulo], layouts, units: 'mm' })

  it('cada hoja es un LAYOUT con su espacio papel y sus VIEWPORT, con handles consistentes', () => {
    expect(dxf.match(/\n0\nLAYOUT\n/g)).toHaveLength(3) // Model, Planta y Detalle
    expect(dxf).toMatch(/\n2\n\*Paper_Space0\n/)
    expect(dxf.match(/\n0\nVIEWPORT\n/g)).toHaveLength(5) // 3 + el de cada hoja
    expect(dxfHandleIssues(dxf)).toEqual([])
  })

  it('ida y vuelta por DXF: hojas, papel, márgenes, viewports y rótulo con atributos', () => {
    expectSameLayouts(importDxf(dxf))
  })

  it('ida y vuelta por DWG (acad-ts): lo mismo', async () => {
    expectSameLayouts(importDxf(await dwgToDxfText(await dxfTextToDwg(dxf))))
  })

  it('en un dibujo en metros, el viewport 1:50 vuelve a 1:50 con las mismas unidades', () => {
    const m = importDxf(exportDxf(model, layers, 'l0', undefined, { blocks: [rotulo], layouts, units: 'm' }))
    expect(m.layouts![0].viewports[0].mmPerUnit).toBeCloseTo(1000 / 50, 9)
  })
})
