import { Fragment, useRef, useState } from 'react'
import { useStore } from '../../store/store'
import { useRender } from '../../store/render'
import { describeSelection, type MaterialSelection } from '../../core/materials/assign'
import { FINISHES, MAP_PROJECTIONS, MATERIAL_DEFAULTS, PARAM_RANGE, PROCEDURAL_KINDS, type FinishKind, type MapProjection, type MapSlot, type MaterialDef, type TextureRef } from '../../core/materials/types'
import { UiIcon } from '../uiIcons'
import { clearFaceMaterials, clearMaterial, importTexture, keepMaterial, newMaterial, pickBy, renameMaterial, separateMaterial, setMaterialMap, setMaterialParam, targets } from './actions'
import { Choice, ColorField, MenuButton, Section, Slider, Toggle } from './controls'
import { MappingPanel } from './MappingPanel'
import { MaterialThumb } from './MaterialThumb'
import { BASIC, FINISH_LABEL, finishParam, GROUPS, TEXTURE_LABEL, TEXTURE_SIZE, type ParamInfo } from './params'
import { CLICK, TOUCH } from './touch'

/** Editor de los materiales de lo elegido, en la vista de render y en la del modelo. */
export function MaterialEditor() {
  useStore((s) => s.version)
  const selection = useStore((s) => s.selection)
  const doc = useStore((s) => s.doc)
  const faces = useRender((s) => s.faces)
  const by = useRender((s) => s.by)
  const picked = targets(selection, faces)
  const noun = by === 'face' ? 'face' : 'part'
  if (!picked.length)
    return (
      <>
        <PickBy />
        <div className="rv-empty" data-testid="material-empty">
          <UiIcon name="cursor" size={22} />
          <h3>Pick a {noun} to edit its material</h3>
          <p>
            {CLICK} {noun}s in the model or in the image. {CLICK} more {noun}s to edit them together{TOUCH ? '.' : '; Shift+click takes one out.'}
          </p>
          <p>Then choose a material from the library{TOUCH ? '' : `, or drag one straight onto a ${noun}`}. When it looks right, press Render{TOUCH ? '' : ' image'}.</p>
        </div>
      </>
    )
  const d = describeSelection(doc, picked)
  return (
    <div className="rv-editor" data-testid="material-editor">
      <PickBy />
      <Header d={d} />
      <div className="rv-fields">
        {BASIC.map((p) => (
          <Param key={p.key} p={p} d={d} />
        ))}
      </div>
      {GROUPS.map((g) => (
        <Fragment key={g.name}>
          <Section name={g.name} about={g.about} active={g.params.some((p) => inUse(p, d))}>
            {g.params.flatMap((p) => (p.key.startsWith('finish') ? (finishParam(p, d.value('finish') ?? 'none') ?? []) : p)).map((p) => (
              <Param key={p.key} p={p} d={d} />
            ))}
          </Section>
          {/* La medida es del material; dónde cae, de la pieza: van juntas. */}
          {g.name === TEXTURE_SIZE && <MappingPanel />}
        </Fragment>
      ))}
    </div>
  )
}

/** Qué se elige al tocar el modelo. En la vista del modelo se eligen piezas, como siempre. */
function PickBy() {
  const by = useRender((s) => s.by)
  const open = useRender((s) => s.open)
  if (!open) return null
  return (
    <div className="rv-pick-by">
      <Choice
        label="What to pick"
        value={by}
        testId="pick-by"
        onChange={pickBy}
        options={[
          { value: 'part', label: 'Parts', hint: 'Give a material to whole parts' },
          { value: 'face', label: 'Faces', hint: 'Give a material to single faces of a solid' },
        ]}
      />
    </div>
  )
}

const inUse = (p: ParamInfo, d: MaterialSelection): boolean => {
  if (['mapProjection', 'mapWidth', 'mapHeight', 'bump', 'normalScale'].includes(p.key)) return p.map ? d.map(p.map) !== undefined : false
  if (p.key.startsWith('finish')) return d.value('finish') !== 'none'
  return d.value(p.key) !== MATERIAL_DEFAULTS[p.key]
}

function Header({ d }: { d: MaterialSelection }) {
  const { count } = d
  const noun = d.faces ? 'face' : 'part'
  const m = d.materials.length === 1 ? d.materials[0] : undefined
  const [name, setName] = useState<string | null>(null)
  const commit = (): void => {
    if (m && name !== null && name !== m.name) renameMaterial(m.id, name)
    setName(null)
  }
  const many = d.materials.length > 1
  return (
    <header className="rv-mat-head">
      {many ? (
        <span className="rv-thumb-stack" aria-hidden="true">
          {d.materials.slice(0, 3).map((x, i) => (
            <MaterialThumb key={x?.id ?? i} def={x} size={44} />
          ))}
        </span>
      ) : (
        <MaterialThumb def={m} size={64} />
      )}
      <div className="rv-mat-id">
        {m && !d.bare ? (
          <input className="field rv-mat-name" value={name ?? m.name} aria-label="Material name" onChange={(e) => setName(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} data-testid="material-name" />
        ) : (
          <strong data-testid="material-name">{many ? `${d.materials.length} different materials` : (m?.name ?? 'Layer color')}</strong>
        )}
        <span>
          {count === 1 ? `1 ${noun} selected` : `${count} ${noun}s selected`}
          {many && '. Changes apply to all of them.'}
          {!many && d.bare && (d.faces ? `, with the material of ${count === 1 ? 'its' : 'their'} part. Any change makes a separate one.` : '. Any change gives it its own material.')}
        </span>
      </div>
      <MenuButton label={<UiIcon name="more" />} title="More actions" className="icon-btn" testId="material-more">
        {(close) => (
          <>
            <button onClick={() => (newMaterial(), close())} data-testid="material-new">New blank material</button>
            {m && <SaveTo m={m} onDone={close} />}
            <button disabled={d.faces ? d.bare && !many : !d.materials.some(Boolean)} onClick={() => (clearMaterial(), close())} data-testid="material-clear">
              {d.faces ? 'Use the material of the part' : 'Use the layer color'}
            </button>
          </>
        )}
      </MenuButton>
      {(d.others > 0 || d.rest) && (
        <p className="rv-shared" data-testid="material-shared">
          {d.rest ? 'Other faces of this part use it too and will change.' : d.others === 1 ? 'Another part uses it too and will change.' : `${d.others} other parts use it too and will change.`}{' '}
          <button className="link-btn" onClick={separateMaterial} data-testid="material-unique">
            Change only the selected
          </button>
        </p>
      )}
      {d.painted > 0 && (
        <p className="rv-shared" data-testid="material-painted">
          {d.painted === 1 ? '1 face keeps its own material.' : `${d.painted} faces keep their own material.`}{' '}
          <button className="link-btn" onClick={clearFaceMaterials} data-testid="material-painted-clear">
            Use this one everywhere
          </button>
        </p>
      )}
    </header>
  )
}

/** Guarda el material en una biblioteca propia, en la carpeta que se escriba. */
function SaveTo({ m, onDone }: { m: MaterialDef; onDone: () => void }) {
  const libraries = useStore((s) => s.doc).libraries
  const [open, setOpen] = useState(false)
  const [folder, setFolder] = useState('')
  const folders = [...new Set(libraries.flatMap((l) => l.materials.flatMap((x) => x.group ?? [])))]
  const save = (id: string | null, name: string): void => {
    keepMaterial(m, id, folder)
    useStore.getState().notify(`${m.name} saved to ${name}.`)
    onDone()
  }
  if (!open)
    return (
      <button onClick={() => setOpen(true)} data-testid="material-save">
        Save to my libraries…
      </button>
    )
  return (
    <div className="rv-menu-group">
      <label className="rv-menu-field">
        Folder (optional)
        <input className="field" list="rv-folders" value={folder} maxLength={80} onChange={(e) => setFolder(e.target.value)} data-testid="material-save-folder" />
        <datalist id="rv-folders">
          {folders.map((f) => (
            <option key={f} value={f} />
          ))}
        </datalist>
      </label>
      {libraries.map((l) => (
        <button key={l.id} onClick={() => save(l.id, l.name)} data-testid={`material-save-${l.id}`}>
          Save to {l.name}
        </button>
      ))}
      <button onClick={() => save(null, 'a new library')} data-testid="material-save-new">
        Save to a new library
      </button>
    </div>
  )
}

function Param({ p, d }: { p: ParamInfo; d: MaterialSelection }) {
  const off = useRender((s) => s.open && s.status.unsupported.has(p.key))
  const extra = p.map && <Texture slot={p.map} d={d} />
  const testId = `mat-${p.key}`
  const value = d.value(p.key)
  if (p.kind === 'color') return <ColorField label={p.label} hint={p.hint} value={value as string | null} extra={extra} testId={testId} onChange={(v, live) => setMaterialParam(p.key, v, live)} />
  if (p.kind === 'bool') return <Toggle label={p.label} hint={p.hint} value={value as boolean | null} testId={testId} onChange={(v) => setMaterialParam(p.key, v, false)} />
  if (p.kind === 'finish')
    return (
      <label className="rv-row rv-row-line" title={p.hint}>
        <span>{p.label}</span>
        <select className="field" value={(value as FinishKind | null) ?? ''} onChange={(e) => setMaterialParam(p.key, e.target.value as FinishKind, false)} data-testid={testId}>
          {value === null && <option value="">*VARIES*</option>}
          {FINISHES.map((x) => (
            <option key={x} value={x}>
              {FINISH_LABEL[x]}
            </option>
          ))}
        </select>
      </label>
    )
  if (p.kind === 'projection')
    return (
      <label className="rv-row rv-row-line" title={p.hint}>
        <span>{p.label}</span>
        <select className="field" value={(value as string | null) ?? ''} onChange={(e) => setMaterialParam(p.key, e.target.value as MapProjection, false)} data-testid={testId}>
          {value === null && <option value="">*VARIES*</option>}
          {MAP_PROJECTIONS.map((x) => (
            <option key={x} value={x}>
              {x[0].toUpperCase() + x.slice(1)}
            </option>
          ))}
        </select>
      </label>
    )
  const [lo, hi] = p.span ?? (PARAM_RANGE[p.key] as [number, number])
  return (
    <Slider
      label={p.label}
      hint={p.hint}
      value={value as number | null}
      min={lo}
      max={hi}
      step={p.step}
      unit={p.unit}
      extra={extra}
      note={off ? 'This browser renders without this effect: it needs WebGPU.' : undefined}
      testId={testId}
      onChange={(v, live) => setMaterialParam(p.key, v, live)}
    />
  )
}

/** Textura de un parámetro: ninguna, una calculada o una imagen del usuario. */
function Texture({ slot, d }: { slot: MapSlot; d: MaterialSelection }) {
  const file = useRef<HTMLInputElement>(null)
  const [error, setError] = useState(false)
  const t = d.map(slot)
  const label = t === null ? '*VARIES*' : !t ? 'Texture' : 'image' in t ? 'Image' : (TEXTURE_LABEL[t.proc] ?? t.proc)
  const set = (x: TextureRef | null): void => setMaterialMap(slot, x)
  return (
    <>
      <MenuButton label={label} title={`Texture for ${slot}`} className={`rv-tex${t ? ' is-on' : ''}`} testId={`tex-${slot}`}>
        {(close) => (
          <>
            {t !== undefined && (
              <button onClick={() => (set(null), close())} data-testid={`tex-${slot}-none`}>
                Remove texture
              </button>
            )}
            <button onClick={() => file.current?.click()} data-testid={`tex-${slot}-file`}>
              Image from this computer…
            </button>
            {error && <p className="rv-note">That file is not an image this browser can read.</p>}
            {slot !== 'normal' && (
              <div className="rv-tex-grid">
                {PROCEDURAL_KINDS.map((k) => (
                  <button key={k} aria-pressed={!!t && 'proc' in t && t.proc === k} onClick={() => (set({ proc: k, seed: 1 }), close())} data-testid={`tex-${slot}-${k}`}>
                    {TEXTURE_LABEL[k]}
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </MenuButton>
      <input
        ref={file}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void importTexture(f).then((key) => (setError(!key), key && set({ image: key })))
        }}
        data-testid={`tex-${slot}-input`}
      />
    </>
  )
}
