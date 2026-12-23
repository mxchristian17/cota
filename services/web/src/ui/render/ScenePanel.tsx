import type { ReactNode } from 'react'
import { useStore } from '../../store/store'
import { useRender, type Placing, type ScenePick } from '../../store/render'
import { UiIcon, type UiIconName } from '../uiIcons'
import { patchLight } from './actions'
import { openTimeline } from './animation'

const LAMPS: Array<[Exclude<Placing, 'camera'>, string, UiIconName, string]> = [
  ['area', 'Panel', 'light-area', 'A glowing rectangle: soft shadows'],
  ['spot', 'Spot', 'light-spot', 'A cone of light'],
  ['point', 'Bulb', 'light-point', 'Shines in every direction'],
]
export const lampIcon = (kind: Exclude<Placing, 'camera'>): UiIconName => LAMPS.find((l) => l[0] === kind)![2]
const LIGHTING = { studio: 'Studio', softbox: 'Dramatic', night: 'Night', sun: 'Sunlight', overcast: 'Overcast', image: 'Photo' }

/** Lo que hay en la escena: cámaras, luces, entorno e imagen. Elegir algo lo abre a la derecha. */
export function ScenePanel({ onOpen, onView }: { onOpen: () => void; onView: () => void }) {
  useStore((s) => s.version)
  const s = useStore.getState().doc.renderSetup
  const animations = useStore.getState().doc.animations.length
  const pick = useRender((r) => r.pick)
  const placing = useRender((r) => r.placing)
  const { set, setPick } = useRender.getState()
  const open = (p: ScenePick): void => {
    setPick(p)
    onOpen()
  }
  const place = (k: Placing): void => set({ view: 'scene', placing: placing === k ? null : k, focusing: false, looking: null })
  const on = (kind: ScenePick['kind'], id?: string): boolean => pick.kind === kind && (!id || ('id' in pick && pick.id === id))
  return (
    <nav className="rv-tree" aria-label="Scene" data-testid="scene-panel">
      <Group name="Cameras" action={<Add label="Place a camera" on={placing === 'camera'} onClick={() => place('camera')} testId="add-camera" />}>
        {s.cameras.map((c) => (
          <Row key={c.id} icon="camera" name={c.name} on={on('camera', c.id)} note={c.id === s.activeCamera ? 'Renders' : undefined} onClick={() => open({ kind: 'camera', id: c.id })} testId={`scene-${c.id}`} />
        ))}
        <button className="rv-tree-add" onClick={onView} title="A camera that sees what you are looking at now" data-testid="camera-from-view">
          <UiIcon name="plus" size={12} /> Camera from this view
        </button>
      </Group>
      <Group name="Lights">
        <Row icon="environment" name="Environment" on={on('environment')} note={LIGHTING[s.lighting]} onClick={() => open({ kind: 'environment' })} testId="scene-environment" />
        {s.lighting === 'sun' && <Row icon="sun" name="Sun" on={on('sun')} onClick={() => open({ kind: 'sun' })} testId="scene-sun" />}
        {s.lights.map((l) => (
          <Row key={l.id} icon={lampIcon(l.kind)} name={l.name} on={on('light', l.id)} off={!l.on} onClick={() => open({ kind: 'light', id: l.id })} testId={`scene-${l.id}`}>
            <button className="icon-btn" aria-pressed={l.on} aria-label={`${l.name} ${l.on ? 'on' : 'off'}`} title={l.on ? 'Turn off' : 'Turn on'} onClick={() => patchLight(l.id, { on: !l.on })} data-testid={`scene-${l.id}-on`}>
              <UiIcon name={l.on ? 'eye' : 'eye-off'} />
            </button>
          </Row>
        ))}
        <div className="rv-tree-lamps" role="group" aria-label="Add a light">
          {LAMPS.map(([k, name, icon, about]) => (
            <button key={k} aria-pressed={placing === k} title={`Place a ${name.toLowerCase()}. ${about}.`} onClick={() => place(k)} data-testid={`add-${k}`}>
              <UiIcon name={icon} /> {name}
            </button>
          ))}
        </div>
      </Group>
      <Group name="Output">
        <Row icon="image" name="Image" on={on('image')} note={`${s.width} × ${s.height}`} onClick={() => open({ kind: 'image' })} testId="scene-image" />
        <Row icon="film" name="Animation" on={on('animation')} note={animations ? String(animations) : undefined} onClick={() => (openTimeline(), open({ kind: 'animation' }))} testId="scene-animation" />
      </Group>
    </nav>
  )
}

function Group({ name, action, children }: { name: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <header>
        <h2>{name}</h2>
        {action}
      </header>
      {children}
    </section>
  )
}

function Add(p: { label: string; on: boolean; onClick: () => void; testId: string }) {
  return (
    <button className="icon-btn" aria-pressed={p.on} aria-label={p.label} title={p.label} onClick={p.onClick} data-testid={p.testId}>
      <UiIcon name="plus" />
    </button>
  )
}

function Row(p: { icon: UiIconName; name: string; on: boolean; off?: boolean; note?: string; onClick: () => void; testId: string; children?: ReactNode }) {
  return (
    <div className={`rv-tree-row${p.on ? ' is-on' : ''}${p.off ? ' is-off' : ''}`}>
      <button aria-current={p.on || undefined} onClick={p.onClick} data-testid={p.testId}>
        <UiIcon name={p.icon} />
        <span>{p.name}</span>
        {p.note && <small>{p.note}</small>}
      </button>
      {p.children}
    </div>
  )
}
