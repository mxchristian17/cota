import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DocumentModel } from '../../core/document/DocumentModel'
import { quietRevisions } from '../../store/render'
import { useStore } from '../../store/store'
import { activateCamera, addCamera, addLight, copyLight, patchCamera, patchLight, removeCamera, removeLight, setSetup } from './actions'

// El estado de la app necesita un navegador: acá va lo que usan estas acciones, sobre un dibujo de verdad.
vi.mock('../../store/store', async () => {
  const { DocumentModel } = await import('../../core/document/DocumentModel')
  const { noteRenderEdit } = await import('../../store/render')
  const doc = DocumentModel.createDefault()
  const steps: string[] = []
  const editRender = (label: string | null, kind: 'light', fn: (d: typeof doc) => void): void => {
    if (label) steps.push(label)
    const from = doc.revision
    fn(doc)
    noteRenderEdit({ from, to: doc.revision, kind })
  }
  return { useStore: { getState: () => ({ doc, steps, editRender }) } }
})

const st = useStore.getState as unknown as () => { doc: DocumentModel; steps: string[] }
const setup = () => st().doc.renderSetup
const V = (x: number, y: number, z: number): [number, number, number] => [x, y, z]
const cam = () => addCamera({ position: V(0, -3000, 1000), target: V(0, 0, 500), focalLength: 50 })

beforeEach(() => setSetup('light', { lights: [], cameras: [], activeCamera: '' }, false, 'Limpiar'))

describe('cámaras', () => {
  it('la nueva pasa a ser la del render y los nombres no se repiten', () => {
    const [a, b] = [cam(), cam()]
    expect(setup().activeCamera).toBe(b)
    removeCamera(a)
    const c = cam()
    expect(new Set([b, c]).size).toBe(2)
    expect(setup().cameras.map((x) => x.name)).toEqual(['Camera 2', 'Camera 3'])
    activateCamera(b)
    expect(setup().activeCamera).toBe(b)
  })
  it('borrar la del render deja otra en su lugar', () => {
    const a = cam()
    const b = cam()
    removeCamera(b)
    expect(setup().activeCamera).toBe(a)
  })
  it('cambia sólo la suya', () => {
    const a = cam()
    cam()
    patchCamera(a, { focalLength: 85 })
    expect(setup().cameras.map((c) => c.focalLength)).toEqual([85, 50])
  })
  it('mover la cámara mirando a través de ella no deja paso de deshacer', () => {
    const a = cam()
    patchCamera(a, { focalLength: 85 })
    const n = st().steps.length
    setSetup('camera', { camera: { position: V(9, 9, 9), target: V(1, 2, 3), focalLength: 85 } }, false, null)
    expect(setup().cameras[0].target).toEqual([1, 2, 3])
    expect(st().steps).toHaveLength(n)
  })
})

describe('luces', () => {
  it('nacen con tamaño y fuerza según la distancia', () => {
    const near = addLight('spot', V(0, 0, 1000), V(0, 0, 0), 1)
    const far = addLight('spot', V(0, 0, 3000), V(0, 0, 0), 1)
    // El mismo dibujo en centímetros es diez veces más grande.
    const cm = addLight('area', V(0, 0, 300), V(0, 0, 0), 10)
    const by = (id: string) => setup().lights.find((l) => l.id === id)!
    expect(by(far).intensity).toBeGreaterThan(5 * by(near).intensity)
    expect(by(cm).size[0]).toBe(1000)
    expect(by(cm).name).toBe('Panel 3')
  })
  it('se cambia, se copia corrida y se borra', () => {
    const a = addLight('point', V(0, 0, 1000), V(0, 0, 0), 1)
    patchLight(a, { on: false })
    const b = copyLight(a)!
    expect(setup().lights).toHaveLength(2)
    expect(setup().lights[1]).toMatchObject({ id: b, on: false, position: [250, 0, 1000] })
    removeLight(a)
    expect(setup().lights.map((l) => l.id)).toEqual([b])
    expect(copyLight('no está')).toBeNull()
  })
  it('no obliga al visor a rehacer el modelo', () => {
    const [rev, quiet] = [st().doc.revision, quietRevisions()]
    addLight('area', V(0, 0, 1000), V(0, 0, 0), 1)
    expect(st().doc.revision).toBeGreaterThan(rev)
    expect(st().doc.revision - rev).toBe(quietRevisions() - quiet)
  })
})
