import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DocumentModel } from '../../core/document/DocumentModel'
import type { RenderSetup } from '../../core/render/setup'
import { RENDER_IDLE, type RenderStatus } from '../../store/render'
import { RenderSession, type FilmJob } from './session'

/** Una animación con un motor de mentira: qué se rehace en cada cuadro y qué queda al cortarla. */
vi.mock('./convert', async (real) => ({
  ...(await real<typeof import('./convert')>()),
  needsDetail: () => false,
  prepareScene: async () => ({ parts: [{}], materials: new Map(), images: new Map(), bounds: { min: [-1, 0, -1], max: [1, 1, 1] }, metersPerUnit: 1, origin: [0, 0, 0] }),
}))
vi.mock('./images', () => ({ limitImages: () => {}, loadImages: async () => new Map(), loadSky: async () => undefined }))

function make() {
  const doc = DocumentModel.createDefault()
  const calls: string[] = []
  const status = { ...RENDER_IDLE } as RenderStatus
  const asks: number[] = []
  const session = new RenderSession({
    doc: () => doc,
    setup: () => doc.renderSetup,
    status: () => status,
    setStatus: (p) => {
      Object.assign(status, p)
      if (p.film?.ask) {
        asks.push(p.film.left!)
        queueMicrotask(() => session.continueFilm())
      }
    },
    saveCamera: () => {},
    cast: () => null,
    auto: () => false,
    setStale: () => {},
    notify: () => {},
  })
  const progress = (p: object): void => (session as unknown as { onProgress(x: object): void }).onProgress(p)
  const run = (): void => void setTimeout(() => (progress({ stage: 'rendering', samples: 1, maxSamples: 4 }), progress({ stage: 'done', samples: 4, maxSamples: 4 })), 0)
  const engine = {
    kind: 'webgl2',
    canvas: {},
    pause: () => {},
    setSize: () => {},
    setTarget: () => {},
    setScene: async () => (calls.push('scene'), run()),
    setCamera: () => (calls.push('camera'), run()),
    setLook: () => calls.push('look'),
    updateLighting: () => calls.push('light'),
    readPixels: async () => ({ width: 2, height: 2, data: new Uint8ClampedArray(16) }),
    dispose: () => {},
  }
  Object.assign(session, { engine, preparer: { all: async () => ({ maps: new Map(), env: {} }), dispose: () => {} } })
  const frames: number[] = []
  const camera = { position: [0, -5, 1] as [number, number, number], target: [0, 0, 0] as [number, number, number], focalLength: 50 }
  const job = (o: Partial<FilmJob> & { at?: (t: number) => Partial<RenderSetup> }): FilmJob => ({
    times: [0, 1, 2, 3],
    size: { width: 2, height: 2 },
    samples: 4,
    transparent: false,
    poseAt: () => '',
    show: async () => {},
    add: async () => void frames.push(frames.length),
    ...o,
    setupAt: (t) => ({ ...doc.renderSetup, camera, backdrop: 'none', ...o.at?.(t) }),
  })
  return { session, calls, status, frames, job, asks }
}

beforeEach(() => {
  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('ImageData', class {})
  vi.stubGlobal('document', { createElement: () => ({ style: {}, remove: () => {}, getContext: () => ({ putImageData: () => {} }) }) })
})
afterEach(() => vi.unstubAllGlobals())

describe('render de una animación', () => {
  it('si sólo se mueve la cámara, la escena se arma una vez', async () => {
    const { session, calls, job, frames } = make()
    expect(await session.renderFilm(job({ at: (t) => ({ camera: { position: [t, -5, 1], target: [0, 0, 0], focalLength: 50 } }) }))).toBe(4)
    expect([calls, frames.length]).toEqual([['scene', 'camera', 'camera', 'camera'], 4])
  })
  it('el sol rehace la luz; la exposición, sólo el revelado', async () => {
    const { session, calls, job } = make()
    await session.renderFilm(job({ times: [0, 1, 2], at: (t) => ({ lighting: 'sun', sunElevation: t === 0 ? 10 : 20, exposure: t === 2 ? 1 : 0 }) }))
    expect(calls).toEqual(['scene', 'light', 'camera', 'look', 'camera'])
  })
  it('las piezas que se mueven rehacen la escena; las que esperan quietas, no', async () => {
    const { session, calls, job } = make()
    const shown: number[] = []
    await session.renderFilm(job({ poseAt: (t) => String(Math.min(t, 1)), show: async (t) => void shown.push(t) }))
    expect(calls).toEqual(['scene', 'scene', 'camera', 'camera'])
    expect(shown.slice(-4)).toEqual([0, 1, 2, 3])
  })
  it('parar conserva los cuadros terminados', async () => {
    const { session, job, frames } = make()
    const done = await session.renderFilm(job({ add: async () => void (frames.push(1) === 2 && session.stopFilm()) }))
    expect([done, frames.length]).toEqual([2, 2])
  })
  it('si va a tardar, pregunta después del primer cuadro', async () => {
    const { session, job, asks } = make()
    let clock = 0
    const now = vi.spyOn(performance, 'now').mockImplementation(() => (clock += 30_000))
    expect(await session.renderFilm(job({}))).toBe(4)
    now.mockRestore()
    expect(asks).toHaveLength(1)
    expect(asks[0]).toBeGreaterThan(60)
  })
})
