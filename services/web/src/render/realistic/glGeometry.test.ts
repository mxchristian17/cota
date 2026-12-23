import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { mergePieces, writeAttributes } from './glGeometry'
import { makeShape } from './shape'
import type { Shape } from './types'

const box = (): Shape => {
  const g = new THREE.BoxGeometry(1, 2, 3).toNonIndexed()
  return makeShape({ position: g.getAttribute('position').array as Float32Array, normal: g.getAttribute('normal').array as Float32Array }, { edge: 0, projection: 'box' })
}
const meshOf = (s: Shape, m: THREE.Material, x: number): THREE.Mesh => {
  const g = new THREE.BufferGeometry()
  for (const [k, n] of [['position', 3], ['normal', 3], ['uv', 2], ['tangent', 4]] as const) g.setAttribute(k, new THREE.BufferAttribute(s[k], n))
  g.setIndex(new THREE.BufferAttribute(s.index, 1))
  const mesh = new THREE.Mesh(g, m)
  mesh.position.set(x, 0, 0)
  return mesh
}

describe('escena en una malla', () => {
  const s = box()
  const n = s.position.length / 3
  const [a, b] = [new THREE.MeshPhysicalMaterial(), new THREE.MeshPhysicalMaterial()]
  const scene = new THREE.Scene()
  scene.add(meshOf(s, a, 0), new THREE.PointLight(), meshOf(s, b, 10))
  const before = s.index.slice()

  it('pone cada pieza en su lugar con su material, sin tocar la forma compartida', () => {
    const m = mergePieces(scene)
    expect(m.materials).toEqual([a, b])
    expect(m.geometry.index!.count).toBe(2 * s.index.length)
    expect(m.geometry.attributes.position.getX(n)).toBeCloseTo(s.position[0] + 10, 5)
    expect([m.geometry.attributes.materialIndex.getX(0), m.geometry.attributes.materialIndex.getX(n)]).toEqual([0, 1])
    expect(s.index).toEqual(before)
    const hit = m.bvh.raycastFirst(new THREE.Ray(new THREE.Vector3(10, 0, 20), new THREE.Vector3(0, 0, -1)), THREE.DoubleSide)
    expect(hit!.point.z).toBeCloseTo(1.5, 5)
  })

  it('escribe los datos de cada vértice en su capa', () => {
    const t = new THREE.DataArrayTexture()
    writeAttributes(scene, t)
    const { data, width, height, depth } = t.image as unknown as { data: Float32Array; width: number; height: number; depth: number }
    expect([width * height >= 2 * n, depth]).toEqual([true, 4])
    const layer = 4 * width * height
    const at = (l: number, v: number, c: number) => Array.from(data.slice(l * layer + 4 * v, l * layer + 4 * v + c))
    for (const v of [0, n - 1]) {
      expect(at(0, n + v, 3)).toEqual(Array.from(s.normal.slice(3 * v, 3 * v + 3)))
      expect(at(1, n + v, 4)).toEqual(Array.from(s.tangent.slice(4 * v, 4 * v + 4)))
      expect(at(2, n + v, 2)).toEqual(Array.from(s.uv.slice(2 * v, 2 * v + 2)))
      expect(at(3, n + v, 4)).toEqual([1, 1, 1, 1])
    }
  })
})
