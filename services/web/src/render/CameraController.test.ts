import { describe, it, expect } from 'vitest'
import * as THREE from 'three'
import { CameraController } from './CameraController'

describe('CameraController.fitBounds', () => {
  it('centra el objetivo y encuadra la caja en la vista TOP (todas las esquinas visibles)', () => {
    const c = new CameraController()
    c.setSize(800, 600)
    c.setView('TOP') // ortográfica mirando -Z

    const box = new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(100, 40, 0))
    c.fitBounds(box)

    expect(c.target.x).toBeCloseTo(50, 6)
    expect(c.target.y).toBeCloseTo(20, 6)

    for (const corner of [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(100, 0, 0),
      new THREE.Vector3(100, 40, 0),
      new THREE.Vector3(0, 40, 0),
    ]) {
      const px = c.project(corner)
      expect(px).not.toBeNull()
      expect(px![0]).toBeGreaterThanOrEqual(0)
      expect(px![0]).toBeLessThanOrEqual(800)
      expect(px![1]).toBeGreaterThanOrEqual(0)
      expect(px![1]).toBeLessThanOrEqual(600)
    }
  })

  it('no altera la cámara con una caja vacía', () => {
    const c = new CameraController()
    c.setSize(800, 600)
    const r0 = c.radius
    c.fitBounds(new THREE.Box3())
    expect(c.radius).toBe(r0)
  })
})

describe('ZOOM Window/Extents en paralela (revisión 2026-10-13)', () => {
  it('encuadra la extensión proyectada de la caja, no su esfera envolvente', () => {
    const c = new CameraController()
    c.setSize(800, 400)
    c.setView('TOP')
    c.fitBounds(new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(200, 50, 0)), 1)
    // Ancho 200 en una pantalla 2:1 → alto visible 100 (la esfera daría ≈ 206).
    expect(c.radius).toBeCloseTo(100, 6)
  })
})

describe('órbita alrededor de lo seleccionado', () => {
  it('el punto elegido queda quieto en la pantalla mientras la vista gira', () => {
    const c = new CameraController()
    c.setSize(800, 600)
    c.setView('ISO')
    const pivot = new THREE.Vector3(120, -40, 30)
    c.camera.updateMatrixWorld() // como al dibujar un cuadro
    const before = c.project(pivot)!
    const dir0 = c.viewDirection()
    c.orbitAbout(60, -25, pivot)
    c.camera.updateMatrixWorld()
    const after = c.project(pivot)!
    expect(after[0]).toBeCloseTo(before[0], 6)
    expect(after[1]).toBeCloseTo(before[1], 6)
    // La vista sí giró (como una órbita común).
    expect(c.viewDirection().angleTo(dir0)).toBeGreaterThan(0.3)
  })
})


describe('sensibilidad de la órbita (R36)', () => {
  it('60 px en una vista de 1400 px giran unos 12°, no 35° por eje; todo el ancho, 270°', () => {
    const c = new CameraController()
    c.setSize(1400, 800)
    c.setView('ISO')
    const dir0 = c.viewDirection()
    c.orbit(60, 0)
    const deg = (c.viewDirection().angleTo(dir0) * 180) / Math.PI
    // En la isométrica (elevación ~35°) el giro en planta se ve por cos(el).
    expect(deg).toBeGreaterThan(8)
    expect(deg).toBeLessThan(13)
    expect(c.orbitRate() * 1400).toBeCloseTo(1.5 * Math.PI, 9)
    c.setSize(375, 700) // teléfono: como antes (~0,01 rad/px)
    expect(c.orbitRate()).toBeCloseTo((1.5 * Math.PI) / 400, 9)
  })
})

describe('near/far de la perspectiva', () => {
  /** Distancia en z (mm) entre dos valores consecutivos de un buffer de 24 bits a la distancia `d` de la cámara. */
  const depthStep = (c: CameraController, d: number) => {
    const { near, far } = c.persp
    return (d * d * (far - near)) / (far * near * 2 ** 24)
  }

  it('el near sigue la distancia al objetivo: la misma precisión relativa cerca y lejos', () => {
    const c = new CameraController()
    c.setSize(800, 600)
    c.mode = 'persp'
    for (const r of [50, 2000, 20_000]) {
      c.viewHeight = 2 * r * Math.tan(((c.persp.fov * Math.PI) / 180) / 2)
      expect(c.radius).toBeCloseTo(r, 6)
      expect(c.persp.near).toBeCloseTo(r / 1000, 9)
      expect(c.persp.far).toBeGreaterThanOrEqual(1_000_000)
      // Con el near fijo de 0,1 eran 2,4 mm a 2 m y 24 cm a 20 m; ahora una parte en 10⁵ de la distancia.
      expect(depthStep(c, r) / r).toBeLessThan(1e-4)
    }
  })

  it('el objetivo y lo que lo rodea quedan dentro del frustum, aun alejado del todo', () => {
    const c = new CameraController()
    c.setSize(800, 600)
    c.mode = 'persp'
    c.setView('SWISO')
    const box = new THREE.Box3(new THREE.Vector3(-300_000, -300_000, 0), new THREE.Vector3(300_000, 300_000, 50_000))
    c.fitBounds(box)
    c.persp.updateMatrixWorld(true)
    for (const x of [box.min.x, box.max.x])
      for (const y of [box.min.y, box.max.y]) {
        const ndc = new THREE.Vector3(x, y, 0).project(c.persp)
        expect(ndc.z).toBeGreaterThan(-1)
        expect(ndc.z).toBeLessThan(1)
      }
  })
})
