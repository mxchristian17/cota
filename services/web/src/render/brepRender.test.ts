import { describe, expect, it } from 'vitest'
import { acisSamples } from '../test/acisSamples'
import { brepDisplay, registerImportedBreps } from '../core/document/brepStore'
import type { BrepProps } from '../core/document/types'
import { importedBrep } from '../core/io/importedBrep'
import { BrepRenders, brepEdgeSegments, kernelEdgeSegments } from './brepRender'
import { brepMeshGeometry } from './brepMesh'

const { ref, brep } = importedBrep(acisSamples('sample_AC1032.dwg').find((s) => s.type === 'Solid3D')!.data)!
registerImportedBreps({ [ref]: brep })
const leaf: BrepProps = { op: 'BREP', ref, box: brep.box }

/** Volumen con signo de una malla indexada (positivo si mira afuera). */
function volume(pos: ArrayLike<number>, idx: ArrayLike<number>): number {
  let v = 0
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [idx[t] * 3, idx[t + 1] * 3, idx[t + 2] * 3]
    v +=
      (pos[a] * (pos[b + 1] * pos[c + 2] - pos[b + 2] * pos[c + 1]) -
        pos[a + 1] * (pos[b] * pos[c + 2] - pos[b + 2] * pos[c]) +
        pos[a + 2] * (pos[b] * pos[c + 1] - pos[b + 1] * pos[c])) /
      6
  }
  return v
}

describe('dibujo de las piezas importadas solas', () => {
  it('como las mallas: triángulos indexados de la malla de la importación y las aristas exactas del modelo', () => {
    const r = new BrepRenders().get(leaf, [0, 0, 0], null)!
    expect(r.idx.length).toBe(brep.display.tri.length)
    expect(volume(r.pos, r.idx)).toBeCloseTo(125, 6) // el cubo de 5
    expect(r.edges.length).toBe(12 * 6) // 12 aristas rectas
    // Con las normales exactas de la importación, tal cual (sin promediar triángulos).
    expect(Array.from(r.nor)).toEqual(Array.from(brep.display.nor!))
  })

  it('con la matriz de la hoja y relativo al origen de la vista; reflejada sigue mirando afuera', () => {
    const mirrored: BrepProps = { ...leaf, m: [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0] }
    const r = new BrepRenders().get(mirrored, [10, 0, 0], null)!
    expect(volume(r.pos, r.idx)).toBeGreaterThan(0)
    // Las normales también reflejadas: x' = −x.
    expect(r.nor[0]).toBeCloseTo(-brep.display.nor![0], 6)
    expect(r.nor[1]).toBeCloseTo(brep.display.nor![1], 6)
    const e = brepEdgeSegments(brep.display, mirrored.m, [10, 0, 0])
    expect(Array.from(r.edges)).toEqual(Array.from(e))
    // x' = −x − 10
    const plain = brepEdgeSegments(brep.display, undefined, [0, 0, 0])
    expect(e[0]).toBeCloseTo(-plain[0] - 10, 4)
  })

  it('lo usado en una pasada sigue en la siguiente; lo que no se usa se olvida', () => {
    const cache = new BrepRenders()
    cache.frame()
    const a = cache.get(leaf, [0, 0, 0], null)
    cache.frame()
    expect(cache.get(leaf, [0, 0, 0], null)).toBe(a)
    cache.frame()
    cache.frame()
    expect(cache.get(leaf, [0, 0, 0], null)).not.toBe(a)
    // Sin malla todavía (un modelo que no está) no hay nada que dibujar.
    expect(cache.get({ ...leaf, ref: 'sab-0-x' }, [0, 0, 0], null)).toBeNull()
  })

  it('las siluetas toman la malla dibujada aunque después llegue la del núcleo (el redibujo espera)', () => {
    const r = new BrepRenders()
    r.frame()
    const drawn = r.get(leaf, [0, 0, 0], null)!
    const kernel = {
      positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      indices: new Uint32Array([0, 1, 2]),
      normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
      triGroup: new Uint32Array([0]),
      spheres: [],
    }
    const coarse = [{ mesh: kernel, fine: false }]
    expect(r.peek(leaf, [0, 0, 0], coarse)).toBe(drawn)
    // Ya redibujada con el núcleo, esa.
    const exact = r.get(leaf, [0, 0, 0], kernel)!
    expect(r.peek(leaf, [0, 0, 0], coarse)).toBe(exact)
    expect(r.peek(leaf, [5, 0, 0], coarse)).toBeNull()
    // Llega la fina y el redibujo espera: sigue la de pantalla que se dibujó.
    const fine = { ...kernel, edges: [{ pts: [0, 0, 0, 1, 0, 0], closed: false, kind: 'line' as const }] }
    expect(r.peek(leaf, [0, 0, 0], [{ mesh: fine, fine: true }, ...coarse])).toBe(exact)
    const refined = r.get(leaf, [0, 0, 0], fine, true)!
    expect(refined).not.toBe(exact)
    expect(r.peek(leaf, [0, 0, 0], [{ mesh: fine, fine: true }, ...coarse])).toBe(refined)
  })

  it('refinada (malla fina del núcleo): las aristas del núcleo, que siguen esa malla', () => {
    const edges = [{ pts: [0, 0, 0, 1, 0, 0, 1, 1, 0], closed: false, kind: 'curve' as const }]
    const kernel = {
      positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      indices: new Uint32Array([0, 1, 2]),
      normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
      triGroup: new Uint32Array([0]),
      spheres: [],
      edges,
    }
    expect(brepDisplay(ref)).toBeDefined()
    const fine = new BrepRenders().get(leaf, [0, 0, 0], kernel, true)!
    expect(Array.from(fine.edges)).toEqual(Array.from(kernelEdgeSegments(edges, [0, 0, 0])))
    // Con la de pantalla (más gruesa) siguen las de la importación, más lisas.
    const coarse = new BrepRenders().get(leaf, [0, 0, 0], kernel)!
    expect(Array.from(coarse.edges)).toEqual(Array.from(brepEdgeSegments(brepDisplay(ref)!, undefined, [0, 0, 0])))
  })

  it('la malla de respaldo lleva un grupo por cara del modelo (la topología separa las caras del B-rep)', () => {
    expect(brepDisplay(ref)).toBeDefined()
    expect(brepMeshGeometry(leaf)!.groups).toHaveLength(6)
  })

  it('con la malla del núcleo y sus normales exactas: las usa tal cual (sin promediar triángulos)', () => {
    const r = new BrepRenders()
    r.frame()
    const kernel = {
      positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      indices: new Uint32Array([0, 1, 2]),
      normals: new Float32Array([0, 0, 1, 0.6, 0, 0.8, 0, 0.6, 0.8]),
      triGroup: new Uint32Array([0]),
      spheres: [],
    }
    const m = r.get({ op: 'BREP', ref: 'sin-modelo', box: [[0, 0, 0], [1, 1, 0]] } as BrepProps, [1, 0, 0], kernel)!
    expect(Array.from(m.nor)).toEqual(Array.from(kernel.normals))
    expect(Array.from(m.pos)).toEqual([-1, 0, 0, 0, 0, 0, -1, 1, 0])
    expect(Array.from(m.idx)).toEqual([0, 1, 2])
  })

  it('sin la malla de la importación (reabierto en formato brep) dibuja las aristas exactas del núcleo', () => {
    const edges = [
      { pts: [0, 0, 0, 2, 0, 0], closed: false, kind: 'line' as const },
      { pts: [1, 1, 1, 2, 1, 1, 2, 2, 1, 1, 1, 1], closed: true, kind: 'curve' as const },
    ]
    expect(Array.from(kernelEdgeSegments(edges, [1, 0, 0]))).toEqual([-1, 0, 0, 1, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 1, 1, 2, 1, 0, 1, 1])
    const kernel = {
      positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      indices: new Uint32Array([0, 1, 2]),
      normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
      triGroup: new Uint32Array([0]),
      spheres: [],
      edges,
    }
    const r = new BrepRenders().get({ op: 'BREP', ref: 'brep-sin-malla', box: [[0, 0, 0], [1, 1, 0]] } as BrepProps, [1, 0, 0], kernel)!
    expect(r.edges.length).toBe(4 * 6)
  })
})
