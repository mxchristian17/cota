import { describe, expect, it } from 'vitest'
import { DocumentModel } from '../core/document/DocumentModel'
import type { AnimationDef, DocumentData, Entity, InsertProps, JointDef, SolidProps } from '../core/document/types'
import type { ViewState } from '../core/view'
import { affinePoint } from '../core/geom/affine'
import { insertMatrix, measureNewJoint } from '../core/assembly/joints'
import { ANIM_IDLE, createAnimationController, type AnimUiState } from './animation'

const solid = (id: string, props: SolidProps): Entity => ({ id, type: 'SOLID3D', layer: '0', props }) as Entity

/** Bisagra: base fija y palanca (60 de largo) apoyada en su cara de arriba con el eje en (20,20,10); punta en (80,20,10). */
function setup(opts: { viewport?: boolean; webm?: boolean } = {}) {
  const doc = DocumentModel.createDefault()
  doc.setBlock({ name: 'Base', entities: [solid('b1', { op: 'BOX', origin: [0, 0, 0], width: 40, depth: 40, height: 10 })] })
  doc.setBlock({ name: 'Lever', entities: [solid('l1', { op: 'BOX', origin: [0, -5, 0], width: 60, depth: 10, height: 5 })] })
  const base = doc.addEntity({ type: 'INSERT', layer: '0', props: { name: 'Base', position: [0, 0, 0], scale: [1, 1, 1], rotation: 0 } }).id
  const lever = doc.addEntity({ type: 'INSERT', layer: '0', props: { name: 'Lever', position: [20, 20, 10], scale: [1, 1, 1], rotation: 0 } }).id
  const j: JointDef = measureNewJoint(doc, {
    id: 'J1',
    name: 'Revolute1',
    type: 'revolute',
    a: { id: lever, ref: { kind: 'plane', o: [0, 0, 0], z: [0, 0, -1], at: [0, 0, 0] } },
    b: { id: base, ref: { kind: 'plane', o: [20, 20, 10], z: [0, 0, 1], at: [20, 20, 10] } },
  })
  doc.setJoints([j])
  doc.setGrounded([base])
  const anim: AnimationDef = {
    id: 'A1',
    name: 'Open',
    duration: 2,
    fps: 10,
    tracks: [
      { kind: 'joint', joint: 'J1', dof: 'angle', keys: [{ t: 0, v: j.angle ?? 0 }, { t: 2, v: (j.angle ?? 0) + Math.PI / 2 }] },
      { kind: 'orbit', keys: [{ t: 0, v: 0 }, { t: 2, v: Math.PI }] },
    ],
  }
  doc.setAnimations([anim])

  let ui: AnimUiState = { ...ANIM_IDLE, id: 'A1' }
  const undo: DocumentData[] = []
  const prints: string[] = []
  let savedRev = doc.revision
  let clock = 0
  const queue = new Map<number, (now: number) => void>()
  let nextId = 1
  const cam: { now: ViewState; restored: ViewState[] } = { now: { target: [0, 0, 0], az: 0.1, el: 0.2, radius: 100 }, restored: [] }
  /** Video: lo que se capturó (punta y cámara de cada cuadro), el tamaño, lo descargado y cuándo esperar los sólidos. */
  const video = {
    capturing: null as { width: number; height: number } | null,
    ended: 0,
    frames: [] as { tip: number[]; az: number }[],
    added: 0,
    sizes: [] as { width: number; height: number }[],
    cancelled: 0,
    downloads: [] as { name: string; type: string }[],
    /** Si está, cada espera de los sólidos queda pendiente hasta que se la suelta. */
    hold: null as null | (() => void)[],
  }
  const canvas = {} as HTMLCanvasElement
  const viewport = {
    getCamera: () => structuredClone(cam.now),
    setCamera: (s: ViewState) => (cam.now = structuredClone(s)),
    restoreView: (s: ViewState) => {
      cam.restored.push(structuredClone(cam.now))
      cam.now = structuredClone(s)
    },
    viewSize: () => ({ width: 301, height: 201 }),
    beginCapture: (width: number, height: number) => {
      video.capturing = { width, height }
      return canvas
    },
    captureFrame: () => {
      expect(video.capturing).not.toBeNull()
      video.frames.push({ tip: tip(), az: cam.now.az })
    },
    endCapture: () => {
      video.capturing = null
      video.ended++
    },
  }
  let changed = 0
  const ctl = createAnimationController({
    doc,
    viewport: () => (opts.viewport === false ? null : viewport),
    shotView: () => null,
    print: (l) => prints.push(l),
    state: () => ui,
    update: (patch) => (ui = { ...ui, ...patch }),
    changed: () => changed++,
    pushUndo: () => undo.push(doc.toJSON()),
    isClean: () => doc.revision === savedRev,
    markClean: () => (savedRev = doc.revision),
    frame: (cb) => {
      queue.set(nextId, cb)
      return nextId++
    },
    cancelFrame: (id) => queue.delete(id),
    now: () => clock,
    drawingName: () => 'banco.cota',
    canRecordWebm: () => opts.webm ?? true,
    videoSink: (format, size) => {
      video.sizes.push(size)
      return {
        add: async (c) => {
          expect(c).toBe(canvas)
          video.added++
        },
        finish: async () => new Blob(['x'], { type: format === 'gif' ? 'image/gif' : 'video/webm' }),
        cancel: () => video.cancelled++,
        late: () => (format === 'webm' ? 2 : 0),
      }
    },
    waitSolids: () => new Promise<void>((resolve) => (video.hold ? video.hold.push(resolve) : resolve())),
    download: (blob, name) => video.downloads.push({ name, type: blob.type }),
  })
  /** Avanza el reloj `ms` y corre el cuadro pendiente. */
  const advance = (ms: number) => {
    clock += ms
    const [[id, cb]] = [...queue.entries()]
    queue.delete(id)
    cb(clock)
  }
  function tip() {
    return affinePoint(insertMatrix(doc.getEntity(lever)!.props as InsertProps), [60, 0, 0]).map((v) => Math.round(v * 1e6) / 1e6)
  }
  return {
    doc,
    ctl,
    ui: () => ui,
    setUi: (patch: Partial<AnimUiState>) => (ui = { ...ui, ...patch }),
    undo,
    prints,
    cam,
    tip,
    advance,
    queue,
    isClean: () => doc.revision === savedRev,
    changed: () => changed,
    video,
  }
}

/** Deja correr las promesas pendientes. */
const flush = () => new Promise((r) => setTimeout(r, 0))

const close = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 6))
/** Punta de la palanca girada `deg` grados (antihorario) desde su posición de partida. */
const at = (deg: number) => [20 + 60 * Math.cos((deg * Math.PI) / 180), 20 + 60 * Math.sin((deg * Math.PI) / 180), 10]

describe('reproducción de animaciones', () => {
  it('ir a un instante mueve pieza y cámara sin pasos de deshacer; Stop las vuelve y el dibujo sigue guardado', () => {
    const s = setup()
    close(s.tip(), at(0))
    s.ctl.seek(1) // 45°
    expect(s.ui()).toMatchObject({ t: 1, previewing: true, playing: false })
    close(s.tip(), at(45))
    expect(s.cam.now.az).toBeCloseTo(0.1 + Math.PI / 2, 12)
    expect(s.undo).toHaveLength(0)
    expect(s.isClean()).toBe(false) // la revisión cambió mientras se ve la animación…
    s.ctl.seek(9) // se limita a la duración
    expect(s.ui().t).toBe(2)
    close(s.tip(), at(90))
    s.ctl.stop()
    close(s.tip(), at(0))
    expect(s.cam.now).toEqual({ target: [0, 0, 0], az: 0.1, el: 0.2, radius: 100 })
    expect(s.ui()).toMatchObject({ previewing: false, t: 0 })
    expect(s.isClean()).toBe(true) // …y al detener vuelve a estar guardado
    expect(s.undo).toHaveLength(0)
    expect(s.ctl.active()).toBe(false)
    expect(s.ctl.lastShown()).toEqual({ id: 'A1', t: 2 })
  })

  it('mover sólo la cámara no toca el dibujo', () => {
    const s = setup()
    s.doc.setAnimations(s.doc.animations.map((a) => ({ ...a, tracks: a.tracks.filter((t) => t.kind === 'orbit') })))
    const rev = s.doc.revision
    s.ctl.seek(1)
    expect(s.cam.now.az).not.toBe(0.1)
    s.ctl.stop()
    expect(s.doc.revision).toBe(rev)
  })

  it('cambiar el dibujo con un cuadro a la vista lo cambia en su base, sigue en el cuadro y queda sin guardar', () => {
    const s = setup()
    s.ctl.seek(1)
    s.ctl.during(() => {
      close(s.tip(), at(0))
      s.doc.setRenderSetup({ exposure: 1 })
    })
    close(s.tip(), at(45))
    expect(s.ui()).toMatchObject({ t: 1, previewing: true })
    s.ctl.stop()
    close(s.tip(), at(0))
    expect(s.isClean()).toBe(false)
  })

  it('Play avanza con el reloj, se pausa al final o vuelve a empezar con Loop', () => {
    const s = setup()
    s.ctl.play()
    expect(s.ui().playing).toBe(true)
    s.advance(500)
    expect(s.ui().t).toBeCloseTo(0.5, 9)
    s.advance(2000)
    expect(s.ui()).toMatchObject({ t: 2, playing: false })
    expect(s.queue.size).toBe(0)
    s.ctl.play() // desde el final: vuelve a empezar
    expect(s.ui().t).toBe(0)
    s.setUi({ loop: true })
    s.advance(2500)
    expect(s.ui()).toMatchObject({ t: 0, playing: true })
    s.advance(300)
    expect(s.ui().t).toBeCloseTo(0.3, 9)
    s.ctl.pause()
    expect(s.ui().playing).toBe(false)
    expect(s.queue.size).toBe(0)
    s.ctl.interrupt() // un comando: termina la vista previa
    expect(s.ui().previewing).toBe(false)
    close(s.tip(), at(0))
  })

  it('Keep frame deja el cuadro como un paso de deshacer con el dibujo de antes; la cámara, un cambio de vista', () => {
    const s = setup()
    const before = s.doc.toJSON()
    s.ctl.seek(2)
    expect(s.ctl.keep()).toBe(true)
    expect(s.undo).toHaveLength(1)
    expect(s.undo[0].entities).toEqual(before.entities)
    expect(s.undo[0].joints).toEqual(before.joints)
    close(s.tip(), at(90))
    expect(s.doc.joints[0].angle).toBeCloseTo((before.joints![0].angle ?? 0) + Math.PI / 2, 12)
    expect(s.cam.restored).toEqual([{ target: [0, 0, 0], az: 0.1, el: 0.2, radius: 100 }])
    expect(s.cam.now.az).toBeCloseTo(0.1 + Math.PI, 12)
    expect(s.ui().previewing).toBe(false)
    expect(s.isClean()).toBe(false)
    expect(s.prints.at(-1)).toBe('Animation Open: the frame at 2 s is now the drawing (joint values and positions; undo brings back the previous state).')
    expect(s.ctl.keep()).toBe(false) // sin vista previa no hay cuadro que dejar
  })

  it('editar durante la vista previa: el paso de deshacer guarda el dibujo real y la vista sigue en el mismo instante', () => {
    const s = setup()
    const before = s.doc.toJSON()
    s.ctl.seek(1)
    const a = s.doc.animations[0]
    s.ctl.edit([{ ...a, tracks: a.tracks.slice(0, 1) }]) // sin la órbita
    expect(s.undo).toHaveLength(1)
    expect(s.undo[0].entities).toEqual(before.entities)
    expect(s.ui()).toMatchObject({ previewing: true, t: 1 })
    expect(s.cam.now.az).toBe(0.1)
    s.ctl.edit([]) // borrar la animación que se ve termina la vista previa
    expect(s.ui().previewing).toBe(false)
    close(s.tip(), at(0))
    s.ctl.edit([a]) // sin vista previa: sólo el paso de deshacer
    expect(s.undo).toHaveLength(3)
    expect(s.ui().previewing).toBe(false)
    s.ctl.select('nope')
    s.ctl.seek(1)
    s.ctl.play()
    expect(s.ui().previewing).toBe(false)
  })

  it('una unión en conflicto se avisa una vez y la reproducción sigue; sin vista del modelo la cámara no se toca', () => {
    const s = setup({ viewport: false })
    const j = s.doc.joints[0]
    s.doc.setJoints([j, { ...j, id: 'J2', name: 'Distance1', type: 'distance', offset: 50 }])
    s.ctl.play()
    s.advance(100)
    s.advance(100)
    // Tres cuadros en conflicto: un aviso por unión, no por cuadro.
    const warned = s.prints.filter((l) => l.includes('cannot be met'))
    expect(warned.length).toBeGreaterThan(0)
    expect(warned).toHaveLength(s.ui().conflicts.length)
    expect(warned[0]).toMatch(/^Animation Open: joint (Revolute1|Distance1) cannot be met at 0 s \(playback continues\)\.$/)
    expect(s.ui().playing).toBe(true)
    expect(s.cam.now.az).toBe(0.1)
    s.ctl.stop()
    expect(s.changed()).toBe(1)
  })

  it('exportar arma cada cuadro desde la base, del tamaño de la vista (par) y lo descarga; después todo vuelve', async () => {
    const s = setup()
    const before = s.doc.toJSON()
    expect(await s.ctl.exportVideo({ format: 'gif' })).toBe(true)
    // 2 s a 10 cuadros/s: 21 cuadros, del 0° al 90° y la órbita de 0 a 180°.
    expect(s.video.frames).toHaveLength(21)
    expect(s.video.added).toBe(21)
    close(s.video.frames[0].tip, at(0))
    close(s.video.frames[10].tip, at(45))
    close(s.video.frames[20].tip, at(90))
    expect(s.video.frames[20].az).toBeCloseTo(0.1 + Math.PI, 12)
    expect(s.video.sizes).toEqual([{ width: 300, height: 200 }])
    expect(s.video.downloads).toEqual([{ name: 'banco-Open.gif', type: 'image/gif' }])
    expect(s.video.ended).toBe(1)
    close(s.tip(), at(0))
    expect(s.cam.now).toEqual({ target: [0, 0, 0], az: 0.1, el: 0.2, radius: 100 })
    expect(s.doc.toJSON().entities).toEqual(before.entities)
    expect(s.undo).toHaveLength(0)
    expect(s.isClean()).toBe(true)
    expect(s.ui()).toMatchObject({ exporting: null, previewing: false, message: 'Animation Open: exported "banco-Open.gif" (21 frames, 300×200).' })
    // Con tamaño elegido.
    expect(await s.ctl.exportVideo({ format: 'webm', size: { width: 640, height: 480 } })).toBe(true)
    expect(s.video.sizes[1]).toEqual({ width: 640, height: 480 })
    expect(s.video.downloads[1]).toEqual({ name: 'banco-Open.webm', type: 'video/webm' })
    expect(s.ui().message).toBe(
      'Animation Open: exported "banco-Open.webm" (21 frames, 640×480). 2 frame(s) took longer than 1/10 s to draw and last longer in the video (GIF keeps the exact timing).',
    )
  })

  it('sin WebM avisa y ofrece GIF; sin la vista del modelo no exporta', async () => {
    const s = setup({ webm: false })
    expect(await s.ctl.exportVideo({ format: 'webm' })).toBe(false)
    expect(s.ui().message).toBe('This browser cannot record WebM video: export it as GIF instead.')
    expect(s.video.frames).toHaveLength(0)
    expect(s.ui().previewing).toBe(false)
    const n = setup({ viewport: false })
    expect(await n.ctl.exportVideo({ format: 'gif' })).toBe(false)
    expect(n.prints.at(-1)).toBe('Video export needs the model view: switch to the Model tab and try again.')
  })

  it('un comando corta la exportación: la vista se libera enseguida, no se descarga y las piezas vuelven', async () => {
    const s = setup()
    s.video.hold = []
    const done = s.ctl.exportVideo({ format: 'gif' })
    await flush()
    s.video.hold.shift()!()
    await flush()
    expect(s.ui().exporting).toEqual({ done: 1, total: 21 })
    // Mientras exporta no se reproduce ni se mueve el instante.
    const t = s.ui().t
    s.ctl.play()
    s.ctl.seek(0.3)
    expect(s.ui()).toMatchObject({ playing: false, t })
    expect(s.ctl.keep()).toBe(false)
    s.ctl.interrupt()
    expect(s.video.capturing).toBeNull()
    expect(s.ui().previewing).toBe(false)
    close(s.tip(), at(0))
    s.video.hold.shift()!()
    expect(await done).toBe(false)
    expect(s.video.frames).toHaveLength(1)
    expect(s.video.cancelled).toBe(1)
    expect(s.video.downloads).toHaveLength(0)
    expect(s.video.ended).toBe(1)
    expect(s.ui()).toMatchObject({ exporting: null, message: 'Animation Open: video export cancelled.' })
    expect(s.undo).toHaveLength(0)
    expect(s.isClean()).toBe(true)
    // Cancel desde el panel.
    s.video.hold = []
    const again = s.ctl.exportVideo({ format: 'gif' })
    await flush()
    s.ctl.cancelExport()
    s.video.hold.shift()!()
    expect(await again).toBe(false)
    expect(s.video.downloads).toHaveLength(0)
    close(s.tip(), at(0))
  })
})
