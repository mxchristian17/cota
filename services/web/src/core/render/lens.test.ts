import { describe, expect, it } from 'vitest'
import { DocumentModel } from '../document/DocumentModel'
import type { AnimationDef } from '../document/types'
import { defaultTrack, dropKey, evaluateAnimation, formatTrack, keyAt, normalizeAnimation, parseTrack, patchKey, putKey, sampleCameras, sampleSun, trackKeys, trackProblem } from '../animation/timeline'
import type { Vec3 } from '../math'
import { cameraFromView, eyeOfView, fitCamera, setupAt, shotOf, startShot, viewOfCamera } from './lens'
import type { SceneCamera } from './setup'

const cam = (id: string, position: Vec3, o: Partial<SceneCamera> = {}): SceneCamera => ({ id, name: `Camera ${id}`, position, target: [0, 0, 0], focalLength: 50, fStop: 0, exposure: 0, straightVerticals: false, ...o })
const near = (a: readonly number[], b: readonly number[], d = 6): void => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], d))
const path = (cams: SceneCamera[], times: number[], easing: 'linear' | 'smooth' = 'linear') => ({ kind: 'camera' as const, cameras: cams.map((c, i) => ({ t: times[i], camera: c.id })), easing })

describe('cámaras y vistas', () => {
  it('una cámara y la vista que mira igual son la misma', () => {
    const c = cam('A', [3, -4, 5], { target: [1, 1, 1] })
    near(eyeOfView(viewOfCamera(c)), c.position)
    near(cameraFromView({ target: [0, 0, 0], back: [0, -1, 0], distance: 7, height: 7, fov: 40 }, 1.5).position, [0, -7, 0])
  })
})

describe('encuadre automático', () => {
  it('se para del lado pedido, mira el centro y todas las esquinas entran, en cualquier formato', () => {
    const box = { min: [0, 0, 0] as Vec3, max: [1200, 450, 750] as Vec3 }
    for (const [az, el, aspect] of [[180, 0, 1.5], [270, 10, 1.5], [225, 30, 0.6], [0, 89, 1]]) {
      const c = fitCamera(box, az, el, 50, aspect)
      near(c.target, [600, 225, 375])
      const d = c.position.map((v, i) => c.target[i] - v)
      const len = Math.hypot(...d)
      const fwd = d.map((v) => v / len)
      expect((Math.asin(-fwd[2]) * 180) / Math.PI).toBeCloseTo(el, 4)
      expect(((Math.atan2(-fwd[0], -fwd[1]) * 180) / Math.PI + 360) % 360).toBeCloseTo(az % 360, 3)
      // Media apertura de un sensor de 36 mm en el lado largo, o menos: con eso alcanza para acotarla.
      const right = [fwd[1], -fwd[0], 0].map((v) => v / Math.hypot(fwd[0], fwd[1]))
      for (const x of [0, 1200]) for (const y of [0, 450]) for (const z of [0, 750]) {
        const p = [x, y, z].map((v, i) => v - c.position[i])
        const depth = p[0] * fwd[0] + p[1] * fwd[1] + p[2] * fwd[2]
        expect(depth).toBeGreaterThan(0)
        expect(Math.abs(p[0] * right[0] + p[1] * right[1]) / depth).toBeLessThan(0.361)
      }
    }
  })
})

describe('recorrido de cámara', () => {
  const [A, B, C] = [cam('A', [0, -10, 0]), cam('B', [10, 0, 0]), cam('C', [0, 10, 0], { focalLength: 100 })]
  it('pasa por cada cámara y gira alrededor de lo que mira, sin atravesarlo', () => {
    for (const easing of ['linear', 'smooth'] as const) {
      const tr = path([A, B, C], [0, 2, 4], easing)
      near(sampleCameras(tr, 0, [A, B, C])!.position, A.position)
      near(sampleCameras(tr, 2, [A, B, C])!.position, B.position)
      near(sampleCameras(tr, 4, [A, B, C])!.position, C.position)
      for (let t = 0; t <= 4; t += 0.25) expect(Math.hypot(...sampleCameras(tr, t, [A, B, C])!.position)).toBeCloseTo(10, 5)
    }
    expect(sampleCameras(path([A, B, C], [0, 2, 4]), 3, [A, B, C])!.focalLength).toBeCloseTo(Math.sqrt(5000), 5)
  })
  it('gira por el lado corto', () => {
    const [L, R] = [cam('L', [-10, 1, 0]), cam('R', [-10, -1, 0])]
    expect(sampleCameras(path([L, R], [0, 1]), 0.5, [L, R])!.position[0]).toBeLessThan(-9.9)
  })
  it('entre todo en foco y un diafragma no se pasa de desenfoque', () => {
    const [N, F] = [cam('N', [0, -10, 0]), cam('F', [0, -10, 0], { fStop: 2, focus: [0, -5, 0] })]
    const tr = path([N, F], [0, 1])
    expect(sampleCameras(tr, 0, [N, F])!.fStop).toBe(0)
    expect(sampleCameras(tr, 0.5, [N, F])!.fStop).toBeCloseTo(4)
    near(sampleCameras(tr, 0.5, [N, F])!.focus!, [0, -2.5, 0])
  })
  it('sin sus cámaras no mueve nada, y lo dice', () => {
    const tr = path([A, B], [0, 1])
    expect(sampleCameras(tr, 0, [])).toBeNull()
    expect(trackProblem(tr, [], [], [A])).toContain('B')
    expect(trackProblem(tr, [], [], [A, B])).toBeNull()
  })
  it('la órbita gira la cámara del render alrededor de lo que mira', () => {
    near(shotOf({ shot: null, view: null, orbit: Math.PI / 2 }, A, 1.5).position, [10, 0, 0])
  })
})

describe('sol', () => {
  const sun = (keys: number[][]) => ({ kind: 'sun' as const, sun: keys.map(([t, azimuth, elevation]) => ({ t, azimuth, elevation })), easing: 'linear' as const })
  it('cruza el norte por el lado corto', () => {
    expect(sampleSun(sun([[0, 350, 10], [1, 10, 30]]), 0.5)!.elevation).toBeCloseTo(20)
    expect(sampleSun(sun([[0, 350, 10], [1, 10, 30]]), 0.25)!.azimuth).toBeCloseTo(355)
  })
  it('la escena de un cuadro lleva su sol y su cámara, y el dibujo queda igual', () => {
    const doc = DocumentModel.createDefault()
    const A = cam('A', [0, -10, 0], { exposure: 1 })
    const B = cam('B', [10, 0, 0])
    doc.setRenderSetup({ cameras: [A, B], activeCamera: 'B' })
    const before = JSON.stringify(doc.renderSetup)
    const a: AnimationDef = { id: 'A1', name: 'a', duration: 1, fps: 10, tracks: [sun([[0, 90, 10], [1, 180, 50]]), path([A, B], [0, 1])] }
    const s = setupAt(doc.renderSetup, evaluateAnimation(a, 0, [], doc.renderSetup.cameras))
    expect([s.sunAzimuth, s.sunElevation, s.exposure]).toEqual([90, 10, 1])
    near(s.camera!.position, A.position)
    expect(JSON.stringify(doc.renderSetup)).toBe(before)
    // Sin pistas de cámara, la del dibujo.
    near(setupAt(doc.renderSetup, evaluateAnimation({ ...a, tracks: [] }, 0)).camera!.position, B.position)
    expect(startShot(DocumentModel.createDefault().renderSetup)).toBeNull()
  })
})

describe('cuadros clave', () => {
  const [A, B] = [cam('A', [0, -10, 0]), cam('B', [10, 0, 0])]
  it('poner, cambiar, correr y quitar', () => {
    let tr = putKey(path([A], [0]), { t: 2, camera: 'B' }, 24)
    expect(trackKeys(tr)).toHaveLength(2)
    tr = putKey(tr, { t: 2.01, camera: 'A' }, 24)
    expect(trackKeys(tr)).toEqual([{ t: 0, camera: 'A' }, { t: 2, camera: 'A' }])
    tr = patchKey(tr, 0, { t: 3 })
    expect(trackKeys(tr).map((k) => k.t)).toEqual([2, 3])
    expect(trackKeys(dropKey(tr, 0)).map((k) => k.t)).toEqual([3])
    expect(keyAt(tr, 2.5, 24)).toBe(-1)
  })
  it('se escriben y se leen como texto', () => {
    const a: AnimationDef = { id: 'A1', name: 'a', duration: 4, fps: 24, tracks: [] }
    for (const tr of [defaultTrack('camera', a, { cameras: [A, B] })!, defaultTrack('sun', a, { sun: { azimuth: 90, elevation: 40 } })!]) {
      expect(parseTrack(tr, formatTrack(tr, [A, B]), [A, B])).toEqual(tr)
      expect(normalizeAnimation({ ...a, tracks: [tr] }).tracks[0]).toEqual(tr)
    }
    expect(typeof parseTrack(path([A, B], [0, 1]), '0:Otra', [A, B])).toBe('string')
    expect(typeof parseTrack(defaultTrack('sun', a)!, '0:90', [])).toBe('string')
  })
})
