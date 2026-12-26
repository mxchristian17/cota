import { describe, expect, it } from 'vitest'
import type { PartRecipe } from '../document/types'
import type { Seat } from './seat'
import { fastenerSet, takesSet } from './stack'

const BOLT: PartRecipe = { family: 'ISO4017', size: 'M12', length: 60 }
const hole = (over: Partial<Seat> = {}): Seat => ({ kind: 'hole', at: [0, 0, 20], n: [0, 0, 1], d: 9, depth: 20, blind: false, ...over })
const read = (r: PartRecipe, seat: Seat, match = true, mm = 1): string[] =>
  fastenerSet(r, seat, mm, match).map((p) => `${p.recipe.family} ${p.recipe.size}${p.recipe.length ? ` x ${p.recipe.length}` : ''} @ ${Number(p.seat.at[2].toFixed(3))} ${p.seat.n[2] > 0 ? 'up' : 'down'}`)

describe('Conjunto de tornillo, arandelas y tuerca', () => {
  it('en un agujero pasante: arandela, tornillo, arandela y tuerca, con el largo que las cuenta', () => {
    // 1,6 + 20 + 1,6 + 6,8 + dos filetes de 1,25 = 32,5
    expect(read(BOLT, hole())).toEqual(['ISO4017 M8 x 35 @ 21.6 up', 'ISO7089 M8 @ 20 up', 'ISO7089 M8 @ 0 down', 'ISO4032 M8 @ -1.6 down'])
  })
  it('en una rosca, ciega o no, sólo la arandela de arriba', () => {
    expect(read(BOLT, hole({ thread: 'M8', d: 6.647, tapped: 0, blind: true }))).toEqual(['ISO4017 M8 x 16 @ 21.6 up', 'ISO7089 M8 @ 20 up'])
    expect(read(BOLT, hole({ tapped: 5 }))).toHaveLength(2)
    expect(read(BOLT, hole({ blind: true }))).toHaveLength(2)
  })
  it('la cabeza fresada va sin arandela, y tampoco la que no entra en el alojamiento', () => {
    expect(read({ family: 'ISO10642', size: 'M8', length: 30 }, hole())).toEqual(['ISO10642 M8 x 35 @ 20 up', 'ISO7089 M8 @ 0 down', 'ISO4032 M8 @ -1.6 down'])
    const socket: PartRecipe = { family: 'ISO4762', size: 'M8', length: 30 }
    expect(read(socket, hole({ recess: 15 }))).toHaveLength(3)
    expect(read(socket, hole({ recess: 18 }))).toHaveLength(4)
  })
  it('sin tomar la medida del lugar respeta la pedida; en metros, los lugares van en metros', () => {
    expect(read(BOLT, hole({ d: 13 }), false)[0]).toBe('ISO4017 M12 x 60 @ 22.5 up')
    expect(read(BOLT, hole({ at: [0, 0, 0.02], d: 0.009, depth: 0.02 }), true, 1000)).toEqual(['ISO4017 M8 x 35 @ 0.022 up', 'ISO7089 M8 @ 0.02 up', 'ISO7089 M8 @ 0 down', 'ISO4032 M8 @ -0.002 down'])
  })
  it('sobre una cara, o si no es un tornillo con cabeza, va sola', () => {
    expect(read(BOLT, { kind: 'face', at: [0, 0, 0], n: [0, 0, 1] })).toEqual(['ISO4017 M12 x 60 @ 0 up'])
    expect(['ISO4032', 'ISO4026', 'DIN976', 'ISO7089', 'ISO7380'].map((family) => takesSet({ family, size: 'M8' }))).toEqual([false, false, false, false, true])
  })
})
