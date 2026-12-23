import { describe, expect, it } from 'vitest'
import type { DimensionProps, Entity, Layer } from '../document/types'
import { BUILTIN_DIM_VARS } from '../dimension/style'
import { dimDisplay, formatDim } from '../dimension/dimGeometry'
import { exportDxf, importDxf } from './dxf'
import { dwgToDxfText, dxfTextToDwg } from './dwg'
import { dxfHandleIssues } from '../../test/dxfHandles'

/** Tolerancias geométricas y símbolos de referencia en DXF y DWG. */

const layers: Layer[] = [
  { id: 'l0', name: '0', color: '#ffffff', lineWeight: 0.25, lineType: 'CONTINUOUS', locked: false, visible: true, printable: true },
  { id: 'l1', name: 'COTAS', color: '#00ff00', lineWeight: 0.25, lineType: 'CONTINUOUS', locked: false, visible: true, printable: true },
]
const S = BUILTIN_DIM_VARS['ISO-25']
const styles = [{ name: 'ISO-25', vars: S }]
const mk = (id: string, props: Partial<DimensionProps>): Entity =>
  ({ id, type: 'DIMENSION', layer: 'l1', props: { textPos: [0, 0, 0], points: [], style: S, styleName: 'ISO-25', ...props } as DimensionProps }) as Entity

const FRAME = '{\\Fgdt;j}%%v{\\Fgdt;n}0.2{\\Fgdt;m}%%vA%%vB^J{\\Fgdt;c}%%v0.05'
const model: Entity[] = [
  mk('frame', { dimType: 'TOLERANCE', textPos: [40, 20, 0], textOverride: FRAME }),
  mk('rot', { dimType: 'TOLERANCE', textPos: [0, 60, 0], textOverride: '{\\Fgdt;u}%%v0.1', hdir: 90 }),
  mk('lead', { dimType: 'TOLERANCE', textPos: [20, 10, 0], points: [[0, 0, 0], [10, 10, 0], [20, 10, 0]], textOverride: '{\\Fgdt;b}%%v0.1%%vA' }),
  mk('dA', { dimType: 'DATUM', textPos: [0, -20, 0], points: [[0, 0, 0]], textOverride: 'A' }),
  mk('dB', { dimType: 'DATUM', textPos: [30, -20, 0], points: [[30, 0, 0]], textOverride: 'B', datumOpen: true }),
]

const gdt = (r: ReturnType<typeof importDxf>) => r.entities.filter((e) => e.type === 'DIMENSION').map((e) => e.props as DimensionProps)

function expectSame(back: DimensionProps[]): void {
  expect(back.map((d) => d.dimType)).toEqual(['TOLERANCE', 'TOLERANCE', 'TOLERANCE', 'DATUM', 'DATUM'])
  model.forEach((e, i) => {
    const a = e.props as DimensionProps
    const b = back[i]
    expect(b.textOverride).toBe(a.textOverride)
    expect(b.points).toHaveLength(a.points.length)
    a.points.forEach((q, j) => q.forEach((v, k) => expect(b.points[j][k]).toBeCloseTo(v, 9)))
    a.textPos.forEach((v, k) => expect(b.textPos[k]).toBeCloseTo(v, 9))
    expect(b.hdir ?? 0).toBeCloseTo(a.hdir ?? 0, 9)
    expect(!!b.datumOpen).toBe(!!a.datumOpen)
    expect(b.styleName).toBe('ISO-25')
    expect(formatDim(b)).toBe(formatDim(a))
    // Mismo dibujo: mismas líneas y rellenos.
    const [da, db] = [dimDisplay(a), dimDisplay(b)]
    expect(db.lines).toHaveLength(da.lines.length)
    expect(db.fills).toHaveLength(da.fills.length)
  })
}

describe('DXF: TOLERANCE y DATUM', () => {
  const dxf = exportDxf(model, layers, undefined, styles)

  it('export: entidades TOLERANCE nativas, XDATA de cota y partes de compatibilidad marcadas', () => {
    expect(dxf.match(/\n0\nTOLERANCE\n/g)).toHaveLength(5)
    expect(dxf).toContain('\n1001\nCOTA\n')
    expect(dxf).toContain('\n0\nAPPID\n')
    // La directriz y los triángulos van como LINE/SOLID para el CAD clásico, marcados para no duplicarlos.
    expect(dxf).toContain('\n1000\nGDT-PART\n')
    expect(dxf).toContain('\n0\nSOLID\n')
    expect(dxfHandleIssues(dxf)).toEqual([])
  })

  it('import: vuelve el mismo objeto nativo, sin duplicar las partes', () => {
    const r = importDxf(dxf)
    expect(r.unsupported).toEqual([])
    expect(r.entities.map((e) => e.type)).toEqual(['DIMENSION', 'DIMENSION', 'DIMENSION', 'DIMENSION', 'DIMENSION'])
    expectSame(gdt(r))
  })

  it('sin estos objetos no se escribe la aplicación COTA ni XDATA (dibujos de siempre, igual que antes)', () => {
    const plain = exportDxf([mk('lin', { dimType: 'LINEAR', points: [[0, 0, 0], [10, 0, 0]], textPos: [5, -5, 0] })], layers, undefined, styles)
    expect(plain).not.toContain('\n2\nCOTA\n')
    expect(plain).not.toContain('1001\nCOTA')
  })

  it('una TOLERANCE del CAD clásico (sin XDATA) entra como marco nativo, con su dirección', () => {
    const classic =
      '0\nSECTION\n2\nENTITIES\n0\nTOLERANCE\n8\n0\n3\nStandard\n10\n5\n20\n6\n30\n0\n1\n{\\Fgdt;r}%%v%%c0.1%%vA\n11\n0\n21\n1\n31\n0\n0\nENDSEC\n0\nEOF\n'
    const [p] = gdt(importDxf(classic))
    expect(p.dimType).toBe('TOLERANCE')
    expect(p.textPos).toEqual([5, 6, 0])
    expect(p.hdir).toBeCloseTo(90, 9)
    expect(formatDim(p)).toBe('◎ | ⌀0.1 | A')
  })
})

describe('DWG: TOLERANCE y DATUM ida y vuelta', () => {
  it('DXF → DWG → DXF conserva marcos, directrices y símbolos de referencia', async () => {
    const dxf = exportDxf(model, layers, undefined, styles)
    const back = importDxf(await dwgToDxfText(await dxfTextToDwg(dxf)))
    expectSame(gdt(back))
  }, 30_000)
})
