import { describe, expect, it } from 'vitest'
import { makeEngine } from '../../test/engineHarness'
import type { DimensionProps, Entity } from '../document/types'
import { DocumentModel } from '../document/DocumentModel'
import { exportDxf, importDxf } from '../io/dxf'
import { decodeTextCodes } from '../text/codes'
import { glyph } from '../text/strokeFont'
import { dimDisplay, formatDim } from './dimGeometry'
import { applyDimSymbol, parseFitDesignation } from './symbols'

/** Símbolos normalizados del texto de cota y clase ISO 286. */

describe('applyDimSymbol', () => {
  it('diámetro en una lineal; nada en radio ni diámetro (ya traen R/⌀)', () => {
    expect(applyDimSymbol(null, 'diameter', 'LINEAR')).toBe('⌀<>')
    expect(applyDimSymbol('⌀<>', 'diameter', 'LINEAR')).toBe('⌀<>')
    expect(applyDimSymbol(null, 'diameter', 'RADIUS')).toBe('<>')
    expect(applyDimSymbol(null, 'diameter', 'DIAMETER')).toBe('<>')
  })

  it('esférico: S delante de R/⌀ en radiales; S⌀ en una lineal', () => {
    expect(applyDimSymbol(null, 'spherical', 'RADIUS')).toBe('S<>')
    expect(applyDimSymbol(null, 'spherical', 'DIAMETER')).toBe('S<>')
    expect(applyDimSymbol(null, 'spherical', 'LINEAR')).toBe('S⌀<>')
    expect(applyDimSymbol('⌀<>', 'spherical', 'LINEAR')).toBe('S⌀<>')
    expect(applyDimSymbol('S⌀<>', 'spherical', 'LINEAR')).toBe('S⌀<>')
  })

  it('cuadrado, referencia y chaflán', () => {
    expect(applyDimSymbol('', 'square', 'LINEAR')).toBe('□<>')
    expect(applyDimSymbol(null, 'reference', 'LINEAR')).toBe('(<>)')
    expect(applyDimSymbol('(<>)', 'reference', 'LINEAR')).toBe('(<>)')
    expect(applyDimSymbol(null, 'chamfer', 'LINEAR')).toBe('<> × 45°')
    expect(applyDimSymbol('<> × 45°', 'chamfer', 'LINEAR')).toBe('<> × 45°')
  })

  it('nota de agujero: la cantidad va primero y los prefijos después («4× ⌴⌀<> ↧5»)', () => {
    let t = applyDimSymbol(null, 'diameter', 'LINEAR')
    t = applyDimSymbol(t, 'count', 'LINEAR', '4')
    t = applyDimSymbol(t, 'counterbore', 'LINEAR')
    t = applyDimSymbol(t, 'depth', 'LINEAR', '5')
    expect(t).toBe('4× ⌴⌀<> ↧5')
    expect(applyDimSymbol(t, 'count', 'LINEAR', '6')).toBe('6× ⌴⌀<> ↧5')
    expect(applyDimSymbol(t, 'depth', 'LINEAR', '7,5')).toBe('4× ⌴⌀<> ↧7,5')
    expect(applyDimSymbol(null, 'countersink', 'DIAMETER')).toBe('⌵<>')
  })

  it('clase ISO 286 al final; reemplaza la anterior', () => {
    expect(applyDimSymbol(null, 'fit', 'DIAMETER', 'H7')).toBe('<> H7')
    expect(applyDimSymbol('<> H7', 'fit', 'DIAMETER', 'H7/g6')).toBe('<> H7/g6')
  })

  it('None vuelve a la medida; los valores inválidos se rechazan', () => {
    expect(applyDimSymbol('4× ⌀<>', 'none', 'LINEAR')).toBeNull()
    expect(() => applyDimSymbol(null, 'count', 'LINEAR', '1')).toThrow()
    expect(() => applyDimSymbol(null, 'count', 'LINEAR', '2.5')).toThrow()
    expect(() => applyDimSymbol(null, 'depth', 'LINEAR', '-3')).toThrow()
    expect(() => applyDimSymbol(null, 'fit', 'LINEAR', 'Q7')).toThrow()
  })

  it('un texto manual sin <> recibe el símbolo igual', () => {
    expect(applyDimSymbol('TYP', 'square', 'LINEAR')).toBe('□TYP')
  })
})

describe('parseFitDesignation (ISO 286)', () => {
  it('acepta agujeros, ejes y ajustes', () => {
    expect(parseFitDesignation('H7')).toBe('H7')
    expect(parseFitDesignation('g6')).toBe('g6')
    expect(parseFitDesignation('JS7')).toBe('JS7')
    expect(parseFitDesignation('js6')).toBe('js6')
    expect(parseFitDesignation(' H7 / g6 ')).toBe('H7/g6')
    expect(parseFitDesignation('ZC11')).toBe('ZC11')
    expect(parseFitDesignation('h01')).toBe('h01')
  })

  it('rechaza letras, grados y combinaciones inválidas', () => {
    for (const t of ['', 'H', '7', 'Q7', 'I7', 'H19', 'g6/H7', 'H7/G6', 'H7/g6/f7', 'Hh7']) expect([t, parseFitDesignation(t)]).toEqual([t, null])
  })
})

describe('texto, dibujo y DXF de los símbolos', () => {
  const mk = (over: Partial<DimensionProps>): DimensionProps => {
    const doc = DocumentModel.createDefault()
    return { dimType: 'LINEAR', points: [[0, 0, 0], [40, 0, 0]], textPos: [20, 10, 0], ...doc.newDimStyleProps(), ...over } as DimensionProps
  }

  it('la cota muestra la medida con sus símbolos (SR10, S⌀20, 4× ⌴⌀40 ↧5)', () => {
    expect(formatDim(mk({ dimType: 'RADIUS', points: [[0, 0, 0], [10, 0, 0]], textOverride: 'S<>' }))).toBe('SR10')
    expect(formatDim(mk({ dimType: 'DIAMETER', points: [[0, 0, 0], [10, 0, 0]], textOverride: 'S<>' }))).toBe('S⌀20')
    expect(formatDim(mk({ textOverride: '4× ⌴⌀<> ↧5' }))).toBe('4× ⌴⌀40 ↧5')
  })

  it('□ ⌴ ⌵ ↧ tienen glifo propio (no el «?» de los desconocidos)', () => {
    const unknown = JSON.stringify(glyph('?'))
    for (const c of ['□', '⌴', '⌵', '↧', '⌒', '×', '⌀']) {
      expect(JSON.stringify(glyph(c))).not.toBe(unknown)
      expect(glyph(c).strokes.length).toBeGreaterThan(0)
    }
    expect(dimDisplay(mk({ textOverride: '□<>' })).textStrokes.length).toBeGreaterThan(0)
  })

  it('\\U+XXXX en el texto manual se ve como el carácter (como el CAD clásico)', () => {
    expect(decodeTextCodes('\\U+2334\\U+2300<> \\u+21a7 5')).toBe('⌴⌀<> ↧ 5')
    expect(formatDim(mk({ textOverride: '\\U+25A1<>' }))).toBe('□40')
  })

  it('el texto con símbolos vuelve igual del DXF', () => {
    const doc = DocumentModel.createDefault()
    const texts = ['4× ⌴⌀<> ↧5', '□<>', '(<>)', '<> × 45°', 'S⌀<>', '⌵<> H7']
    const ents = texts.map((t, i) => ({ id: `d${i}`, type: 'DIMENSION', layer: '0', props: mk({ points: [[0, i * 20, 0], [40, i * 20, 0]], textPos: [20, i * 20 + 8, 0], textOverride: t }) }) as unknown as Entity)
    const r = importDxf(exportDxf(ents, doc.layers.slice(0, 1), undefined, doc.dimStyles))
    const back = r.entities.filter((e) => e.type === 'DIMENSION').map((e) => (e.props as DimensionProps).textOverride)
    expect(back).toEqual(texts)
  })
})

describe('DIMSYMBOL', () => {
  it('agrega el símbolo a las cotas seleccionadas, pide valores y rechaza una clase inválida', async () => {
    const h = makeEngine()
    await h.run('DIMLINEAR', '#0,0', '#40,0', '#20,10')
    const d = h.ofType('DIMENSION')[0]
    const p = d.props as DimensionProps
    h.setSelection([d.id])
    await h.run('DIMSYMBOL', 'D')
    expect(p.textOverride).toBe('⌀<>')
    h.setSelection([d.id])
    await h.run('DIMSYMBOL', 'C', '4')
    expect(p.textOverride).toBe('4× ⌀<>')
    h.setSelection([d.id])
    await h.run('DIMSYMBOL', 'F', 'H7')
    expect(formatDim(p)).toBe('4× ⌀40 H7')
    h.setSelection([d.id])
    await h.run('DIMSYMBOL', 'F', 'Q9')
    expect(h.prints.at(-1)).toMatch(/Invalid ISO 286/)
    expect(p.textOverride).toBe('4× ⌀<> H7')
    h.setSelection([d.id])
    await h.run('DIMSYMBOL', 'N')
    expect(p.textOverride).toBeNull()
  })
})
