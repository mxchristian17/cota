import { useStore } from '../../store/store'
import { useRender } from '../../store/render'
import type { LightingPreset, RenderLight, ToneMapping } from '../../core/render/setup'
import { UiIcon } from '../uiIcons'
import type { RenderSession } from '../../render/realistic/session'
import { setSetup } from './actions'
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

export function LightPanel({ session }: { session: RenderSession | null }) {
  const s = useSetup()
  const outdoors = s.lighting === 'sun' || s.lighting === 'overcast'
  return (
    <div data-testid="light-panel">
      <div className="rv-presets" role="radiogroup" aria-label="Lighting">
        {LIGHTINGS.map((l) => (
          <button
            key={l.value}
            role="radio"
            aria-checked={s.lighting === l.value}
            title={l.about}
            className={`rv-preset rv-light-${l.value}${s.lighting === l.value ? ' is-on' : ''}`}
            onClick={() => {
              const out = l.value === 'sun' || l.value === 'overcast'
              // Afuera se ve el cielo sobre un piso; adentro, el telón.
              setSetup('scene', { lighting: l.value, ...(out !== outdoors ? { showSky: out, backdrop: out ? 'floor' : 'cyclorama' } : {}) })
            }}
            data-testid={`lighting-${l.value}`}
          >
            <i aria-hidden="true" />
            <strong>{l.label}</strong>
          </button>
        ))}
      </div>
      <p className="rv-note rv-preset-about">{LIGHTINGS.find((l) => l.value === s.lighting)?.about}</p>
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
          <Slider label="Turn the lights" hint="Moves the lights around the model." value={s.envRotation} min={-180} max={180} unit="°" testId="light-rotation" onChange={(v, live) => setSetup('light', { envRotation: v }, live)} />
        )}
      </div>
      <Section name="Backdrop" about="What the model stands on and what is behind it." open>
        <Choice
          label="Backdrop"
          value={s.backdrop}
          testId="backdrop"
          options={[
            { value: 'cyclorama', label: 'Seamless', hint: 'Floor and wall in one curved sheet, like a photo studio' },
            { value: 'floor', label: 'Floor', hint: 'A large flat floor' },
            { value: 'none', label: 'None', hint: 'Only your model' },
          ]}
          onChange={(v) => setSetup('scene', { backdrop: v })}
        />
        {s.backdrop !== 'none' && <ColorField label="Backdrop color" value={s.backdropColor} testId="backdrop-color" onChange={(v, live) => setSetup('scene', { backdropColor: v }, live)} />}
        <Toggle label="Transparent background" hint="Saves the PNG without background, to place it over anything." value={s.transparent} testId="bg-transparent" onChange={(v) => setSetup('light', { transparent: v })} />
        {!s.transparent && <Toggle label="Show the sky or studio" value={s.showSky} testId="bg-sky" onChange={(v) => setSetup('light', { showSky: v })} />}
        {!s.transparent && !s.showSky && <ColorField label="Background color" value={s.backgroundColor} testId="bg-color" onChange={(v, live) => setSetup('light', { backgroundColor: v }, live)} />}
      </Section>
      <Lights lights={s.lights} session={session} />
    </div>
  )
}

const KIND: Record<RenderLight['kind'], string> = { area: 'Panel', spot: 'Spot', point: 'Bulb' }

function Lights({ lights, session }: { lights: RenderLight[]; session: RenderSession | null }) {
  const save = (list: RenderLight[], live = false, key = ''): void => setSetup('light', { lights: list }, live && !!key)
  const patch = (id: string, p: Partial<RenderLight>, live = false): void => save(lights.map((l) => (l.id === id ? { ...l, ...p } : l)), live, id)
  const add = (kind: RenderLight['kind']): void => {
    if (!session?.scene) return
    const c = session.camera()
    const k = 1000 * session.scene.metersPerUnit
    const reach = Math.hypot(...[0, 1, 2].map((i) => c.position[i] - c.target[i])) * k
    let n = lights.length + 1
    while (lights.some((l) => l.id === `RL${n}`)) n++
    const strength = Math.max(1, (reach / 1000) ** 2 * 3)
    save([...lights, { id: `RL${n}`, name: `${KIND[kind]} ${n}`, kind, position: c.position, target: c.target, size: kind === 'area' ? [reach / 4, reach / 4] : [40, 40], color: '#fff1e0', intensity: Math.round(kind === 'area' ? 12 : strength), on: true }])
  }
  return (
    <Section name="Your lights" about="Lamps you add. Each new one is placed where the camera is, pointing where it looks." active={lights.length > 0} open={lights.length > 0}>
      <div className="rv-choice rv-add">
        {(['area', 'spot', 'point'] as const).map((k) => (
          <button key={k} onClick={() => add(k)} data-testid={`light-add-${k}`}>
            <UiIcon name="plus" size={12} /> {KIND[k]}
          </button>
        ))}
      </div>
      {lights.map((l) => (
        <div className="rv-lamp" key={l.id} data-testid={`light-${l.id}`}>
          <header>
            <input type="checkbox" checked={l.on} aria-label={`${l.name} on`} onChange={(e) => patch(l.id, { on: e.target.checked })} />
            <strong>{l.name}</strong>
            <button className="btn btn-sm" onClick={() => session?.scene && patch(l.id, { position: session.camera().position, target: session.camera().target })} title="Puts the lamp where the camera is now" data-testid={`light-${l.id}-move`}>
              Move to camera
            </button>
            <button className="icon-btn" aria-label={`Remove ${l.name}`} title="Remove" onClick={() => save(lights.filter((x) => x.id !== l.id))} data-testid={`light-${l.id}-remove`}>
              <UiIcon name="trash" />
            </button>
          </header>
          <Slider label="Brightness" value={l.intensity} min={0} max={Math.max(60, l.intensity * 2)} testId={`light-${l.id}-intensity`} onChange={(v, live) => patch(l.id, { intensity: v }, live)} />
          <ColorField label="Color" value={l.color} testId={`light-${l.id}-color`} onChange={(v, live) => patch(l.id, { color: v }, live)} />
          {l.kind === 'area' && <Slider label="Size" hint="Larger panels give softer shadows." value={l.size[0]} min={20} max={4000} unit="mm" testId={`light-${l.id}-size`} onChange={(v, live) => patch(l.id, { size: [v, v] }, live)} />}
        </div>
      ))}
    </Section>
  )
}

const ANGLES: Array<[string, number, number]> = [
  ['Front', 0, 0.12],
  ['Three quarter', -0.6, 0.26],
  ['Side', -Math.PI / 2, 0.12],
  ['Back', Math.PI, 0.2],
  ['Top', 0, 1.5],
]

export function CameraPanel({ session, focusing, onFocus }: { session: RenderSession | null; focusing: boolean; onFocus: (on: boolean) => void }) {
  const s = useSetup()
  const cam = session?.scene ? session.camera() : s.camera
  const blur = s.fStop > 0
  return (
    <div data-testid="camera-panel">
      <div className="rv-fields">
        <h3 className="rv-sub">Angle</h3>
        <div className="rv-choice rv-wrap">
          {ANGLES.map(([name, az, el]) => (
            <button key={name} onClick={() => session?.fitCamera(az, el)} data-testid={`camera-${name.toLowerCase().replace(' ', '-')}`}>
              {name}
            </button>
          ))}
        </div>
        <div className="rv-choice">
          <button onClick={() => session?.fitCamera()} data-testid="camera-fit">Fit the model</button>
          <button onClick={() => session?.useModelView()} title="Looks from the same angle as the small model view" data-testid="camera-from-model">Same as model view</button>
        </div>
        <Slider label="Lens" hint="Wide (24 mm) takes in rooms; long (85 mm) flatters furniture and products." value={cam?.focalLength ?? 60} min={14} max={200} step={1} unit="mm" testId="camera-lens" onChange={(v) => session?.setCamera({ focalLength: Math.min(400, Math.max(8, v)) })} />
        <Toggle label="Straight verticals" hint="Walls and legs stay vertical, as in architecture photos." value={s.straightVerticals} testId="camera-verticals" onChange={(v) => (setSetup('output', { straightVerticals: v }), session?.backToPreview())} />
      </div>
      <Section name="Background blur" about="Depth of field: what is not in focus gets soft, like a real camera." active={blur} open>
        <Toggle label="Blur what is out of focus" value={blur} testId="camera-dof" onChange={(v) => setSetup('output', { fStop: v ? 2.8 : 0 })} />
        {blur && (
          <>
            <Slider label="Aperture f/" hint="Small numbers blur more." value={s.fStop} min={0.7} max={16} step={0.1} testId="camera-fstop" onChange={(v, live) => setSetup('output', { fStop: Math.max(0.1, v) }, live)} />
            <button className={`btn${focusing ? ' on' : ''}`} aria-pressed={focusing} onClick={() => onFocus(!focusing)} data-testid="camera-focus">
              {focusing ? 'Click the image where it must be sharp' : 'Choose what is in focus'}
            </button>
          </>
        )}
      </Section>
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
      <Section name="Exposure and tone" about="Developing the picture. It does not start over." open>
        <Slider label="Exposure" hint="Each step doubles the light." value={s.exposure} min={-4} max={4} step={0.05} testId="image-exposure" onChange={(v, live) => setSetup('look', { exposure: v }, live)} />
        <Choice label="Tone" value={s.toneMapping} options={TONES} testId="tone" onChange={(v) => setSetup('look', { toneMapping: v })} />
      </Section>
      <Section name="Edges" about="Real edges are never perfectly sharp: a thin rounded line catches the light. Your model does not change." active={s.edgeWidth > 0}>
        <Slider label="Rounding" value={s.edgeWidth} min={0} max={6} step={0.1} unit="mm" testId="image-edges" onChange={(v, live) => setSetup('scene', { edgeWidth: v }, live)} />
      </Section>
    </div>
  )
}
