import { useRef, useState } from 'react'
import { useStore } from '../../store/store'
import { useRender } from '../../store/render'
import type { Vec3 } from '../../core/math'
import type { LightingPreset, RenderLight, SceneCamera, ToneMapping } from '../../core/render/setup'
import { UiIcon } from '../uiIcons'
import { environmentBytes, INCLUDED_ENVIRONMENTS, lightingPatch } from '../../core/render/environments'
import { activateCamera, chooseEnvironment, chooseIncluded, copyLight, deleteEnvironment, importEnvironment, lightKind, originalWidth, resizeEnvironment, patchCamera, patchLight, removeCamera, removeLight, setSetup } from './actions'
import { Choice, ColorField, Section, Slider, Toggle } from './controls'

const useSetup = () => {
  useStore((s) => s.version)
  return useStore.getState().doc.renderSetup
}

const LIGHTINGS: Array<{ value: LightingPreset; label: string; about: string }> = [
  { value: 'studio', label: 'Studio', about: 'Soft studio light, for furniture and products.' },
  { value: 'softbox', label: 'Dramatic', about: 'A dark studio with hard contrast.' },
  { value: 'night', label: 'Night', about: 'Almost dark: your own lights and glowing materials do the work.' },
  { value: 'sun', label: 'Sunlight', about: 'Real sky and sun, for houses and buildings.' },
  { value: 'overcast', label: 'Overcast', about: 'Even daylight without hard shadows.' },
]

const size = (bytes: number): string => (bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1e6).toFixed(1)} MB`)

/** Fotos de 360° que iluminan y rodean el modelo. */
function Photos() {
  const s = useSetup()
  const list = useStore((st) => st.doc).environments
  const file = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const current = s.lighting === 'image' ? list.find((e) => e.id === s.envImage) : undefined
  const run = (what: string, job: Promise<string | null>): void => {
    setBusy(what)
    setError(null)
    void job.then(setError).finally(() => setBusy(null))
  }
  const about = INCLUDED_ENVIRONMENTS.find((e) => e.source === current?.source)
  const full = current && originalWidth(current.id)
  const other = current && full && full > 2048 ? (current.width > 2048 ? 2048 : 4096) : null
  return (
    <>
      <h3 className="rv-subhead">Photo environments</h3>
      <div className="rv-photos" role="radiogroup" aria-label="Photo environments" aria-busy={!!busy}>
        {INCLUDED_ENVIRONMENTS.map((e) => (
          <button
            key={e.source}
            role="radio"
            aria-checked={current?.source === e.source}
            className={`rv-photo${current?.source === e.source ? ' is-on' : ''}${busy === e.source ? ' is-busy' : ''}`}
            title={e.about}
            onClick={() => run(e.source, chooseIncluded(e.source).then((ok) => (ok ? null : `${e.name} could not be loaded. Check your connection and try again.`)))}
            data-testid={`photo-${e.source}`}
          >
            <img src={`${import.meta.env.BASE_URL}render/hdri/${e.source}.jpg`} alt="" loading="lazy" draggable={false} />
            <span>{e.name}</span>
          </button>
        ))}
        {list.filter((e) => !e.source).map((e) => (
          <button key={e.id} role="radio" aria-checked={current?.id === e.id} className={`rv-photo${current?.id === e.id ? ' is-on' : ''}`} title={e.name} onClick={() => chooseEnvironment(e.id)} data-testid={`photo-${e.id}`}>
            <img src={e.color} alt="" draggable={false} />
            <span>{e.name}</span>
          </button>
        ))}
        <button className={`rv-photo rv-photo-add${busy === 'import' ? ' is-busy' : ''}`} title="An equirectangular .hdr or .exr file. You can also drop it on the scene." onClick={() => file.current?.click()} disabled={!!busy} data-testid="photo-import">
          <i aria-hidden="true">
            <UiIcon name="plus" size={16} />
          </i>
          <span>{busy === 'import' ? 'Reading…' : 'Import HDRI'}</span>
        </button>
      </div>
      <input
        ref={file}
        type="file"
        // En iPhone, un tipo que el sistema no conoce deja el archivo gris: se acepta cualquiera y se revisa al leerlo.
        accept={/iPhone|iPad|Android/.test(navigator.userAgent) ? undefined : '.hdr,.exr'}
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) run('import', importEnvironment(f))
        }}
        data-testid="photo-input"
      />
      {error && <p className="rv-note rv-photo-error" role="alert">{error}</p>}
      {current && (
        <div className="rv-photo-info" data-testid="photo-info">
          <p className="rv-note">
            {about ? `${about.about} ` : ''}
            {`${current.width} × ${current.height}. Adds ${size(environmentBytes(current))} to the drawing.`}
          </p>
          {!current.source && (
            <div className="rv-photo-acts">
              {other && (
                <button className="btn" disabled={!!busy} title={other > 2048 ? 'Sharper background, a larger drawing' : 'A smaller drawing'} onClick={() => run('import', resizeEnvironment(current.id, other))} data-testid="photo-resize">
                  Save in {other > 2048 ? '4K' : '2K'}
                </button>
              )}
              <button className="btn" onClick={() => deleteEnvironment(current.id)} data-testid="photo-remove">
                Remove
              </button>
            </div>
          )}
        </div>
      )}
    </>
  )
}

/** Luz del entorno y lo que hay detrás del modelo. */
export function EnvironmentPanel() {
  const s = useSetup()
  const photo = s.lighting === 'image'
  return (
    <div data-testid="environment-panel">
      <div className="rv-presets" role="radiogroup" aria-label="Lighting">
        {LIGHTINGS.map((l) => (
          <button
            key={l.value}
            role="radio"
            aria-checked={s.lighting === l.value}
            title={l.about}
            className={`rv-preset rv-light-${l.value}${s.lighting === l.value ? ' is-on' : ''}`}
            onClick={() => setSetup('scene', lightingPatch(s, l.value))}
            data-testid={`lighting-${l.value}`}
          >
            <i aria-hidden="true" />
            <strong>{l.label}</strong>
          </button>
        ))}
      </div>
      {!photo && <p className="rv-note rv-preset-about">{LIGHTINGS.find((l) => l.value === s.lighting)?.about}</p>}
      <Photos />
      <div className="rv-fields">
        <Slider label="Brightness" value={s.envIntensity} min={0} max={4} testId="light-intensity" onChange={(v, live) => setSetup('light', { envIntensity: v }, live)} />
        {s.lighting === 'sun' ? (
          <>
            <Slider label="Sun direction" hint="0 is +Y in the drawing, 90 is +X." value={s.sunAzimuth} min={0} max={360} unit="°" testId="sun-azimuth" onChange={(v, live) => setSetup('light', { sunAzimuth: v }, live)} />
            <Slider label="Sun height" hint="Low gives long, warm shadows." value={s.sunElevation} min={2} max={90} step={1} unit="°" testId="sun-elevation" onChange={(v, live) => setSetup('light', { sunElevation: v }, live)} />
            <Slider label="Clouds" value={s.clouds} min={0} max={1} testId="sun-clouds" onChange={(v, live) => setSetup('light', { clouds: v }, live)} />
            <Slider label="Haze" hint="2 is a clear mountain sky, 10 is hazy." value={s.turbidity} min={2} max={10} step={0.1} testId="sun-turbidity" onChange={(v, live) => setSetup('light', { turbidity: v }, live)} />
          </>
        ) : (
          <Slider label={photo ? 'Turn the photo' : 'Turn the lights'} hint={photo ? 'You can also drag the yellow handle in the scene: it shows where the strongest light comes from.' : 'Moves the lights around the model.'} value={s.envRotation} min={-180} max={180} unit="°" testId="light-rotation" onChange={(v, live) => setSetup(lightKind(), { envRotation: v }, live)} />
        )}
      </div>
      <Section name="Backdrop" about="What the model stands on and what is behind it." open>
        <Choice
          label="Backdrop"
          value={s.backdrop}
          testId="backdrop"
          options={[
            ...(photo ? [{ value: 'ground' as const, label: 'Photo', hint: 'The ground in the photo. Your model stands on it and casts its shadow' }] : []),
            { value: 'cyclorama', label: 'Seamless', hint: 'Floor and wall in one curved sheet, like a photo studio' },
            { value: 'floor', label: 'Floor', hint: 'A large flat floor' },
            { value: 'none', label: 'None', hint: 'Only your model' },
          ]}
          onChange={(v) => setSetup('scene', { backdrop: v })}
        />
        {s.backdrop === 'ground' && <Slider label="Photo height" hint="How high the camera that took the photo was, in meters. Raise it if the ground looks too close." value={s.envHeight / 1000} min={0.3} max={10} step={0.1} unit="m" testId="photo-height" onChange={(v, live) => setSetup('scene', { envHeight: Math.round(v * 1000) }, live)} />}
        {s.backdrop !== 'none' && s.backdrop !== 'ground' && <ColorField label="Backdrop color" value={s.backdropColor} testId="backdrop-color" onChange={(v, live) => setSetup('scene', { backdropColor: v }, live)} />}
        <Toggle label="Transparent background" hint="Saves the PNG without background, to place it over anything." value={s.transparent} testId="bg-transparent" onChange={(v) => setSetup('light', { transparent: v })} />
        {!s.transparent && <Toggle label={photo ? 'Show the photo behind' : 'Show the sky or studio'} value={s.showSky} testId="bg-sky" onChange={(v) => setSetup('light', { showSky: v })} />}
        {!s.transparent && !s.showSky && <ColorField label="Background color" value={s.backgroundColor} testId="bg-color" onChange={(v, live) => setSetup('light', { backgroundColor: v }, live)} />}
      </Section>
    </div>
  )
}

/** Nombre editable de una cámara o una luz. */
function NameField({ value, label, onChange }: { value: string; label: string; onChange: (v: string) => void }) {
  return <input key={value} className="field rv-mat-name" defaultValue={value} aria-label={label} maxLength={80} onBlur={(e) => e.target.value.trim() && e.target.value !== value && onChange(e.target.value.trim())} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} data-testid="scene-name" />
}

export function LampPanel({ id }: { id: string }) {
  const s = useSetup()
  const l = s.lights.find((x) => x.id === id)
  if (!l) return <Gone what="light" />
  const patch = (p: Partial<RenderLight>, live = false): void => patchLight(id, p, live)
  return (
    <div data-testid="lamp-panel">
      <header className="rv-obj-head">
        <NameField value={l.name} label="Light name" onChange={(name) => patch({ name })} />
        <button className="icon-btn" title="Make a copy" aria-label="Make a copy" onClick={() => {
          const copy = copyLight(id)
          if (copy) useRender.getState().setPick({ kind: 'light', id: copy })
        }} data-testid="lamp-copy">
          <UiIcon name="copy" />
        </button>
        <button className="icon-btn" title="Remove" aria-label={`Remove ${l.name}`} onClick={() => removeLight(id)} data-testid="lamp-remove">
          <UiIcon name="trash" />
        </button>
      </header>
      <div className="rv-fields">
        <Toggle label="On" value={l.on} testId="lamp-on" onChange={(on) => patch({ on })} />
        <Choice
          label="Kind of light"
          value={l.kind}
          testId="lamp-kind"
          options={[
            { value: 'area', label: 'Panel', hint: 'A glowing rectangle: soft shadows, like a window or a studio softbox' },
            { value: 'spot', label: 'Spot', hint: 'A cone of light, like a ceiling spot' },
            { value: 'point', label: 'Bulb', hint: 'Shines in every direction' },
          ]}
          onChange={(kind) => patch({ kind, intensity: rekind(l, kind) })}
        />
        <Slider label="Brightness" value={l.intensity} min={0} max={Math.max(60, l.intensity * 2)} testId="lamp-intensity" onChange={(v, live) => patch({ intensity: v }, live)} />
        <ColorField label="Color" value={l.color} testId="lamp-color" onChange={(v, live) => patch({ color: v }, live)} />
        <div className="rv-choice" role="group" aria-label="Color temperature">
          {WARMTH.map(([name, color, hint]) => (
            <button key={name} title={hint} className={l.color === color ? 'is-on' : ''} aria-pressed={l.color === color} onClick={() => patch({ color })}>
              {name}
            </button>
          ))}
        </div>
        {l.kind === 'area' && (
          <>
            <Slider label="Width" hint="Larger panels give softer shadows." value={l.size[0]} min={20} max={4000} unit="mm" testId="lamp-width" onChange={(v, live) => patch({ size: [Math.max(1, v), l.size[1]] }, live)} />
            <Slider label="Height" value={l.size[1]} min={20} max={4000} unit="mm" testId="lamp-height" onChange={(v, live) => patch({ size: [l.size[0], Math.max(1, v)] }, live)} />
          </>
        )}
        {l.kind === 'spot' && (
          <>
            <Slider label="Beam" hint="How wide the cone opens." value={l.angle} min={2} max={160} step={1} unit="°" testId="lamp-angle" onChange={(v, live) => patch({ angle: v }, live)} />
            <Slider label="Soft edge" value={l.softness} min={0} max={1} testId="lamp-softness" onChange={(v, live) => patch({ softness: v }, live)} />
          </>
        )}
      </div>
      <Place value={l} aims={l.kind !== 'point'} onChange={patch} />
    </div>
  )
}

const WARMTH: Array<[string, string, string]> = [
  ['Candle', '#ffc48a', '2200 K'],
  ['Warm', '#fff1e0', '3000 K, like a home lamp'],
  ['Neutral', '#fffaf4', '4000 K'],
  ['Cool', '#e6efff', '6500 K, like an overcast sky'],
]

/** Un panel mide su brillo por superficie; los otros, el total. */
function rekind(l: RenderLight, to: RenderLight['kind']): number {
  if ((l.kind === 'area') === (to === 'area')) return l.intensity
  const area = Math.max(0.0025, (l.size[0] * l.size[1]) / 1e6)
  return Math.max(0.1, Math.round(10 * (to === 'area' ? Math.min(60, l.intensity / area) : l.intensity * area)) / 10)
}

/** Posición y destino, con números. */
function Place({ value, aims, onChange }: { value: { position: Vec3; target: Vec3 }; aims: boolean; onChange: (p: { position?: Vec3; target?: Vec3 }) => void }) {
  useStore((s) => s.version)
  const rows: Array<['position' | 'target', string]> = aims ? [['position', 'Position'], ['target', 'Looks at']] : [['position', 'Position']]
  return (
    <Section name="Position" about="Drag it in the scene, or type exact coordinates in drawing units.">
      {rows.map(([k, label]) => (
        <fieldset className="rv-xyz" key={k}>
          <legend>{label}</legend>
          {(['X', 'Y', 'Z'] as const).map((axis, i) => (
            <label key={axis}>
              <span>{axis}</span>
              <input
                key={value[k][i]}
                className="field"
                inputMode="decimal"
                defaultValue={Math.round(value[k][i] * 1000) / 1000}
                aria-label={`${label} ${axis}`}
                onBlur={(e) => {
                  const v = Number(e.target.value.replace(',', '.'))
                  if (e.target.value.trim() && Number.isFinite(v) && Math.abs(v - value[k][i]) > 1e-3) onChange({ [k]: value[k].map((x, j) => (j === i ? v : x)) as Vec3 })
                }}
                onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                data-testid={`place-${k}-${axis.toLowerCase()}`}
              />
            </label>
          ))}
        </fieldset>
      ))}
    </Section>
  )
}

const Gone = ({ what }: { what: string }) => <p className="rv-about rv-gone">That {what} is no longer in the drawing.</p>

const LENSES: Array<[string, number, string]> = [
  ['Wide', 24, 'Takes in a whole room'],
  ['Normal', 50, 'What the eye sees'],
  ['Portrait', 85, 'Flatters furniture and products'],
  ['Long', 135, 'Almost without perspective'],
]

export function CameraPanel({ id }: { id: string }) {
  const s = useSetup()
  const looking = useRender((r) => r.looking)
  const focusing = useRender((r) => r.focusing)
  const { set } = useRender.getState()
  const c = s.cameras.find((x) => x.id === id)
  if (!c) return <Gone what="camera" />
  const patch = (p: Partial<SceneCamera>, live = false): void => patchCamera(id, p, live)
  const blur = c.fStop > 0
  return (
    <div data-testid="camera-panel">
      <header className="rv-obj-head">
        <NameField value={c.name} label="Camera name" onChange={(name) => patch({ name })} />
        <button className="icon-btn" title="Remove" aria-label={`Remove ${c.name}`} onClick={() => removeCamera(id)} data-testid="camera-remove">
          <UiIcon name="trash" />
        </button>
      </header>
      <div className="rv-fields">
        <div className="rv-pair">
          <button className={`btn${looking === id ? ' on' : ''}`} aria-pressed={looking === id} title="The scene view becomes this camera: turn, move and zoom it as any view" onClick={() => set({ view: 'scene', looking: looking === id ? null : id })} data-testid="camera-look">
            <UiIcon name="eye" /> {looking === id ? 'Stop looking' : 'Look through'}
          </button>
          <button className="btn" disabled={s.activeCamera === id} title="Preview and Render image use this camera" onClick={() => activateCamera(id)} data-testid="camera-use">
            {s.activeCamera === id ? 'Renders with this' : 'Render with this'}
          </button>
        </div>
        <Slider label="Lens" hint="Wide (24 mm) takes in rooms; long (85 mm) flatters furniture and products." value={c.focalLength} min={14} max={200} step={1} unit="mm" testId="camera-lens" onChange={(v, live) => patch({ focalLength: Math.min(400, Math.max(8, v)) }, live)} />
        <div className="rv-choice" role="group" aria-label="Lens presets">
          {LENSES.map(([name, mm, hint]) => (
            <button key={mm} title={`${mm} mm. ${hint}`} aria-pressed={c.focalLength === mm} className={c.focalLength === mm ? 'is-on' : ''} onClick={() => patch({ focalLength: mm })} data-testid={`lens-${mm}`}>
              {name}
            </button>
          ))}
        </div>
        <Slider label="Exposure" hint="Each step doubles the light. It does not start the image over." value={c.exposure} min={-4} max={4} step={0.05} testId="camera-exposure" onChange={(v, live) => patch({ exposure: v }, live)} />
        <Toggle label="Straight verticals" hint="Walls and legs stay vertical, as in architecture photos." value={c.straightVerticals} testId="camera-verticals" onChange={(v) => patch({ straightVerticals: v })} />
      </div>
      <Section name="Background blur" about="Depth of field: what is not in focus gets soft, like a real camera." active={blur} open>
        <Toggle label="Blur what is out of focus" value={blur} testId="camera-dof" onChange={(v) => patch({ fStop: v ? 2.8 : 0 })} />
        {blur && (
          <>
            <Slider label="Aperture f/" hint="Small numbers blur more." value={c.fStop} min={0.7} max={16} step={0.1} testId="camera-fstop" onChange={(v, live) => patch({ fStop: Math.max(0.1, v) }, live)} />
            <button className={`btn${focusing ? ' on' : ''}`} aria-pressed={focusing} onClick={() => set({ focusing: !focusing, placing: null })} data-testid="camera-focus">
              <UiIcon name="target" /> {focusing ? 'Click what must be sharp' : 'Choose what is in focus'}
            </button>
          </>
        )}
      </Section>
      <Place value={c} aims onChange={patch} />
    </div>
  )
}

const RATIOS: Array<[string, number]> = [
  ['3:2', 1.5],
  ['16:9', 16 / 9],
  ['1:1', 1],
  ['4:5', 0.8],
  ['9:16', 9 / 16],
]
const SIZES: Array<[string, number]> = [
  ['Small', 1280],
  ['Full HD', 1920],
  ['Large', 2560],
  ['4K', 3840],
]
const QUALITY: Array<[string, number]> = [
  ['Draft', 32],
  ['Good', 128],
  ['High', 512],
  ['Best', 2000],
]
const TONES: Array<{ value: ToneMapping; label: string; hint: string }> = [
  { value: 'agx', label: 'Film', hint: 'AgX: soft highlights, natural colors' },
  { value: 'aces', label: 'Contrast', hint: 'ACES: deeper blacks, stronger colors' },
  { value: 'neutral', label: 'Product', hint: 'Keeps the exact colors of the materials' },
  { value: 'linear', label: 'Raw', hint: 'No curve: for retouching later' },
]

export function ImagePanel() {
  const s = useSetup()
  const engine = useRender((r) => r.status.engine)
  const long = Math.max(s.width, s.height)
  const ratio = s.width / s.height
  const size = (side: number, r: number): void => setSetup('output', r >= 1 ? { width: side, height: Math.round(side / r) } : { width: Math.round(side * r), height: side })
  return (
    <div data-testid="image-panel">
      <div className="rv-fields">
        <h3 className="rv-sub">Shape</h3>
        <div className="rv-choice" role="radiogroup" aria-label="Shape">
          {RATIOS.map(([name, r]) => {
            const on = Math.abs(ratio - r) < 0.01
            return (
              <button key={name} role="radio" aria-checked={on} className={on ? 'is-on' : ''} onClick={() => size(long, r)} data-testid={`ratio-${name.replace(':', '-')}`}>
                <i className="rv-ratio" style={{ aspectRatio: String(r), [r >= 1 ? 'width' : 'height']: 14 }} aria-hidden="true" />
                {name}
              </button>
            )
          })}
        </div>
        <h3 className="rv-sub">Size</h3>
        <div className="rv-choice" role="radiogroup" aria-label="Size">
          {SIZES.map(([name, px]) => (
            <button key={name} role="radio" aria-checked={long === px} className={long === px ? 'is-on' : ''} onClick={() => size(px, ratio)} data-testid={`size-${px}`}>
              {name}
            </button>
          ))}
        </div>
        <div className="rv-wh">
          {(['width', 'height'] as const).map((k) => (
            <label key={k}>
              <span>{k === 'width' ? 'Width' : 'Height'}</span>
              <input key={s[k]} className="field" type="number" min={16} max={8192} defaultValue={s[k]} onBlur={(e) => Number(e.target.value) !== s[k] && Number(e.target.value) > 0 && setSetup('output', { [k]: Number(e.target.value) })} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} data-testid={`image-${k}`} />
            </label>
          ))}
          <span className="rv-unit">pixels</span>
        </div>
        <h3 className="rv-sub">Quality</h3>
        <div className="rv-choice" role="radiogroup" aria-label="Quality">
          {QUALITY.map(([name, n]) => (
            <button key={name} role="radio" aria-checked={s.samples === n} className={s.samples === n ? 'is-on' : ''} onClick={() => setSetup('output', { samples: n })} data-testid={`quality-${n}`}>
              {name}
            </button>
          ))}
        </div>
        <Slider label="Light rays per pixel" hint="More rays, less noise, more time." value={s.samples} min={8} max={2000} step={1} testId="image-samples" onChange={(v, live) => setSetup('output', { samples: v }, live)} />
        {engine === 'webgpu' ? (
          <Toggle label="Clean the noise at the end" hint="Runs on this computer." value={s.denoise} testId="image-denoise" onChange={(v) => setSetup('output', { denoise: v })} />
        ) : (
          engine && <p className="rv-note">This browser has no WebGPU, so the image is not cleaned at the end. Use High or Best.</p>
        )}
      </div>
      <Section name="Tone" about="Developing the picture, as film does. It does not start over." open>
        <Choice label="Tone" value={s.toneMapping} options={TONES} testId="tone" onChange={(v) => setSetup('look', { toneMapping: v })} />
      </Section>
      <Section name="Edges" about="Real edges are never perfectly sharp: a thin rounded line catches the light. Your model does not change." active={s.edgeWidth > 0}>
        <Slider label="Rounding" value={s.edgeWidth} min={0} max={6} step={0.1} unit="mm" testId="image-edges" onChange={(v, live) => setSetup('scene', { edgeWidth: v }, live)} />
      </Section>
    </div>
  )
}
