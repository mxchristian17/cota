import { readdirSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { DocumentModel } from '../../core/document/DocumentModel'
import { RENDER_DEFAULTS } from '../../core/render/setup'
import { budgetFor, finalSize } from './budget'
import { closeAll } from './build'
import { prepareScene, SceneTooBig, softParts } from './convert'
import { insetFace } from './faceInset'
import { run } from './prepare.worker'
import type { Preparer } from './preparer'
import ids from './libraryThumbs.json'
import { makeShape } from './shape'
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
    async shape(key: string, raw: never, options: { edge: number }) {
      const k = `${key}|${options.edge}`
      if (!seen.has(k)) {
        p.made++
        seen.set(k, (run({ kind: 'shape', raw, options } as never) as { shape: ReturnType<typeof makeShape> }).shape)
      }
      return seen.get(k)!
    },
    keepShapes() {},
  }
  return p as never
}
const options = (over: object = {}) => ({ budget, preparer: preparer(), progress: () => {}, stale: () => false, force: false, ...over })

describe('preparar la escena', () => {
  it('las piezas iguales comparten la forma, cada una en su lugar', async () => {
    const o = options()
    const s = (await prepareScene(docWith([BOX, { ...BOX, origin: [1000, 0, 0] }, { ...BOX, width: 500 }]), o))!
    expect(s.parts[0].shape).toBe(s.parts[1].shape)
    expect(s.parts[0].raw).toBe(s.parts[1].raw)
    expect(s.parts[2].shape).not.toBe(s.parts[0].shape)
    expect(s.parts[1].offset[0] - s.parts[0].offset[0]).toBeCloseTo(1, 6)
    expect(o.preparer.made).toBe(2)
  })

  it('avisa antes de empezar si no entra, y sigue si se lo piden', async () => {
    const tiny = { ...budget, triangles: 5 }
    await expect(prepareScene(docWith([BOX]), options({ budget: tiny }))).rejects.toBeInstanceOf(SceneTooBig)
    expect((await prepareScene(docWith([BOX]), options({ budget: tiny, force: true })))!.parts).toHaveLength(1)
  })

  it('no sigue si dejó de hacer falta', async () => {
    expect(await prepareScene(docWith([BOX]), options({ stale: () => true }))).toBeNull()
  })

  it('redondea los filos que se ven y no los de una pieza lejana', async () => {
    const setup = { ...RENDER_DEFAULTS, lights: [], camera: { position: [300, -800, 300], target: [300, 200, 0], focalLength: 50 } } as never
    const doc = docWith([BOX, { ...BOX, origin: [0, 60000, 0] }], { render: setup })
    const s = (await prepareScene(doc, options()))!
    expect([...s.soft!]).toEqual([0])
    expect(softParts(s.parts, s, doc.renderSetup, 0).size).toBe(0)
    expect(softParts(s.parts, s, { ...doc.renderSetup, edgeWidth: 0 }, 1e6).size).toBe(0)
  })

  it('un filo no multiplica los triángulos de una cara plana', async () => {
    const s = (await prepareScene(docWith([BOX]), options()))!
    expect(s.soft!.size).toBe(1)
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
