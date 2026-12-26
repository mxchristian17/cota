import { beforeEach, describe, expect, it } from 'vitest'
import type { PartRecipe } from '../core/document/types'
import { readParts, shortName, useParts } from './parts'

const nut: PartRecipe = { family: 'ISO4032', size: 'M8' }
const bolt = (length: number): PartRecipe => ({ family: 'ISO4017', size: 'M8', length })

describe('Lo que recuerda el panel de piezas', () => {
  beforeEach(() => useParts.setState({ recipe: bolt(40), match: true, saved: [], recent: [] }))

  it('guarda y saca una pieza, y deja las últimas usadas sin repetir', () => {
    const { save, used } = useParts.getState()
    save(nut)
    save(bolt(30))
    save({ ...nut })
    expect(useParts.getState().saved).toEqual([bolt(30)])
    for (const l of [10, 12, 16, 20, 25, 30, 35, 20]) used(bolt(l))
    const { recent, recipe } = useParts.getState()
    expect(recent.map((r) => r.length)).toEqual([20, 35, 30, 25, 16, 12])
    expect(recipe).toEqual(bolt(20))
    expect(shortName(recipe)).toBe('ISO 4017 M8 x 20')
  })

  it('lo guardado se lee sin lo que esta versión no conoce', () => {
    const kept = readParts(JSON.stringify({ recipe: { family: 'ISO9999', size: 'M8' }, match: false, set: false, hole: 'None', saved: [nut, { family: 'ISO4032', size: 'M7' }, null, 3], recent: 'no' }))
    expect(kept).toEqual({ recipe: bolt(40), match: false, set: false, hole: 'None', saved: [nut], recent: [] })
    expect(readParts('{roto')).toEqual(readParts(null))
    expect(readParts('null').recipe).toEqual(bolt(40))
  })
})
