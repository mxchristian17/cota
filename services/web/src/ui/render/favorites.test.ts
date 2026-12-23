import { expect, it } from 'vitest'
import { readFavorites } from './favorites'

it('lee los favoritos guardados y tolera cualquier otra cosa', () => {
  expect([...readFavorites('["Walnut","OSB",3]')]).toEqual(['Walnut', 'OSB'])
  for (const x of [null, undefined, '', '{', '{"a":1}', '3']) expect(readFavorites(x).size).toBe(0)
})
