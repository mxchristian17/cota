import { describe, expect, it } from 'vitest'
import { makeEngine } from '../../../test/engineHarness'
import type { DimensionProps } from '../../document/types'
import { dimDisplay, formatDim, gdtParts } from '../../dimension/dimGeometry'
import { gdtLayout, parseGdt, type GdtFrame } from '../../dimension/gdt'
import { applyGrip, entityGrips } from '../../editing/grips'

type H = ReturnType<typeof makeEngine>
const dims = (h: H) => h.ofType('DIMENSION').map((e) => e.props as DimensionProps)
const close = (a: number[], b: number[]) => b.forEach((v, i) => expect(a[i]).toBeCloseTo(v, 9))

describe('TOLERANCE / -TOLERANCE', () => {
  it('-TOLERANCE: dos renglones, zona proyectada e identificador, en el punto indicado', async () => {
    const h = makeEngine()
    await h.run('-TOLERANCE', 'POS|D0.2(M)|A|B', 'FLAT|0.05', '10', 'c', '#50,20')
    const [p] = dims(h)
    expect(p.dimType).toBe('TOLERANCE')
    expect(p.textOverride).toBe('{\\Fgdt;j}%%v{\\Fgdt;n}0.2{\\Fgdt;m}%%v%%vA%%vB%%v^J{\\Fgdt;c}%%v0.05%%v%%v%%v%%v^J10{\\Fgdt;p}^JC')
    expect(p.textPos).toEqual([50, 20, 0])
    expect(p.points).toEqual([])
    expect(formatDim(p)).toBe('⌖ | ⌀0.2 Ⓜ | A | B / ⏥ | 0.05 / 10 Ⓟ / [C]')
    // El marco se dibuja: las 4 casillas del primer renglón, las 2 del segundo y las de abajo.
    expect(dimDisplay(p).lines.length).toBeGreaterThan(10)
  })

  it('-TOLERANCE: Enter en lo opcional, texto DXF crudo y renglón inválido que se vuelve a pedir', async () => {
    const h = makeEngine()
    await h.run('-TOLERANCE', 'PERP|0.1|A', '', '', '', '#0,0')
    await h.run('-TOLERANCE', '{\\Fgdt;r}%%v%%c0.1%%vA', '#0,30')
    await h.run('-TOLERANCE', '0.1|POS', 'FLAT|0.1', '', '', '', '#0,60')
    expect(dims(h).map((d) => d.textOverride)).toEqual(['{\\Fgdt;b}%%v0.1%%v%%vA%%v%%v', '{\\Fgdt;r}%%v%%c0.1%%vA', '{\\Fgdt;c}%%v0.1%%v%%v%%v%%v'])
    expect(h.prints.join('\n')).toContain('The symbol goes in the first cell')
  })

  it('-TOLERANCE: Enter en el primer renglón o Esc en la ubicación no dibujan nada', async () => {
    const h = makeEngine()
    await h.run('-TOLERANCE', '')
    await h.run('-TOLERANCE', 'FLAT|0.1', '', '', '')
    h.engine.cancel()
    expect(dims(h)).toHaveLength(0)
  })

  it('TOLERANCE: con diálogo usa el cuadro elegido; Cancel no dibuja; sin diálogo pide por la línea de comandos', async () => {
    const frame: GdtFrame = { rows: [{ symbol: 'circularity', tols: [{ value: '0.02' }], datums: [] }] }
    let initial: GdtFrame | null = null
    const h = makeEngine({
      toleranceDialog: async (f) => {
        initial = f
        return frame
      },
    })
    await h.run('TOLERANCE', '#10,10')
    expect(initial).toEqual({ rows: [{ symbol: null, tols: [], datums: [] }] })
    expect(dims(h)[0]).toMatchObject({ dimType: 'TOLERANCE', textOverride: '{\\Fgdt;e}%%v0.02%%v%%v%%v%%v', textPos: [10, 10, 0] })

    const c = makeEngine({ toleranceDialog: async () => null })
    await c.run('TOL')
    expect(dims(c)).toHaveLength(0)
    expect(c.engine.busy).toBe(false)

    const s = makeEngine({ toleranceDialog: async () => undefined })
    await s.run('TOLERANCE', 'STR|0.01', '', '', '', '#5,5')
    expect(dims(s)[0].textOverride).toBe('{\\Fgdt;u}%%v0.01%%v%%v%%v%%v')
  })

  it('vista previa: el cuadro sigue al cursor', async () => {
    const h = makeEngine()
    await h.run('-TOLERANCE', 'FLAT|0.1', '', '', '')
    const shapes = h.engine.computePreview({ x: 100, y: 0, z: 0 })
    expect(shapes.length).toBeGreaterThan(4)
    h.engine.cancel()
  })
})

describe('DATUM', () => {
  it('letra propuesta, punto sobre el elemento y ubicación del recuadro; la siguiente propone B', async () => {
    const h = makeEngine()
    await h.run('DATUM', '', '#0,0', '#0,20')
    await h.run('DATUMSYMBOL', '', '#30,0', '#30,20')
    const [a, b] = dims(h)
    expect(a).toMatchObject({ dimType: 'DATUM', textOverride: 'A', points: [[0, 0, 0]], textPos: [0, 20, 0] })
    expect(a.datumOpen).toBeUndefined()
    expect(b.textOverride).toBe('B')
    const d = dimDisplay(a)
    expect(d.fills).toHaveLength(1) // triángulo lleno
  })

  it('Triangle ▸ Open: triángulo vacío, recordado en la sesión; letra inválida se vuelve a pedir', async () => {
    const h = makeEngine()
    await h.run('DATUM', '1', 'c', 'T', 'O', '#0,0', '#0,20')
    await h.run('DATUM', 'D', '#30,0', '#30,20')
    const [c, d] = dims(h)
    expect(c).toMatchObject({ textOverride: 'C', datumOpen: true })
    expect(d).toMatchObject({ textOverride: 'D', datumOpen: true })
    expect(dimDisplay(c).fills).toHaveLength(0)
    expect(h.prints.join('\n')).toContain('Datum letters are one or two capital letters.')
  })

  it('las letras ya usadas por identificadores de los marcos también cuentan', async () => {
    const h = makeEngine()
    await h.run('-TOLERANCE', 'FLAT|0.1', '', '', 'A', '#0,0')
    await h.run('DATUM', '', '#0,0', '#0,20')
    expect(dims(h)[1].textOverride).toBe('B')
  })
})

describe('LEADER y QLEADER con marco de tolerancia', () => {
  it('LEADER ▸ Enter ▸ Tolerance: el marco queda al final de la directriz', async () => {
    const h = makeEngine()
    await h.run('LEADER', '#0,0', '#10,10', '#20,10', '', '', 'T', 'POS|0.1|A', '', '', '')
    const [p] = dims(h)
    expect(p.dimType).toBe('TOLERANCE')
    expect(p.points).toEqual([[0, 0, 0], [10, 10, 0], [20, 10, 0]])
    expect(p.textPos).toEqual([20, 10, 0])
    // La directriz termina en el lado izquierdo del marco: sin tramo de unión extra.
    expect(gdtParts(p).leader.slice(0, 2)).toEqual([[[0, 0, 0], [10, 10, 0]], [[10, 10, 0], [20, 10, 0]]])
  })

  it('LEADER hacia la izquierda: el marco queda a la izquierda del último punto', async () => {
    const h = makeEngine()
    await h.run('LEADER', '#0,0', '#-10,10', '#-20,10', '', '', 'T', 'FLAT|0.1', '', '', '')
    const [p] = dims(h)
    const w = gdtLayout(parseGdt(p.textOverride!), p.style.DIMTXT * (p.style.DIMSCALE || 1)).width
    close(p.textPos, [-20 - w, 10, 0])
  })

  it('LEADER ▸ Enter ▸ None: directriz sin texto, como antes', async () => {
    const h = makeEngine()
    await h.run('LEADER', '#0,0', '#10,10', '', '', '')
    expect(dims(h)[0]).toMatchObject({ dimType: 'LEADER', textOverride: null })
  })

  it('QLEADER ▸ Settings ▸ Tolerance (recordado) y None', async () => {
    const h = makeEngine()
    await h.run('QLEADER', 'S', 'T', '#0,0', '#10,10', '#30,10', '', 'PERP|0.05|A', '', '', '')
    await h.run('QLEADER', '#50,0', '#60,10', '', 'FLAT|0.1', '', '', '')
    const [a, b] = dims(h)
    expect(a).toMatchObject({ dimType: 'TOLERANCE', points: [[0, 0, 0], [10, 10, 0], [30, 10, 0]], textPos: [30, 10, 0], textOverride: '{\\Fgdt;b}%%v0.05%%v%%vA%%v%%v' })
    expect(b).toMatchObject({ dimType: 'TOLERANCE', textOverride: '{\\Fgdt;c}%%v0.1%%v%%v%%v%%v' })
    await h.run('QLEADER', 'S', 'N', '#0,50', '#10,60', '')
    expect(dims(h)[2]).toMatchObject({ dimType: 'MLEADER', textOverride: null })
  })
})

describe('marcos y referencias como objetos de dibujo', () => {
  async function drawn() {
    const h = makeEngine()
    await h.run('LEADER', '#0,0', '#10,10', '', '', 'T', 'FLAT|0.1', '', '', '')
    await h.run('DATUM', '', '#40,0', '#40,20')
    const [f, d] = h.ofType('DIMENSION')
    return { h, f, d }
  }

  it('MOVE y SCALE mueven marco, directriz y referencia', async () => {
    const { h, f, d } = await drawn()
    h.setSelection([f.id, d.id])
    await h.run('MOVE', '#0,0', '#5,-5')
    const [fp, dp] = [f, d].map((e) => h.doc.getEntity(e.id)!.props as DimensionProps)
    expect(fp.points).toEqual([[5, -5, 0], [15, 5, 0]])
    expect(fp.textPos).toEqual([15, 5, 0])
    expect(dp.points).toEqual([[45, -5, 0]])
    expect(dp.textPos).toEqual([45, 15, 0])
    h.setSelection([d.id])
    await h.run('SCALE', '#45,-5', '2')
    close((h.doc.getEntity(d.id)!.props as DimensionProps).textPos, [45, 35, 0])
  })

  it('ROTATE gira la dirección del marco (hdir)', async () => {
    const { h, f } = await drawn()
    h.setSelection([f.id])
    await h.run('ROTATE', '#0,0', '90')
    const p = h.doc.getEntity(f.id)!.props as DimensionProps
    expect(p.hdir).toBeCloseTo(90, 9)
    close(p.textPos, [-10, 10, 0])
    const g = gdtParts(p)
    close(g.u, [0, 1, 0])
  })

  it('MIRROR: el marco sigue legible y ocupa el lugar reflejado; la referencia se refleja', async () => {
    const h = makeEngine()
    await h.run('-TOLERANCE', 'FLAT|0.1', '', '', '', '#10,0')
    await h.run('DATUM', '', '#10,-10', '#20,-20')
    const [f, d] = h.ofType('DIMENSION')
    const before = gdtParts(f.props as DimensionProps).frame.flat().map((q) => q[0])
    h.setSelection([f.id, d.id])
    await h.run('MIRROR', '#0,0', '#0,10', 'Y')
    const [mf, md] = h.ofType('DIMENSION').map((e) => e.props as DimensionProps)
    expect(mf.hdir).toBeUndefined()
    const after = gdtParts(mf).frame.flat().map((q) => q[0])
    expect(Math.min(...after)).toBeCloseTo(-Math.max(...before), 9)
    expect(Math.max(...after)).toBeCloseTo(-Math.min(...before), 9)
    expect(md.points).toEqual([[-10, -10, 0]])
    expect(md.textPos).toEqual([-20, -20, 0])
  })

  it('pinzamientos: los puntos de la directriz y la ubicación del marco', async () => {
    const { h, f } = await drawn()
    const e = h.doc.getEntity(f.id)!
    const grips = entityGrips(e)
    expect(grips.map((g) => g.role.t)).toEqual(['dim-point', 'dim-point', 'dim-textpos'])
    applyGrip(e, grips[2], [30, 30, 0])
    expect((e.props as DimensionProps).textPos).toEqual([30, 30, 0])
  })

  it('DIMSYMBOL no toca marcos ni referencias', async () => {
    const { h, f, d } = await drawn()
    h.setSelection([f.id, d.id])
    await h.run('DIMSYMBOL')
    expect(h.prints.join('\n')).toContain('No dimensions selected.')
    expect((h.doc.getEntity(d.id)!.props as DimensionProps).textOverride).toBe('A')
  })
})
