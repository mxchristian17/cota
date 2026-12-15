import { describe, expect, it } from 'vitest'
import { folderVersions, nextVersion, versionFileName, versionFolder, versionNumber } from './versions'

describe('versiones', () => {
  it('carpeta oculta junto al dibujo y nombre con tres cifras', () => {
    expect(versionFolder('', 'pieza')).toBe('.versions/pieza')
    expect(versionFolder('obras/planos', 'corte A-A.cota')).toBe('obras/planos/.versions/corte A-A')
    expect(versionFileName('pieza', 3)).toBe('pieza v003.cota')
    expect(versionFileName('pieza', 1234)).toBe('pieza v1234.cota')
  })

  it('el número sale del nombre; lo que no es una versión no cuenta', () => {
    expect(versionNumber('pieza v003.cota')).toBe(3)
    expect(versionNumber('Pieza V12.COTA')).toBe(12)
    expect(versionNumber('pieza v000.cota')).toBeNull()
    expect(versionNumber('pieza.cota')).toBeNull()
    expect(versionNumber('pieza v003.bak')).toBeNull()
    expect(versionNumber('v2 pieza.cota')).toBeNull()
  })

  it('la siguiente no pisa ninguna', () => {
    expect(nextVersion([])).toBe(1)
    expect(nextVersion([1, 2, 5])).toBe(6)
  })

  it('la lista va de la última a la primera, con su ruta', () => {
    const list = folderVersions('.versions/pieza', [
      { name: 'pieza v001.cota', lastModified: Date.UTC(2026, 11, 15, 10) },
      { name: 'notas.txt', lastModified: 0 },
      { name: 'pieza v010.cota', lastModified: Date.UTC(2026, 11, 15, 12) },
      { name: 'pieza v002.cota', lastModified: Date.UTC(2026, 11, 15, 11) },
    ])
    expect(list.map((v) => v.n)).toEqual([10, 2, 1])
    expect(list[0]).toEqual({ n: 10, at: '2026-12-15T12:00:00.000Z', path: '.versions/pieza/pieza v010.cota' })
  })
})
