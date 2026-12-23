import { describe, expect, it } from 'vitest'
import { addCamera, addLight, duplicateLight, editCamera, editLight, removeCamera } from './scene'
import { patchSetup, readSetup, RENDER_DEFAULTS, type RenderSetup } from './setup'

const at = (s: RenderSetup, p: Partial<RenderSetup>): RenderSetup => patchSetup(s, p)
const base = readSetup({})

describe('cámaras del dibujo', () => {
  it('la cámara suelta de un dibujo de antes pasa a ser la primera, con su apertura y su exposición', () => {
    const s = readSetup({ camera: { position: [1, 2, 3], target: [0, 0, 0], focalLength: 85 }, fStop: 2.8, exposure: 0.5, straightVerticals: true })
    expect(s.cameras).toEqual([{ id: 'CAM1', name: 'Camera 1', position: [1, 2, 3], target: [0, 0, 0], focalLength: 85, fStop: 2.8, exposure: 0.5, straightVerticals: true }])
    expect(s.activeCamera).toBe('CAM1')
    // Y al revés: lo guardado hoy lo lee una versión anterior por sus campos sueltos.
    expect(s.camera).toEqual({ position: [1, 2, 3], target: [0, 0, 0], focalLength: 85 })
  })

  it('elegir otra cámara cambia lente, apertura y exposición a la vez', () => {
    let s = at(base, addCamera(base, { position: [0, -10, 0], target: [0, 0, 0] }))
    s = at(s, { fStop: 4, exposure: 1 })
    s = at(s, addCamera(s, { position: [5, 5, 5], target: [0, 0, 0], focalLength: 24, exposure: 0 }))
    expect([s.activeCamera, s.fStop, s.exposure, s.camera?.focalLength]).toEqual(['CAM2', 0, 0, 24])
    s = at(s, { activeCamera: 'CAM1' })
    expect([s.fStop, s.exposure, s.camera?.focalLength]).toEqual([4, 1, 50])
    expect(s.cameras[1].fStop).toBe(0)
  })

  it('mover la cámara activa por el campo suelto no toca a las otras', () => {
    let s = at(base, addCamera(base, { position: [0, -10, 0], target: [0, 0, 0], focus: [0, 0, 1] }))
    s = at(s, addCamera(s, { position: [5, 5, 5], target: [0, 0, 0] }))
    s = at(s, { camera: { position: [9, 9, 9], target: [1, 1, 1], focalLength: 35 } })
    expect(s.cameras[1]).toMatchObject({ id: 'CAM2', name: 'Camera 2', position: [9, 9, 9], focalLength: 35 })
    expect(s.cameras[0]).toMatchObject({ position: [0, -10, 0], focus: [0, 0, 1] })
  })

  it('borrar la activa pasa a otra; borrar la última deja el encuadre automático', () => {
    let s = at(base, addCamera(base, { position: [0, -10, 0], target: [0, 0, 0] }))
    s = at(s, addCamera(s, { position: [5, 5, 5], target: [0, 0, 0] }))
    s = at(s, removeCamera(s, 'CAM2'))
    expect(s.activeCamera).toBe('CAM1')
    s = at(s, removeCamera(s, 'CAM1'))
    expect([s.cameras, s.camera, s.activeCamera]).toEqual([[], undefined, null])
  })

  it('un cambio de otra cosa deja las cámaras como están y una cámara rota se descarta', () => {
    let s = at(base, addCamera(base, { position: [0, -10, 0], target: [0, 0, 0] }))
    s = at(s, { envIntensity: 2 })
    expect(s.cameras).toHaveLength(1)
    expect(readSetup({ cameras: [{ position: 'x' }, { position: [1, 1, 1] }, s.cameras[0], s.cameras[0]] }).cameras).toHaveLength(1)
    expect(at(s, editCamera(s, 'CAM1', { name: 'Front', exposure: 99 })).cameras[0]).toMatchObject({ name: 'Front', exposure: 8 })
  })
})

describe('luces del dibujo', () => {
  it('una lámpara nueva alumbra según la distancia, y duplicarla no la deja encima', () => {
    const { lights, id } = addLight(base, { kind: 'point', position: [0, 0, 200], target: [0, 0, 0] }, 10)
    expect(lights[0]).toMatchObject({ id: 'RL1', name: 'Bulb 1', intensity: 12, on: true })
    const s = at(base, { lights })
    const two = duplicateLight(s, id)!
    expect(two.lights[1]).toMatchObject({ id: 'RL2', name: 'Bulb 2', kind: 'point', intensity: 12, position: [50, 0, 200] })
  })

  it('el ángulo y la suavidad del foco se guardan dentro de su rango, y sin ellos valen lo de siempre', () => {
    const s = readSetup({ lights: [{ kind: 'spot', position: [0, 0, 1], target: [0, 0, 0] }] })
    expect(s.lights[0]).toMatchObject({ angle: 60, softness: 0.4 })
    expect(at(s, editLight(s, s.lights[0].id, { angle: 900, softness: -1 })).lights[0]).toMatchObject({ angle: 170, softness: 0 })
  })

  it('los ajustes de fábrica no se comparten entre dibujos', () => {
    readSetup({}).cameras.push({} as never)
    expect(RENDER_DEFAULTS.cameras).toEqual([])
  })
})
