import { describe, expect, it } from 'vitest'
import type { AnimationDef, JointDef } from '../document/types'
import type { NamedView } from '../view'
import {
  cameraAt,
  defaultTrack,
  ease,
  evaluateAnimation,
  formatKeys,
  formatViews,
  frameCount,
  frameTimes,
  lerpView,
  newAnimation,
  nextAnimationName,
  normalizeAnimation,
  parseKeys,
  parseViews,
  sampleKeys,
  trackProblem,
  trackText,
  wrapTime,
} from './timeline'

const DEG = Math.PI / 180

const joint = (id: string, name: string, type: JointDef['type'] = 'revolute', angle = 0): JointDef => ({
  id,
  name,
  type,
  angle,
  offset: 0,
  a: { id: 'a', ref: { kind: 'plane', o: [0, 0, 0], z: [0, 0, 1], at: [0, 0, 0] } },
  b: { id: 'b', ref: { kind: 'plane', o: [0, 0, 0], z: [0, 0, 1], at: [0, 0, 0] } },
})

const anim = (tracks: AnimationDef['tracks'], duration = 4, fps = 24): AnimationDef => ({ id: 'A1', name: 'Animation1', duration, fps, tracks })

const views: NamedView[] = [
  { name: 'Front', view: { target: [0, 0, 0], az: -Math.PI / 2, el: 0, radius: 100, mode: 'ortho' } },
  { name: 'Iso', view: { target: [10, 20, 30], az: Math.PI - 0.1, el: Math.PI / 4, radius: 400, mode: 'persp' } },
]

describe('animaciones: evaluación de pistas', () => {
  it('suavizado lineal y suave en los extremos y la mitad', () => {
    expect(ease('linear', 0.25)).toBe(0.25)
    expect(ease('smooth', 0)).toBe(0)
    expect(ease('smooth', 1)).toBe(1)
    expect(ease('smooth', 0.5)).toBe(0.5)
    expect(ease('smooth', 0.25)).toBeCloseTo(0.15625, 12)
    expect(ease('linear', 2)).toBe(1)
    expect(ease(undefined, -1)).toBe(0)
  })

  it('repetición fuera del último cuadro clave: queda, repite o va y vuelve', () => {
    expect(wrapTime(5, 1, 3, 'none')).toBe(3)
    expect(wrapTime(0, 1, 3, 'loop')).toBe(1)
    expect(wrapTime(4, 1, 3, 'loop')).toBe(2)
    expect(wrapTime(5, 1, 3, 'loop')).toBe(3) // fin de una vuelta: el último cuadro clave
    expect(wrapTime(4, 1, 3, 'pingpong')).toBe(2)
    expect(wrapTime(5, 1, 3, 'pingpong')).toBe(1)
    expect(wrapTime(6, 1, 3, 'pingpong')).toBe(2)
    expect(wrapTime(2, 1, 1, 'loop')).toBe(1)
  })

  it('interpola entre cuadros clave desordenados, con un solo cuadro y sin cuadros', () => {
    const keys = [
      { t: 4, v: 0 },
      { t: 0, v: 0 },
      { t: 2, v: 10 },
    ]
    expect(sampleKeys(keys, 1)).toBe(5)
    expect(sampleKeys(keys, 3)).toBe(5)
    expect(sampleKeys(keys, 1, 'smooth')).toBe(5)
    expect(sampleKeys(keys, 0.5, 'smooth')).toBeCloseTo(10 * ease('smooth', 0.25), 12)
    expect(sampleKeys(keys, 9)).toBe(0)
    expect(sampleKeys(keys, 5, 'linear', 'loop')).toBe(5)
    expect(sampleKeys([{ t: 1, v: 7 }], 3)).toBe(7)
    expect(sampleKeys([], 3)).toBeNull()
    expect(
      sampleKeys(
        [
          { t: 1, v: 1 },
          { t: 1, v: 2 },
        ],
        1,
      ),
    ).toBe(2)
  })

  it('un instante da los valores de las uniones (la última pista manda), la órbita sumada y la explosión', () => {
    const a = anim([
      { kind: 'joint', joint: 'J1', dof: 'angle', keys: [{ t: 0, v: 0 }, { t: 4, v: Math.PI }] },
      { kind: 'joint', joint: 'J2', dof: 'offset', keys: [{ t: 0, v: 0 }, { t: 2, v: 10 }], repeat: 'pingpong' },
      { kind: 'joint', joint: 'J1', dof: 'angle', keys: [{ t: 0, v: 1 }] },
      { kind: 'joint', joint: 'J1', dof: 'offset', keys: [{ t: 0, v: 3 }] },
      { kind: 'orbit', keys: [{ t: 0, v: 0 }, { t: 4, v: 2 * Math.PI }] },
      { kind: 'orbit', keys: [{ t: 0, v: 0.5 }] },
      { kind: 'explode', keys: [{ t: 0, v: 0 }, { t: 4, v: 1 }] },
    ])
    const f = evaluateAnimation(a, 3)
    expect(f.values).toEqual({ J1: { angle: 1, offset: 3 }, J2: { offset: 5 } })
    expect(f.joints).toBe(true)
    expect(f.orbit).toBeCloseTo(1.5 * Math.PI + 0.5, 12)
    expect(f.explode).toBe(0.75)
    expect(f.camera).toBe(true)
    expect(f.view).toBeNull()
    const none = evaluateAnimation(anim([]), 1)
    expect(none).toMatchObject({ joints: false, camera: false, orbit: 0, explode: 0, view: null })
  })

  it('vistas guardadas: interpola objetivo, azimut por el camino corto, elevación y alto geométrico', () => {
    const a = anim([{ kind: 'views', views: [{ t: 0, view: 'front' }, { t: 4, view: 'ISO' }] }])
    const mid = evaluateAnimation(a, 2, views).view!
    expect(mid.target).toEqual([5, 10, 15])
    expect(mid.el).toBeCloseTo(Math.PI / 8, 12)
    expect(mid.radius).toBeCloseTo(200, 9)
    // De −90° a 174°: el camino corto pasa por −180°, no por 0°.
    const shortDelta = Math.PI - 0.1 - -Math.PI / 2 - 2 * Math.PI
    expect(mid.az).toBeCloseTo(-Math.PI / 2 + shortDelta / 2, 12)
    expect(mid.mode).toBe('persp')
    expect(evaluateAnimation(a, 0, views).view).toEqual(views[0].view)
    expect(evaluateAnimation(a, 9, views).view).toEqual(views[1].view)
    // Una vista que ya no está no cuenta; sin ninguna, la cámara queda como estaba.
    expect(evaluateAnimation(anim([{ kind: 'views', views: [{ t: 0, view: 'Gone' }, { t: 4, view: 'Iso' }] }]), 1, views).view).toEqual(views[1].view)
    expect(evaluateAnimation(a, 2, []).camera).toBe(false)
  })

  it('cámara de un cuadro: la vista (o la de partida) con la órbita sumada y sin el «arriba» fijo', () => {
    const start = { target: [1, 2, 3] as [number, number, number], az: 0.2, el: 0.3, radius: 50, up: [0, 1, 0] as [number, number, number] }
    const f = evaluateAnimation(anim([{ kind: 'orbit', keys: [{ t: 0, v: 0 }, { t: 4, v: Math.PI }] }]), 2)
    expect(cameraAt(f, start)).toEqual({ target: [1, 2, 3], az: 0.2 + Math.PI / 2, el: 0.3, radius: 50 })
    expect(cameraAt(evaluateAnimation(anim([]), 1), start)).toEqual(start)
    expect(lerpView(views[0].view, views[1].view, -1)).toEqual(views[0].view)
  })

  it('cuadros de un video: uno cada 1/fps y el último en la duración', () => {
    expect(frameCount({ duration: 4, fps: 24 })).toBe(97)
    const ts = frameTimes({ duration: 1.05, fps: 10 })
    expect(ts).toHaveLength(12)
    expect(ts[1]).toBe(0.1)
    expect(ts[ts.length - 1]).toBe(1.05)
    expect(frameTimes({ duration: 0.01, fps: 1 })).toEqual([0, 0.01])
  })

  it('nombres, valores por defecto y límites', () => {
    const a = newAnimation([])
    expect(a).toEqual({ id: 'A1', name: 'Animation1', duration: 4, fps: 24, tracks: [] })
    expect(nextAnimationName([a, { ...a, id: 'A2', name: 'animation2' }])).toBe('Animation3')
    expect(newAnimation([a]).id).toBe('A2')
    expect(normalizeAnimation({ ...a, duration: 0, fps: 999.4 })).toMatchObject({ duration: 0.1, fps: 60 })
    expect(normalizeAnimation({ ...a, duration: Number.NaN, fps: 12.6 })).toMatchObject({ duration: 4, fps: 13 })
    const j = joint('J1', 'Revolute1', 'revolute', 0.5)
    expect(defaultTrack('joint', a, { joint: j })).toEqual({ kind: 'joint', joint: 'J1', dof: 'angle', keys: [{ t: 0, v: 0.5 }, { t: 4, v: 0.5 + Math.PI / 2 }], easing: 'smooth' })
    expect(defaultTrack('joint', a, { joint: joint('J2', 'Slider1', 'slider'), dof: 'offset' })).toMatchObject({ keys: [{ t: 0, v: 0 }, { t: 4, v: 10 }] })
    expect(defaultTrack('joint', a, { joint: joint('J3', 'Coincident1', 'coincident') })).toBeNull()
    expect(defaultTrack('joint', a)).toBeNull()
    expect(defaultTrack('orbit', a)).toMatchObject({ keys: [{ t: 0, v: 0 }, { t: 4, v: 2 * Math.PI }] })
    expect(defaultTrack('explode', a)).toMatchObject({ keys: [{ t: 0, v: 0 }, { t: 4, v: 1 }] })
    expect(defaultTrack('views', a, { views })).toMatchObject({ views: [{ t: 0, view: 'Front' }, { t: 4, view: 'Iso' }] })
    expect(defaultTrack('views', a, { views: views.slice(0, 1) })).toBeNull()
  })

  it('cuadros clave y vistas como texto, en grados para los ángulos', () => {
    const keys = [
      { t: 0, v: 0 },
      { t: 2.5, v: 90 * DEG },
    ]
    expect(formatKeys(keys, 180 / Math.PI)).toBe('0:0, 2.5:90')
    expect(parseKeys('2.5:90, 0:0', 180 / Math.PI)).toEqual([keys[0], { t: 2.5, v: 90 * DEG }])
    expect(parseKeys('0:-1e1; 1:+2 3:.5')).toEqual([
      { t: 0, v: -10 },
      { t: 1, v: 2 },
      { t: 3, v: 0.5 },
    ])
    expect(parseKeys('')).toBeNull()
    expect(parseKeys('0:a')).toBeNull()
    expect(parseKeys('-1:2')).toBeNull()
    expect(formatViews([{ t: 0, view: 'Front' }, { t: 4, view: 'My view' }])).toBe('0:Front, 4:My view')
    expect(parseViews('4:My view, 0:Front')).toEqual([
      { t: 0, view: 'Front' },
      { t: 4, view: 'My view' },
    ])
    expect(parseViews('Front')).toBeNull()
    expect(parseViews(' ')).toBeNull()
  })

  it('problemas y texto de una pista', () => {
    const joints = [joint('J1', 'Revolute1'), joint('J2', 'Angle1', 'angle')]
    expect(trackProblem({ kind: 'joint', joint: 'J9', dof: 'angle', keys: [] }, joints, views)).toBe('the joint is missing')
    expect(trackProblem({ kind: 'joint', joint: 'J2', dof: 'offset', keys: [{ t: 0, v: 1 }] }, joints, views)).toBe('Angle1 has no offset')
    expect(trackProblem({ kind: 'joint', joint: 'J1', dof: 'angle', keys: [] }, joints, views)).toBe('no keyframes')
    expect(trackProblem({ kind: 'joint', joint: 'J1', dof: 'angle', keys: [{ t: 0, v: 1 }] }, joints, views)).toBeNull()
    expect(trackProblem({ kind: 'views', views: [{ t: 0, view: 'Front' }] }, joints, views)).toBe('needs two views')
    expect(trackProblem({ kind: 'views', views: [{ t: 0, view: 'X' }] }, joints, views)).toBe('view(s) not found: X')
    expect(trackProblem({ kind: 'orbit', keys: [] }, joints, views)).toBe('no keyframes')
    expect(trackText({ kind: 'joint', joint: 'J1', dof: 'angle', keys: [{ t: 0, v: 0 }, { t: 4, v: Math.PI / 2 }], easing: 'smooth', repeat: 'loop' }, joints)).toBe(
      'Revolute1 angle 0:0, 4:90 (smooth, loop)',
    )
    expect(trackText({ kind: 'views', views: [{ t: 0, view: 'Front' }] }, joints)).toBe('Views 0:Front (linear)')
    expect(trackText({ kind: 'explode', keys: [{ t: 0, v: 1 }] }, joints)).toBe('Explode 0:1 (linear)')
    expect(trackText({ kind: 'orbit', keys: [{ t: 0, v: Math.PI }] }, [])).toBe('Camera orbit 0:180 (linear)')
  })
})
