import { describe, expect, it } from 'vitest'
import { CHUNK_COUNT, CHUNK_MIN, chunkShape } from './chunkShape'

describe('chunkShape', () => {
  it('sin forma anterior: potencia de 2 para unos CHUNK_COUNT tramos, como mínimo CHUNK_MIN', () => {
    expect(chunkShape(9_000, null, null)).toEqual({ size: CHUNK_MIN, step: CHUNK_MIN, own: false })
    expect(chunkShape(200_000, null, null)).toEqual({ size: 8192, step: 8192, own: false })
    expect(chunkShape(500_000, null, null).size).toBe(16_384)
  })

  it('sobre los objetos del dibujo: el paso da unos `size` objetos expandidos por tramo', () => {
    // 2000 inserciones de 11 piezas: 4096·2000/22000 ≈ 372 → 512.
    expect(chunkShape(22_000, 2_000, null)).toEqual({ size: CHUNK_MIN, step: 512, own: true })
  })

  it('mantiene el tamaño al crecer o achicarse el dibujo mientras queden entre CHUNK_COUNT/4 y 2·CHUNK_COUNT tramos', () => {
    const prev = chunkShape(100_000, 5_000, null)
    expect(prev).toEqual({ size: 4096, step: 256, own: true })
    // Copiar 2000 inserciones: el tamaño ideal pasaría a 8192 y el paso cambiaría; se mantienen los dos.
    const grown = chunkShape(140_000, 7_000, prev)
    expect(grown).toEqual(prev)
    // Deshacerlo vuelve al mismo.
    expect(chunkShape(100_000, 5_000, grown)).toEqual(prev)
    // Lo mismo con la lista expandida.
    const flat = chunkShape(200_000, null, null)
    expect(chunkShape(260_000, null, flat).size).toBe(flat.size)
    expect(chunkShape(140_000, null, flat).size).toBe(flat.size)
  })

  it('cambia el tamaño cuando quedarían demasiados o muy pocos tramos', () => {
    const prev = chunkShape(200_000, null, null)
    expect(chunkShape(600_000, null, prev).size).toBe(32_768) // 74 tramos de 8192: demasiados
    expect(chunkShape(40_000, null, prev).size).toBe(CHUNK_MIN) // 5 tramos de 8192: muy pocos
    // El mínimo se mantiene aunque queden pocos tramos.
    expect(chunkShape(6_000, null, chunkShape(50_000, null, null)).size).toBe(CHUNK_MIN)
    for (const n of [6_000, 50_000, 200_000, 1_000_000, 5_000_000]) {
      const s = chunkShape(n, null, null)
      expect(Math.ceil(n / s.size)).toBeLessThanOrEqual(CHUNK_COUNT)
    }
  })

  it('rehace el paso si cambia el tamaño, el modo, o la proporción de piezas por objeto', () => {
    const prev = chunkShape(100_000, 5_000, null)
    // Ahora la huella va sobre la lista expandida.
    expect(chunkShape(100_000, null, prev)).toEqual({ size: 4096, step: 4096, own: false })
    // Desde la lista expandida al modo por objetos: paso nuevo.
    expect(chunkShape(100_000, 5_000, chunkShape(100_000, null, null)).step).toBe(256)
    // 500k piezas: 122 tramos de 4096 son demasiados; tamaño y paso nuevos.
    expect(chunkShape(500_000, 5_000, prev)).toEqual({ size: 16_384, step: 128, own: true })
    // 100 piezas por inserción: 256 serían 25 600 piezas (más de 4·4096); 4096·1000/100 000 ≈ 41 → 32.
    expect(chunkShape(100_000, 1_000, { size: 4096, step: 256, own: true }).step).toBe(32)
  })
})
