import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DocumentModel } from '../../core/document/DocumentModel'
import type { MaterialDef } from '../../core/materials/types'
import type { RenderSetup } from '../../core/render/setup'
import { noteRenderEdit, RENDER_IDLE, type RenderEditKind, type RenderStatus } from '../../store/render'
import { RenderSession } from './session'

/** La sesión con un motor de mentira: qué le pide y cuándo. */
function make(auto = false) {
  const doc = DocumentModel.createDefault()
  const calls: string[] = []
  const s = { auto, stale: false, status: { ...RENDER_IDLE, mode: 'live' } as RenderStatus }
  const session = new RenderSession({
    doc: () => doc,
    setup: () => doc.renderSetup,
    status: () => s.status,
    setStatus: (p) => Object.assign(s.status, p),
    saveCamera: () => {},
    cast: () => null,
    auto: () => s.auto,
    setStale: (on) => (s.stale = on),
    notify: () => {},
  })
  const engine = { setLook: () => calls.push('look'), dispose: () => {} }
  Object.assign(session, {
    engine,
    scene: { parts: [{}] },
    rev: doc.revision,
    catchUp: (k: RenderEditKind) => calls.push(k),
    live: () => {},
    rebuild: () => calls.push('rebuild'),
  })
  const edit = (kind: RenderEditKind, patch: Partial<RenderSetup>): void => {
    const from = doc.revision
    doc.setRenderSetup(patch)
    noteRenderEdit({ from, to: doc.revision, kind })
    session.sync()
  }
  return { session, doc, calls, s, edit }
}

beforeEach(() => {
  noteRenderEdit({ from: -1, to: -1, kind: 'look' }) // es uno por app: que no quede el del test anterior
  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('document', { createElement: () => ({ style: {}, remove: () => {} }) })
})
afterEach(() => vi.unstubAllGlobals())

describe('vista previa a pedido', () => {
  it('un cambio de la escena la deja vieja y no rehace nada hasta que se pide', () => {
    const { session, calls, s, edit } = make()
    edit('light', { lighting: 'night' })
    expect([calls, s.stale]).toEqual([[], true])
    session.update()
    expect([calls, s.stale]).toEqual([['light'], false])
  })
  it('la cámara y el revelado se ven al momento', () => {
    const { calls, s, edit } = make()
    edit('look', { exposure: 1 })
    edit('camera', { fStop: 4 })
    expect([calls, s.stale]).toEqual([['look', 'camera'], false])
  })
  it('mover la cámara no trae un cambio pendiente', () => {
    const { calls, s, edit } = make()
    edit('light', { lighting: 'night' })
    edit('camera', { fStop: 4 })
    expect([calls, s.stale]).toEqual([['camera'], true])
  })
  it('con Auto update se pone al día sola', () => {
    const { calls, s, edit } = make(true)
    edit('light', { lighting: 'night' })
    expect([calls, s.stale]).toEqual([['light'], false])
  })
  it('una pieza nueva rehace la escena, y sólo al pedirlo', () => {
    const { session, doc, calls } = make()
    doc.addEntity({ type: 'SOLID3D', layer: '0', props: { op: 'BOX', origin: [0, 0, 0], width: 1, depth: 1, height: 1 } })
    session.sync()
    expect(calls).toEqual([])
    session.update()
    expect(calls).toEqual(['rebuild'])
  })
  it('un valor que cambia cómo se apoya la textura vuelve a armar las piezas; los demás, no', () => {
    const { session, doc, calls, s } = make(true)
    const steel = { id: 'M', name: 'Steel' }
    doc.setMaterials([steel])
    Object.assign(session, { rev: doc.revision, scene: { parts: [{}], materials: new Map([['M', { ...steel }]]), images: new Map() }, preparer: { all: () => new Promise(() => {}) } })
    // El de verdad, no el que anota.
    delete (session as unknown as { catchUp?: unknown }).catchUp
    const change = (p: Partial<MaterialDef>): void => {
      const from = doc.revision
      doc.setMaterials([{ ...steel, ...p }])
      noteRenderEdit({ from, to: doc.revision, kind: 'material' })
      session.sync()
    }
    change({ roughness: 0.2 })
    expect(calls).toEqual([])
    change({ roughness: 0.2, finish: 'turned' })
    expect(calls).toEqual(['rebuild'])
    // El avance sólo cambia la textura.
    change({ roughness: 0.2, finish: 'turned', finishPitch: 0.4 })
    expect([calls, s.stale]).toEqual([['rebuild'], false])
  })
  it('la imagen final pedida mientras se arma la escena, o cuando llega una forma exacta, sigue siendo la final', async () => {
    vi.useFakeTimers()
    const { session, calls, s } = make()
    const inside = session as unknown as { preparing: boolean; outdated: boolean; solidsArrived(): void; coarse(): boolean; applyCamera(): void; engine: object }
    Object.assign(inside, { coarse: () => false, applyCamera: () => {}, rebuild: async () => void (calls.push('rebuild'), Object.assign(inside, { preparing: false, outdated: false })) })
    Object.assign(inside.engine, { pause: () => {}, setSize: () => {}, setTarget: () => calls.push('final') })
    inside.preparing = true
    await session.renderFinal()
    expect([calls, s.status.mode]).toEqual([['rebuild', 'final'], 'final'])
    // La forma llegó justo antes de apretar el botón: el aviso vence con la final ya en marcha.
    calls.length = 0
    s.status.mode = 'live'
    inside.solidsArrived()
    s.status.mode = 'final'
    await vi.advanceTimersByTimeAsync(500)
    expect([calls, s.status.mode]).toEqual([['rebuild', 'final'], 'final'])
    vi.useRealTimers()
  })
  it('el motor de respaldo limpia la vista previa una vez, al terminar; el de WebGPU, en cada parada', () => {
    const run = (kind: string): unknown[] => {
      const { session, s } = make()
      const asked: unknown[] = []
      const inside = session as unknown as { engine: object; live(): void; onProgress(p: object): void; keepStill(): void }
      delete (inside as { live?: unknown }).live
      inside.keepStill = () => {}
      Object.assign(inside, { still: {} })
      Object.assign(inside.engine, { kind, setTarget: (...a: unknown[]) => asked.push(a), pause: () => {} })
      inside.live()
      for (let i = 0; i < 3; i++) inside.onProgress({ stage: 'done', samples: 8, maxSamples: 8 })
      expect(s.status.stage).toBe('done')
      return asked
    }
    expect(run('webgl2')).toEqual([[8, false], [32, false], [128, true]])
    expect(run('webgpu')).toEqual([[8, true], [32, true], [128, true]])
  })
  it('una imagen final no se toca: queda vieja', () => {
    const { calls, s, edit } = make(true)
    s.status.mode = 'result'
    edit('camera', { fStop: 4 })
    expect([calls, s.stale]).toEqual([[], true])
  })
})
