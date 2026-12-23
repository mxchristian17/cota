import { useStore } from '../../store/store'
import { useRender } from '../../store/render'
import { UiIcon } from '../uiIcons'
import { MaterialEditor } from './MaterialEditor'
import { MaterialLibrary } from './MaterialLibrary'

/** Materiales desde la vista del modelo (MATERIALS): la misma biblioteca y el mismo editor que en Render. */
export function MaterialsPanel() {
  const on = useRender((s) => s.materials)
  const layout = useStore((s) => s.doc.activeLayout)
  if (!on || layout) return null
  const { toggleMaterials, show } = useRender.getState()
  return (
    <aside className="rv-dock" aria-label="Materials" data-testid="materials-panel" onKeyDown={(e) => e.key !== 'Escape' && !e.ctrlKey && !e.metaKey && e.stopPropagation()}>
      <header>
        <h2>Materials</h2>
        <button className="btn btn-sm" onClick={() => show({ kind: 'material' })} data-testid="materials-render">
          Open Render
        </button>
        <button className="icon-btn" aria-label="Close" title="Close" onClick={() => toggleMaterials(false)} data-testid="materials-close">
          <UiIcon name="close" />
        </button>
      </header>
      <MaterialLibrary />
      <div className="rv-dock-edit">
        <MaterialEditor />
      </div>
    </aside>
  )
}
