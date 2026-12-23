import { describe, expect, it } from 'vitest'
import type { DimensionProps, Entity, Layer } from '../document/types'
import { BUILTIN_DIM_VARS } from '../dimension/style'
import { dimDisplay, formatDim } from '../dimension/dimGeometry'
import { exportDxf, importDxf } from './dxf'
import { dwgToDxfText, dxfTextToDwg } from './dwg'
import { dxfHandleIssues } from '../../test/dxfHandles'

/** Símbolos de estado superficial, soldadura y aristas en DXF y DWG. */

const layers: Layer[] = [
  { id: 'l0', name: '0', color: '#ffffff', lineWeight: 0.25, lineType: 'CONTINUOUS', locked: false, visible: true, printable: true },
  { id: 'l1', name: 'COTAS', color: '#00ff00', lineWeight: 0.25, lineType: 'CONTINUOUS', locked: false, visible: true, printable: true },
]
const S = BUILTIN_DIM_VARS['ISO-25']
const styles = [{ name: 'ISO-25', vars: S }]
const mk = (id: string, props: Partial<DimensionProps>): Entity =>
  ({ id, type: 'DIMENSION', layer: 'l1', props: { textPos: [0, 0, 0], points: [], style: S, styleName: 'ISO-25', ...props } as DimensionProps }) as Entity

const model: Entity[] = [
  mk('surf', { dimType: 'SURFACE', textPos: [10, 5, 0], textOverride: 'MRR|Ra 3,2|U Rz 12,5|METHOD=Ground|LAY=⊥|ALLOW=0,5|AROUND' }),
  mk('surfRot', { dimType: 'SURFACE', textPos: [40, 5, 0], textOverride: 'NMR|Ra 0,8', hdir: 90 }),
  mk('surfLead', { dimType: 'SURFACE', textPos: [60, 20, 0], points: [[50, 0, 0]], textOverride: 'APA|Ra 6,3|LAY=M' }),
  mk('weld', { dimType: 'WELD', textPos: [20, 40, 0], points: [[0, 30, 0]], textOverride: 'ARROW=a5 FILLET CONVEX 3×50(100)|OTHER=a5 V|BACKING=MR|AROUND|FIELD|TAIL=111' }),
  mk('weldLeft', { dimType: 'WELD', textPos: [80, 40, 0], points: [[100, 30, 0]], textOverride: 'ARROW=z7 FILLET|OTHER=z7 FILLET|DASH=ABOVE' }),
  mk('edge', { dimType: 'EDGE', textPos: [20, 70, 0], points: [[10, 60, 0]], textOverride: '±0,05|A2' }),
  mk('edgeGen', { dimType: 'EDGE', textPos: [60, 70, 0], textOverride: '-0,3|GENERAL|(+0,3)|(-0,1 -0,5)' }),
  mk('vert', { dimType: 'WELD', textPos: [0, 0, 50], points: [[0, -10, 40]], normal: [1, 0, 0], textOverride: 'ARROW=s8 Y FLUSH' }),
]

const syms = (r: ReturnType<typeof importDxf>) => r.entities.filter((e) => e.type === 'DIMENSION').map((e) => e.props as DimensionProps)

function expectSame(back: DimensionProps[]): void {
  expect(back.map((d) => d.dimType)).toEqual(model.map((e) => (e.props as DimensionProps).dimType))
  model.forEach((e, i) => {
    const a = e.props as DimensionProps
    const b = back[i]
    expect(b.textOverride).toBe(a.textOverride)
    expect(b.points).toHaveLength(a.points.length)
    a.points.forEach((q, j) => q.forEach((v, k) => expect(b.points[j][k]).toBeCloseTo(v, 9)))
    a.textPos.forEach((v, k) => expect(b.textPos[k]).toBeCloseTo(v, 9))
    expect(b.hdir ?? 0).toBeCloseTo(a.hdir ?? 0, 9)
    ;(a.normal ?? [0, 0, 1]).forEach((v, k) => expect((b.normal ?? [0, 0, 1])[k]).toBeCloseTo(v, 9))
    expect(b.styleName).toBe('ISO-25')
    expect(formatDim(b)).toBe(formatDim(a))
    // Mismo dibujo: mismas líneas, rellenos y trazos de texto.
    const [da, db] = [dimDisplay(a), dimDisplay(b)]
    expect(db.lines).toHaveLength(da.lines.length)
    expect(db.fills).toHaveLength(da.fills.length)
    expect(db.textStrokes).toHaveLength(da.textStrokes.length)
  })
}

describe('DXF: SURFACE, WELD y EDGE', () => {
  const dxf = exportDxf(model, layers, undefined, styles)

  it('export: un INSERT por símbolo con su bloque anónimo, XDATA de cota y tabla APPID', () => {
    expect(dxf.match(/\n0\nINSERT\n/g)).toHaveLength(model.length)
    expect(dxf.match(/\n2\n\*U\d+\n/g)?.length).toBeGreaterThanOrEqual(model.length)
    expect(dxf).toContain('\n1000\nSYMBOL\n')
    expect(dxf).toContain('\n0\nAPPID\n')
    // Lo que ve otro programa: líneas, arcos, círculos, rellenos y textos en el bloque.
    for (const t of ['LINE', 'ARC', 'CIRCLE', 'SOLID', 'TEXT']) expect(dxf).toContain(`\n0\n${t}\n`)
    expect(dxf).toContain('\n1\nRa 3,2\n')
    expect(dxfHandleIssues(dxf)).toEqual([])
  })

  it('import: vuelven las mismas cotas, sin duplicar la geometría del bloque', () => {
    const r = importDxf(dxf)
    expect(r.unsupported).toEqual([])
    expect(r.entities.map((e) => e.type)).toEqual(model.map(() => 'DIMENSION'))
    expectSame(syms(r))
  })

  it('un INSERT movido y girado por otro programa (puntos 1011 y giro) vuelve movido y girado', () => {
    const one = exportDxf([model[0]], layers, undefined, styles)
    // Simula el CAD clásico: el INSERT y sus 1011 corridos (+100, +0) y girados 90° alrededor del anclaje.
    const moved = one
      .replace(/(\n0\nINSERT\n[\s\S]*?\n10\n)10\n20\n5\n/, '$1110\n20\n5\n')
      .replace('\n1011\n10\n1021\n5\n', '\n1011\n110\n1021\n5\n')
      .replace('\n1011\n11\n1021\n5\n', '\n1011\n110\n1021\n6\n')
    const [p] = syms(importDxf(moved))
    expect(p.textPos[0]).toBeCloseTo(110, 9)
    expect(p.hdir).toBeCloseTo(90, 9)
  })

  it('sin estos símbolos el DXF no cambia (sin la aplicación COTA, XDATA ni bloques *U)', () => {
    const plain = exportDxf([mk('lin', { dimType: 'LINEAR', points: [[0, 0, 0], [10, 0, 0]], textPos: [5, -5, 0] })], layers, undefined, styles)
    expect(plain).not.toContain('\n2\nCOTA\n')
    expect(plain).not.toContain('1001\nCOTA')
    expect(plain).not.toMatch(/\n\*U\d/)
  })

  it('un INSERT de un bloque anónimo sin XDATA de cota sigue siendo un bloque', () => {
    const foreign = exportDxf([model[0]], layers, undefined, styles).replace('\n1000\nSYMBOL\n', '\n1000\nOTRA\n')
    const r = importDxf(foreign)
    expect(r.entities.some((e) => e.type === 'DIMENSION')).toBe(false)
    expect(r.entities.length).toBeGreaterThan(5) // el bloque, desarmado
  })
})

describe('DWG: SURFACE, WELD y EDGE ida y vuelta', () => {
  it('DXF → DWG → DXF conserva los símbolos con su directriz y su orientación', async () => {
    const dxf = exportDxf(model, layers, undefined, styles)
    const back = importDxf(await dwgToDxfText(await dxfTextToDwg(dxf)))
    expectSame(syms(back))
  }, 30_000)
})
