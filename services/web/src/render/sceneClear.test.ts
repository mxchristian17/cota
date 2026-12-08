import { describe, it, expect } from 'vitest'
import * as THREE from 'three'
import { clearChildren } from './sceneClear'

describe('clearChildren', () => {
  it('deja el grupo vacío, los hijos sin padre y avisa como remove', () => {
    const g = new THREE.Group()
    const kids = [new THREE.Object3D(), new THREE.Object3D(), new THREE.Object3D()]
    g.add(...kids)
    const removed: THREE.Object3D[] = []
    const childRemoved: THREE.Object3D[] = []
    for (const k of kids) k.addEventListener('removed', () => removed.push(k))
    g.addEventListener('childremoved', (e) => childRemoved.push((e as unknown as { child: THREE.Object3D }).child))
    clearChildren(g)
    expect(g.children).toEqual([])
    expect(kids.every((k) => k.parent === null)).toBe(true)
    expect(removed).toEqual(kids)
    expect(childRemoved).toEqual(kids)
    // Se pueden volver a agregar.
    g.add(kids[0])
    expect(kids[0].parent).toBe(g)
  })

  it('no recorre la lista por cada hijo (lineal, sin splice)', () => {
    const g = new THREE.Group()
    const n = 20000
    for (let i = 0; i < n; i++) g.add(new THREE.Object3D())
    const kids = g.children
    let splices = 0
    const orig = kids.splice.bind(kids)
    kids.splice = ((...a: Parameters<typeof orig>) => (splices++, orig(...a))) as typeof kids.splice
    clearChildren(g)
    expect(splices).toBe(0)
    expect(g.children.length).toBe(0)
  })
})
