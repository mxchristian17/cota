import { describe, expect, it } from 'vitest'
import { gifDelays, parseVideoSize, videoFileName, videoSize, webmMime } from './video'

describe('video de animaciones', () => {
  it('retardos del GIF: el total da la duración y ninguno baja de 2 centésimas', () => {
    expect(gifDelays(24, 3)).toEqual([4, 4, 5])
    const d = gifDelays(24, 48)
    expect(d.reduce((a, b) => a + b, 0)).toBe(200)
    expect(new Set(d)).toEqual(new Set([4, 5]))
    expect(gifDelays(10, 4)).toEqual([10, 10, 10, 10])
    expect(gifDelays(60, 3).every((x) => x >= 2)).toBe(true)
  })

  it('tamaño: par, entero y acotado; se lee «W x H»', () => {
    expect(videoSize({ width: 641, height: 479.6 })).toEqual({ width: 640, height: 478 })
    expect(videoSize({ width: 1, height: 99999 })).toEqual({ width: 2, height: 4096 })
    expect(parseVideoSize('1280x720')).toEqual({ width: 1280, height: 720 })
    expect(parseVideoSize(' 800 × 601 ')).toEqual({ width: 800, height: 600 })
    expect(parseVideoSize('800 600')).toEqual({ width: 800, height: 600 })
    expect(parseVideoSize('800')).toBeNull()
    expect(parseVideoSize('0x10')).toBeNull()
    expect(parseVideoSize('5000x10')).toBeNull()
  })

  it('WebM: el primer tipo que el navegador graba, o ninguno', () => {
    expect(webmMime({ isTypeSupported: (t) => t === 'video/webm;codecs=vp8' })).toBe('video/webm;codecs=vp8')
    expect(webmMime({ isTypeSupported: () => true })).toBe('video/webm;codecs=vp9')
    expect(webmMime({ isTypeSupported: () => false })).toBeNull()
    expect(webmMime(undefined)).toBeNull()
  })

  it('nombre del archivo: dibujo-animación, sin la extensión del dibujo ni caracteres inválidos', () => {
    expect(videoFileName('banco.cota', 'Giro 1', 'gif')).toBe('banco-Giro 1.gif')
    expect(videoFileName('pieza.STEP', 'a/b:c', 'webm')).toBe('pieza-abc.webm')
    expect(videoFileName('', '??', 'gif')).toBe('drawing-animation.gif')
  })
})
