import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useStore } from '../../store/store'
import { RENDER_IDLE, useRender, type Placing, type RenderStatus, type ScenePick } from '../../store/render'
import { deviceBudget } from '../../render/realistic/budget'
import { RenderSession } from '../../render/realistic/session'
import { attachOrbit } from '../../render/realistic/orbitControls'
import { cameraFromView, eyeOfView } from '../../core/render/lens'
import { sub, unit } from '../../render/scene/handles'
import type { Viewport } from '../../render/Viewport'
import { MODEL_TAB } from '../../core/document/DocumentModel'
import { UiIcon } from '../uiIcons'
import { addCamera, dropOn, patchCamera, pickAt, pickNothing, pickSimilar, removeCamera, removeLight, saveFile, setSetup, importEnvironment, isHdr, type Touched } from './actions'
import { duration } from '../../core/animation/film'
import { AnimationSettings } from './AnimationSettings'
import { openTimeline, renderAnimation, shotNow, type View } from './animation'
import { MenuButton } from './controls'
import { MaterialEditor } from './MaterialEditor'
import { dragged, MaterialLibrary } from './MaterialLibrary'
import { ScenePanel } from './ScenePanel'
import { CameraPanel, EnvironmentPanel, ImagePanel, LampPanel } from './SetupPanels'
import { Timeline } from './Timeline'
import { RenderAgent } from '../AgentPanel'
import { CLICK } from './touch'
import { offerControl, type RenderControl } from './control'
import { useSceneViewport } from './useSceneViewport'

/** Qué está haciendo el motor, en palabras. */
export function statusText(s: RenderStatus): string {
  if (s.stage === 'idle') return ''
  if (s.mode === 'film' && s.film && s.stage !== 'error') return filmText(s)
  if (s.stage === 'loading') return 'Starting the render engine…'
  if (s.stage === 'empty') return 'Nothing to render'
  if (s.stage === 'error') return 'Could not render'
  if (s.stage === 'heavy') return 'Too large for this device'
  if (s.stage === 'preparing') return `Preparing the model… ${Math.round(100 * s.prepared)}%`
  if (s.stage === 'building') return 'Preparing the model…'
  if (s.stage === 'compiling') return 'Preparing the materials…'
  if (s.stage === 'denoising') return 'Cleaning the noise…'
  if (s.mode === 'result' && s.film) return s.film.done < s.film.total ? `Animation saved with ${s.film.done} of ${s.film.total} frames` : 'Animation ready'
  if (s.mode === 'result') return `Image ready (${duration(s.seconds)})`
  if (s.paused) return s.mode === 'final' ? 'Paused' : 'Preview stopped'
  if (s.mode === 'final') {
    const left = s.samples > 2 ? (s.seconds / s.samples) * (s.maxSamples - s.samples) : 0
    return `Rendering ${Math.floor((100 * s.samples) / Math.max(1, s.maxSamples))}%${left > 1 ? `, about ${duration(left)} left` : ''}`
  }
  return s.stage === 'done' ? 'Preview ready' : 'Preview, getting sharper'
}
function filmText(s: RenderStatus): string {
  const { done, total, left, ask } = s.film!
  if (ask) return 'First frame ready'
  if (s.paused) return `Paused at frame ${done + 1} of ${total}`
  return `Frame ${Math.min(total, done + 1)} of ${total}${left && left > 1 ? `, about ${duration(left)} left` : ''}`
}

/** Pantalla angosta: una sola columna, con la escena, los materiales y los ajustes de a uno. */
const NARROW = '(max-width: 820px), (max-height: 480px)'
function useNarrow(): boolean {
  const [on, setOn] = useState(() => window.matchMedia(NARROW).matches)
  useEffect(() => {
    const m = window.matchMedia(NARROW)
    const read = (): void => setOn(m.matches)
    m.addEventListener('change', read)
    return () => m.removeEventListener('change', read)
  }, [])
  return on
}

/** Vista de render a pantalla entera: la escena a la izquierda, el modelo o la imagen en el centro, ajustar a la derecha. */
export function RenderView() {
  const open = useRender((s) => s.open)
  if (!open) return null
  return createPortal(<Workspace />, document.body)
}

type Sheet = 'scene' | 'material' | 'settings' | 'animation'
const SHEETS: Array<[Sheet, string]> = [
  ['scene', 'Scene'],
  ['material', 'Materials'],
  ['settings', 'Settings'],
  ['animation', 'Animation'],
]

function Workspace() {
  const { view, pick, placing, looking, focusing, stale } = useRender()
  const status = useRender((s) => s.status)
  const { hide, set, setPick } = useRender.getState()
  const version = useStore((s) => s.version)
  const selection = useStore((s) => s.selection)
  const doc = useStore((s) => s.doc)
  const docName = useStore((s) => s.docName)
  const [session, setSession] = useState<RenderSession | null>(null)
  /** En pantallas angostas: qué se ve abajo. */
  const [sheet, setSheet] = useState<Sheet>('scene')
  const narrow = useNarrow()
  const stage = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const pip = useRef<HTMLCanvasElement>(null)
  const { layer, viewport } = useSceneViewport(stage)
  const setup = doc.renderSetup
  const timeline = useRender((s) => s.timeline)
  const agent = useRender((s) => s.agent)
  const filming = status.mode === 'film'

  useEffect(() => root.current?.focus(), [])
  // El motor vive mientras haya una imagen: se suelta al cerrar la vista.
  const live = useRef<RenderSession | null>(null)
  useEffect(() => () => live.current?.dispose(), [])

  /** El motor, encendido la primera vez que se pide una imagen. */
  const engine = async (idle = false): Promise<{ session: RenderSession; isNew: boolean } | null> => {
    set({ view: 'image', placing: null, focusing: false })
    if (live.current) return { session: live.current, isNew: false }
    // El marco tiene que estar a la vista: de ahí sale el tamaño de la imagen.
    await new Promise((r) => requestAnimationFrame(() => r(null)))
    if (live.current || !frame.current) return null
    const s = new RenderSession({
      doc: () => useStore.getState().doc,
      setup: () => useStore.getState().animSetup(),
      status: () => useRender.getState().status,
      setStatus: (p) => useRender.getState().setStatus(p),
      saveCamera: (c) => setSetup('camera', { camera: c }, false, null),
      cast: (o, d) => useStore.getState().activeViewport?.castRay(o, d) ?? null,
      auto: () => useRender.getState().auto,
      setStale: (on) => useRender.getState().set({ stale: on }),
      notify: (m) => useStore.getState().notify(m),
    })
    live.current = s
    setSession(s)
    await s.start(frame.current, idle)
    return live.current === s ? { session: s, isNew: true } : null
  }
  const drop = (): void => {
    live.current?.dispose()
    live.current = null
    setSession(null)
    useRender.getState().setStatus(RENDER_IDLE)
    set({ stale: false })
  }
  /** Sin ninguna cámara, la imagen sale como se está viendo el modelo. */
  const prepare = (): void => {
    layer?.flush()
    if (!useStore.getState().doc.renderSetup.cameras.length) cameraHere()
    set({ looking: null })
  }
  /** Lo que se ve ahora, como cámara: con la lente de la animación, si se la está mirando. */
  const viewNow = (): View | null => {
    if (!viewport) return null
    const { width, height } = useStore.getState().doc.renderSetup
    const v = viewport.getCamera()
    const eye = eyeOfView(v)
    const shot = shotNow()
    if (shot) return { position: eye, target: v.target, focalLength: shot.focalLength }
    return cameraFromView({ target: v.target, back: unit(sub(eye, v.target)), distance: v.radius, height: v.radius, fov: v.mode === 'persp' ? 50 : null }, width / height)
  }
  const cameraHere = (): void => {
    const v = viewNow()
    if (v) setPick({ kind: 'camera', id: addCamera(v) })
  }
  const preview = async (): Promise<void> => {
    prepare()
    const e = await engine()
    if (!e || e.isNew) return
    e.session.pause(false)
    if (useRender.getState().stale || useRender.getState().status.mode !== 'live') e.session.backToPreview()
  }
  const renderImage = async (): Promise<void> => {
    prepare()
    await (await engine())?.session.renderFinal()
  }
  const renderFilm = async (): Promise<void> => {
    prepare()
    useStore.getState().animStop()
    pickNothing()
    setPick({ kind: 'animation' })
    const e = await engine(true)
    if (e && !(await renderAnimation(e.session, docName))) toScene()
  }
  const toScene = (): void => {
    set({ view: 'scene' })
    const s = useRender.getState().status
    if (s.mode === 'final' || !live.current) return
    // En un celular el motor pesa más que el dibujo: se suelta, y la próxima imagen lo vuelve a encender.
    if (deviceBudget().kind === 'phone') drop()
    else if (s.mode === 'live') live.current.pause(true)
  }
  // Lo que pueden pedir los agentes: siempre con las funciones del último dibujado.
  const rested = useRef(false)
  const control = useRef<RenderControl | null>(null)
  control.current = {
    image: renderImage,
    film: renderFilm,
    savePng: () => saveImage(live.current, docName),
    cancel: () => {
      if (useRender.getState().status.mode === 'film') live.current?.stopFilm()
      else if (useRender.getState().status.mode === 'final') live.current?.backToPreview()
    },
    rest: () => {
      const s = useRender.getState().status
      rested.current = !!live.current && s.mode === 'live' && !s.paused
      if (live.current && deviceBudget().kind === 'phone') {
        if (s.mode === 'result') return false
        drop()
        set({ view: 'scene' })
      } else if (rested.current) live.current?.pause(true)
      return true
    },
    resume: () => {
      if (rested.current && live.current && useRender.getState().view === 'image') live.current.pause(false)
      rested.current = false
    },
  }
  const ready = !!layer
  useEffect(() => {
    const c = (): RenderControl => control.current!
    return ready ? offerControl({ image: () => c().image(), film: () => c().film(), savePng: () => c().savePng(), cancel: () => c().cancel(), rest: () => c().rest(), resume: () => c().resume() }) : undefined
  }, [ready])

  const toModel = (): void => {
    layer?.flush()
    hide()
    if (useStore.getState().doc.activeLayout) useStore.getState().setActiveTab(MODEL_TAB)
  }

  // El marco de la imagen: lo más grande que entra, con la proporción de la imagen final.
  const { width, height } = setup
  const fit = useCallback(() => {
    const [b, f] = [stage.current, frame.current]
    if (!b || !f) return
    const a = width / height
    const m = window.matchMedia('(max-width: 820px)').matches ? 0 : 32
    const w = Math.max(40, Math.min(b.clientWidth - m, (b.clientHeight - m) * a))
    f.style.width = `${Math.floor(w)}px`
    f.style.height = `${Math.floor(w / a)}px`
  }, [width, height])
  useLayoutEffect(fit, [fit, view])
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined
    const ro = new ResizeObserver(() => {
      fit()
      clearTimeout(t)
      t = setTimeout(() => live.current?.resize(), 250)
    })
    ro.observe(stage.current!)
    return () => {
      clearTimeout(t)
      ro.disconnect()
    }
  }, [fit])

  useEffect(() => session?.sync(), [version, session])
  // Con la imagen a la vista, un cuadro de la animación es otra escena. Reproducirla se ve en el modelo.
  const frameAt = useStore((s) => (view === 'image' && !filming && s.anim.previewing ? s.anim.t : -1))
  useEffect(() => {
    if (view === 'image') session?.retime()
  }, [view, frameAt, session])
  const auto = useRender((s) => s.auto)
  useEffect(() => {
    if (auto && useRender.getState().stale && useRender.getState().status.mode === 'live') live.current?.update()
  }, [auto])

  // La capa de cámaras y luces, al día con el dibujo y con lo que se elige.
  useEffect(() => {
    if (!layer) return
    layer.pip = pip.current
    layer.refresh()
  })
  // Elegir piezas abre sus materiales.
  const faces = useRender((s) => s.faces)
  const picked = selection.length + faces.length > 0
  useEffect(() => {
    if (!picked) return
    setPick({ kind: 'material' })
    setSheet('material')
  }, [selection, faces, picked, setPick])

  // Navegación y selección sobre la imagen.
  useEffect(() => {
    const f = frame.current
    if (!session || !f) return
    return attachOrbit(f, {
      orbit: () => session.orbit(),
      // La cámara de una animación la llevan sus cuadros clave.
      move: (o, end) => !shotNow() && useRender.getState().status.mode !== 'film' && session.moveCamera(o, end),
      viewHeight: () => session.viewHeight(),
      click: (x, y, remove) => {
        const h = session.pieceAt(x / f.clientWidth, y / f.clientHeight)
        if (!useRender.getState().focusing) return pickAt(h, remove)
        const id = useStore.getState().doc.renderSetup.activeCamera
        if (!h || !id) return
        patchCamera(id, { focus: h.point })
        useRender.getState().set({ focusing: false })
      },
    })
  }, [session])

  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement)?.tagName ?? '') && (e.target as HTMLInputElement).type !== 'range'
      const mod = e.ctrlKey || e.metaKey
      const r = useRender.getState()
      // Mientras se renderiza una animación el dibujo no cambia.
      if (r.status.mode === 'film' && !typing) {
        if (mod || e.key === 'Delete' || e.key === 'Backspace') e.preventDefault()
      } else if (mod && /^[zy]$/i.test(e.key) && !typing) {
        e.preventDefault()
        if (e.key.toLowerCase() === 'y' || e.shiftKey) useStore.getState().redo()
        else useStore.getState().undo()
      } else if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault()
        void useStore.getState().saveDocument()
      } else if (e.key === 'Escape' && !typing) {
        if (layer?.cancel()) return
        if (r.mapPick) r.set({ mapPick: null })
        else if (r.placing || r.focusing) r.set({ placing: null, focusing: false })
        else if (r.looking) r.set({ looking: null })
        else pickNothing()
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && !typing && 'id' in r.pick) {
        if (r.pick.kind === 'camera') removeCamera(r.pick.id)
        else removeLight(r.pick.id)
        r.setPick({ kind: 'environment' })
      }
      // El dibujo de atrás no recibe teclas mientras está el render. En `document`: React ya atendió las de los campos.
      e.stopImmediatePropagation()
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [layer])

  // Soltar un material sobre una pieza, en el modelo o en la imagen.
  useEffect(() => (viewport ? acceptMaterial(viewport.host, (x, y) => viewport.surfaceAt(x, y) ?? flatAt(viewport.pickAt(x, y))) : undefined), [viewport])
  useEffect(() => {
    const f = frame.current
    if (!session || !f) return
    return acceptMaterial(f, (x, y) => {
      const r = f.getBoundingClientRect()
      return session.pieceAt((x - r.left) / r.width, (y - r.top) / r.height)
    })
  }, [session])

  const openSettings = (): void => {
    const { kind } = useRender.getState().pick
    setSheet(kind === 'material' || kind === 'animation' ? kind : 'settings')
  }
  /** Cada sección muestra lo suyo: en Settings, lo último que se eligió de la escena. */
  const last = useRef<ScenePick>({ kind: 'environment' })
  if (pick.kind !== 'material' && pick.kind !== 'animation') last.current = pick
  const openSheet = (id: Sheet): void => {
    setSheet(id)
    if (id === 'animation') return openTimeline()
    if (id === 'material') setPick({ kind: 'material' })
    else if (id === 'settings') setPick(last.current)
  }
  const cam = pick.kind === 'camera' ? setup.cameras.find((c) => c.id === pick.id) : undefined
  const waiting = !(filming && status.film?.done) && (status.stage === 'loading' || status.stage === 'preparing' || (status.samples === 0 && (status.stage === 'building' || status.stage === 'compiling')))
  const lock = filming ? { inert: true } : {}
  return (
    <div className="rv" role="region" aria-label="Render" tabIndex={-1} ref={root} data-view={view} data-sheet={sheet} data-time={timeline && !narrow ? '' : undefined} data-agent={agent ? '' : undefined} data-testid="render-view">
      <header className="rv-bar">
        <button className="btn rv-back" onClick={toModel} aria-label="Back to the model" data-testid="render-close">
          <UiIcon name="chevron-right" size={14} /> <span>Model</span>
        </button>
        <h1>Render</h1>
        <span className="rv-doc">{docName}</span>
        <div className="rv-views" role="group" aria-label="What to show">
          <button aria-pressed={view === 'scene'} disabled={filming} onClick={toScene} data-testid="view-scene">Scene</button>
          <button aria-pressed={view === 'image'} onClick={() => void (session ? (set({ view: 'image', placing: null, focusing: false }), status.mode === 'live' && session.pause(false)) : preview())} data-testid="view-image">Image</button>
        </div>
        <Status session={session} />
        <button className="btn rv-agent-btn" aria-pressed={agent} onClick={() => set({ agent: !agent })} title="Ask the agent for materials, light, cameras or an image" aria-label="Agent" data-testid="render-agent">
          <UiIcon name="agent" /> <span>Agent</span>
        </button>
        <Finish session={session} docName={docName} onPreview={preview} onRender={renderImage} onFilm={renderFilm} />
      </header>

      {!narrow && (
        <aside className="rv-left" aria-label="Scene and materials" {...lock}>
          <ScenePanel onOpen={openSettings} onView={cameraHere} />
          <MaterialLibrary />
        </aside>
      )}

      <main className="rv-stage" ref={stage}>
        {view === 'scene' && (
          <div className="rv-hud">
            <SceneBar viewport={viewport} count={faces.length || selection.length} />
            <figure className="rv-pip" hidden={!cam || looking === cam.id} data-testid="camera-pip">
              <canvas ref={pip} style={{ aspectRatio: `${width} / ${height}` }} />
              <figcaption>
                <span>{cam?.name}</span>
                <button className="btn btn-sm" onClick={() => cam && set({ looking: cam.id })} data-testid="pip-look">Look through</button>
              </figcaption>
            </figure>
          </div>
        )}
        <div className={`rv-frame${focusing ? ' is-focusing' : ''}`} hidden={view !== 'image'}>
          <div className="rv-frame-in" ref={frame} data-testid="render-frame" />
          {stale && !waiting && !status.film && <Stale session={session} />}
          <Film session={session} />
          {status.stage === 'empty' && (
            <div className="rv-over" data-testid="render-empty">
              <h2>There is nothing to render yet</h2>
              <p>The render shows solids, meshes and blocks that contain them. Draw one with BOX, CYLINDER or EXTRUDE, or open a drawing that has them.</p>
              <button className="btn primary" onClick={toModel}>Back to the model</button>
            </div>
          )}
          {status.stage === 'error' && (
            <div className="rv-over" data-testid="render-error">
              <h2>This computer could not render</h2>
              <p>{status.message}</p>
              <button className="btn primary" onClick={() => (drop(), set({ view: 'scene' }))}>Back to the scene</button>
            </div>
          )}
          {status.stage === 'heavy' && (
            <div className="rv-over" data-testid="render-heavy">
              <h2>This drawing is large for this device</h2>
              <p>It has {status.message}, and the browser could close while rendering. Save your drawing first, turn off layers you don't need, or render it on a computer.</p>
              <div className="rv-over-actions">
                <button className="btn primary" onClick={() => (drop(), set({ view: 'scene' }))}>Back to the scene</button>
                <button className="btn" onClick={() => session?.renderAnyway()} data-testid="render-anyway">Render anyway</button>
              </div>
            </div>
          )}
          {waiting && (
            <div className="rv-wait" role="status">
              <span className="rv-spin" aria-hidden="true" />
              {statusText(status)}
              {status.stage === 'compiling' && <small>Only the first time takes this long.</small>}
            </div>
          )}
        </div>
      </main>
      <Notice />

      <aside className="rv-right" aria-label="Settings" {...lock}>
        {narrow && (
          <nav className="rv-tabs" role="tablist" aria-label="Panels">
            {SHEETS.map(([id, label]) => (
              <button key={id} role="tab" aria-selected={sheet === id} className={sheet === id ? 'is-on' : ''} onClick={() => openSheet(id)} data-testid={`sheet-${id}`}>
                {label}
              </button>
            ))}
          </nav>
        )}
        {narrow && sheet === 'scene' ? (
          <div className="rv-panel">
            <ScenePanel onOpen={openSettings} onView={cameraHere} />
          </div>
        ) : narrow && sheet === 'animation' ? (
          <div className="rv-panel rv-panel-time">
            <Timeline view={viewNow} locked={filming} onRender={() => void renderFilm()} />
            <AnimationSettings onRender={() => void renderFilm()} />
          </div>
        ) : (
        <div className="rv-panel" key={'id' in pick ? pick.id : pick.kind} data-testid={`panel-${pick.kind}`}>
          {pick.kind === 'material' && (
            <>
              {narrow && (
                <div className="rv-lib-inline">
                  <MaterialLibrary />
                </div>
              )}
              <MaterialEditor />
            </>
          )}
          {(pick.kind === 'environment' || pick.kind === 'sun') && <EnvironmentPanel />}
          {pick.kind === 'camera' && <CameraPanel id={pick.id} />}
          {pick.kind === 'light' && <LampPanel id={pick.id} />}
          {pick.kind === 'image' && <ImagePanel />}
          {pick.kind === 'animation' && <AnimationSettings onRender={() => void renderFilm()} />}
        </div>
        )}
      </aside>
      {agent && (
        <div className="rv-agent">
          <RenderAgent />
        </div>
      )}
      {timeline && !narrow && <Timeline view={viewNow} locked={filming} onRender={() => void renderFilm()} />}
      {placing && <span className="sr-only" role="status">{HINT[placing][0]}</span>}
    </div>
  )
}

/** Baja la imagen que muestra el motor. */
async function saveImage(session: RenderSession | null, docName: string, kind: 'png' | 'exr' = 'png'): Promise<boolean> {
  const blob = await session?.[kind]().catch(() => null)
  if (!blob) {
    useStore.getState().notify('The image could not be saved.')
    return false
  }
  const url = saveFile(blob, `${docName || 'drawing'}-render.${kind}`)
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return true
}

/** Una región no tiene volumen: el rayo no la toca, pero se la puede elegir. */
const flatAt = (id: string | null): Touched | null => (id ? { id, point: [0, 0, 0], normal: [0, 0, 1] } : null)

/** Un material arrastrado que se suelta sobre una pieza o una cara, o un HDRI que se suelta en cualquier parte. */
function acceptMaterial(el: HTMLElement, at: (x: number, y: number) => Touched | null): () => void {
  const over = (e: DragEvent): void => {
    if (!dragged.material) return
    e.preventDefault()
    e.stopPropagation()
  }
  const drop = (e: DragEvent): void => {
    const hdr = [...(e.dataTransfer?.files ?? [])].find((f) => isHdr(f.name))
    if (hdr) {
      e.preventDefault()
      e.stopPropagation()
      useRender.getState().setPick({ kind: 'environment' })
      void importEnvironment(hdr).then((why) => why && useStore.getState().notify(why))
      return
    }
    const m = dragged.material
    if (!m) return
    e.preventDefault()
    e.stopPropagation()
    const h = at(e.clientX, e.clientY)
    if (h) dropOn(m, h)
  }
  el.addEventListener('dragover', over)
  el.addEventListener('drop', drop)
  return () => {
    el.removeEventListener('dragover', over)
    el.removeEventListener('drop', drop)
  }
}

const click = CLICK.toLowerCase()
const HINT: Record<Placing, [string, string]> = {
  camera: [`${CLICK} where the camera stands`, `Now ${click} what it looks at`],
  area: [`${CLICK} where the panel goes`, `Now ${click} what it lights`],
  spot: [`${CLICK} where the spot goes`, `Now ${click} what it lights`],
  point: [`${CLICK} where the bulb goes`, ''],
}

/** Lo que el mapeo espera del modelo. */
const MAP_HINT = {
  normal: `${CLICK} the face the texture must look out from`,
  copy: `${CLICK} the part or face to copy the mapping from`,
  region: 'Drag a rectangle for the texture to fill',
}

/** Barra sobre el modelo: qué hacer ahora, lo elegido y encuadrar. */
function SceneBar({ viewport, count }: { viewport: Viewport | null; count: number }) {
  const { placing, aiming, focusing, looking, by, faces, mapPick } = useRender()
  const { set } = useRender.getState()
  const noun = faces.length ? 'face' : 'part'
  const camera = useStore((s) => s.doc.renderSetup.cameras.find((c) => c.id === looking)?.name)
  const done = (label: string, onClick: () => void): ReactNode => (
    <button className="btn btn-sm" onClick={onClick} data-testid="hud-done">{label}</button>
  )
  return (
    <div className="rv-hud-bar" role="status" data-testid="scene-hint">
      {placing ? (
        <>
          <strong>{HINT[placing][aiming ? 1 : 0]}</strong>
          {done('Cancel', () => set({ placing: null, aiming: false }))}
        </>
      ) : mapPick ? (
        <>
          <strong>{MAP_HINT[mapPick]}</strong>
          {done('Cancel', () => set({ mapPick: null }))}
        </>
      ) : focusing ? (
        <>
          <strong>{CLICK} what must be sharp</strong>
          {done('Cancel', () => set({ focusing: false }))}
        </>
      ) : looking && camera ? (
        <>
          <strong>Looking through {camera}</strong> <span>Turn and move the view to aim it.</span>
          {done('Done', () => set({ looking: null }))}
        </>
      ) : count ? (
        <>
          <strong>{count === 1 ? `1 ${noun} selected` : `${count} ${noun}s selected`}</strong>
          {faces.length > 0 && <button className="btn btn-sm" onClick={pickSimilar} title="Add the faces of the same part with the same shape and size" data-testid="faces-similar">Similar faces</button>}
          <button className="btn btn-sm" onClick={pickNothing} data-testid="render-deselect">Clear</button>
        </>
      ) : (
        <span>{CLICK} {by === 'face' ? 'faces' : 'parts'} to give them a material. Drag cameras and lights to move them.</span>
      )}
      <button className="icon-btn" title="Show the whole model" aria-label="Show the whole model" onClick={() => viewport?.zoomExtents()} data-testid="scene-fit">
        <UiIcon name="expand" />
      </button>
    </div>
  )
}

/** La animación: si sigue después del primer cuadro, y el video terminado. */
function Film({ session }: { session: RenderSession | null }) {
  const film = useRender((s) => s.status.film)
  const mode = useRender((s) => s.status.mode)
  const url = film?.file?.url
  useEffect(() => () => void (url && setTimeout(() => URL.revokeObjectURL(url), 60_000)), [url])
  if (film?.ask)
    return (
      <div className="rv-ask" role="alertdialog" aria-label="Render the animation" data-testid="film-ask">
        <p>
          <strong>About {duration(film.left ?? 0)} for the other {film.total - film.done} frames.</strong> You can stop at any moment and keep the ones that are ready.
        </p>
        <button className="btn primary" autoFocus onClick={() => session?.continueFilm()} data-testid="film-continue">Render them all</button>
        <button className="btn" onClick={() => session?.stopFilm()} data-testid="film-not-now">Not now</button>
      </div>
    )
  if (mode !== 'result' || !film?.file) return null
  if (film.file.format === 'webm') return <video className="rv-film" src={url} controls loop autoPlay muted playsInline data-testid="film-result" />
  return film.file.format === 'gif' ? <img className="rv-film" src={url} alt="The finished animation" data-testid="film-result" /> : null
}

/** La imagen quedó vieja: ponerla al día, o que se ponga sola. */
function Stale({ session }: { session: RenderSession | null }) {
  const mode = useRender((s) => s.status.mode)
  return (
    <div className="rv-stale" role="status" data-testid="render-stale">
      <span>Out of date: the scene changed.</span>
      {mode !== 'final' && (
        <button className="btn btn-sm primary" onClick={() => (session?.pause(false), session?.update())} data-testid="render-update">Update</button>
      )}
    </div>
  )
}

/** El último aviso de la app: la línea de comandos queda tapada, así que se ve acá unos segundos. */
function Notice() {
  const count = useStore((s) => s.output)
  const [text, setText] = useState<string | null>(null)
  const first = useRef(count)
  useEffect(() => {
    if (count === first.current) return
    first.current = count
    setText(count[count.length - 1] ?? null)
    const t = setTimeout(() => setText(null), 4000)
    return () => clearTimeout(t)
  }, [count])
  return (
    <div className="rv-notice" role="status" data-testid="render-notice" hidden={!text}>
      {text}
    </div>
  )
}

function Status({ session }: { session: RenderSession | null }) {
  const s = useRender((r) => r.status)
  const part = s.maxSamples ? Math.min(1, s.samples / s.maxSamples) : 0
  const pct = 100 * (s.mode === 'film' && s.film ? Math.min(1, (s.film.done + (s.film.ask ? 0 : part)) / s.film.total) : part)
  const auto = useRender((r) => r.auto)
  const working = !s.film?.ask && !['idle', 'done', 'empty', 'error', 'heavy'].includes(s.stage)
  if (s.stage === 'idle') return <div className="rv-status" data-testid="render-status" data-stage="idle" data-samples={0} />
  return (
    <div className="rv-status" data-testid="render-status" data-stage={s.stage} data-mode={s.mode} data-samples={s.samples} data-engine={s.engine ?? ''}>
      <span role="status">{statusText(s)}</span>
      <progress max={100} value={working ? pct : 100} aria-label="Render progress" />
      {working && (s.samples > 0 || s.film) && (
        <button className="btn btn-sm" onClick={() => session?.pause(!s.paused)} data-testid="render-pause">
          {s.paused ? 'Resume' : s.mode === 'live' ? 'Stop' : 'Pause'}
        </button>
      )}
      {s.mode === 'film' && !s.film?.ask && (
        <button className="btn btn-sm" onClick={() => session?.stopFilm()} title="Keeps the frames that are ready" data-testid="film-stop">
          Stop
        </button>
      )}
      {(s.mode === 'final' || s.mode === 'result') && (
        <button className="btn btn-sm" onClick={() => session?.backToPreview()} data-testid="render-cancel">
          {s.mode === 'final' ? 'Cancel' : 'Back to preview'}
        </button>
      )}
      {s.mode === 'live' && (
        <label className="rv-auto" title="The preview follows every change of materials, lights and parts. It keeps the computer busy.">
          <input type="checkbox" checked={auto} onChange={(e) => useRender.getState().set({ auto: e.target.checked })} data-testid="render-auto" /> Auto update
        </label>
      )}
    </div>
  )
}

function Finish({ session, docName, onPreview, onRender, onFilm }: { session: RenderSession | null; docName: string; onPreview: () => Promise<void>; onRender: () => Promise<void>; onFilm: () => Promise<void> }) {
  const view = useRender((r) => r.view)
  const s = useRender((r) => r.status)
  const [busy, setBusy] = useState(false)
  const ready = s.samples > 0
  const save = async (kind: 'png' | 'exr'): Promise<void> => {
    setBusy(true)
    await saveImage(session, docName, kind)
    setBusy(false)
  }
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': session!.png().then((b) => b!) })])
      useStore.getState().notify('Image copied.')
    } catch {
      useStore.getState().notify('This browser does not allow copying images.')
    }
  }
  const main = s.mode === 'result'
  const file = main ? s.film?.file : undefined
  const busyNow = s.mode === 'final' || s.mode === 'film'
  return (
    <div className="rv-finish">
      {file && (
        <a className="btn" href={file.url} download={file.name} data-testid="film-save">
          <span>Save<span className="rv-long"> again</span></span>
        </a>
      )}
      {view === 'image' && !file && s.mode !== 'film' && <MenuButton label={<>Save <UiIcon name="caret-down" size={12} /></>} title="Save the image" className={`btn${main ? ' primary' : ''}`} testId="render-save">
        {(close) => (
          <>
            <button disabled={!ready || busy} onClick={() => (void save('png'), close())} data-testid="render-save-png">
              Save as PNG
            </button>
            <button disabled={!ready || busy} onClick={() => (void save('exr'), close())} title="Keeps all the light, to retouch exposure later" data-testid="render-save-exr">
              Save as EXR (for retouching)
            </button>
            <button disabled={!ready || busy} onClick={() => (void copy(), close())} data-testid="render-copy">
              Copy image
            </button>
          </>
        )}
      </MenuButton>}
      {view === 'scene' && (
        <button className="btn" onClick={() => void onPreview()} title="A quick picture that gets sharper while you watch" data-testid="render-preview">
          Preview
        </button>
      )}
      <button className={`btn${main ? '' : ' primary'}`} disabled={busyNow || s.stage === 'heavy' || s.stage === 'empty'} onClick={() => void (file ? onFilm() : onRender())} title={file ? 'Renders the animation again' : 'Renders the picture at its final size and quality'} data-testid="render-final">
        {main ? <span>Render<span className="rv-long"> again</span></span> : <span>Render<span className="rv-long"> image</span></span>}
      </button>
    </div>
  )
}
