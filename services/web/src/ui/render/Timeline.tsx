import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { flushSync } from 'react-dom'
import { useStore } from '../../store/store'
import { useRender } from '../../store/render'
import type { AnimationDef, AnimEasing, AnimRepeat, AnimTrack } from '../../core/document/types'
import { dropKey, patchKey, trackKeys, trackLabel, trackProblem, trackScale } from '../../core/animation/timeline'
import { newTrack, NumberField, trackOptions } from '../AnimationPanel'
import { UiIcon, type UiIconName } from '../uiIcons'
import { addTrack, createAnimation, currentAnimation, keyHere, openTimeline, saveTrack, type View } from './animation'
import { MenuButton } from './controls'

const ICON: Record<AnimTrack['kind'], UiIconName> = { camera: 'camera', sun: 'sun', orbit: 'target', views: 'eye', joint: 'part', explode: 'expand' }
const STEPS = [0.1, 0.25, 0.5, 1, 2, 5, 10, 20, 30, 60, 120, 300]
const tidy = (v: number): string => String(Math.round(v * 100) / 100)

/** Ir por la animación muestra la escena: ahí se ve al momento. */
function toScene(): void {
  const r = useRender.getState()
  // Se deja de mirar por una cámara antes de mover la vista.
  if (r.looking || r.view !== 'scene') flushSync(() => r.set({ looking: null, view: 'scene' }))
}

/** La animación de siempre, como línea de tiempo al pie de la vista de Render: una fila por pista, un rombo por cuadro clave. */
export function Timeline({ view, locked, onRender }: { view: () => View | null; locked: boolean; onRender: () => void }) {
  useStore((s) => s.version)
  useStore((s) => s.anim.id)
  const doc = useStore((s) => s.doc)
  const [at, setAt] = useState<{ track: number; key: number } | null>(null)
  const a = currentAnimation()
  const { cameras, lighting } = doc.renderSetup
  const pick = a && at && a.tracks[at.track] ? at : null
  const options = trackOptions(doc.joints, doc.namedViews(), cameras).filter((o) => !['camera', 'orbit'].includes(o.value))
  const has = (k: AnimTrack['kind']): boolean => !!a?.tracks.some((t) => t.kind === k)
  const add = (kind: 'camera' | 'sun' | 'orbit'): void => {
    addTrack(kind, view())
    setAt({ track: (currentAnimation()?.tracks.length ?? 1) - 1, key: -1 })
  }
  const more = (value: string): void => {
    const base = a ?? createAnimation()
    const tr = newTrack(value, base, doc)
    if (tr) addTrack(tr, null)
  }
  const starts = (
    <>
      <button className="btn" onClick={() => add('camera')} title="The camera travels from one point of view to the next" data-testid="tl-add-camera">
        <UiIcon name="camera" /> Camera path
      </button>
      <button className="btn" onClick={() => add('orbit')} title="The camera goes around the model" data-testid="tl-add-orbit">
        <UiIcon name="target" /> Turn around
      </button>
      <button className="btn" onClick={() => add('sun')} title="The sun moves across the sky. Uses Sunlight." data-testid="tl-add-sun">
        <UiIcon name="sun" /> Sun
      </button>
    </>
  )
  return (
    <section className="rv-time" aria-label="Animation" {...(locked ? { inert: true } : {})} data-testid="timeline">
      <header>
        {a ? <Transport a={a} /> : <h2>Animation</h2>}
        {a && a.tracks.length > 0 && (
          <MenuButton label={<><UiIcon name="plus" size={12} /> Track</>} title="Add something that moves" className="btn btn-sm" testId="tl-add">
            {(close) => (
              <>
                {!has('camera') && <button onClick={() => (add('camera'), close())} data-testid="tl-add-camera">Camera path</button>}
                {!has('orbit') && <button onClick={() => (add('orbit'), close())} data-testid="tl-add-orbit">Turn around</button>}
                {!has('sun') && <button onClick={() => (add('sun'), close())} data-testid="tl-add-sun">Sun</button>}
                {options.map((o) => (
                  <button key={o.value} onClick={() => (more(o.value), close())}>{o.label}</button>
                ))}
              </>
            )}
          </MenuButton>
        )}
        <span className="rv-grow" />
        {a && a.tracks.length > 0 && (
          <button className="btn btn-sm primary" onClick={onRender} title="Renders every frame at full quality and saves the file" data-testid="tl-render">
            Render animation
          </button>
        )}
        <button className="icon-btn" onClick={() => openTimeline(false)} aria-label="Close the animation" title="Close" data-testid="tl-close">
          <UiIcon name="close" />
        </button>
      </header>
      {!a?.tracks.length ? (
        <div className="rv-time-empty">
          <p>What moves?</p>
          {starts}
        </div>
      ) : (
        <>
          <Lanes a={a} pick={pick} onPick={setAt} view={view} lighting={lighting} />
          {pick && <Editor a={a} track={pick.track} index={pick.key} onDone={() => setAt(null)} onKey={(key) => setAt({ track: pick.track, key })} />}
        </>
      )}
    </section>
  )
}

function Transport({ a }: { a: AnimationDef }) {
  const st = useStore((s) => s.anim)
  const { animPlay, animPause, animSeek, animStop, animSetLoop } = useStore.getState()
  return (
    <div className="rv-transport">
      <button className="icon-btn" onClick={() => (st.playing ? animPause() : (toScene(), animPlay()))} aria-label={st.playing ? 'Pause' : 'Play'} title={st.playing ? 'Pause' : 'Play'} data-testid="tl-play">
        <UiIcon name={st.playing ? 'pause' : 'play'} />
      </button>
      <button className="icon-btn" onClick={animStop} disabled={!st.previewing} aria-label="Stop" title="Stop: everything goes back to its place" data-testid="tl-stop">
        <UiIcon name="stop" />
      </button>
      <button className="icon-btn" aria-pressed={st.loop} onClick={() => animSetLoop(!st.loop)} aria-label="Repeat" title="Play again and again" data-testid="tl-loop">
        <UiIcon name="loop" />
      </button>
      <NumberField key={tidy(st.t)} value={Number(tidy(st.t))} min={0} max={a.duration} label="Time in seconds" testId="tl-time" onCommit={(t) => (toScene(), animSeek(t))} />
      <span className="rv-unit">/ {tidy(a.duration)} s</span>
    </div>
  )
}

/** Regla, pistas y cabezal. Arrastrar en cualquier parte de la fila lleva el tiempo. */
function Lanes({ a, pick, onPick, view, lighting }: { a: AnimationDef; pick: { track: number; key: number } | null; onPick: (p: { track: number; key: number } | null) => void; view: () => View | null; lighting: string }) {
  const doc = useStore((s) => s.doc)
  const { animSeek } = useStore.getState()
  const ruler = useRef<HTMLDivElement>(null)
  /** Rombo que se está corriendo. */
  const [drag, setDrag] = useState<{ track: number; key: number; t: number; x: number; moved: boolean } | null>(null)
  const { cameras } = doc.renderSetup
  const snap = (t: number): number => Math.min(a.duration, Math.max(0, Math.round(t * a.fps) / a.fps))
  const timeAt = (e: PointerEvent): number => {
    const r = ruler.current!.getBoundingClientRect()
    return snap(((e.clientX - r.left) / Math.max(1, r.width)) * a.duration)
  }
  const step = STEPS.find((s) => a.duration / s <= 10) ?? 600
  const ticks = Array.from({ length: Math.floor(a.duration / step + 1e-6) + 1 }, (_, i) => i * step)
  const scrub = {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (e.button) return
      e.currentTarget.setPointerCapture(e.pointerId)
      toScene()
      animSeek(timeAt(e))
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) animSeek(timeAt(e))
    },
  }
  const pct = (t: number): string => `${(100 * t) / a.duration}%`
  const drop = (e: PointerEvent): void => {
    e.stopPropagation()
    if (drag?.moved) saveTrack(a, drag.track, patchKey(a.tracks[drag.track], drag.key, { t: drag.t }))
    else if (drag) {
      toScene()
      animSeek(drag.t)
    }
    // Los cuadros quedan ordenados por tiempo: el corrido puede haber cambiado de lugar.
    if (drag) onPick({ track: drag.track, key: drag.moved ? trackKeys(a.tracks[drag.track]).filter((k, i) => i !== drag.key && k.t < drag.t).length : drag.key })
    setDrag(null)
  }
  const nudge = (e: KeyboardEvent, track: number, key: number, t: number): void => {
    const d = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
    if (d) {
      e.preventDefault()
      saveTrack(a, track, patchKey(a.tracks[track], key, { t: snap(t + d / a.fps) }))
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.stopPropagation()
      saveTrack(a, track, dropKey(a.tracks[track], key))
      onPick(null)
    }
  }
  return (
    <div className="rv-lanes">
      <div className="rv-ruler">
        <span />
        <div ref={ruler} {...scrub} data-testid="tl-ruler">
          {ticks.map((t) => (
            <i key={t} style={{ left: pct(t) }}>{tidy(t)}</i>
          ))}
        </div>
      </div>
      <ol>
        {a.tracks.map((tr, i) => {
          const problem = trackProblem(tr, doc.joints, doc.namedViews(), cameras) ?? (tr.kind === 'sun' && lighting !== 'sun' ? 'only shows with Sunlight' : null)
          const name = tr.kind === 'orbit' ? 'Turn around' : trackLabel(tr, doc.joints)
          return (
            <li key={`${a.id}-${i}-${tr.kind}`} className={pick?.track === i ? 'is-on' : ''} data-testid={`tl-track-${tr.kind}`}>
              <div className="rv-lane-name">
                <button onClick={() => onPick({ track: i, key: -1 })} aria-pressed={pick?.track === i} title={problem ? `${name}: ${problem}` : name}>
                  <UiIcon name={ICON[tr.kind]} />
                  <span>{name}</span>
                  {problem && <small>{problem}</small>}
                </button>
                <button
                  className="icon-btn"
                  onClick={() => keyHere(a, i, snap(useStore.getState().anim.t), view())}
                  aria-label={`${name}: key at this time`}
                  title={tr.kind === 'camera' ? 'The camera passes here, as you see the model now' : 'Add a key at this time'}
                  data-testid={`tl-key-${tr.kind}`}
                >
                  <UiIcon name="plus" />
                </button>
              </div>
              <div className="rv-lane" {...scrub}>
                {trackKeys(tr).map((k, j) => {
                  const mine = drag?.track === i && drag.key === j
                  const t = mine ? drag.t : k.t
                  return (
                    <button
                      key={j}
                      className={`rv-key${pick?.track === i && pick.key === j ? ' is-on' : ''}`}
                      style={{ left: pct(Math.min(t, a.duration)) }}
                      aria-label={`${name}, key ${j + 1} at ${tidy(t)} s`}
                      title={`${tidy(t)} s`}
                      onPointerDown={(e) => {
                        e.stopPropagation()
                        e.currentTarget.setPointerCapture(e.pointerId)
                        setDrag({ track: i, key: j, t: k.t, x: e.clientX, moved: false })
                      }}
                      onPointerMove={(e) => {
                        if (!mine) return
                        e.stopPropagation()
                        if (drag.moved || Math.abs(e.clientX - drag.x) > 3) setDrag({ ...drag, t: timeAt(e), moved: true })
                      }}
                      onPointerUp={drop}
                      onPointerCancel={() => setDrag(null)}
                      onKeyDown={(e) => nudge(e, i, j, k.t)}
                      onClick={(e) => e.detail === 0 && (onPick({ track: i, key: j }), toScene(), animSeek(k.t))}
                      data-testid={`tl-${tr.kind}-${j}`}
                    />
                  )
                })}
              </div>
            </li>
          )
        })}
      </ol>
      <Playhead duration={a.duration} />
    </div>
  )
}

/** Aparte: es lo único que cambia en cada cuadro al reproducir. */
function Playhead({ duration }: { duration: number }) {
  const t = useStore((s) => s.anim.t)
  return (
    <div className="rv-head" aria-hidden="true">
      <i style={{ left: `${(100 * Math.min(t, duration)) / duration}%` }} data-testid="tl-head" />
    </div>
  )
}

const EASING: Array<[AnimEasing, string]> = [['smooth', 'Smooth'], ['linear', 'Constant']]
const REPEAT: Array<[AnimRepeat, string]> = [['none', 'Once'], ['loop', 'Again and again'], ['pingpong', 'Back and forth']]

/** Lo elegido en la línea de tiempo: el cuadro clave y cómo se mueve su pista. */
function Editor({ a, track, index, onDone, onKey }: { a: AnimationDef; track: number; index: number; onDone: () => void; onKey: (key: number) => void }) {
  const doc = useStore((s) => s.doc)
  const tr = a.tracks[track]
  const keys = trackKeys(tr)
  const k = keys[index]
  const { cameras } = doc.renderSetup
  const set = (p: Parameters<typeof patchKey>[2]): void => {
    saveTrack(a, track, patchKey(tr, index, p))
    if (p.t !== undefined) onKey(keys.filter((x, i) => i !== index && x.t < p.t!).length)
  }
  const scale = trackScale(tr)
  const list = tr.kind === 'camera' ? cameras.map((c) => [c.id, c.name]) : doc.namedViews().map((v) => [v.name, v.name])
  return (
    <div className="rv-key-edit" data-testid="tl-editor">
      {tr.kind === 'camera' && keys.length < 2 && <p>Now move the time and the view, and press + to choose where the camera goes.</p>}
      {k && (
        <>
          <label>
            At
            <NumberField key={k.t} value={k.t} min={0} max={a.duration} label="Key time in seconds" testId="tl-key-time" onCommit={(t) => set({ t })} />
            <span className="rv-unit">s</span>
          </label>
          {('camera' in k || 'view' in k) && (
            <label>
              {'camera' in k ? 'Camera' : 'View'}
              <select className="field" value={'camera' in k ? k.camera : k.view} onChange={(e) => set('camera' in k ? { camera: e.target.value } : { view: e.target.value })} data-testid="tl-key-value">
                {!list.some(([id]) => id === ('camera' in k ? k.camera : k.view)) && <option value={'camera' in k ? k.camera : k.view}>Deleted</option>}
                {list.map(([id, name]) => (
                  <option key={id} value={id}>{name}</option>
                ))}
              </select>
            </label>
          )}
          {'azimuth' in k && (
            <>
              <label>
                Direction
                <NumberField key={`a${k.azimuth}`} value={k.azimuth} min={-360} max={720} label="Sun direction in degrees" testId="tl-sun-azimuth" onCommit={(azimuth) => set({ azimuth })} />
                <span className="rv-unit">°</span>
              </label>
              <label>
                Height
                <NumberField key={`e${k.elevation}`} value={k.elevation} min={-5} max={90} label="Sun height in degrees" testId="tl-sun-elevation" onCommit={(elevation) => set({ elevation })} />
                <span className="rv-unit">°</span>
              </label>
            </>
          )}
          {'v' in k && (
            <label>
              Value
              <NumberField key={k.v} value={k.v * scale} min={-1e6} max={1e6} label="Value" testId="tl-key-value" onCommit={(v) => set({ v: v / scale })} />
              <span className="rv-unit">{tr.kind === 'explode' ? '×' : scale === 1 ? '' : '°'}</span>
            </label>
          )}
          <button className="btn btn-sm" disabled={keys.length < 2} onClick={() => (saveTrack(a, track, dropKey(tr, index)), onDone())} data-testid="tl-key-delete">Delete key</button>
          <span className="rv-sep" />
        </>
      )}
      <label>
        Motion
        <select className="field" value={tr.easing ?? 'linear'} onChange={(e) => saveTrack(a, track, { ...tr, easing: e.target.value as AnimEasing })} data-testid="tl-easing">
          {EASING.map(([v, name]) => (
            <option key={v} value={v}>{name}</option>
          ))}
        </select>
      </label>
      <label>
        Plays
        <select className="field" value={tr.repeat ?? 'none'} onChange={(e) => saveTrack(a, track, { ...tr, repeat: e.target.value as AnimRepeat })} data-testid="tl-repeat">
          {REPEAT.map(([v, name]) => (
            <option key={v} value={v}>{name}</option>
          ))}
        </select>
      </label>
      <button className="btn btn-sm" onClick={() => (saveTrack(a, track, null), onDone())} data-testid="tl-track-delete">Delete track</button>
    </div>
  )
}
