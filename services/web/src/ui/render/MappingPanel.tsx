import { useEffect, useMemo, type ReactNode } from 'react'
import { useStore } from '../../store/store'
import { useRender } from '../../store/render'
import { unitToMm } from '../../core/layout/scale'
import { describeSelection } from '../../core/materials/assign'
import { reachOf } from '../../core/materials/mapAssign'
import { alignMapping, AUTO, canProportion, centerMapping, COPIES, fitMapping, frameOf, isPlaced, MAPPING_KINDS, proportionMapping, sizedAxes, sizeMapping, withKind, type Mapping, type MappingKind } from '../../core/materials/mapping'
import type { Vec3 } from '../../core/math'
import { targets } from './actions'
import { Choice, Section, Slider, Toggle } from './controls'
import { clearOwnMappings, mappingFromView, selected, setMapping, target } from './mapping'

const KIND_LABEL: Record<MappingKind, string> = {
  auto: 'Automatic',
  planar: 'Planar',
  box: 'Box',
  cylinder: 'Cylindrical',
  sphere: 'Spherical',
  shrink: 'Shrink wrap',
  polar: 'Rings',
  face: 'One per face',
}
const KIND_ABOUT: Record<MappingKind, string> = {
  auto: 'Follows the shape of each face: flat ones lie flat, round ones are unrolled.',
  planar: 'Projects it from one side, like a slide projector.',
  box: 'Projects it from the six sides of a box.',
  cylinder: 'Wraps it around an axis.',
  sphere: 'Wraps it around a ball, with a pole at each end.',
  shrink: 'Wraps it like a bag tied at the bottom, with a single pole.',
  polar: 'Turns it around a center: straight lines become rings, as on a turned end.',
  face: 'Fits the whole texture to each face.',
}
/** Cómo se llama cada medida. En lo redondo se ve el diámetro. */
const SIZE_LABEL = (kind: MappingKind, axis: number): string => (axis === 2 ? (kind === 'box' ? 'Depth' : 'Height') : kind === 'planar' || kind === 'box' ? ['Width', 'Height'][axis] : 'Diameter')
const AXES: [string, Vec3][] = [
  ['X', [1, 0, 0]],
  ['Y', [0, 1, 0]],
  ['Z', [0, 0, 1]],
]

/** Cómo se apoya la textura en lo elegido. Es de la pieza o de la cara, no del material. */
export function MappingPanel() {
  const { count, mapping, own } = selected()
  if (!count) return null
  return (
    <Section name="Mapping" about="Where the texture sits on what is selected. Other parts with the same material keep theirs." active={own}>
      <Fields m={mapping} />
    </Section>
  )
}

function Fields({ m }: { m: Mapping | null }) {
  const { skipped, kept, own } = selected()
  const inScene = useRender((s) => s.open)
  const faces = useRender((s) => s.faces)
  const selection = useStore((s) => s.selection)
  const gizmo = useRender((s) => s.gizmo)
  const doc = useStore((s) => s.doc)
  const { set } = useRender.getState()
  // Con la sección abierta, el mapeo se ve y se acomoda en el modelo.
  useEffect(() => {
    set({ mapping: true })
    return () => set({ mapping: false, mapPick: null })
  }, [set])
  // Depende de qué está elegido, no de cada cambio.
  const reach = useMemo(() => reachOf(targets()), [selection, faces])
  const mm = unitToMm(doc.units)
  const kind = m?.kind
  const put = (next: Mapping, gesture?: string): void => setMapping(next, gesture)
  const sizes = m ? sizedAxes(m) : []
  const repeats = m && (m.kind === 'face' ? (m.copies ?? [1, 1]) : m.copies)
  const mode = gizmo === 'size' && !sizes.length ? 'move' : gizmo
  useEffect(() => {
    if (mode !== gizmo) set({ gizmo: mode })
  }, [mode, gizmo, set])
  return (
    <>
      <label className="rv-row rv-row-line" title={kind && KIND_ABOUT[kind]}>
        <span>Type</span>
        <select className="field" value={kind ?? ''} onChange={(e) => put(withKind(m ?? AUTO, e.target.value as MappingKind, target()))} data-testid="map-kind">
          {!kind && <option value="">*VARIES*</option>}
          {MAPPING_KINDS.map((k) => (
            <option key={k} value={k}>
              {KIND_LABEL[k]}
            </option>
          ))}
        </select>
      </label>
      {kind && <p className="rv-about">{KIND_ABOUT[kind]}</p>}
      {m && kind && isPlaced(kind) && inScene && (
        <Choice
          label="Handles in the model"
          value={mode}
          testId="map-gizmo"
          onChange={(v) => set({ gizmo: v, view: 'scene' })}
          options={[
            { value: 'move', label: 'Move', hint: 'Drag the arrows or the center in the model' },
            { value: 'turn', label: 'Rotate', hint: 'Drag the rings in the model. They stop every 45°; hold Shift to turn freely.' },
            ...(sizes.length ? [{ value: 'size' as const, label: 'Resize', hint: 'Drag the ends in the model' }] : []),
          ]}
        />
      )}
      {m && kind && isPlaced(kind) && (
        <Choice
          label="Size of the texture"
          value={m.copies ? 'copies' : 'real'}
          testId="map-size"
          onChange={(v) => put({ ...without(m, 'copies', 'offset'), ...(v === 'copies' ? { copies: [1, 1] } : {}) })}
          options={[
            { value: 'real', label: 'Real size', hint: 'The size the material says, in millimeters' },
            { value: 'copies', label: 'Repeats', hint: 'So many times across and up the mapping' },
          ]}
        />
      )}
      {m && repeats && ([0, 1] as const).map((i) => (
        <Slider key={i} label={i ? 'Repeats up' : 'Repeats across'} value={repeats[i]} min={0.1} max={20} step={0.1} testId={`map-copies-${i}`} onChange={(v, live) => put({ ...m, copies: pair(repeats, i, Math.min(COPIES[1], Math.max(COPIES[0], v))) }, live ? `copies${i}` : undefined)} />
      ))}
      {m?.box && sizes.map((a) => (
        <Slider key={a} label={SIZE_LABEL(m.kind, a)} value={2 * frameOf(m.box!).half[a] * mm} min={0} max={3 * reach * mm} step={(reach * mm) / 200} unit="mm" testId={`map-dim-${a}`} onChange={(v, live) => v > 0 && put(sizeMapping(m, a, v / mm / 2), live ? `dim${a}` : undefined)} />
      ))}
      {m && (
        <>
          {([0, 1] as const).map((i) => (
            <Slider
              key={i}
              label={i ? 'Offset up' : 'Offset across'}
              value={m.offset?.[i] ?? 0}
              {...(repeats ? { min: -1, max: 1, step: 0.01, hint: 'In parts of one repeat' } : { min: -1000, max: 1000, step: 1, unit: 'mm' })}
              testId={`map-offset-${i}`}
              onChange={(v, live) => put({ ...m, offset: pair(m.offset ?? [0, 0], i, v) }, live ? `offset${i}` : undefined)}
            />
          ))}
          <Slider label="Rotation" value={m.rotation ?? 0} min={-180} max={180} unit="°" testId="map-rotation" onChange={(v, live) => put({ ...m, rotation: v }, live ? 'rotation' : undefined)} />
          {([0, 1] as const).map((i) => (
            <Toggle key={i} label={i ? 'Mirror up and down' : 'Mirror left and right'} value={!!m.flip?.[i]} testId={`map-flip-${i}`} onChange={(v) => put({ ...m, flip: pair(m.flip ?? [false, false], i, v) })} />
          ))}
          {kind === 'cylinder' && <Toggle label="Flat ends" hint="Faces across the axis get it flat instead of stretched" value={!!m.caps} testId="map-caps" onChange={(v) => put({ ...m, caps: v })} />}
        </>
      )}
      {m && kind && isPlaced(kind) && <Place m={m} kind={kind} inScene={inScene} />}
      <div className="rv-map-tools">
        {inScene && (
          <Tool id="copy" title="Use the mapping of another part or face" onClick={() => set({ mapPick: 'copy', view: 'scene' })}>
            Copy from…
          </Tool>
        )}
        <Tool id="reset" title={faces.length ? 'Back to the mapping of the part' : 'Back to automatic'} disabled={!own} onClick={() => setMapping(null)}>
          Reset
        </Tool>
      </div>
      {kept > 0 && (
        <p className="rv-shared" data-testid="map-kept">
          {kept === 1 ? '1 face keeps its own mapping.' : `${kept} faces keep their own mapping.`}{' '}
          <button className="link-btn" onClick={clearOwnMappings} data-testid="map-kept-clear">
            Use this one everywhere
          </button>
        </p>
      )}
      {skipped > 0 && <p className="rv-note">Blocks and regions always use the automatic mapping.</p>}
    </>
  )
}

/** Dónde se pone: contra lo elegido, mirando a un lado o por lo que se toque en el modelo. */
function Place({ m, kind, inScene }: { m: Mapping; kind: MappingKind; inScene: boolean }) {
  const { set } = useRender.getState()
  const proportions = (): void => {
    const { doc } = useStore.getState()
    const d = describeSelection(doc, targets().slice(0, 1))
    const [w, h] = [d.value('mapWidth'), d.value('mapHeight')]
    const [a, b] = m.copies ?? [1, 1]
    if (w && h) setMapping(proportionMapping(m, (w * a) / (h * b)))
  }
  return (
    <div className="rv-map-tools" role="group" aria-label="Place the mapping">
      <span>Facing</span>
      {AXES.map(([name, axis]) => (
        <Tool key={name} id={name.toLowerCase()} title={`Turn it to the ${name} axis and fit it`} onClick={() => setMapping(alignMapping(m, axis, target()))}>
          {name}
        </Tool>
      ))}
      {inScene && (
        <>
          <Tool id="face" title="Turn it to a face you pick in the model" onClick={() => set({ mapPick: 'normal', view: 'scene' })}>
            A face…
          </Tool>
          <Tool id="view" title="Turn it to how the model is seen now" onClick={() => setMapping(mappingFromView(m))}>
            The view
          </Tool>
        </>
      )}
      <span>Place</span>
      <Tool id="fit" title="As big as what is selected" onClick={() => setMapping(fitMapping(m, target()))}>
        Fit
      </Tool>
      <Tool id="center" title="In the middle of what is selected, with the same size" onClick={() => setMapping(centerMapping(m, target()))}>
        Center
      </Tool>
      {canProportion(kind) && m.copies && (
        <Tool id="image" title="Change its height so the texture is not stretched" onClick={proportions}>
          Undistort
        </Tool>
      )}
      {inScene && kind === 'planar' && (
        <Tool id="region" title="Drag a rectangle in the model for the texture to fill" onClick={() => set({ mapPick: 'region', view: 'scene' })}>
          Region…
        </Tool>
      )}
    </div>
  )
}

function Tool(p: { id: string; title: string; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button className="btn btn-sm" title={p.title} disabled={p.disabled} onClick={p.onClick} data-testid={`map-${p.id}`}>
      {p.children}
    </button>
  )
}

const pair = <T,>(v: readonly [T, T], i: 0 | 1, x: T): [T, T] => (i ? [v[0], x] : [x, v[1]])
function without(m: Mapping, ...keys: Array<keyof Mapping>): Mapping {
  const out = { ...m }
  for (const k of keys) delete out[k]
  return out
}
