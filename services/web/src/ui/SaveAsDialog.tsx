import { useState } from 'react'
import { useStore, type SaveType } from '../store/store'
import { DRAWING_EXT, drawingFileName } from '../core/io/paths'
import { focusCommandLine } from './focus'
import { UiIcon } from './uiIcons'

const TYPES: Array<[SaveType, string]> = [
  ['drawing', `Drawing (${DRAWING_EXT})`],
  ['DXF', 'DXF copy (.dxf), for other CAD programs'],
  ['DWG', 'DWG copy (.dwg), for other CAD programs'],
]
const EXT: Record<SaveType, string> = { drawing: DRAWING_EXT, DXF: '.dxf', DWG: '.dwg' }

/** El tipo que pide la extensión escrita en el nombre, si es una de las que se guardan. */
const typeOf = (name: string): SaveType | null => (Object.keys(EXT) as SaveType[]).find((t) => name.trim().toLowerCase().endsWith(EXT[t])) ?? null

/**
 * Guardar como: nombre y tipo antes de escribir el archivo. No depende del diálogo del navegador, donde cambiar
 * la extensión sólo cambia el nombre: el contenido seguía siendo el del dibujo y otros programas no lo abrían.
 */
export function SaveAsDialog() {
  const open = useStore((s) => s.saveAsOpen)
  return open ? <SaveAsBody /> : null
}

function SaveAsBody() {
  const close = useStore((s) => s.closeSaveAs)
  const saveAs = useStore((s) => s.saveAs)
  const docName = useStore((s) => s.docName)
  const docFolder = useStore((s) => s.docFolder)
  const folder = useStore((s) => s.fsFolderName)
  const token = useStore((s) => s.token)
  const [name, setName] = useState(docFolder ? `${docFolder}/${docName}` : docName)
  const [picked, setPicked] = useState<SaveType>('drawing')
  const [exists, setExists] = useState(false)
  const type = typeOf(name) ?? picked
  const base = typeOf(name) ? name.trim().slice(0, -EXT[type].length) : name.trim()
  const valid = !!base.split('/').pop()?.trim()
  const fileName = drawingFileName(base.split('/').pop() ?? '', EXT[type])
  const where = folder ? `the working folder "${folder}"` : type === 'drawing' && token ? 'your account' : 'your downloads'

  const done = () => {
    close()
    focusCommandLine()
  }
  const ok = async () => {
    if (!valid) return
    if ((await saveAs(base, type, exists)) === 'exists') setExists(true)
    else done()
  }
  return (
    <div className="modal-backdrop" onClick={done} data-testid="saveas-dialog">
      <div className="modal modal-sm" role="dialog" aria-modal="true" aria-labelledby="saveas-title" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.key === 'Escape' && done()}>
        <div className="modal-header">
          <h2 id="saveas-title">Save Drawing As</h2>
          <button className="icon-btn" onClick={done} aria-label="Close">
            <UiIcon name="close" />
          </button>
        </div>
        <div className="form">
          <label>
            <span>File name</span>
            <input
              className="field"
              value={name}
              autoFocus
              spellCheck={false}
              onFocus={(e) => e.target.select()}
              onChange={(e) => {
                setName(e.target.value)
                setExists(false)
              }}
              onKeyDown={(e) => e.key === 'Enter' && void ok()}
              data-testid="saveas-name"
            />
          </label>
          <label>
            <span>Files of type</span>
            <select
              className="field"
              value={type}
              onChange={(e) => {
                setPicked(e.target.value as SaveType)
                setName(base) // la extensión escrita en el nombre ya no manda
                setExists(false)
              }}
              data-testid="saveas-type"
            >
              {TYPES.map(([v, label]) => (
                <option key={v} value={v}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <p className="muted" data-testid="saveas-note" role="status">
            {exists
              ? `"${fileName}" already exists in ${where}. Replace it?`
              : type === 'drawing'
                ? `Writes "${fileName}" to ${where}.`
                : `Writes "${fileName}" to ${where}. The drawing stays in its ${DRAWING_EXT} file, which also keeps the history of the solids, joints, animations and notes.`}
          </p>
          <div className="theme-presets">
            <button className="btn active" onClick={() => void ok()} disabled={!valid} data-testid="saveas-ok">
              {exists ? 'Replace' : 'Save'}
            </button>
            <button className="btn" onClick={done} data-testid="saveas-cancel">
              Cancel
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
