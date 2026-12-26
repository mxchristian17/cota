import { readdirSync } from 'node:fs'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { registerBrepDisplay } from '../../core/document/brepStore'
import { DocumentModel } from '../../core/document/DocumentModel'
import type { SolidProps } from '../../core/document/types'
import { partBlock } from '../../core/parts/library'
import { RENDER_DEFAULTS } from '../../core/render/setup'
import { budgetFor, finalSize } from './budget'
import { closeAll } from './build'
import { buildScene, needsDetail, prepareScene, SceneTooBig } from './convert'
import { insetFace } from './faceInset'
import { run } from './prepare.worker'
import type { Preparer } from './preparer'
import ids from './libraryThumbs.json'
import { makeShape } from './shape'
import { simplifierReady } from './simplify'
import type { RawShape } from './types'
import { thumbId } from './thumbs'
import { MATERIAL_LIBRARY } from '../../core/materials/library'

const BOX = { op: 'BOX', origin: [0, 0, 0], width: 600, depth: 400, height: 20 }
const docWith = (props: object[], extra: object = {}): DocumentModel =>
  new DocumentModel({
    units: 'mm',
    layers: [{ id: '0', name: '0', color: '#ffffff', visible: true, frozen: false, locked: false }],
    entities: props.map((p, i) => ({ id: `e${i}`, type: 'SOLID3D', layer: '0', props: p })),
    blocks: [], constraints: [], parameters: [], ...extra,
  } as never)
const budget = budgetFor({ touch: false, screen: 1080 })
/** Lo mismo que el worker, en el acto. */
function preparer(): Preparer & { made: number } {
  const seen = new Map<string, ReturnType<typeof makeShape>>()
  const p = {
    made: 0,
    async shape(key: string, raw: () => RawShape, options: { edge: number; error?: number }) {
      const k = `${key}|${options.edge}|${options.error}`
      if (!seen.has(k)) {
        p.made++
        seen.set(k, (run({ kind: 'shape', raw: raw(), options } as never) as { shape: ReturnType<typeof makeShape> }).shape)
      }
      return seen.get(k)!
    },
    keepShapes() {},
  }
  return p as never
}
beforeAll(() => simplifierReady)
const options = (over: object = {}) => ({ budget, preparer: preparer(), progress: () => {}, stale: () => false, force: false, ...over })

describe('preparar la escena', () => {
  it('las piezas iguales comparten la forma, cada una en su lugar', async () => {
    const o = options()
    const s = (await prepareScene(docWith([BOX, { ...BOX, origin: [1000, 0, 0] }, { ...BOX, width: 500 }]), o))!
    expect(s.parts[0].shape).toBe(s.parts[1].shape)
    expect(s.parts[2].shape).not.toBe(s.parts[0].shape)
    expect(s.parts[1].offset[0] - s.parts[0].offset[0]).toBeCloseTo(1, 6)
    expect(o.preparer.made).toBe(2)
  })

  it('avisa antes de empezar si no entra, y sigue si se lo piden', async () => {
    const tiny = { ...budget, triangles: 5 }
    await expect(prepareScene(docWith([BOX]), options({ budget: tiny }))).rejects.toBeInstanceOf(SceneTooBig)
    expect((await prepareScene(docWith([BOX]), options({ budget: tiny, force: true })))!.parts).toHaveLength(1)
  })

  it('una rosca lleva sus filetes si se distinguen; de lejos es la cara lisa', async () => {
    const [bolt] = partBlock({ family: 'ISO4017', size: 'M8', length: 40 }).entities
    const doc = (away: number): DocumentModel => docWith([(bolt as { props: object }).props], { render: { ...RENDER_DEFAULTS, edgeWidth: 0, lights: [], camera: { position: [0, -away, 0], target: [0, 0, -15], focalLength: 50 } } })
    const triangles = async (away: number): Promise<number> => (await prepareScene(doc(away), options()))!.parts[0].shape.index.length / 3
    const [near, far] = [await triangles(120), await triangles(6000)]
    expect(near).toBeGreaterThan(5000)
    expect(far).toBeLessThan(1000)
  })

  it('el material de una cara roscada lo llevan sus filetes', () => {
    const [bolt] = partBlock({ family: 'ISO4017', size: 'M8', length: 40 }).entities
    const p = structuredClone((bolt as { props: SolidProps }).props)
    p.looks = [{ at: [4, 0, -20], out: [5, 0, -20], material: 'B' }]
    const parts = buildScene(docWith([p], { materials: [{ id: 'B', name: 'Brass' }] })).parts
    expect(parts).toHaveLength(2)
    const brass = parts.find((q) => q.material === 'B')!
    const plain = parts.find((q) => q.material !== 'B')!
    expect(brass.shape.index.length).toBeGreaterThan(20 * plain.shape.index.length)
  })

  it('no sigue si dejó de hacer falta', async () => {
    expect(await prepareScene(docWith([BOX]), options({ stale: () => true }))).toBeNull()
  })

  it('redondea los filos que se ven y no los de una pieza lejana', async () => {
    const setup = { ...RENDER_DEFAULTS, lights: [], camera: { position: [300, -800, 300], target: [300, 200, 0], focalLength: 50 } } as never
    const doc = docWith([BOX, { ...BOX, origin: [0, 60000, 0] }], { render: setup })
    const s = (await prepareScene(doc, options()))!
    expect([...s.detail!.soft]).toEqual([0])
    const none = (await prepareScene(doc, options({ budget: { ...budget, softTriangles: 0 } })))!
    expect([...none.detail!.soft]).toEqual([])
    // Lo que no entró no se vuelve a pedir en cada movimiento de cámara.
    expect(needsDetail(none, doc.renderSetup, budget)).toBe(false)
  })

  const PIPE = { op: 'CYLINDER', base: [0, 0, 0], radius: 200, height: 900, segments: 96 }
  const from = (y: number) => ({ render: { ...RENDER_DEFAULTS, edgeWidth: 0, camera: { position: [0, y, 450], target: [0, 0, 450], focalLength: 50 } } }) as never

  it('de lejos una pieza lleva menos triángulos y su contorno se corre menos de medio píxel', async () => {
    const tris = async (y: number) => (await prepareScene(docWith([PIPE], from(y)), options()))!.parts[0].shape
    const [close, far] = [await tris(-600), await tris(-40000)]
    expect(close.index.length / 3).toBeGreaterThan(300)
    expect(far.index.length / 3).toBeLessThan(150)
    // Desvío: cada arista del contorno contra el círculo de verdad, en píxeles de una imagen de 1280 de alto.
    const pixel = (2 * 39.8 * (24 / 2 / 50)) / 1280
    let worst = 0
    for (let i = 0; i < far.index.length; i += 3) for (let e = 0; e < 3; e++) {
      const [a, b] = [far.index[i + e], far.index[i + ((e + 1) % 3)]]
      const [x, z] = [0, 2].map((c) => (far.position[3 * a + c] + far.position[3 * b + c]) / 2 - 0.2)
      // Sólo la pared: las tapas son planas y sus diagonales no hacen contorno.
      const onRim = [a, b].every((v) => Math.abs(far.normal[3 * v + 1]) < 0.1 && Math.abs(Math.hypot(far.position[3 * v] - 0.2, far.position[3 * v + 2] - 0.2) - 0.2) < 1e-4)
      const [ax, bx] = [a, b].map((v) => Math.atan2(far.position[3 * v + 2] - 0.2, far.position[3 * v] - 0.2))
      const turn = Math.abs(Math.atan2(Math.sin(ax - bx), Math.cos(ax - bx)))
      if (onRim && turn < 1) worst = Math.max(worst, 0.2 - Math.hypot(x, z))
    }
    expect(worst).toBeGreaterThan(0)
    expect(worst / pixel).toBeLessThan(0.5)
  })

  it('acercarse pide más detalle; moverse un poco, no', async () => {
    const doc = docWith([PIPE], from(-20000))
    const s = (await prepareScene(doc, options()))!
    const at = (y: number) => docWith([PIPE], from(y)).renderSetup
    expect(needsDetail(s, at(-18000), budget)).toBe(false)
    expect(needsDetail(s, at(-40000), budget)).toBe(false)
    expect(needsDetail(s, at(-2000), budget)).toBe(true)
  })

  it('una pieza importada se lee del modelo, en su lugar y con sus normales', async () => {
    // Un triángulo a 5 km del origen: con 32 bits, sus medidas se perderían.
    const n = [0, 0, 1, 0, 0, 1, 0, 0, 1]
    registerBrepDisplay('test-lejos', { pos: Float64Array.from([0, 0, 0, 30.25, 0, 0, 0, 40.5, 0]), nor: Float32Array.from(n), tri: Uint32Array.from([0, 1, 2]), faceOf: new Uint32Array(1), wireCounts: new Uint32Array(), wirePts: new Float64Array() })
    const props = { op: 'BREP', ref: 'test-lejos', box: [[0, 0, 0], [30.25, 40.5, 0]], m: [1, 0, 0, 5e6, 0, 1, 0, 7, 0, 0, 1, 9] }
    const s = (await prepareScene(docWith([props]), options()))!
    expect(s.parts[0].size[0]).toBeCloseTo(0.03025, 7)
    expect(s.parts[0].size[2]).toBeCloseTo(0.0405, 7)
    expect([...s.parts[0].shape.normal.slice(0, 3)]).toEqual([0, 1, -0])
  })

  it('las piezas iguales cuentan una vez si el motor las comparte', async () => {
    const many = docWith(Array.from({ length: 20 }, (_, i) => ({ ...BOX, origin: [700 * i, 0, 0] })), { render: { ...RENDER_DEFAULTS, edgeWidth: 0 } })
    const tight = { ...budget, triangles: 100 }
    await expect(prepareScene(many, options({ budget: tight }))).rejects.toBeInstanceOf(SceneTooBig)
    expect((await prepareScene(many, options({ budget: tight, shared: true })))!.parts).toHaveLength(20)
  })

  it('un filo no multiplica los triángulos de una cara plana', async () => {
    const s = (await prepareScene(docWith([BOX]), options()))!
    expect(s.detail!.soft.size).toBe(1)
    expect(s.parts[0].shape.index.length / 3).toBeLessThanOrEqual(110)
  })
})

describe('cara plana por su contorno', () => {
  const ring = (pts: Array<[number, number]>, from = 0) => pts.map((_, i) => ({ from: from + i, to: from + ((i + 1) % pts.length), soft: true }))
  const outer: Array<[number, number]> = [[0, 0], [1, 0], [1, 1], [0, 1]]
  const hole: Array<[number, number]> = [[0.3, 0.3], [0.3, 0.7], [0.7, 0.7], [0.7, 0.3]]
  const all = [...outer, ...hole]
  const at = (i: number) => [all[i][0], all[i][1], 0] as const
  it('cubre la cara con su agujero, y la franja mide lo pedido', () => {
    const f = insetFace([...ring(outer), ...ring(hole, 4)], at, [0, 0, 1], 0.01, 0.84)!
    expect(f.tris.length / 3).toBeLessThanOrEqual(42)
    expect(Math.min(...f.points.filter((_, i) => !f.touching[i].length).map((p) => p[0]))).toBeCloseTo(0.01, 9)
  })
  it('no acepta un contorno abierto ni una pared más fina que las franjas', () => {
    expect(insetFace(ring(outer).slice(1), at, [0, 0, 1], 0.01, 1)).toBeNull()
    expect(insetFace(ring(outer), at, [0, 0, 1], 0.6, 1)).toBeNull()
    expect(insetFace([...ring(outer), ...ring(hole, 4)], at, [0, 0, 1], 0.2, 0.84)).toBeNull()
  })
})

describe('límites del equipo', () => {
  it('un celular, un equipo chico y una computadora piden distinto', () => {
    expect(budgetFor({ touch: true, screen: 412 }).kind).toBe('phone')
    expect(budgetFor({ touch: true, screen: 820 }).kind).toBe('small')
    expect(budgetFor({ touch: false, screen: 1080, memory: 4 }).kind).toBe('small')
    expect(budget.kind).toBe('desktop')
  })
  it('la imagen final se achica con la misma proporción', () => {
    const [w, h] = finalSize(3840, 2160, budgetFor({ touch: true, screen: 412 }))
    expect(w * h).toBeLessThanOrEqual(1920 * 1280 * 1.01)
    expect(w / h).toBeCloseTo(16 / 9, 2)
    expect(finalSize(1920, 1280, budget)).toEqual([1920, 1280])
  })
})

it('cerrar sigue aunque algo falle', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const last = vi.fn()
  closeAll([() => { throw new Error('x') }, last])
  expect(last).toHaveBeenCalled()
  warn.mockRestore()
})

it('la biblioteca trae todas sus muestras dibujadas', () => {
  const have = new Set(readdirSync(new URL('../../../public/render/library/', import.meta.url)))
  const missing = MATERIAL_LIBRARY.filter((m) => {
    const id = thumbId({ ...m, id: 'x' })
    return !(ids as string[]).includes(id) || !have.has(`${id}.webp`)
  })
  expect(missing.map((m) => m.name), 'correr tools/material-thumbs.mjs').toEqual([])
})
