import { useMemo, useRef, useState, type ReactNode } from 'react'
import { useStore } from '../../store/store'
import { useRender } from '../../store/render'
import { describeSelection } from '../../core/materials/assign'
import { LIBRARY_CATEGORIES, LIBRARY_FAMILIES, libraryItem, MATERIAL_LIBRARY, type LibraryFamily } from '../../core/materials/library'
import { LIBRARY_FILE_EXT, type MaterialLibraryDef } from '../../core/materials/libraries'
import { UiIcon } from '../uiIcons'
import { applyMaterial, createLibrary, deleteLibrary, dropMaterial, exportLibrary, importLibrary, purgeMaterials, renameLibrary, selectByMaterial, targets, type AnyMaterial } from './actions'
import { MenuButton } from './controls'
import { toggleFavorite, useFavorites } from './favorites'
import { MaterialThumb } from './MaterialThumb'
import { CLICK, TOUCH } from './touch'

/** Material que se está arrastrando hacia una pieza. */
export const dragged: { material: AnyMaterial | null } = { material: null }

/** Dónde se está dentro de la biblioteca. `null` = la entrada, con todas las familias. */
type Place = null | { at: 'drawing' } | { at: 'favorites' } | { at: 'family'; family: LibraryFamily } | { at: 'own'; id: string }

/** Muestra que representa a cada familia. */
const FACE: Record<LibraryFamily, string> = {
  Wood: 'Natural oak',
  'Melamine & boards': 'Gray oak melamine',
  Metal: 'Brushed brass',
  Glass: 'Clear glass',
  'Stone & ceramic': 'White marble',
  'Fabric & leather': 'Cognac leather',
  'Paint & plastic': 'Glossy red',
  Construction: 'Red brick',
  Light: 'Warm light',
}

const OTHER = 'Other'
const groupOf = (m: AnyMaterial): string => ('group' in m && m.group) || ''
const slug = (s: string): string => s.toLowerCase().replace(/\W+/g, '-')

export function MaterialLibrary() {
  useStore((s) => s.version)
  const selection = useStore((s) => s.selection)
  const doc = useStore((s) => s.doc)
  const notify = useStore((s) => s.notify)
  const favorites = useFavorites()
  const [where, setPlace] = useState<Place>(null)
  const [group, setGroup] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [hint, setHint] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const faces = useRender((s) => s.faces)
  const noun = useRender((s) => s.by)
  const picked = targets(selection, faces)
  const ready = picked.length > 0
  const own = doc.materials
  const libraries = doc.libraries
  const lib = where?.at === 'own' ? libraries.find((l) => l.id === where.id) : undefined
  // Una biblioteca que se borró o se deshizo: se vuelve a la entrada.
  const place = where?.at === 'own' && !lib ? null : where
  const go = (p: Place): void => {
    setPlace(p)
    setGroup(null)
    setText('')
  }

  const q = text.trim().toLowerCase()
  const all = useMemo<AnyMaterial[]>(() => {
    if (place?.at === 'family') return MATERIAL_LIBRARY.filter((m) => m.category === place.family)
    if (place?.at === 'drawing') return [...own]
    if (place?.at === 'favorites') return MATERIAL_LIBRARY.filter((m) => favorites.has(m.name))
    if (lib) return lib.materials
    // Desde la entrada se busca en todo.
    return q ? [...own, ...libraries.flatMap((l) => l.materials), ...MATERIAL_LIBRARY] : [...own]
  }, [place, own, lib, libraries, favorites, q])
  const found = useMemo(() => (q ? all.filter((m) => `${m.name} ${m.category ?? ''} ${groupOf(m)}`.toLowerCase().includes(q)) : all), [all, q])
  const groups = place?.at === 'family' ? [...LIBRARY_FAMILIES[place.family]] : lib ? [...new Set(lib.materials.map(groupOf))].sort() : []
  const sections = groups.length > 1 ? groups.filter((g) => group === null || g === group).map((g) => ({ name: g || OTHER, list: found.filter((m) => groupOf(m) === g) })) : [{ name: '', list: found }]
  const using = new Set(ready ? describeSelection(doc, picked).materials.map((m) => m?.id) : [])

  const home = !place && !q
  const card = (m: AnyMaterial): ReactNode => {
    const id = 'id' in m ? m.id : undefined
    const builtIn = !id && !lib && libraryItem(m.name) === m
    const liked = builtIn && favorites.has(m.name)
    return (
      <div className={`rv-card-box${home ? ' is-home' : ''}`} key={id ?? `${groupOf(m)}/${m.name}`}>
        <button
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
          data-testid={`library-${slug(m.name)}`}
        >
          <MaterialThumb def={{ ...m, id: id ?? m.name }} size={64} />
          <span>{m.name}</span>
        </button>
        {builtIn && (
          <button className={`rv-card-act${liked ? ' is-on' : ''}`} aria-pressed={liked} aria-label={`${m.name}: favorite`} title={liked ? 'Remove from favorites' : 'Add to favorites'} onClick={() => toggleFavorite(m.name)} data-testid={`favorite-${slug(m.name)}`}>
            <UiIcon name={liked ? 'star-on' : 'star'} />
          </button>
        )}
        {lib && (
          <button className="rv-card-act" aria-label={`Remove ${m.name} from this library`} title="Remove from this library" onClick={() => dropMaterial(lib.id, m)} data-testid={`drop-${slug(m.name)}`}>
            <UiIcon name="trash" />
          </button>
        )}
      </div>
    )
  }
  const door = (name: string, count: number, p: Place, face: AnyMaterial | undefined, narrow = false): ReactNode => (
    <button className={`rv-card${narrow ? ' is-narrow' : ''}`} key={name} onClick={() => go(p)} title={`${name}: ${count}`} data-testid={`library-place-${slug(name)}`}>
      <MaterialThumb def={face && { ...face, id: face.name }} size={64} />
      <span>{name}</span>
    </button>
  )

  return (
    <div className="rv-lib" data-testid="material-library">
      <div className="rv-lib-tools">
        {place && (
          <button className="icon-btn rv-lib-back" onClick={() => go(null)} aria-label="All materials" title="All materials" data-testid="library-back">
            <UiIcon name="chevron-right" />
          </button>
        )}
        <input className="field" type="search" placeholder={place ? `Search in ${placeName(place, lib)}` : 'Search all materials'} aria-label="Search materials" value={text} onChange={(e) => setText(e.target.value)} data-testid="library-search" />
        {lib ? <LibraryMenu lib={lib} onRemoved={() => go(null)} /> : (
          <MenuButton label={<UiIcon name="more" />} title="My libraries" className="icon-btn" testId="library-menu">
            {(close) => (
              <>
                <button onClick={() => (go({ at: 'own', id: createLibrary('My materials') }), close())} data-testid="library-new">New library</button>
                <button onClick={() => (file.current?.click(), close())} data-testid="library-import">Import library…</button>
                {own.length > 0 && (
                  <button onClick={() => (notify(`${purgeMaterials()} unused material(s) removed.`), close())} data-testid="library-purge">
                    Remove unused materials
                  </button>
                )}
              </>
            )}
          </MenuButton>
        )}
      </div>
      {place && <h3 className="rv-lib-title">{placeName(place, lib)}</h3>}
      {groups.length > 1 && (
        <div className="rv-chips" role="group" aria-label="Narrow down">
          {groups.map((g) => (
            <button key={g} aria-pressed={group === g} onClick={() => setGroup(group === g ? null : g)} data-testid={`library-group-${slug(g || OTHER)}`}>
              {g || OTHER}
            </button>
          ))}
        </div>
      )}
      <p className={`rv-lib-hint${hint && !ready ? ' is-loud' : ''}`} role="status">
        {ready ? `${CLICK} a material to apply it to the selected ${noun}s.` : TOUCH ? `Tap ${noun}s in the model, then a material.` : `Select ${noun}s first, or drag a material onto one.`}
      </p>
      <div className="rv-lib-grid" key={place ? placeName(place, lib) : 'home'}>
        {home && (
          <>
            {own.length > 0 && door('In this drawing', own.length, { at: 'drawing' }, own[0], true)}
            {favorites.size > 0 && door('Favorites', favorites.size, { at: 'favorites' }, MATERIAL_LIBRARY.find((m) => favorites.has(m.name)))}
            {LIBRARY_CATEGORIES.map((c) => door(c, MATERIAL_LIBRARY.filter((m) => m.category === c).length, { at: 'family', family: c }, libraryItem(FACE[c])))}
            {libraries.map((l) => door(l.name, l.materials.length, { at: 'own', id: l.id }, l.materials[0]))}
            {own.length > 0 && <h3>In this drawing</h3>}
          </>
        )}
        {sections.map((s) => (
          <Section key={s.name} name={s.list.length ? s.name : ''}>
            {s.list.map(card)}
          </Section>
        ))}
        {!found.length && !home && (
          <p className="rv-about">{q ? 'Nothing matches that search.' : lib ? 'Empty for now. Select a part and use “Save to my libraries” in the menu of its material.' : 'Nothing here yet.'}</p>
        )}
      </div>
      <input
        ref={file}
        type="file"
        accept={LIBRARY_FILE_EXT}
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void importLibrary(f).then((id) => (id ? go({ at: 'own', id }) : notify('That file is not a material library.')))
        }}
        data-testid="library-input"
      />
    </div>
  )
}

const placeName = (p: NonNullable<Place>, lib: MaterialLibraryDef | undefined): string => (p.at === 'family' ? p.family : p.at === 'drawing' ? 'In this drawing' : p.at === 'favorites' ? 'Favorites' : (lib?.name ?? ''))

function Section({ name, children }: { name: string; children: ReactNode }) {
  return (
    <>
      {name && <h3>{name}</h3>}
      {children}
    </>
  )
}

function LibraryMenu({ lib, onRemoved }: { lib: MaterialLibraryDef; onRemoved: () => void }) {
  return (
    <MenuButton label={<UiIcon name="more" />} title="This library" className="icon-btn" testId="library-menu">
      {(close) => (
        <>
          <label className="rv-menu-field">
            Name
            <input className="field" defaultValue={lib.name} maxLength={80} onBlur={(e) => e.target.value.trim() !== lib.name && renameLibrary(lib.id, e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget.blur(), close())} data-testid="library-name" />
          </label>
          <button onClick={() => (exportLibrary(lib.id), close())} disabled={!lib.materials.length} title="A file to use this library in other drawings" data-testid="library-export">Export library…</button>
          <button onClick={() => (deleteLibrary(lib.id), close(), onRemoved())} title="The parts that use its materials keep them" data-testid="library-delete">Delete library</button>
        </>
      )}
    </MenuButton>
  )
}
