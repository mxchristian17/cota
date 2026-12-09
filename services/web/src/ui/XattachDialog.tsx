import { useState } from 'react'
import { useStore } from '../store/store'
import type { XrefChoice, XrefDefaults, XrefPick } from '../core/commands/types'
import type { XrefPathType } from '../core/document/types'

const PATH_TYPE: Record<XrefPathType, string> = { relative: 'Relative path', full: 'Full path', none: 'No path' }

const num = (text: string, def: number): number => {
  const v = Number(text.trim().replace(',', '.'))
  return text.trim() && Number.isFinite(v) ? v : def
}

/** Opciones de la referencia elegida: nombre, tipo, ruta, punto, escala y giro. */
function AttachOptions({ pick, defaults, onOk, onCancel }: { pick: XrefPick; defaults: XrefDefaults; onOk: (c: XrefChoice) => void; onCancel: () => void }) {
  const [name, setName] = useState(defaults.name)
  const [overlay, setOverlay] = useState(false)
  const [pathType, setPathType] = useState<XrefPathType>(defaults.pathType)
  const [onScreen, setOnScreen] = useState(true)
  const [pt, setPt] = useState(['0', '0', '0'])
  const [scale, setScale] = useState('1')
  const [rotation, setRotation] = useState('0')
  const ok = () => {
    const s = num(scale, 1)
    onOk({
      pick,
      name: name.trim() || defaults.name,
      overlay,
      pathType,
      point: onScreen ? null : [num(pt[0], 0), num(pt[1], 0), num(pt[2], 0)],
      scale: s === 0 ? 1 : s,
      rotation: num(rotation, 0),
    })
  }
  return (
    <>
      <div className="xattach-grid">
        <label>
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} data-testid="xattach-name" />
        </label>
        <label>
          Path type
          <select value={pathType} onChange={(e) => setPathType(e.target.value as XrefPathType)} disabled={defaults.pathTypes.length < 2} data-testid="xattach-path-type">
            {defaults.pathTypes.map((t) => (
              <option key={t} value={t}>
                {PATH_TYPE[t]}
              </option>
            ))}
          </select>
        </label>
        <fieldset>
          <legend>Reference type</legend>
          <label>
            <input type="radio" checked={!overlay} onChange={() => setOverlay(false)} data-testid="xattach-attachment" /> Attachment
          </label>
          <label>
            <input type="radio" checked={overlay} onChange={() => setOverlay(true)} data-testid="xattach-overlay" /> Overlay
          </label>
        </fieldset>
        <fieldset>
          <legend>Insertion point</legend>
          <label>
            <input type="checkbox" checked={onScreen} onChange={(e) => setOnScreen(e.target.checked)} data-testid="xattach-on-screen" /> Specify on-screen
          </label>
          {(['X', 'Y', 'Z'] as const).map((axis, i) => (
            <label key={axis} className="xattach-coord">
              {axis}
              <input
                value={pt[i]}
                disabled={onScreen}
                inputMode="decimal"
                onChange={(e) => setPt(pt.map((v, k) => (k === i ? e.target.value : v)))}
                data-testid={`xattach-${axis.toLowerCase()}`}
              />
            </label>
          ))}
        </fieldset>
        <label>
          Scale
          <input value={scale} inputMode="decimal" onChange={(e) => setScale(e.target.value)} data-testid="xattach-scale" />
        </label>
        <label>
          Rotation (°)
          <input value={rotation} inputMode="decimal" onChange={(e) => setRotation(e.target.value)} data-testid="xattach-rotation" />
        </label>
      </div>
      <div className="modal-actions">
        <button className="btn" onClick={onCancel} data-testid="xattach-cancel">
          Cancel
        </button>
        <button className="btn primary" onClick={ok} data-testid="xattach-ok">
          OK
        </button>
      </div>
    </>
  )
}

/**
 * Diálogo de XATTACH: el archivo (de la carpeta de trabajo o del equipo) y las opciones de la referencia. La
 * respuesta la espera el comando, que pide el punto en pantalla si se dejó marcado.
 */
export function XattachDialog() {
  const state = useStore((s) => s.xattach)
  const choose = useStore((s) => s.xattachChoose)
  const finish = useStore((s) => s.xattachFinish)
  if (!state) return null
  const current = state.pick ? (state.pick.folder !== null ? (state.pick.folder ? `${state.pick.folder}/${state.pick.fileName}` : state.pick.fileName) : '') : ''
  return (
    <div className="modal-backdrop" data-testid="xattach-dialog">
      <div className="modal xref-modal" role="dialog" aria-modal="true" aria-labelledby="xattach-title" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 id="xattach-title">Attach External Reference</h2>
        </div>
        <div className="xattach-file">
          <label>
            File{' '}
            <select value={current} disabled={state.busy} onChange={(e) => e.target.value && void choose(e.target.value)} data-testid="xattach-file">
              <option value="">{state.files.length ? 'Choose from the working folder…' : 'No working folder files'}</option>
              {state.files.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </label>
          <button className="btn" disabled={state.busy} onClick={() => void choose(null)} data-testid="xattach-browse">
            Browse…
          </button>
          {state.pick && state.pick.folder === null && <span className="xref-intro">{state.pick.fileName} (this device: saved without a path)</span>}
        </div>
        {state.pick && state.defaults ? (
          <AttachOptions key={`${state.pick.folder ?? ''}/${state.pick.fileName}`} pick={state.pick} defaults={state.defaults} onOk={(c) => finish(c)} onCancel={() => finish(null)} />
        ) : (
          <div className="modal-actions">
            <button className="btn" onClick={() => finish(null)} data-testid="xattach-cancel">
              Cancel
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
