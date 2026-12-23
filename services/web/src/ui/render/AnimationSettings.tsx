import { useEffect, useState } from 'react'
import { useStore } from '../../store/store'
import { useRender } from '../../store/render'
import { videoConfig } from '../../core/animation/film'
import { frameCount, MAX_DURATION, MAX_FPS, MIN_DURATION, MIN_FPS } from '../../core/animation/timeline'
import type { AnimationDef } from '../../core/document/types'
import type { FilmFormat } from '../../core/render/setup'
import { CommitField, NumberField } from '../AnimationPanel'
import { createAnimation, currentAnimation, deleteAnimation, frameSize, openTimeline, saveAnimation } from './animation'
import { setSetup } from './actions'
import { Slider } from './controls'

const SIZES: Array<[string, number]> = [['Small', 960], ['Medium', 1280], ['Full HD', 1920], ['4K', 3840]]
const QUALITY: Array<[string, number]> = [['Draft', 16], ['Good', 64], ['High', 256], ['Best', 1000]]
const FORMATS: Array<[FilmFormat, string, string]> = [
  ['webm', 'Video', 'A WebM video: it plays in browsers and can be uploaded anywhere.'],
  ['gif', 'GIF', 'Plays by itself in chats and e-mail. Only 256 colors.'],
  ['png', 'Images', 'One numbered PNG per frame in a zip, to edit the video elsewhere.'],
]

/** La animación y el archivo que sale de ella. */
export function AnimationSettings({ onRender }: { onRender: () => void }) {
  const doc = useStore((s) => s.doc)
  useStore((s) => s.version)
  useStore((s) => s.anim.id)
  const s = doc.renderSetup
  const a = currentAnimation()
  const list = doc.animations
  const size = frameSize(s)
  const engine = useRender((r) => r.status.engine)
  const [video, setVideo] = useState(true)
  const { width, height } = size
  useEffect(() => {
    let live = true
    void videoConfig({ width, height }, 24).then((c) => live && setVideo(!!c))
    return () => {
      live = false
    }
  }, [width, height])
  if (!a)
    return (
      <div className="rv-fields" data-testid="animation-panel-render">
        <p className="rv-note">Nothing moves yet. Pick what moves in the timeline, or start an empty animation.</p>
        <button className="btn rv-film-new" onClick={() => (openTimeline(), createAnimation())} data-testid="film-new">New animation</button>
      </div>
    )
  const rename = (text: string): void => {
    const name = text.trim()
    if (name && !list.some((x) => x.id !== a.id && x.name.toLowerCase() === name.toLowerCase())) saveAnimation({ ...a, name })
  }
  const patch = (p: Partial<AnimationDef>): void => saveAnimation({ ...a, ...p })
  const about = FORMATS.find((f) => f[0] === s.animFormat)![2]
  return (
    <div className="rv-fields" data-testid="animation-panel-render">
      <div className="rv-film-pick">
        <select className="field" value={a.id} aria-label="Animation" onChange={(e) => useStore.getState().animSelect(e.target.value)} data-testid="film-select">
          {list.map((x) => (
            <option key={x.id} value={x.id}>{x.name}</option>
          ))}
        </select>
        <button className="btn btn-sm" onClick={createAnimation} data-testid="film-new">New</button>
        <button className="btn btn-sm" onClick={() => deleteAnimation(a.id)} data-testid="film-delete">Delete</button>
      </div>
      <div className="rv-wh">
        <label className="rv-film-name">
          <span>Name</span>
          <CommitField key={a.name} value={a.name} label="Name" testId="film-name" onCommit={rename} />
        </label>
        <label>
          <span>Seconds</span>
          <NumberField key={`d${a.duration}`} value={a.duration} min={MIN_DURATION} max={MAX_DURATION} label="Duration in seconds" testId="film-duration" onCommit={(duration) => patch({ duration })} />
        </label>
        <label title="More frames, smoother, and longer to render">
          <span>Frames/s</span>
          <NumberField key={`f${a.fps}`} value={a.fps} min={MIN_FPS} max={MAX_FPS} label="Frames per second" testId="film-fps" onCommit={(fps) => patch({ fps })} />
        </label>
      </div>
      <h3 className="rv-sub">File</h3>
      <Pick label="File" value={s.animFormat} options={FORMATS.map(([v, name]) => [name, v])} testId="film-format" onChange={(animFormat) => setSetup('look', { animFormat })} />
      <p className="rv-note" data-testid="film-format-note">{s.animFormat === 'webm' && !video ? 'This browser cannot write WebM video at this size. Choose GIF or images.' : about}</p>
      <h3 className="rv-sub">Size</h3>
      <Pick label="Size" value={s.animSide} options={SIZES} testId="film-size" onChange={(animSide) => setSetup('look', { animSide })} />
      <p className="rv-note">{width} × {height} pixels. The shape is the one of the image.</p>
      <h3 className="rv-sub">Quality</h3>
      <Pick label="Quality" value={s.animSamples} options={QUALITY} testId="film-quality" onChange={(animSamples) => setSetup('look', { animSamples })} />
      <Slider label="Light rays per pixel" hint="More rays, less noise, more time." value={s.animSamples} min={4} max={1000} step={1} testId="film-samples" onChange={(animSamples, live) => setSetup('look', { animSamples }, live)} />
      {engine === 'webgl2' && <p className="rv-note">This browser has no WebGPU, so the frames are not cleaned at the end. Use High or Best.</p>}
      <button className="btn primary rv-film-go" disabled={!a.tracks.length || (s.animFormat === 'webm' && !video)} onClick={onRender} data-testid="film-render">
        Render {frameCount(a)} frames
      </button>
      <p className="rv-note">It renders one frame first and tells you how long the rest will take. Keep this tab in view while it works.</p>
    </div>
  )
}

function Pick<T extends string | number>(p: { label: string; value: T; options: Array<[string, T]>; testId: string; onChange: (v: T) => void }) {
  return (
    <div className="rv-choice" role="radiogroup" aria-label={p.label}>
      {p.options.map(([name, v]) => (
        <button key={name} role="radio" aria-checked={p.value === v} className={p.value === v ? 'is-on' : ''} onClick={() => p.onChange(v)} data-testid={`${p.testId}-${v}`}>
          {name}
        </button>
      ))}
    </div>
  )
}
