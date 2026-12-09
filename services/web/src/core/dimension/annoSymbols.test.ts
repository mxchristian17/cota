import { describe, expect, it } from 'vitest'
import type { DimensionProps } from '../document/types'
import { BUILTIN_DIM_VARS } from './style'
import { dimDisplay, formatDim, symbolParts } from './dimGeometry'
import { isAnnoSymbol, normalizeSymbolText, symbolLocal, turnsWithRotation } from './annoSymbols'
import { formatSurface, laySymbolOf, parseSurface, surfaceLayout, surfacePlain } from './surfaceSymbol'
import { formatWeld, formatWeldSide, parseWeld, parseWeldSide, weldLayout, weldPlain, weldSymmetric, WELD_KINDS } from './weldSymbol'
import { edgeLayout, edgePlain, formatEdge, normalizeEdgeValue, parseEdge, validEdgeValue } from './edgeSymbol'
import { arcPoints, dashes, layoutBox, mirrorY, textStrokes, translate, type SymLayout } from './symbolDraw'
import { takesDimSymbol } from './symbols'

/** Símbolos de estado superficial, soldadura y aristas: texto, modelo y dibujo. */

const S = BUILTIN_DIM_VARS['ISO-25']
const dim = (props: Partial<DimensionProps>): DimensionProps => ({ dimType: 'SURFACE', points: [], textPos: [0, 0, 0], style: S, styleName: 'ISO-25', ...props }) as DimensionProps
const texts = (l: SymLayout) => l.texts.map((t) => t.s)
const close = (a: number[], b: number[]) => b.forEach((v, i) => expect(a[i]).toBeCloseTo(v, 9))

describe('symbolDraw', () => {
  it('trazos, espejo, corrimiento, extremos y línea de trazos', () => {
    const l: SymLayout = { segs: [[[0, 0], [2, 1]]], arcs: [{ c: [0, 0], r: 1, a0: 0, a1: Math.PI / 2 }], fills: [[[0, 0], [1, 0], [0, 1]]], texts: [{ at: [0, 0], s: 'A', h: 1, align: 'left' }] }
    const m = mirrorY(l)
    expect(m.segs[0][1]).toEqual([2, -1])
    expect(m.arcs[0]).toMatchObject({ a0: -Math.PI / 2, a1: -0 })
    expect(m.texts[0].at).toEqual([0, -1]) // el renglón queda debajo, legible
    expect(translate(l, 1, 2).fills[0][0]).toEqual([1, 2])
    expect(arcPoints(l.arcs[0])[0]).toEqual([1, 0])
    close(arcPoints(l.arcs[0]).at(-1)!, [0, 1])
    expect(layoutBox(l)).toEqual([0, 0, 2, 1])
    expect(dashes(0, 2, 0, 0.6, 0.3)).toHaveLength(3)
    // Un texto centrado o a la derecha arranca antes de su punto.
    const c = textStrokes({ at: [10, 0], s: 'AB', h: 1, align: 'right' })
    expect(Math.max(...c.flat().map((p) => p[0]))).toBeLessThanOrEqual(10)
  })
})

describe('SURFACE: estado superficial (ISO 21920-1)', () => {
  it('lee y escribe el texto: proceso, renglones, método, huellas, sobremedida y todo alrededor', () => {
    const s = parseSurface('mrr|Ra 3,2|U Rz 12,5|method=Ground|lay=perp|ALLOW=0,5|around')
    expect(s).toEqual({ process: 'MRR', lines: ['Ra 3,2', 'U Rz 12,5'], method: 'Ground', lay: '⊥', allowance: '0,5', allAround: true })
    expect(formatSurface(s)).toBe('MRR|Ra 3,2|U Rz 12,5|METHOD=Ground|LAY=⊥|ALLOW=0,5|AROUND')
    expect(parseSurface(formatSurface(s))).toEqual(s)
    // Forma de texto de la norma («NMR Ra 0,8») y valores por defecto.
    expect(parseSurface('NMR Ra 0,8')).toEqual({ process: 'NMR', lines: ['Ra 0,8'] })
    expect(parseSurface('')).toEqual({ process: 'APA', lines: [] })
    expect(surfacePlain(s)).toBe('MRR Ra 3,2 / U Rz 12,5; method Ground; lay ⊥; allowance 0,5; all around')
    expect(['=', 'PAR', 'perp', '⊥', 'x', 'M', 'c', 'R', 'p', '', 'none', 'Q'].map(laySymbolOf)).toEqual(['=', '=', '⊥', '⊥', 'X', 'M', 'C', 'R', 'P', '', '', null])
  })

  it('dibujo: brazos a 60°, barra (MRR) o círculo (NMR), línea con los requisitos, huellas y sobremedida', () => {
    const h = 2.5
    const basic = surfaceLayout(parseSurface('APA'), h)
    expect(basic.segs).toHaveLength(2) // sólo los brazos
    // Brazo corto de 1,4 h y brazo largo de 3 h, los dos a 60°.
    close(basic.segs[0][0], [(-1.4 * h) / Math.sqrt(3), 1.4 * h])
    close(basic.segs[1][1], [(3 * h) / Math.sqrt(3), 3 * h])
    expect(surfaceLayout(parseSurface('MRR'), h).segs).toHaveLength(3)
    const nmr = surfaceLayout(parseSurface('NMR'), h)
    expect(nmr.arcs).toHaveLength(1)
    expect(nmr.arcs[0].r).toBeCloseTo((1.4 * h) / 3, 9)
    const full = surfaceLayout(parseSurface('MRR|Ra 3,2|Rz 12,5|METHOD=Milled|LAY=M|ALLOW=1|AROUND'), h)
    expect(texts(full)).toEqual(['Ra 3,2', 'Rz 12,5', 'Milled', 'M', '1'])
    expect(full.segs).toHaveLength(4) // brazos, barra y línea horizontal
    expect(full.arcs).toHaveLength(1) // todo alrededor
    // El brazo largo crece con los renglones; el método va arriba de la línea y la sobremedida a la izquierda.
    const roof = full.segs[3]
    expect(roof[0][1]).toBeGreaterThan(3 * h)
    expect(full.texts[2].at[1]).toBeGreaterThan(roof[0][1])
    expect(full.texts[4].align).toBe('right')
    expect(full.texts[4].at[0]).toBeLessThan(0)
    // Huellas = y ⊥ con trazos.
    expect(surfaceLayout(parseSurface('APA|LAY==|Ra 1'), h).segs).toHaveLength(2 + 1 + 2)
    expect(surfaceLayout(parseSurface('APA|LAY=⊥|Ra 1'), h).texts.map((t) => t.s)).toEqual(['Ra 1'])
  })
})

describe('WELD: soldadura (ISO 2553, sistema A)', () => {
  it('lee un lado: medida, símbolo, longitud, contorno y bordes; alias de ISO 9692', () => {
    expect(parseWeldSide('a5 FILLET 100')).toEqual({ kind: 'fillet', size: 'a5', length: '100' })
    expect(parseWeldSide('z7 fillet convex toes 3x50 (100)')).toEqual({ kind: 'fillet', size: 'z7', length: '3x50 (100)', contour: 'convex', toes: true })
    expect(parseWeldSide('s8 HV flat')).toEqual({ kind: 'bevel', size: 's8', contour: 'flush' })
    expect(parseWeldSide('I')).toEqual({ kind: 'square' })
    expect(parseWeldSide('')).toBeNull()
    expect(parseWeldSide('a5 ZZ')).toMatch(/Unknown weld symbol/)
    expect(formatWeldSide({ kind: 'j', size: 's6', contour: 'concave', toes: true, length: '50' })).toBe('s6 J CONCAVE TOES 50')
    expect(WELD_KINDS).toHaveLength(14)
  })

  it('lee y escribe el texto entero', () => {
    const w = parseWeld('arrow=a5 fillet 100|other=a5 V|tail=111|backing=mr|dash=above|around|field|algo')
    expect(w).toEqual({ arrow: { kind: 'fillet', size: 'a5', length: '100' }, other: { kind: 'v', size: 'a5' }, tail: '111', backing: 'MR', dashAbove: true, allAround: true, field: true })
    expect(formatWeld(w)).toBe('ARROW=a5 FILLET 100|OTHER=a5 V|BACKING=MR|DASH=ABOVE|AROUND|FIELD|TAIL=111')
    expect(parseWeld(formatWeld(w))).toEqual(w)
    expect(weldPlain(w)).toBe('arrow side a5 fillet 100; other side a5 single-v butt; removable backing strip; all around; field weld; tail 111')
    expect(weldSymmetric(parseWeld('ARROW=a5 FILLET|OTHER=a5 FILLET'))).toBe(true)
    expect(weldSymmetric(w)).toBe(false)
  })

  it('dibujo: línea de referencia, de trazos debajo y el símbolo del lado de la flecha arriba', () => {
    const h = 2.5
    const l = weldLayout(parseWeld('ARROW=a5 FILLET 100'), h)
    const ref = l.segs.filter(([a, b]) => a[1] === 0 && b[1] === 0 && a[0] === 0)
    expect(ref).toHaveLength(1)
    const dash = l.segs.filter(([a, b]) => a[1] === b[1] && a[1] < 0)
    expect(dash.length).toBeGreaterThan(3) // línea de identificación de trazos, debajo
    expect(texts(l)).toEqual(['a5', '100'])
    // El triángulo y los textos, arriba de la línea; la medida a la izquierda del símbolo y la longitud a la derecha.
    const tri = l.segs.filter(([a, b]) => a[0] !== b[0] && a[1] !== b[1])
    expect(tri).toHaveLength(1)
    expect(Math.min(...l.texts.map((t) => t.at[1]))).toBeGreaterThan(0)
    expect(l.texts[0].align).toBe('right')
    expect(l.texts[0].at[0]).toBeLessThan(tri[0][0][0])
    expect(l.texts[1].at[0]).toBeGreaterThan(tri[0][1][0] - 1e-9)
    // El otro lado cuelga de la línea de trazos.
    const o = weldLayout(parseWeld('OTHER=a5 FILLET'), h)
    expect(Math.max(...o.texts.map((t) => t.at[1] + t.h))).toBeLessThan(-0.4 * h + 1e-9)
    // Línea de trazos arriba: el lado de la flecha pasa abajo.
    const up = weldLayout(parseWeld('ARROW=a5 FILLET|DASH=ABOVE'), h)
    expect(Math.max(...up.texts.map((t) => t.at[1] + t.h))).toBeLessThanOrEqual(1e-9)
  })

  it('dibujo: simétrica sin línea de trazos, cola, bandera, todo alrededor, respaldo y vuelta hacia la izquierda', () => {
    const h = 1
    const sym = weldLayout(parseWeld('ARROW=a5 FILLET|OTHER=a5 FILLET'), h)
    expect(sym.segs.filter(([a, b]) => a[1] === b[1] && a[1] !== 0)).toHaveLength(0)
    const all = weldLayout(parseWeld('ARROW=V|BACKING=M|AROUND|FIELD|TAIL=135'), h)
    expect(texts(all)).toEqual(['M', '135'])
    expect(all.arcs).toHaveLength(1) // círculo de todo alrededor
    expect(all.fills).toHaveLength(1) // bandera
    const L = Math.max(...all.segs.map(([a, b]) => Math.max(a[0], b[0])))
    expect(all.texts[1].at[0]).toBeGreaterThan(L - 1) // texto de la cola al final
    // La flecha llega desde la derecha: la línea va hacia −x y la cola queda a la izquierda.
    const left = weldLayout(parseWeld('ARROW=V|TAIL=135'), h, true)
    expect(Math.max(...left.segs.flat().map((p) => p[0]))).toBeLessThanOrEqual(1e-9)
    expect(left.texts.find((t) => t.s === '135')!.align).toBe('right')
    // Cada símbolo elemental se dibuja y tiene contorno.
    for (const k of WELD_KINDS) {
      const one = weldLayout(parseWeld(`ARROW=${k.key} CONVEX`), h)
      expect(one.segs.length + one.arcs.length).toBeGreaterThan(2)
    }
  })
})

describe('EDGE: aristas (ISO 13715)', () => {
  it('valores con signo, límites, áreas e indicación general', () => {
    expect(normalizeEdgeValue('+-0,05')).toBe('±0,05')
    expect(normalizeEdgeValue('− 0,1   −0,5')).toBe('-0,1 -0,5')
    expect(['+0,3', '-0,1 -0,5', '±0.05', '+', '0,3', '+0,3 -0,1 +0,2', 'abc'].map(validEdgeValue)).toEqual([true, true, true, true, false, false, false])
    const e = parseEdge('-0,3|a2')
    expect(e).toEqual({ value: '-0,3', area: 'a2' })
    expect(formatEdge(e)).toBe('-0,3|A2')
    const g = parseEdge('GENERAL|-0,3|(+0,3)|(-0,1 -0,5)')
    expect(g).toEqual({ value: '-0,3', general: true, exceptions: ['+0,3', '-0,1 -0,5'] })
    expect(formatEdge(g)).toBe('-0,3|GENERAL|(+0,3)|(-0,1 -0,5)')
    expect(edgePlain(g)).toBe('edge -0,3; general note (except +0,3, -0,1 -0,5)')
    expect(edgePlain(e)).toBe('edge -0,3; in a2')
  })

  it('dibujo: esquina con el valor en a1, a2 o a3; límites apilados; nota general con excepciones', () => {
    const h = 1
    const a1 = edgeLayout(parseEdge('+0,3'), h)
    expect(a1.segs).toHaveLength(2)
    expect(a1.texts[0]).toMatchObject({ s: '+0,3', align: 'left' })
    expect(a1.texts[0].at[0]).toBeGreaterThan(0)
    expect(a1.texts[0].at[1]).toBeGreaterThan(0)
    const a2 = edgeLayout(parseEdge('+0,3|A2'), h)
    expect(a2.texts[0]).toMatchObject({ align: 'right' })
    expect(a2.texts[0].at[0]).toBeLessThan(0)
    const a3 = edgeLayout(parseEdge('+0,3|A3'), h)
    expect(a3.texts[0].at[1]).toBeLessThan(0)
    const lim = edgeLayout(parseEdge('-0,1 -0,5'), h)
    expect(lim.texts.map((t) => t.s)).toEqual(['-0,1', '-0,5'])
    expect(lim.texts[0].at[1]).toBeGreaterThan(lim.texts[1].at[1])
    const gen = edgeLayout(parseEdge('GENERAL|-0,3|(+0,3)|(-0,1)'), h)
    expect(gen.texts.map((t) => t.s)).toEqual(['-0,3', '(', '+0,3', '-0,1', ')'])
    expect(gen.segs).toHaveLength(6) // tres esquinas
  })
})

describe('cotas SURFACE / WELD / EDGE', () => {
  it('tipos, texto canónico, contenido y símbolos de medida', () => {
    expect(['SURFACE', 'WELD', 'EDGE', 'TOLERANCE'].map(isAnnoSymbol)).toEqual([true, true, true, false])
    expect(['SURFACE', 'DATUM', 'LINEAR'].map(turnsWithRotation)).toEqual([true, true, false])
    expect(normalizeSymbolText('SURFACE', 'ra 3,2|mrr')).toBe('MRR|ra 3,2')
    expect(normalizeSymbolText('WELD', 'arrow=a5 fillet')).toBe('ARROW=a5 FILLET')
    expect(normalizeSymbolText('EDGE', '+-0,1|a3')).toBe('±0,1|A3')
    expect(formatDim(dim({ textOverride: 'MRR|Ra 3,2' }))).toBe('MRR Ra 3,2')
    expect(formatDim(dim({ dimType: 'WELD', textOverride: 'ARROW=a5 FILLET' }))).toBe('arrow side a5 fillet')
    expect(formatDim(dim({ dimType: 'EDGE', textOverride: '-0,3' }))).toBe('edge -0,3')
    expect(['SURFACE', 'WELD', 'EDGE'].map((t) => takesDimSymbol(t as DimensionProps['dimType']))).toEqual([false, false, false])
  })

  it('dimDisplay: en el mundo con el alto del estilo, girado por hdir, con directriz y flecha', () => {
    const p = dim({ textOverride: 'MRR|Ra 3,2', textPos: [10, 20, 0] })
    const d = dimDisplay(p)
    expect(d.lines.length).toBeGreaterThan(3)
    expect(d.textStrokes.length).toBeGreaterThan(3)
    expect(d.fills).toHaveLength(0)
    // El brazo corto sube 1,4 × DIMTXT desde el vértice.
    const top = Math.max(...d.lines.flat().filter((q) => q[0] < 10).map((q) => q[1]))
    expect(top).toBeCloseTo(20 + 1.4 * S.DIMTXT, 9)
    // Girado 90°: lo que subía va hacia −x.
    const r = dimDisplay({ ...p, hdir: 90 })
    expect(Math.min(...r.lines.flat().map((q) => q[0]))).toBeLessThan(10 - 2 * S.DIMTXT)
    // Con directriz: un tramo más y la flecha rellena en la punta.
    const l = dimDisplay({ ...p, points: [[0, 0, 0]] })
    expect(l.fills).toHaveLength(1)
    expect(l.lines.some(([a]) => a[0] === 0 && a[1] === 0)).toBe(true)
    // Una soldadura con la flecha a la derecha da vuelta la línea de referencia.
    const g = symbolParts(dim({ dimType: 'WELD', textOverride: 'ARROW=a5 FILLET', textPos: [0, 0, 0], points: [[10, -10, 0]] }))
    expect(Math.min(...g.local.segs.flat().map((q) => q[0]))).toBeLessThan(-5)
    // Una nota general de aristas no dibuja la directriz.
    const n = symbolLocal('EDGE', 'GENERAL|-0,3', 1, 1, '', [[-5, -5]])
    expect(n.fills).toHaveLength(0)
  })

  it('en un plano vertical (normal X): el símbolo queda en ese plano', () => {
    const d = dimDisplay(dim({ dimType: 'EDGE', textOverride: '-0,3', textPos: [0, 0, 0], normal: [1, 0, 0] }))
    for (const [a, b] of d.lines) {
      expect(a[0]).toBeCloseTo(0, 9)
      expect(b[0]).toBeCloseTo(0, 9)
    }
  })
})
