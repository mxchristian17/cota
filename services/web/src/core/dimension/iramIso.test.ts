import { describe, expect, it } from 'vitest'
import { DocumentModel } from '../document/DocumentModel'
import type { DimensionProps, Entity, Layer } from '../document/types'
import { exportDxf, importDxf } from '../io/dxf'
import { dimTextContent, formatLinear } from './format'
import { BUILTIN_DIM_VARS, DIM_SIZE_VARS, DIM_VAR_INFO, missingBuiltinDimStyles, type DimVars } from './style'

/** Estilos normalizados IRAM/ISO parámetros, tolerancias con coma, carga en dibujos existentes y DXF. */

const IRAM = BUILTIN_DIM_VARS['IRAM 4513']
const ISO25 = BUILTIN_DIM_VARS['ISO-25']
const ISO35 = BUILTIN_DIM_VARS['ISO-35']
const tolStyle = (base: DimVars, over: Partial<DimVars>): DimVars => ({ ...base, ...over })

describe('parámetros de los estilos normalizados', () => {
  it('IRAM 4513: flecha IRAM, cifra 2,5 encima y alineada, auxiliares 1/2 mm, coma, sin ceros finales, mismos decimales en tolerancias', () => {
    expect(IRAM).toMatchObject({
      DIMBLK1: '_IRAM',
      DIMBLK2: '_IRAM',
      DIMLDRBLK: '_IRAM',
      DIMASZ: 2.5,
      DIMTXT: 2.5,
      DIMEXO: 1,
      DIMEXE: 2,
      DIMGAP: 1,
      DIMDLI: 7,
      DIMTAD: 1,
      DIMTIH: false,
      DIMTOH: false,
      DIMDSEP: ',',
      DIMZIN: 8,
      DIMTZIN: 0,
      DIMPOST: '',
      DIMLUNIT: 2,
    })
    expect(BUILTIN_DIM_VARS['IRAM 4511'].DIMTZIN).toBe(0)
  })

  it('ISO-25 no cambia (paridad con la plantilla ISO habitual): cifra y flecha 2,5, DIMTZIN 8', () => {
    expect(ISO25).toMatchObject({ DIMTXT: 2.5, DIMASZ: 2.5, DIMEXE: 1.25, DIMEXO: 0.625, DIMGAP: 0.625, DIMDLI: 3.75, DIMTZIN: 8, DIMBLK1: '' })
  })

  it('ISO-35 es ISO-25 con todos los tamaños × 1,4 (cifra y flecha 3,5) y DIMTZIN 0', () => {
    expect(ISO35).toMatchObject({ DIMTXT: 3.5, DIMASZ: 3.5, DIMEXE: 1.75, DIMEXO: 0.875, DIMGAP: 0.875, DIMDLI: 5.25, DIMCEN: 3.5, BREAKSIZE: 5.25, DIMTZIN: 0 })
    for (const k of DIM_SIZE_VARS) expect(ISO35[k]).toBeCloseTo(ISO25[k] * 1.4, 6)
    const sizes = new Set<string>(DIM_SIZE_VARS)
    for (const k of Object.keys(ISO25) as (keyof DimVars)[]) if (!sizes.has(k) && k !== 'DIMTZIN') expect(ISO35[k]).toEqual(ISO25[k])
  })

  it('un dibujo nuevo trae ISO-35 y sigue con IRAM 4513 como actual', () => {
    const doc = DocumentModel.createDefault()
    expect(doc.dimStyles.map((s) => s.name)).toContain('ISO-35')
    expect(doc.currentDimStyle).toBe('IRAM 4513')
  })
})

describe('cargar los estilos normalizados en un dibujo existente', () => {
  it('agrega sólo los que faltan, sin tocar un IRAM 4513 modificado', () => {
    const data = DocumentModel.createDefault().toJSON()
    data.dimStyles = [{ name: 'iram 4513', vars: { ...IRAM, DIMTXT: 5 } }, { name: 'Mío', vars: { ...ISO25 } }]
    data.dimStyle = 'Mío'
    const doc = DocumentModel.fromJSON(data)
    expect(missingBuiltinDimStyles(doc.dimStyles.map((s) => s.name)).map((s) => s.name)).toEqual(['IRAM 4511', 'ISO-25', 'ISO-35', 'Standard'])
    expect(doc.loadStandardDimStyles()).toEqual(['IRAM 4511', 'ISO-25', 'ISO-35', 'Standard'])
    expect(doc.dimStyleDef('IRAM 4513')?.vars.DIMTXT).toBe(5)
    expect(doc.currentDimStyle).toBe('Mío')
    expect(doc.loadStandardDimStyles()).toEqual([])
  })
})

describe('tolerancias con coma decimal (ISO 129-1 / IRAM 4513)', () => {
  it('desviaciones con los mismos decimales en IRAM 4513 y sin ceros finales en ISO-25', () => {
    const t = { DIMTOL: true, DIMTP: 0.1, DIMTM: 0.05, DIMTDEC: 2 }
    expect(dimTextContent('40', 40, tolStyle(IRAM, t), null).stack).toEqual(['+0,10', '-0,05'])
    expect(dimTextContent('40', 40, tolStyle(ISO25, t), null).stack).toEqual(['+0,1', '-0,05'])
  })

  it('una desviación nula sale como 0 sin signo', () => {
    const c = dimTextContent('25', 25, tolStyle(IRAM, { DIMTOL: true, DIMTP: 0.021, DIMTM: 0, DIMTDEC: 3 }), null)
    expect(c.stack).toEqual(['+0,021', '0'])
  })

  it('simétrica en línea: ±0,1 con DIMTZIN 8 y ±0,10 con DIMTZIN 0', () => {
    const t = { DIMTOL: true, DIMTP: 0.1, DIMTM: 0.1, DIMTDEC: 2 }
    expect(dimTextContent('40', 40, tolStyle(ISO25, t), null)).toMatchObject({ main: '40 ±0,1', stack: undefined })
    expect(dimTextContent('40', 40, tolStyle(IRAM, t), null).main).toBe('40 ±0,10')
  })

  it('límites con coma: el mayor arriba', () => {
    const s = tolStyle(IRAM, { DIMLIM: true, DIMTP: 0.021, DIMTM: 0.013, DIMDEC: 3 })
    expect(dimTextContent(formatLinear(25, s), 25, s, null, '⌀')).toMatchObject({ main: '⌀', stack: ['25,021', '24,987'] })
  })

  it('cota básica en recuadro con DIMGAP negativo', () => {
    expect(dimTextContent('40', 40, tolStyle(IRAM, { DIMGAP: -1 }), null).boxed).toBe(true)
  })

  it('medidas: coma, sin ceros finales, con cero inicial', () => {
    expect(formatLinear(12.5, IRAM)).toBe('12,5')
    expect(formatLinear(0.5, IRAM)).toBe('0,5')
    expect(formatLinear(40, ISO35)).toBe('40')
  })
})

describe('ida y vuelta DXF de los estilos normalizados', () => {
  const layers: Layer[] = DocumentModel.createDefault().layers.slice(0, 1)
  const dim = (id: string, styleName: string, style: DimVars, y: number): Entity =>
    ({ id, type: 'DIMENSION', layer: '0', props: { dimType: 'LINEAR', points: [[0, y, 0], [40, y, 0]], textPos: [20, y + 10, 0], styleName, style } }) as unknown as Entity

  // Las que el DXF R2000 no lleva (DIMFXL, DIMTFILL, DIMARCSYM, DIMFXLON) quedan afuera, como en `dxfDim`.
  it('ISO-35 e IRAM 4513 vuelven con sus variables DXF (DIMTXT, DIMASZ, DIMTZIN…)', () => {
    const styles = [
      { name: 'ISO-35', vars: ISO35 },
      { name: 'IRAM 4513', vars: IRAM },
    ]
    const r = importDxf(exportDxf([dim('a', 'ISO-35', ISO35, 0), dim('b', 'IRAM 4513', IRAM, 50)], layers, undefined, styles))
    const back = r.entities.filter((e) => e.type === 'DIMENSION').map((e) => e.props as DimensionProps)
    expect(back.map((d) => d.styleName)).toEqual(['ISO-35', 'IRAM_4513'])
    for (const [name, vars] of [['ISO-35', ISO35], ['IRAM_4513', IRAM]] as const) {
      const got = r.dimStyles.find((s) => s.name === name)!.vars
      for (const v of DIM_VAR_INFO) if (v.dxf !== undefined && ![49, 69, 90, 290].includes(v.dxf) && v.kind !== 'arrow' && v.kind !== 'color' && v.kind !== 'lineweight') expect([v.name, got[v.name]]).toEqual([v.name, vars[v.name]])
    }
    // La flecha IRAM no existe en el CAD clásico: viaja como cerrada rellena (exportarla como bloque propio queda pendiente).
    expect(r.dimStyles.find((s) => s.name === 'IRAM_4513')!.vars.DIMBLK1).toBe('')
  })
})
