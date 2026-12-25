import { describe, expect, it } from 'vitest'
import { FINISH_DEFAULTS, FINISH_PARAMS, FINISHES, MATERIAL_DEFAULTS, PARAM_RANGE } from '../../core/materials/types'
import { finishParam, GROUPS } from './params'

const machining = GROUPS.find((g) => g.name === 'Machining')!.params

describe('panel de mecanizado', () => {
  it('cada terminación muestra sólo sus medidas', () => {
    const shown = (kind: (typeof FINISHES)[number]) => machining.flatMap((p) => finishParam(p, kind)?.label ?? [])
    expect(shown('none')).toEqual(['Finish'])
    expect(shown('turned')).toEqual(['Finish', 'Feed per turn', 'Depth', 'Left-hand spiral'])
    expect(shown('milled')).toEqual(['Finish', 'Feed per turn', 'Depth', 'Cutter diameter', 'Step between passes', 'Direction'])
    expect(shown('ground')).toEqual(['Finish', 'Grain', 'Depth', 'Direction'])
    expect(shown('knurled')).toEqual(['Finish', 'Pitch', 'Depth', 'Angle'])
  })
  it('lo que trae cada una entra en su control y en lo permitido', () => {
    for (const kind of FINISHES) for (const key of FINISH_PARAMS[kind]) {
      const v = FINISH_DEFAULTS[kind][key] ?? MATERIAL_DEFAULTS[key]
      if (typeof v !== 'number') continue
      const [lo, hi] = finishParam(machining.find((p) => p.key === key)!, kind)!.span!
      const range = PARAM_RANGE[key]!
      expect([v >= lo && v <= hi, lo >= range[0] && hi <= range[1]]).toEqual([true, true])
    }
  })
})
