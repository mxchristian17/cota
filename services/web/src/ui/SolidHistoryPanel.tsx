import { useEffect, useState } from 'react'
import { useStore } from '../store/store'
import { focusCommandLine } from './focus'
import { SolidHistory } from './SolidHistory'
import { UiIcon } from './uiIcons'

/**
 * Panel de historial (SOLIDHISTORY): la misma historia que muestra Propiedades (`SolidHistory`), suelta sobre el dibujo. No modal; sigue a la selección y, sin un sólido
 * seleccionado, muestra el último.
 */
export function SolidHistoryPanel() {
  const open = useStore((s) => s.solidHistoryOpen)
  const close = useStore((s) => s.closeSolidHistory)
  const doc = useStore((s) => s.doc)
  const selection = useStore((s) => s.selection)
  useStore((s) => s.version)
  const [pinned, setPinned] = useState<string | null>(null)
  const picked = selection.length === 1 ? doc.getEntity(selection[0]) : undefined
  const selId = picked?.type === 'SOLID3D' ? picked.id : null
  useEffect(() => {
    if (selId) setPinned(selId)
  }, [selId])
  if (!open) return null
  const found = pinned ? doc.getEntity(pinned) : undefined
  const solid = found?.type === 'SOLID3D' ? found : null
  const done = (): void => {
    close()
    focusCommandLine()
  }
  return (
    <div className="hist-panel props-grid" role="dialog" aria-labelledby="hist-title" data-testid="solid-history">
      <div className="hist-head">
        <h2 id="hist-title">History</h2>
        {solid && <span className="hist-handle">Solid {solid.id}</span>}
        <button className="icon-btn" onClick={done} aria-label="Close">
          <UiIcon name="close" />
        </button>
      </div>
      {solid ? <SolidHistory solid={solid} scope="hist" /> : <p className="hist-empty">Select one 3D solid to see its operations.</p>}
    </div>
  )
}
