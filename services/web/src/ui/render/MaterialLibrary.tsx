import { useMemo, useState } from 'react'
import { useStore } from '../../store/store'
import { LIBRARY_CATEGORIES, MATERIAL_LIBRARY, type LibraryItem } from '../../core/materials/library'
import type { MaterialDef } from '../../core/materials/types'
import { applyMaterial, chosen, purgeMaterials, selectByMaterial } from './actions'
import { MaterialThumb } from './MaterialThumb'

const IN_DRAWING = 'In this drawing'
/** Material que se está arrastrando hacia una pieza. */
export const dragged: { material: LibraryItem | MaterialDef | null } = { material: null }

export function MaterialLibrary() {
  useStore((s) => s.version)
  const selection = useStore((s) => s.selection)
  const doc = useStore((s) => s.doc)
  const notify = useStore((s) => s.notify)
  const [cat, setCat] = useState<string>('All')
  const [text, setText] = useState('')
  const [hint, setHint] = useState(false)
  const ready = chosen(selection).length > 0
  const own = doc.materials
  const q = text.trim().toLowerCase()
  const list = useMemo<Array<LibraryItem | MaterialDef>>(() => {
    const from: Array<LibraryItem | MaterialDef> = cat === IN_DRAWING ? [...own] : cat === 'All' ? [...own, ...MATERIAL_LIBRARY.filter((m) => !own.some((o) => o.name === m.name))] : MATERIAL_LIBRARY.filter((m) => m.category === cat)
    return q ? from.filter((m) => `${m.name} ${m.category ?? ''}`.toLowerCase().includes(q)) : from
  }, [cat, q, own])
  const using = new Set(chosen(selection).map((e) => e.material))
  return (
    <div className="rv-lib" data-testid="material-library">
      <div className="rv-lib-tools">
        <input className="field" type="search" placeholder="Search materials" aria-label="Search materials" value={text} onChange={(e) => setText(e.target.value)} data-testid="library-search" />
        <select className="field" value={cat} aria-label="Category" onChange={(e) => setCat(e.target.value)} data-testid="library-category">
          <option>All</option>
          {own.length > 0 && <option>{IN_DRAWING}</option>}
          {LIBRARY_CATEGORIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </div>
      <p className={`rv-lib-hint${hint && !ready ? ' is-loud' : ''}`} role="status">
        {ready ? 'Click a material to apply it to the selected parts.' : 'Select parts first, or drag a material onto one.'}
      </p>
      <div className="rv-lib-grid">
        {list.map((m) => {
          const id = 'id' in m ? m.id : undefined
          return (
            <button
              key={id ?? m.name}
              className={`rv-card${id && using.has(id) ? ' is-on' : ''}`}
              title={m.name}
              draggable
              onDragStart={(e) => {
                dragged.material = m
                e.dataTransfer.effectAllowed = 'copy'
                e.dataTransfer.setData('text/plain', m.name)
              }}
              onDragEnd={() => (dragged.material = null)}
              onClick={() => (ready ? applyMaterial(m) : setHint(true))}
              onDoubleClick={() => id && !ready && selectByMaterial(id)}
              data-testid={`library-${m.name.toLowerCase().replace(/\W+/g, '-')}`}
            >
              <MaterialThumb def={{ ...m, id: id ?? m.name }} size={64} />
              <span>{m.name}</span>
            </button>
          )
        })}
        {!list.length && <p className="rv-about">Nothing matches that search.</p>}
      </div>
      {cat === IN_DRAWING && (
        <button className="btn ghost" onClick={() => notify(`${purgeMaterials()} unused material(s) removed.`)} data-testid="library-purge">
          Remove unused materials
        </button>
      )}
    </div>
  )
}
