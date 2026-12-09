import { describe, expect, it } from 'vitest'
import { BUILTIN_DIM_VARS } from './style'

const ISO25 = BUILTIN_DIM_VARS['ISO-25']
import { dimDisplay, gdtParts } from './dimGeometry'
import type { DimensionProps } from '../document/types'
import {
  datumBoxLayout,
  formatGdt,
  GDT_GLYPHS,
  GDT_SYMBOLS,
  gdtLayout,
  gdtPlain,
  nextDatumLetter,
  parseGdt,
  parseGdtRowSpec,
  validDatumLetter,
  type GdtFrame,
} from './gdt'

const POS: GdtFrame = {
  rows: [
    { symbol: 'position', tols: [{ diameter: true, value: '0.2', mc: 'M' }], datums: [{ letter: 'A' }, { letter: 'B', mc: 'M' }] },
    { symbol: 'flatness', tols: [{ value: '0.05' }], datums: [] },
  ],
  height: '10',
  projected: true,
  datumId: 'C',
}

describe('gdt: texto de la entidad TOLERANCE', () => {
  it('formatGdt usa la sintaxis del CAD clásico (fuente GDT, %%v entre las seis casillas, ^J entre renglones)', () => {
    // Las seis casillas de cada renglón en su lugar (símbolo, 2 tolerancias, 3 referencias), aunque estén vacías.
    expect(formatGdt(POS)).toBe('{\\Fgdt;j}%%v{\\Fgdt;n}0.2{\\Fgdt;m}%%v%%vA%%vB{\\Fgdt;m}%%v^J{\\Fgdt;c}%%v0.05%%v%%v%%v%%v^J10{\\Fgdt;p}^JC')
  })

  it('parseGdt(formatGdt(f)) devuelve el mismo cuadro', () => {
    expect(parseGdt(formatGdt(POS))).toEqual(POS)
    const simple: GdtFrame = { rows: [{ symbol: 'perpendicularity', tols: [{ value: '0.1' }], datums: [{ letter: 'A' }] }] }
    expect(parseGdt(formatGdt(simple))).toEqual(simple)
  })

  it('cada característica tiene código, palabra clave y glifo propios', () => {
    expect(GDT_SYMBOLS).toHaveLength(14)
    expect(new Set(GDT_SYMBOLS.map((s) => s.code)).size).toBe(14)
    expect(new Set(GDT_SYMBOLS.map((s) => s.key)).size).toBe(14)
    for (const s of GDT_SYMBOLS) {
      expect(GDT_GLYPHS[s.id].length).toBeGreaterThan(0)
      expect(parseGdt(formatGdt({ rows: [{ symbol: s.id, tols: [{ value: '0.1' }], datums: [] }] })).rows[0].symbol).toBe(s.id)
    }
  })

  it('lee el texto de archivos del CAD clásico: ⌀ como %%c, letras con condición de material y casillas vacías', () => {
    const f = parseGdt('{\\Fgdt;f}%%v%%c0.1%%v%%vA{\\Fgdt;l}')
    expect(f.rows).toEqual([{ symbol: 'parallelism', tols: [{ diameter: true, value: '0.1' }], datums: [{ letter: 'A', mc: 'L' }] }])
  })

  it('lee las casillas por su lugar cuando vienen las seis (TOLERANCE de las muestras de ACadSharp)', () => {
    const f = parseGdt('{\\Fgdt;j}%%v{\\Fgdt;n}%%v%%v%%v%%v^J{\\Fgdt;d}%%v%%v%%v%%v%%v^J.5^J5')
    expect(f).toEqual({ rows: [{ symbol: 'position', tols: [{ diameter: true, value: '' }], datums: [] }, { symbol: 'surfaceProfile', tols: [], datums: [] }], height: '.5', datumId: '5' })
    // Una referencia en el lugar de la tolerancia 2 sigue siendo tolerancia; una letra en la referencia 1, referencia.
    expect(parseGdt('{\\Fgdt;f}%%v0.1%%vX%%vA%%v%%v').rows[0]).toEqual({ symbol: 'parallelism', tols: [{ value: '0.1' }, { value: 'X' }], datums: [{ letter: 'A' }] })
    // Sólo altura e identificador; sólo el símbolo de zona proyectada.
    expect(parseGdt('99^Ja')).toEqual({ rows: [], height: '99', datumId: 'A' })
    expect(parseGdt('{\\Fgdt;p}')).toEqual({ rows: [], height: '', projected: true })
    expect(parseGdt('A')).toEqual({ rows: [], datumId: 'A' })
  })

  it('gdtPlain: una línea legible para paneles y LIST', () => {
    expect(gdtPlain(POS)).toBe('⌖ | ⌀0.2 Ⓜ | A | B Ⓜ / ⏥ | 0.05 / 10 Ⓟ / [C]')
  })
})

describe('gdt: renglón tecleado (-TOLERANCE)', () => {
  it('símbolo, tolerancia con diámetro y condición, referencias', () => {
    expect(parseGdtRowSpec('POS|D0.1(M)|A|B')).toEqual({ symbol: 'position', tols: [{ diameter: true, value: '0.1', mc: 'M' }], datums: [{ letter: 'A' }, { letter: 'B' }] })
    expect(parseGdtRowSpec('flat | 0.05')).toEqual({ symbol: 'flatness', tols: [{ value: '0.05' }], datums: [] })
    expect(parseGdtRowSpec('⟂|Ø0.02|a(m)')).toEqual({ symbol: 'perpendicularity', tols: [{ diameter: true, value: '0.02' }], datums: [{ letter: 'A', mc: 'M' }] })
    expect(parseGdtRowSpec('PAR|0.1L|A-B')).toEqual({ symbol: 'parallelism', tols: [{ value: '0.1', mc: 'L' }], datums: [{ letter: 'A-B' }] })
  })

  it('errores: símbolo fuera de lugar, demasiadas casillas, referencia inválida, renglón vacío', () => {
    expect(parseGdtRowSpec('0.1|POS')).toMatch(/first cell/)
    expect(parseGdtRowSpec('POS|0.1|0.2|0.3')).toMatch(/two tolerance/)
    expect(parseGdtRowSpec('POS|0.1|A|B|C|D')).toMatch(/three datum/)
    expect(parseGdtRowSpec('POS|A|0.1')).toMatch(/before the datums/)
    expect(parseGdtRowSpec(' | ')).toBe('Empty row.')
  })

  it('letras de referencia: válidas y la siguiente libre', () => {
    expect(validDatumLetter('a')).toBe(true)
    expect(validDatumLetter('AB')).toBe(true)
    expect(validDatumLetter('A1')).toBe(false)
    expect(nextDatumLetter([])).toBe('A')
    expect(nextDatumLetter(['A', 'b', 'D'])).toBe('C')
    expect(nextDatumLetter('ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split(''))).toBe('AA')
  })
})

describe('gdt: geometría', () => {
  it('gdtLayout: renglones de 2h, una casilla por contenido y la zona proyectada y el identificador debajo', () => {
    const h = 2.5
    const one = gdtLayout({ rows: [POS.rows[0]] }, h)
    // 4 casillas: 3 horizontales/verticales del contorno + 4 divisiones.
    expect(one.segs).toHaveLength(3 + 4)
    expect(one.box[3] - one.box[1]).toBeCloseTo(2 * h, 9)
    // La casilla del símbolo es cuadrada.
    const firstDiv = one.segs[3][0][0]
    expect(firstDiv).toBeCloseTo(2 * h, 9)
    const all = gdtLayout(POS, h)
    expect(all.box[3] - all.box[1]).toBeCloseTo(4 * 2 * h, 9)
    expect(all.width).toBeCloseTo(one.width, 9)
  })

  it('datumBoxLayout: cuadrado de 2h centrado en el origen', () => {
    const b = datumBoxLayout('A', 2.5)
    expect(b.H).toBeCloseTo(5, 9)
    expect(b.w).toBeCloseTo(5, 9)
    expect(b.segs).toHaveLength(4)
    expect(b.strokes.length).toBeGreaterThan(0)
  })

  const base = (p: Partial<DimensionProps>): DimensionProps => ({ dimType: 'TOLERANCE', points: [], textPos: [0, 0, 0], style: { ...ISO25 }, ...p })

  it('dimDisplay de un marco: sólo líneas y trazos (sin texto TTF), y nada de medida', () => {
    const p = base({ textOverride: formatGdt({ rows: [POS.rows[0]] }) })
    const d = dimDisplay(p)
    const lay = gdtLayout({ rows: [POS.rows[0]] }, ISO25.DIMTXT)
    expect(d.lines).toHaveLength(lay.segs.length)
    expect(d.textStrokes).toHaveLength(lay.strokes.length)
    expect(d.fills).toHaveLength(0)
    expect(d.text?.value).toBe('')
  })

  it('marco con directriz: tramos, unión al lado más cercano y flecha DIMLDRBLK', () => {
    const p = base({ textOverride: '{\\Fgdt;c}%%v0.1', points: [[-20, -10, 0], [-10, 0, 0]], textPos: [0, 0, 0] })
    const g = gdtParts(p)
    // Dos tramos: el de la directriz y la unión hasta el lado izquierdo, más la flecha (rellena).
    expect(g.leader.length).toBeGreaterThanOrEqual(2)
    expect(g.leader[1]).toEqual([[-10, 0, 0], [0, 0, 0]])
    expect(g.fills.length).toBe(1)
  })

  it('símbolo de referencia: recuadro centrado en textPos, tramo hasta el triángulo lleno sobre el elemento', () => {
    const p = base({ dimType: 'DATUM', textOverride: 'A', textPos: [0, 20, 0], points: [[0, 0, 0]] })
    const g = gdtParts(p)
    expect(g.frame).toHaveLength(4)
    expect(g.fills).toHaveLength(1)
    // La base del triángulo pasa por el punto del elemento.
    const ys = g.fills[0].map((q) => q[1])
    expect(Math.min(...ys)).toBeCloseTo(0, 9)
    const open = gdtParts({ ...p, datumOpen: true })
    expect(open.fills).toHaveLength(0)
    expect(open.leader.length).toBeGreaterThan(1)
  })

  it('el marco sigue la dirección hdir', () => {
    const p = base({ textOverride: '{\\Fgdt;c}%%v0.1', hdir: 90 })
    const g = gdtParts(p)
    expect(g.u[0]).toBeCloseTo(0, 9)
    expect(g.u[1]).toBeCloseTo(1, 9)
    // Todo el marco queda del lado +Y de la inserción (la X del marco es la Y del dibujo).
    for (const [a, b] of g.frame) expect(Math.min(a[1], b[1])).toBeGreaterThanOrEqual(-1e-9)
  })
})
