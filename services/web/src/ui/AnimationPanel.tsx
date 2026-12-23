import { useMemo, useState } from 'react'
import { useStore } from '../store/store'
import type { AnimationDef, AnimEasing, AnimRepeat, AnimTrack, JointDef } from '../core/document/types'
import type { NamedView } from '../core/view'
import type { SceneCamera } from '../core/render/setup'
import type { DocumentModel } from '../core/document/DocumentModel'
import { jointValues } from '../core/assembly/joints'
import {
  defaultTrack,
  formatTrack,
  frameCount,
  MAX_DURATION,
  MAX_FPS,
  MIN_DURATION,
  MIN_FPS,
  newAnimation,
  normalizeAnimation,
  parseTrack,
  trackLabel,
  trackProblem,
  trackScale,
} from '../core/animation/timeline'
import { parseVideoSize, VIDEO_PRESETS, webmMime, type VideoFormat } from '../core/animation/video'
import { focusCommandLine } from './focus'
import { UiIcon } from './uiIcons'

const round = (v: number, d = 4): number => Math.round(v * 10 ** d) / 10 ** d

/** Campo de texto que aplica con Enter o al salir (Esc descarta lo escrito). */
export function CommitField({ value, onCommit, label, testId, className = '' }: { value: string; onCommit: (v: string) => void; label: string; testId: string; className?: string }) {
  const [text, setText] = useState<string | null>(null)
  const commit = () => {
    if (text === null) return
    setText(null)
    if (text !== value) onCommit(text)
  }
  return (
    <input
      className={`field anim-input ${className}`}
      value={text ?? value}
      aria-label={label}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit()
        else if (e.key === 'Escape') setText(null)
      }}
      data-testid={testId}
    />
  )
}

/** Número dentro de un rango que aplica con Enter o al salir. */
export function NumberField({ value, min, max, label, testId, onCommit }: { value: number; min: number; max: number; label: string; testId: string; onCommit: (v: number) => void }) {
  return (
    <CommitField
      value={String(round(value))}
      label={label}
      testId={testId}
      className="anim-num"
      onCommit={(s) => {
        const v = Number(s)
        if (s.trim() && Number.isFinite(v)) onCommit(Math.min(max, Math.max(min, v)))
      }}
    />
  )
}

const EASINGS: AnimEasing[] = ['linear', 'smooth']
const REPEATS: AnimRepeat[] = ['none', 'loop', 'pingpong']

const UNIT: Partial<Record<AnimTrack['kind'], string>> = { views: 'view', camera: 'camera', sun: 'direction/height', explode: 'factor' }

/** Una pista: qué mueve, sus cuadros clave (`t:v`, ángulos en grados), suavizado, repetición y quitarla. */
function TrackRow({ track, index, joints, views, cameras, onChange, onRemove }: { track: AnimTrack; index: number; joints: JointDef[]; views: NamedView[]; cameras: SceneCamera[]; onChange: (t: AnimTrack) => void; onRemove: () => void }) {
  const [error, setError] = useState<string | null>(null)
  const problem = trackProblem(track, joints, views, cameras)
  const value = formatTrack(track, cameras)
  const commit = (text: string) => {
    const next = parseTrack(track, text, cameras)
    setError(typeof next === 'string' ? next : null)
    if (typeof next !== 'string') onChange(next)
  }
  const unit = UNIT[track.kind] ?? (trackScale(track) === 1 ? 'value' : '°')
  return (
    <li className={`anim-track${problem ? ' anim-track-bad' : ''}`} data-testid="anim-track" data-index={index}>
      <div className="anim-track-head">
        <span className="anim-track-name">{trackLabel(track, joints)}</span>
        <select className="field anim-select-sm" value={track.easing ?? 'linear'} aria-label="Easing" onChange={(e) => onChange({ ...track, easing: e.target.value as AnimEasing })} data-testid="anim-track-easing">
          {EASINGS.map((e) => (
            <option key={e} value={e}>
              {e === 'smooth' ? 'Smooth' : 'Linear'}
            </option>
          ))}
        </select>
        <select className="field anim-select-sm" value={track.repeat ?? 'none'} aria-label="Repeat" onChange={(e) => onChange({ ...track, repeat: e.target.value as AnimRepeat })} data-testid="anim-track-repeat">
          {REPEATS.map((r) => (
            <option key={r} value={r}>
              {r === 'none' ? 'Once' : r === 'loop' ? 'Loop' : 'Ping-pong'}
            </option>
          ))}
        </select>
        <button className="icon-btn" onClick={onRemove} aria-label="Remove track" title="Remove track" data-testid="anim-track-remove">
          <UiIcon name="close" />
        </button>
      </div>
      <label className="anim-keys">
        <span>{`Keys t:${unit}`}</span>
        <CommitField key={value} value={value} label="Keyframes" testId="anim-track-keys" onCommit={commit} />
      </label>
      {(error || problem) && (
        <p className="anim-warn" data-testid="anim-track-problem">
          {error ?? problem}
        </p>
      )}
    </li>
  )
}

/** Opciones de «Add track»: cada grado de cada unión con valores, la órbita, las vistas guardadas y la explosión. */
export function trackOptions(joints: JointDef[], views: NamedView[], cameras: readonly SceneCamera[] = []): Array<{ value: string; label: string }> {
  const out = joints.flatMap((j) => jointValues(j.type).map((dof) => ({ value: `joint:${j.id}:${dof}`, label: `${j.name} ${dof}` })))
  out.push({ value: 'orbit', label: 'Camera orbit' })
  if (cameras.length >= 2) out.push({ value: 'camera', label: 'Camera path (render cameras)' })
  if (views.length >= 2) out.push({ value: 'views', label: 'Saved views' })
  out.push({ value: 'explode', label: 'Exploded view' })
  return out
}

export function newTrack(choice: string, a: AnimationDef, doc: Pick<DocumentModel, 'joints' | 'namedViews' | 'renderSetup'>): AnimTrack | null {
  const { cameras, sunAzimuth, sunElevation } = doc.renderSetup
  if (choice.startsWith('joint:')) {
    const [, id, dof] = choice.split(':')
    return defaultTrack('joint', a, { joint: doc.joints.find((j) => j.id === id), dof: dof as 'angle' | 'offset' })
  }
  return defaultTrack(choice as AnimTrack['kind'], a, { views: doc.namedViews(), cameras, sun: { azimuth: sunAzimuth, elevation: sunElevation } })
}

/** Transporte: reproducir o pausar, detener, dejar el cuadro, repetir, deslizador y tiempo. */
function Transport({ a }: { a: AnimationDef }) {
  const st = useStore((s) => s.anim)
  const play = useStore((s) => s.animPlay)
  const pause = useStore((s) => s.animPause)
  const seek = useStore((s) => s.animSeek)
  const stop = useStore((s) => s.animStop)
  const keep = useStore((s) => s.animKeep)
  const setLoop = useStore((s) => s.animSetLoop)
  return (
    <div className="anim-transport">
      <div className="anim-row">
        <button className="btn" onClick={st.playing ? pause : play} disabled={!!st.exporting} data-testid="anim-play">
          {st.playing ? 'Pause' : 'Play'}
        </button>
        <button className="btn" onClick={stop} disabled={!st.previewing} title="Parts and camera go back to where they were" data-testid="anim-stop">
          Stop
        </button>
        <button className="btn" onClick={keep} disabled={!st.previewing || !!st.exporting} title="Keep this frame in the drawing (one undo step)" data-testid="anim-keep">
          Keep frame
        </button>
        <label className="anim-check">
          <input type="checkbox" checked={st.loop} onChange={(e) => setLoop(e.target.checked)} data-testid="anim-loop" />
          Loop
        </label>
      </div>
      <div className="anim-row">
        <input
          type="range"
          className="anim-slider"
          min={0}
          max={a.duration}
          step={1 / a.fps}
          value={Math.min(a.duration, st.t)}
          aria-label="Time"
          disabled={!!st.exporting}
          onChange={(e) => seek(Number(e.target.value))}
          data-testid="anim-time"
        />
        <NumberField key={`${round(st.t, 3)}`} value={round(st.t, 3)} min={0} max={a.duration} label="Time (s)" testId="anim-time-value" onCommit={seek} />
        <span className="anim-unit">/ {round(a.duration, 2)} s</span>
      </div>
    </div>
  )
}

const presetValue = (s: { width: number; height: number }): string => `${s.width}x${s.height}`

/**
 * Exportar video: GIF (en cualquier navegador) o WebM (si el navegador lo graba), del tamaño de la vista, de uno de los
 * habituales o a medida. Mientras exporta muestra el avance y Cancel.
 */
function ExportVideo({ a }: { a: AnimationDef }) {
  const st = useStore((s) => s.anim)
  const run = useStore((s) => s.animExport)
  const cancel = useStore((s) => s.animCancelExport)
  const [format, setFormat] = useState<VideoFormat>('gif')
  const [sizeChoice, setSizeChoice] = useState('view')
  const [custom, setCustom] = useState('800x600')
  const webm = useMemo(() => webmMime() !== null, [])
  const size = sizeChoice === 'view' ? null : parseVideoSize(sizeChoice === 'custom' ? custom : sizeChoice)
  const badSize = sizeChoice !== 'view' && !size
  const ex = st.exporting
  return (
    <div className="anim-transport">
      <div className="anim-row">
        <label className="anim-label">
          Video
          <select className="field anim-grow" value={format} disabled={!!ex} onChange={(e) => setFormat(e.target.value as VideoFormat)} data-testid="anim-export-format">
            <option value="gif">GIF</option>
            <option value="webm">{webm ? 'WebM' : 'WebM (not in this browser)'}</option>
          </select>
        </label>
        <label className="anim-label">
          Size
          <select className="field anim-grow" value={sizeChoice} disabled={!!ex} onChange={(e) => setSizeChoice(e.target.value)} data-testid="anim-export-size">
            <option value="view">View</option>
            {VIDEO_PRESETS.map((p) => (
              <option key={presetValue(p)} value={presetValue(p)}>
                {p.width}×{p.height}
              </option>
            ))}
            <option value="custom">Custom</option>
          </select>
        </label>
      </div>
      {sizeChoice === 'custom' && (
        <div className="anim-row">
          <label className="anim-label">
            Width × height (px)
            <input className={`field anim-grow${badSize ? ' anim-bad' : ''}`} value={custom} disabled={!!ex} aria-label="Video size in pixels" onChange={(e) => setCustom(e.target.value)} data-testid="anim-export-custom" />
          </label>
        </div>
      )}
      {format === 'webm' && !webm && (
        <p className="anim-msg" data-testid="anim-export-nowebm">
          This browser cannot record WebM video.{' '}
          <button className="btn" onClick={() => setFormat('gif')}>
            Use GIF
          </button>
        </p>
      )}
      <div className="anim-row">
        {ex ? (
          <>
            <progress className="anim-grow" max={ex.total} value={ex.done} data-testid="anim-export-progress" />
            <span className="anim-unit">
              {ex.done}/{ex.total}
            </span>
            <button className="btn" onClick={cancel} data-testid="anim-export-cancel">
              Cancel
            </button>
          </>
        ) : (
          <>
            <button className="btn" onClick={() => run({ format, size })} disabled={badSize || (format === 'webm' && !webm)} data-testid="anim-export">
              Export video
            </button>
            <span className="anim-unit">
              {frameCount(a)} frames at {a.fps} fps
            </span>
          </>
        )}
      </div>
    </div>
  )
}

/**
 * Panel de animaciones (ANIMATE): elegir, crear, renombrar y borrar animaciones; duración, fps y pistas (unión,
 * órbita, vistas guardadas, explosión) con sus cuadros clave; reproducir, pausar, ir a un tiempo, detener (todo vuelve) o
 * dejar el cuadro (un paso de deshacer); exportar video (GIF o WebM). No modal: el dibujo se ve mientras se reproduce.
 */
export function AnimationPanel() {
  const open = useStore((s) => s.animOpen)
  const doc = useStore((s) => s.doc)
  useStore((s) => s.version)
  const st = useStore((s) => s.anim)
  const close = useStore((s) => s.closeAnimate)
  const select = useStore((s) => s.animSelect)
  const edit = useStore((s) => s.animEdit)
  const [choice, setChoice] = useState('')
  if (!open) return null

  const list = doc.animations
  const a = list.find((x) => x.id === st.id) ?? null
  const joints = doc.joints
  const views = doc.namedViews()
  const { cameras } = doc.renderSetup
  const options = trackOptions(joints, views, cameras)
  const pick = options.some((o) => o.value === choice) ? choice : (options[0]?.value ?? '')
  const replace = (next: AnimationDef) => edit(list.map((x) => (x.id === next.id ? normalizeAnimation(next) : x)))
  const create = () => {
    const n = newAnimation(list)
    edit([...list, n])
    select(n.id)
  }
  const remove = () => {
    if (!a) return
    edit(list.filter((x) => x.id !== a.id))
    select(list.find((x) => x.id !== a.id)?.id ?? null)
  }
  const addTrack = () => {
    const tr = a && newTrack(pick, a, doc)
    if (a && tr) replace({ ...a, tracks: [...a.tracks, tr] })
  }
  const rename = (name: string) => {
    const n = name.trim()
    if (a && n && !list.some((x) => x.id !== a.id && x.name.toLowerCase() === n.toLowerCase())) replace({ ...a, name: n })
  }
  const done = () => {
    close()
    focusCommandLine()
  }

  return (
    <div className="anim-panel" role="dialog" aria-labelledby="anim-title" data-testid="animation-panel">
      <div className="hist-head">
        <h2 id="anim-title">Animation</h2>
        <span className="hist-handle">{st.previewing ? 'Preview: Stop puts everything back' : ''}</span>
        <button className="icon-btn" onClick={done} aria-label="Close">
          <UiIcon name="close" />
        </button>
      </div>
      <div className="anim-row">
        <select className="field anim-grow" value={a?.id ?? ''} aria-label="Animation" onChange={(e) => select(e.target.value || null)} data-testid="anim-select">
          {!a && <option value="">No animation</option>}
          {list.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
        <button className="btn" onClick={create} data-testid="anim-new">
          New
        </button>
        <button className="btn" onClick={remove} disabled={!a} data-testid="anim-delete">
          Delete
        </button>
      </div>
      {!a ? (
        <p className="hist-empty">No animation yet: New creates one. Joints (JOINT) give the values to animate.</p>
      ) : (
        <>
          <div className="anim-row">
            <label className="anim-label">
              Name
              <CommitField key={a.name} value={a.name} label="Name" testId="anim-name" className="anim-grow" onCommit={rename} />
            </label>
          </div>
          <div className="anim-row">
            <label className="anim-label">
              Duration (s)
              <NumberField key={`d${a.duration}`} value={a.duration} min={MIN_DURATION} max={MAX_DURATION} label="Duration (s)" testId="anim-duration" onCommit={(duration) => replace({ ...a, duration })} />
            </label>
            <label className="anim-label">
              FPS
              <NumberField key={`f${a.fps}`} value={a.fps} min={MIN_FPS} max={MAX_FPS} label="Frames per second" testId="anim-fps" onCommit={(fps) => replace({ ...a, fps })} />
            </label>
          </div>
          <ol className="anim-tracks">
            {a.tracks.map((tr, i) => (
              <TrackRow
                // Las pistas no tienen id: el orden es su identidad.
                key={`${a.id}-${i}-${tr.kind}`}
                track={tr}
                index={i}
                joints={joints}
                views={views}
                cameras={cameras}
                onChange={(next) => replace({ ...a, tracks: a.tracks.map((x, k) => (k === i ? next : x)) })}
                onRemove={() => replace({ ...a, tracks: a.tracks.filter((_, k) => k !== i) })}
              />
            ))}
          </ol>
          {!a.tracks.length && <p className="hist-note">No tracks: add a joint, the camera orbit, saved views or an exploded view.</p>}
          <div className="anim-row">
            <select className="field anim-grow" value={pick} aria-label="Track to add" onChange={(e) => setChoice(e.target.value)} data-testid="anim-add-kind">
              {options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            <button className="btn" onClick={addTrack} disabled={!pick} data-testid="anim-add-track">
              Add track
            </button>
          </div>
          <Transport a={a} />
          <ExportVideo a={a} />
          {st.conflicts.length > 0 && (
            <p className="anim-warn" data-testid="anim-conflicts">
              Joint(s) that cannot be met in some frame: {st.conflicts.join(', ')}.
            </p>
          )}
        </>
      )}
      {st.message && (
        <p className="anim-msg" data-testid="anim-message">
          {st.message}
        </p>
      )}
    </div>
  )
}
