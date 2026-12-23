import { describe, expect, it } from 'vitest'
import { alongAxis, cameraFromView, coneAngle, cone, dragPoint, focusDistance, focalFor, frameOf, frustum, gate, len, lensFor, panel, panelSize, riseOf, sub, sunDirection, sunUnder } from './handles'
import { verticalFov } from '../realistic/camera'
import type { Vec3 } from '../../core/math'

const near = (a: readonly number[], b: readonly number[], d = 5): void => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], d))

describe('manejadores de cámaras y luces', () => {
  it('orienta como el motor: la derecha queda horizontal y mirar hacia abajo no se rompe', () => {
    const f = frameOf([0, -10, 5], [0, 0, 0])
    near(f.right, [1, 0, 0])
    expect(f.up[2]).toBeGreaterThan(0)
    near(frameOf([0, 0, 10], [0, 0, 0]).right, [1, 0, 0])
  })

  it('mover un punto conserva su altura desde arriba y su plano en una vista de frente', () => {
    const at: Vec3 = [0, 0, 100]
    near(dragPoint({ origin: [30, 40, 1000], dir: [0, 0, -1] }, at, [0, 0, -1])!, [30, 40, 100])
    near(dragPoint({ origin: [30, -1000, 250], dir: [0, 1, 0] }, at, [0, 1, 0])!, [30, 0, 250])
    expect(dragPoint({ origin: [0, 0, 0], dir: [0, 0, 1] }, [0, 0, -5], [0, 0, 1])).toBeNull()
  })

  it('el eje de altura sigue al cursor', () => {
    expect(alongAxis({ origin: [0, -100, 70], dir: [0, 1, 0] }, [0, 0, 20], [0, 0, 1])).toBeCloseTo(50)
    expect(alongAxis({ origin: [0, 0, 100], dir: [0, 0, -1] }, [0, 0, 20], [0, 0, 1])).toBeNull()
  })

  it('el cono de visión mide lo que ve la lente', () => {
    const c = { position: [0, -1000, 0] as Vec3, target: [0, 0, 0] as Vec3, focalLength: 36 }
    const q = frustum(c, 1.5, 1000)
    // 36 mm con una película de 36 mm de ancho: a un metro se ve un metro.
    expect(q[1][0] - q[0][0]).toBeCloseTo(1000)
    expect(q[2][2] - q[1][2]).toBeCloseTo(1000 / 1.5)
    expect(focusDistance({ ...c, focus: [300, -400, 50] })).toBeCloseTo(600)
    expect(focusDistance(c)).toBeCloseTo(1000)
  })

  it('el tamaño de un panel y la abertura de un foco vuelven al mismo lugar', () => {
    const l = { position: [0, -500, 800] as Vec3, target: [100, 0, 0] as Vec3, size: [600, 300] as [number, number], angle: 48 }
    expect(panelSize(l, panel(l, 10)[2], 10)).toEqual([600, 300])
    expect(coneAngle(l, cone(l)[5])).toBe(48)
  })

  it('el sol queda bajo el cursor', () => {
    const d = sunDirection(135, 38)
    const from: Vec3 = [d[0] * 1000, d[1] * 1000, d[2] * 1000]
    expect(sunUnder({ origin: from, dir: [-d[0], -d[1], -d[2]] }, [0, 0, 0], 100)).toEqual({ sunAzimuth: 135, sunElevation: 38 })
    // Nunca baja del horizonte ni da un ángulo inválido.
    const low = sunUnder({ origin: [0, -1000, -500], dir: [0, 1, 0] }, [0, 0, 0], 100)
    expect(low.sunElevation).toBe(2)
    expect(sunDirection(90, 0)[0]).toBeCloseTo(1)
  })

  it('la cámara desde la vista encuadra lo mismo', () => {
    const persp = cameraFromView({ target: [0, 0, 0], back: [0, -1, 0], distance: 900, height: 0, fov: 50 }, 1.5)
    expect(verticalFov(persp.focalLength, 1.5)).toBeCloseTo(50, 0)
    expect(focalFor(verticalFov(85, 0.8), 0.8)).toBeCloseTo(85)
    const flat = cameraFromView({ target: [0, 0, 0], back: [0, 0, 1], distance: 1, height: 500, fov: null }, 1.5)
    const q = frustum(flat, 1.5, len(sub(flat.target, flat.position)))
    expect(len(sub(q[3], q[0]))).toBeCloseTo(500)
  })

  it('al mirar a través, la imagen entra entera en el panel', () => {
    const c = { position: [0, -1000, 300] as Vec3, target: [0, 0, 0] as Vec3, focalLength: 50, straightVerticals: true }
    for (const [w, h] of [[1200, 600], [390, 500]]) {
      const g = gate(1.5, w, h)
      expect(g.w / g.h).toBeCloseTo(1.5)
      expect(g.x).toBeGreaterThan(0)
      expect(g.y).toBeGreaterThan(0)
      const { fov, level } = lensFor(c, 1.5, w / h)
      expect(level).toBe(true)
      // La parte del panel que ocupa la imagen mide el campo visual de la lente.
      expect((Math.tan((fov * Math.PI) / 360) * g.h) / h).toBeCloseTo(Math.tan((verticalFov(50, 1.5) * Math.PI) / 360))
    }
  })

  it('lo recién puesto queda a una altura razonable', () => {
    const table = { min: [0, 0, 0] as Vec3, max: [1200, 600, 750] as Vec3 }
    const house = { min: [0, 0, 0] as Vec3, max: [9000, 7000, 5200] as Vec3 }
    expect(riseOf('camera', table, 0, 1)).toBeCloseTo(450)
    expect(riseOf('camera', house, 0, 1)).toBe(1600)
    expect(riseOf('area', table, 0, 1)).toBeGreaterThan(750)
    expect(riseOf('point', house, 100, 1)).toBe(2300)
  })
})
