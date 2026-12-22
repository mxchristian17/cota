import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useStore } from '../../store/store'
import { useRender, type RenderStatus, type RenderTab } from '../../store/render'
import { RenderSession } from '../../render/realistic/session'
import { attachOrbit } from '../../render/realistic/orbitControls'
import { MODEL_TAB } from '../../core/document/DocumentModel'
import { UiIcon } from '../uiIcons'
import { applyMaterial, pickPiece, pickPieces, setSetup } from './actions'
import { MenuButton } from './controls'
import { MaterialEditor } from './MaterialEditor'
import { dragged, MaterialLibrary } from './MaterialLibrary'
import { CameraPanel, ImagePanel, LightPanel } from './SetupPanels'

const TABS: Array<[RenderTab, string]> = [
  ['material', 'Material'],
  ['light', 'Light'],
  ['camera', 'Camera'],
  ['image', 'Image'],
]

/** Qué está haciendo el motor, en palabras. */
export function statusText(s: RenderStatus): string {
  if (s.stage === 'loading') return 'Starting the render engine…'
  if (s.stage === 'empty') return 'Nothing to render'
  if (s.stage === 'error') return 'Could not render'
  if (s.stage === 'heavy') return 'Too large for this device'
  if (s.stage === 'preparing') return `Preparing the model… ${Math.round(100 * s.prepared)}%`
  if (s.stage === 'building') return 'Preparing the model…'
  if (s.stage === 'compiling') return 'Preparing the materials…'
  if (s.stage === 'denoising') return 'Cleaning the noise…'
  if (s.mode === 'result') return `Image ready (${duration(s.seconds)})`
  if (s.paused) return 'Paused'
  if (s.mode === 'final') {
    const left = s.samples > 2 ? (s.seconds / s.samples) * (s.maxSamples - s.samples) : 0
    return `Rendering ${Math.floor((100 * s.samples) / Math.max(1, s.maxSamples))}%${left > 1 ? `, about ${duration(left)} left` : ''}`
  }
  return s.stage === 'done' ? 'Preview ready' : 'Preview, getting sharper'
}
const duration = (s: number): string => (s < 60 ? `${Math.max(1, Math.round(s))} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`)

/** Vista de render a pantalla entera: elegir piezas y material a la izquierda, la imagen en el centro, ajustar a la derecha. */
export function RenderView() {
  const open = useRender((s) => s.open)
  if (!open) return null
  return createPortal(<Workspace />, document.body)
}

function Workspace() {
  const tab = useRender((s) => s.tab)
  const status = useRender((s) => s.status)
  const { setTab, hide } = useRender.getState()
  // El botón dice Model: si se entró desde una lámina, vuelve igual al modelo.
  const toModel = (): void => {
    hide()
    if (useStore.getState().doc.activeLayout) useStore.getState().setActiveTab(MODEL_TAB)
  }
  const version = useStore((s) => s.version)
  const selection = useStore((s) => s.selection)
  const doc = useStore((s) => s.doc)
  const docName = useStore((s) => s.docName)
  const [session, setSession] = useState<RenderSession | null>(null)
  const [focusing, setFocusing] = useState(false)
  /** En pantallas angostas: qué se ve arriba. */
  const [pane, setPane] = useState<'image' | 'model'>('image')
  const stage = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  const model = useRef<HTMLDivElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const focusRef = useRef(false)
  focusRef.current = focusing

  useEffect(() => {
    const s = new RenderSession({
      doc: () => useStore.getState().doc,
      status: () => useRender.getState().status,
      setStatus: (p) => useRender.getState().setStatus(p),
      saveCamera: (c) => setSetup('camera', { camera: c }),
      pick: pickPiece,
      pickMany: pickPieces,
      notify: (m) => useStore.getState().notify(m),
    })
    setSession(s)
    model.current!.prepend(s.picker.canvas)
    root.current?.focus()
    // La app de atrás sigue montada (la vista del modelo no se pierde), pero no recibe foco ni la leen los lectores.
    const behind = document.getElementById('root')
    behind?.setAttribute('inert', '')
    void s.start(frame.current!)
    return () => {
      behind?.removeAttribute('inert')
      s.dispose()
    }
  }, [])

  // El marco de la imagen: lo más grande que entra, con la proporción de la imagen final.
  const { width, height } = doc.renderSetup
  const fit = useCallback(() => {
    const [b, f] = [stage.current, frame.current]
    if (!b || !f) return
    const a = width / height
    const w = Math.max(40, Math.min(b.clientWidth, b.clientHeight * a))
    f.style.width = `${Math.floor(w)}px`
    f.style.height = `${Math.floor(w / a)}px`
  }, [width, height])
  useLayoutEffect(fit, [fit, session])
  useEffect(() => {
    if (!session) return
    let t: ReturnType<typeof setTimeout> | undefined
    const ro = new ResizeObserver(() => {
      fit()
      const m = model.current
      if (m) session.picker.setSize(m.clientWidth, m.clientHeight)
      clearTimeout(t)
      t = setTimeout(() => session.resize(), 250)
    })
    ro.observe(stage.current!)
    ro.observe(model.current!)
    return () => {
      clearTimeout(t)
      ro.disconnect()
    }
  }, [session, fit])

  useEffect(() => session?.sync(), [version, session])
  useEffect(() => session?.picker.setSelection(selection), [selection, session, status.stage])

  // Navegación y selección sobre la imagen.
  useEffect(() => {
    const f = frame.current
    if (!session || !f) return
    return attachOrbit(f, {
      orbit: () => session.orbit(),
      move: (o, end) => session.moveCamera(o, end),
      viewHeight: () => session.viewHeight(),
      click: (x, y, remove) => {
        const [u, v] = [x / f.clientWidth, y / f.clientHeight]
        if (focusRef.current) {
          if (session.focusAt(u, v)) setFocusing(false)
        } else pickPiece(session.pieceAt(u, v)?.id ?? null, remove)
      },
    })
  }, [session])

  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement)?.tagName ?? '') && (e.target as HTMLInputElement).type !== 'range'
      const mod = e.ctrlKey || e.metaKey
      if (mod && /^[zy]$/i.test(e.key) && !typing) {
        e.preventDefault()
        if (e.key.toLowerCase() === 'y' || e.shiftKey) useStore.getState().redo()
        else useStore.getState().undo()
      } else if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault()
        void useStore.getState().saveDocument()
      } else if (e.key === 'Escape' && !typing) {
        if (focusRef.current) setFocusing(false)
        else useStore.setState({ selection: [] })
      }
      // El dibujo de atrás no recibe teclas mientras está el render. En `document`: React ya atendió las de los campos.
      e.stopImmediatePropagation()
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [])

  const drop = (at: (e: React.DragEvent) => string | null) => ({
    onDragOver: (e: React.DragEvent) => dragged.material && e.preventDefault(),
    onDrop: (e: React.DragEvent) => {
      const m = dragged.material
      const id = m && at(e)
      if (!m || !id) return
      e.preventDefault()
      const sel = useStore.getState().selection
      // Soltarlo sobre una pieza elegida lo aplica a todas las elegidas.
      applyMaterial(m, sel.includes(id) ? sel : [id])
      if (!sel.includes(id)) useStore.setState({ selection: [id] })
    },
  })
  const rel = (e: React.DragEvent): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top]
  }

  return (
    <div className="rv" role="region" aria-label="Render" tabIndex={-1} ref={root} data-pane={pane} data-testid="render-view">
      <header className="rv-bar">
        <button className="btn rv-back" onClick={toModel} data-testid="render-close">
          <UiIcon name="chevron-right" size={14} /> Model
        </button>
        <h1>Render</h1>
        <span className="rv-doc">{docName}</span>
        <Status session={session} />
        <Finish session={session} docName={docName} />
      </header>

      <aside className="rv-left" aria-label="Parts and materials">
        <div className="rv-model" ref={model} {...drop((e) => session?.picker.at(...rel(e)) ?? null)} data-testid="render-model">
          <ModelTools session={session} count={selection.length} />
        </div>
        <MaterialLibrary />
      </aside>

      <main className="rv-stage" ref={stage}>
        <div className={`rv-frame${focusing ? ' is-focusing' : ''}`}>
          <div
            className="rv-frame-in"
            ref={frame}
            {...drop((e) => {
              const [x, y] = rel(e)
              return session?.pieceAt(x / e.currentTarget.clientWidth, y / e.currentTarget.clientHeight)?.id ?? null
            })}
            data-testid="render-frame"
          />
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
              <button className="btn primary" onClick={toModel}>Back to the model</button>
            </div>
          )}
          {status.stage === 'heavy' && (
            <div className="rv-over" data-testid="render-heavy">
              <h2>This drawing is large for this device</h2>
              <p>It has {status.message}, and the browser could close while rendering. Save your drawing first, turn off layers you don't need, or render it on a computer.</p>
              <div className="rv-over-actions">
                <button className="btn primary" onClick={toModel}>Back to the model</button>
                <button className="btn" onClick={() => session?.renderAnyway()} data-testid="render-anyway">Render anyway</button>
              </div>
            </div>
          )}
          {(status.stage === 'loading' || status.stage === 'preparing' || (status.samples === 0 && (status.stage === 'building' || status.stage === 'compiling'))) && (
            <div className="rv-wait" role="status">
              <span className="rv-spin" aria-hidden="true" />
              {statusText(status)}
              {status.stage === 'compiling' && <small>Only the first time takes this long.</small>}
            </div>
          )}
        </div>
      </main>

      <div className="rv-panes" role="group" aria-label="What to show above">
        <button aria-pressed={pane === 'image'} onClick={() => setPane('image')} data-testid="pane-image">Render</button>
        <button aria-pressed={pane === 'model'} onClick={() => setPane('model')} data-testid="pane-model">Pick parts</button>
      </div>
      <Notice />

      <aside className="rv-right" aria-label="Settings">
        <nav className="rv-tabs" role="tablist">
          {TABS.map(([id, label]) => (
            <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'is-on' : ''} onClick={() => setTab(id)} data-testid={`render-tab-${id}`}>
              {label}
            </button>
          ))}
        </nav>
        <div className="rv-panel" role="tabpanel" key={tab}>
          {tab === 'material' && (
            <>
              <div className="rv-lib-inline">
                <MaterialLibrary />
              </div>
              <MaterialEditor />
            </>
          )}
          {tab === 'light' && <LightPanel session={session} />}
          {tab === 'camera' && <CameraPanel session={session} focusing={focusing} onFocus={setFocusing} />}
          {tab === 'image' && <ImagePanel />}
        </div>
      </aside>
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

function ModelTools({ session, count }: { session: RenderSession | null; count: number }) {
  const [box, setBox] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null)
  useEffect(() => {
    if (session) session.picker.onBox = setBox
  }, [session])
  return (
    <>
      {box && (
        <span
          className={`rv-box${box.x1 < box.x0 ? ' is-crossing' : ''}`}
          style={{ left: Math.min(box.x0, box.x1), top: Math.min(box.y0, box.y1), width: Math.abs(box.x1 - box.x0), height: Math.abs(box.y1 - box.y0) }}
        />
      )}
      <div className="rv-model-info" aria-live="polite">
        {count ? (
          <>
            {count === 1 ? '1 part selected' : `${count} parts selected`}
            <button className="link-btn" onClick={() => pickPiece(null, false)} data-testid="render-deselect">Clear</button>
          </>
        ) : (
          'Click to pick parts. Right drag turns the model.'
        )}
      </div>
      <button className="icon-btn rv-model-fit" title="Show the whole model" aria-label="Show the whole model" onClick={() => session?.picker.fit()} data-testid="render-model-fit">
        <UiIcon name="expand" />
      </button>
    </>
  )
}

function Status({ session }: { session: RenderSession | null }) {
  const s = useRender((r) => r.status)
  const pct = s.maxSamples ? Math.min(100, (100 * s.samples) / s.maxSamples) : 0
  const working = !['done', 'empty', 'error', 'heavy'].includes(s.stage)
  return (
    <div className="rv-status" data-testid="render-status" data-stage={s.stage} data-mode={s.mode} data-samples={s.samples} data-engine={s.engine ?? ''}>
      <span role="status">{statusText(s)}</span>
      <progress max={100} value={working ? pct : 100} aria-label="Render progress" />
      {working && s.samples > 0 && (
        <button className="btn btn-sm" onClick={() => session?.pause(!s.paused)} data-testid="render-pause">
          {s.paused ? 'Resume' : 'Pause'}
        </button>
      )}
      {s.mode !== 'live' && (
        <button className="btn btn-sm" onClick={() => session?.backToPreview()} data-testid="render-cancel">
          {s.mode === 'final' ? 'Cancel' : 'Back to preview'}
        </button>
      )}
    </div>
  )
}

function Finish({ session, docName }: { session: RenderSession | null; docName: string }) {
  const s = useRender((r) => r.status)
  const [busy, setBusy] = useState(false)
  const ready = s.samples > 0
  const save = async (kind: 'png' | 'exr'): Promise<void> => {
    setBusy(true)
    const blob = await session?.[kind]().catch(() => null)
    setBusy(false)
    if (!blob) return useStore.getState().notify('The image could not be saved.')
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${docName || 'drawing'}-render.${kind}`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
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
  return (
    <div className="rv-finish">
      <MenuButton label={<>Save <UiIcon name="caret-down" size={12} /></>} title="Save the image" className={`btn${main ? ' primary' : ''}`} testId="render-save">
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
      </MenuButton>
      <button className={`btn${main ? '' : ' primary'}`} disabled={!ready || s.mode === 'final'} onClick={() => void session?.renderFinal()} title="Renders the picture at its final size and quality" data-testid="render-final">
        {main ? 'Render again' : 'Render image'}
      </button>
    </div>
  )
}
