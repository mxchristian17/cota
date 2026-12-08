import { describe, expect, it } from 'vitest'
import type { Vec3 } from '../core/math'
import { meshRender, meshRenderFlat } from './meshBuffers'
import { smoothSilhouettes } from './smoothSilhouettes'

describe('mallas indexadas para dibujar', () => {
  it('un cubo con las esquinas compartidas: cada esquina se abre en tres (aristas vivas)', () => {
    const v: Vec3[] = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]]
    const f = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]
    const m = meshRender(v, f)
    expect(m.idx.length).toBe(36)
    expect(m.pos.length / 3).toBe(24)
    // Todas las normales son de un eje (ninguna promediada entre dos caras).
    for (let i = 0; i < m.nor.length; i += 3) expect(Math.max(...[0, 1, 2].map((k) => Math.abs(m.nor[i + k])))).toBeCloseTo(1)
  })

  it('una superficie curva suave comparte los vértices y promedia la normal', () => {
    // Medio cilindro en 12 tramos: 10 grados entre caras vecinas.
    const v: Vec3[] = []
    for (let i = 0; i <= 12; i++) {
      const a = (i * Math.PI) / 18
      v.push([Math.cos(a), Math.sin(a), 0], [Math.cos(a), Math.sin(a), 1])
    }
    const f: number[][] = []
    for (let i = 0; i < 12; i++) f.push([2 * i, 2 * i + 2, 2 * i + 3], [2 * i, 2 * i + 3, 2 * i + 1])
    const m = meshRender(v, f)
    expect(m.pos.length / 3).toBe(v.length)
    // En el medio, la normal apunta hacia afuera del eje (radial).
    const k = m.idx[3 * 12] // un vértice del tramo central
    const [x, y] = [m.pos[k * 3], m.pos[k * 3 + 1]]
    expect(m.nor[k * 3] * x + m.nor[k * 3 + 1] * y).toBeCloseTo(1, 2)
  })

  it('polígonos en abanico y caras degeneradas no rompen la malla', () => {
    const m = meshRender([[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 0]], [[0, 1, 2, 3], [0, 4, 1]])
    expect(m.idx.length).toBe(9)
    expect(Array.from(m.idx).every((i) => i < m.pos.length / 3)).toBe(true)
  })
})

/** Cilindro de eje Z en `n` lados como lo trae una importación gruesa: lado (cara 0) y tapas (caras 1 y 2) con los vértices compartidos. */
function coarseCylinder(n: number): { P: Float64Array; tri: Uint32Array; faceOf: Uint32Array } {
  const P: number[] = []
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n
    P.push(Math.cos(a), Math.sin(a), 0, Math.cos(a), Math.sin(a), 1)
  }
  P.push(0, 0, 0, 0, 0, 1)
  const [cb, ct] = [2 * n, 2 * n + 1]
  const tri: number[] = []
  const faceOf: number[] = []
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    tri.push(2 * i, 2 * j, 2 * j + 1, 2 * i, 2 * j + 1, 2 * i + 1)
    faceOf.push(0, 0)
    tri.push(cb, 2 * j, 2 * i)
    tri.push(ct, 2 * i + 1, 2 * j + 1)
    faceOf.push(1, 2)
  }
  return { P: Float64Array.from(P), tri: Uint32Array.from(tri), faceOf: Uint32Array.from(faceOf) }
}

describe('mallas gruesas de las piezas importadas', () => {
  it('dentro de una cara del modelo promedia aunque las facetas estén a 30° (el quiebre); con la tapa sigue viva', () => {
    const { P, tri, faceOf } = coarseCylinder(12)
    const flat = meshRenderFlat(P, tri)
    const smooth = meshRenderFlat(P, tri, 30, [0, 0, 0], faceOf)
    // Sin las caras: cada faceta del lado con sus propios vértices; con ellas: un vértice del lado por punto del borde.
    expect(smooth.pos.length).toBeLessThan(flat.pos.length)
    for (let k = 0; k < smooth.pos.length / 3; k++) {
      const [x, y] = [smooth.pos[k * 3], smooth.pos[k * 3 + 1]]
      const nz = smooth.nor[k * 3 + 2]
      if (Math.abs(nz) > 0.99) continue // tapa
      expect(Math.abs(nz)).toBeLessThan(1e-9) // nada promediado con la tapa
      expect(smooth.nor[k * 3] * x + smooth.nor[k * 3 + 1] * y).toBeGreaterThan(0.99) // radial (promedio por área)
    }
  })

  it('así salen las dos generatrices del contorno, también a 30° entre facetas', () => {
    const { P, tri, faceOf } = coarseCylinder(12)
    // Vista de lado a 45° de las facetas (el caso de la isométrica sobre un eje vertical).
    const dir = [Math.cos(Math.PI / 4 + 0.3), Math.sin(Math.PI / 4 + 0.3), 0] as const
    const out: number[] = []
    smoothSilhouettes(meshRenderFlat(P, tri, 30, [0, 0, 0], faceOf), { dir }, out)
    const xs = new Set<number>()
    let len = 0
    for (let i = 0; i < out.length; i += 6) {
      len += Math.hypot(out[i] - out[i + 3], out[i + 1] - out[i + 4], out[i + 2] - out[i + 5])
      xs.add(Math.sign(out[i] * dir[1] - out[i + 1] * dir[0])) // de qué lado del eje, mirando
    }
    expect(xs).toEqual(new Set([1, -1]))
    expect(len).toBeGreaterThan(2 * 0.99)
    // Rectas (no cruzadas) y sobre el cilindro verdadero, no sobre la cuerda (radio 0,966 en el medio de una faceta):
    // así la faceta de adelante no las tapa en Hidden.
    for (let i = 0; i < out.length; i += 3) expect(Math.hypot(out[i], out[i + 1])).toBeCloseTo(1, 2)
    for (let i = 0; i < out.length; i += 6) expect(Math.hypot(out[i] - out[i + 3], out[i + 1] - out[i + 4])).toBeLessThan(0.02)
    // Sin las caras no salía ninguna: facetas planas.
    const before: number[] = []
    smoothSilhouettes(meshRenderFlat(P, tri), { dir }, before)
    expect(before.length).toBe(0)
  })
})
