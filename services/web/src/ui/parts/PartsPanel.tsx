import { useMemo, useState } from 'react'
import type { PartRecipe } from '../../core/document/types'
import { designation, PART_GROUPS, partFamily } from '../../core/parts/library'
import { holeKinds, type HoleKind } from '../../core/parts/hole'
import { takesSet } from '../../core/parts/stack'
import { recipeFor, sameRecipe, searchParts } from '../../core/parts/search'
import { shortName, useParts } from '../../store/parts'
import { useStore } from '../../store/store'
import { MenuButton } from '../render/controls'
import { UiIcon } from '../uiIcons'
import { choosePart, downloadPart, isPlacing, placePart, setHole, setMatch, setSet, type PartFormat } from './actions'
import { PartThumb } from './PartThumb'
import './parts.css'

const FORMATS: Array<[PartFormat, string]> = [
  ['drawing', 'Drawing'],
  ['step', 'STEP'],
  ['dxf', 'DXF'],
]
const num = (n: number): string => String(Number(n.toFixed(2)))

/** Biblioteca de piezas estándar (PARTS): se elige la norma, la medida y el largo, y se pone en el dibujo. */
export function PartsPanel() {
  const open = useParts((s) => s.open)
  return open ? <Panel /> : null
}

function Panel() {
  const { recipe, saved, recent, toggle } = useParts()
  const [text, setText] = useState('')
  const found = useMemo(() => searchParts(text), [text])

  const search = (value: string): void => {
    setText(value)
    const q = searchParts(value)
    // Lo escrito alcanza para saber cuál es: queda elegida, con la medida y el largo pedidos.
    const own = q.families.find((f) => f.id === recipe.family)
    const family = q.one ?? (own && (q.size || q.length) ? own : undefined)
    if (!value.trim() || !family) return
    const next = recipeFor(family, q.size ?? recipe.size, q.length ?? recipe.length)
    if (!sameRecipe(next, recipe)) choosePart(next)
  }
  const chips = [...saved.map((r) => ({ r, star: true })), ...recent.filter((r) => !saved.some((x) => sameRecipe(x, r))).map((r) => ({ r, star: false }))]

  return (
    <aside className="rv-dock pt" aria-label="Standard parts" data-testid="parts-panel" onKeyDown={(e) => e.key !== 'Escape' && !e.ctrlKey && !e.metaKey && e.stopPropagation()}>
      <header>
        <h2>Standard parts</h2>
        <button className="icon-btn" aria-label="Close" title="Close" onClick={() => toggle(false)} data-testid="parts-close">
          <UiIcon name="close" />
        </button>
      </header>
      <div className="rv-lib-tools">
        <input
          className="field"
          type="search"
          placeholder="Search, e.g. allen m8 30"
          aria-label="Search standard parts"
          value={text}
          onChange={(e) => search(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && found.families.length > 0 && void placePart()}
          data-testid="parts-search"
        />
      </div>
      <div className="pt-list">
        {!text && chips.length > 0 && (
          <div className="pt-chips" aria-label="Saved and recent parts">
            {chips.map(({ r, star }) => (
              <button key={designation(r)} aria-pressed={sameRecipe(r, recipe)} onClick={() => choosePart(r)} title={`${partFamily(r.family)!.name}, ${star ? 'saved' : 'used recently'}`} data-testid="parts-chip">
                {star && <UiIcon name="star-on" size={11} />}
                {shortName(r)}
              </button>
            ))}
          </div>
        )}
        {PART_GROUPS.map((g) => {
          const list = found.families.filter((f) => f.group === g)
          if (!list.length) return null
          return (
            <section key={g} aria-label={g}>
              <h3>{g}</h3>
              <div className="pt-grid">
                {list.map((f) => (
                  <button
                    key={f.id}
                    className={`pt-card${f.id === recipe.family ? ' is-on' : ''}`}
                    aria-pressed={f.id === recipe.family}
                    onClick={() => choosePart(recipeFor(f, found.size ?? recipe.size, found.length ?? recipe.length))}
                    onDoubleClick={() => void placePart()}
                    data-testid={`parts-${f.id}`}
                  >
                    <PartThumb recipe={recipeFor(f)} width={140} height={96} />
                    <span className="pt-name">{f.name}</span>
                    <span className="pt-std">{f.standard}</span>
                  </button>
                ))}
              </div>
            </section>
          )
        })}
        {!found.families.length && (
          <p className="pt-empty" data-testid="parts-empty">
            No part matches “{text.trim()}”. Try a standard, a name or a size: “4017”, “nut”, “m10”.
          </p>
        )}
      </div>
      <Detail recipe={recipe} />
    </aside>
  )
}

const HOLES: Record<HoleKind, string> = { None: 'Leave the face as it is', Through: 'Make a clearance hole', Tapped: 'Make a tapped hole' }

function Detail({ recipe }: { recipe: PartRecipe }) {
  const f = partFamily(recipe.family)!
  const match = useParts((s) => s.match)
  const set = useParts((s) => s.set)
  const hole = useParts((s) => s.hole)
  const kinds = holeKinds(recipe)
  const saved = useParts((s) => s.saved.some((x) => sameRecipe(x, recipe)))
  // El pedido de la línea de comandos cambia al empezar y al terminar de poner.
  useStore((s) => s.prompt)
  const placing = isPlacing()
  const facts = f.facts(recipe.size, recipe.length ?? 0)
  return (
    <div className="pt-detail">
      <PartThumb recipe={recipe} width={296} height={148} className="pt-hero" />
      <div className="pt-title">
        <p data-testid="parts-title">{designation(recipe)}</p>
        <button className={`pt-star${saved ? ' is-on' : ''}`} aria-pressed={saved} aria-label="Save this part" title={saved ? 'Remove from saved parts' : 'Save this part'} onClick={() => useParts.getState().save(recipe)} data-testid="parts-save">
          <UiIcon name={saved ? 'star-on' : 'star'} />
        </button>
      </div>
      <div className="pt-fields">
        <label>
          Size
          <select className="field" value={recipe.size} onChange={(e) => choosePart(recipeFor(f, e.target.value, recipe.length))} data-testid="parts-size">
            {f.sizes.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        {f.lengths && (
          <label>
            Length
            <select className="field" value={recipe.length} onChange={(e) => choosePart(recipeFor(f, recipe.size, Number(e.target.value)))} data-testid="parts-length">
              {f.lengths(recipe.size).map((l) => (
                <option key={l} value={l}>
                  {l} mm
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <dl className="pt-facts">
        {facts.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{num(v)} mm</dd>
          </div>
        ))}
      </dl>
      <label className="pt-check">
        <input type="checkbox" checked={match} onChange={(e) => setMatch(e.target.checked)} data-testid="parts-match" />
        Take the size from the hole or shaft
      </label>
      {takesSet(recipe) && (
        <label className="pt-check">
          <input type="checkbox" checked={set} onChange={(e) => setSet(e.target.checked)} data-testid="parts-set" />
          Add the washers and the nut
        </label>
      )}
      {kinds.length > 1 && (
        <label className="pt-hole">
          On a face with no hole
          <select className="field" value={kinds.includes(hole) ? hole : 'None'} onChange={(e) => setHole(e.target.value as HoleKind)} data-testid="parts-hole">
            {kinds.map((k) => (
              <option key={k} value={k}>
                {HOLES[k]}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="pt-actions">
        <button className={`btn primary${placing ? ' is-on' : ''}`} onClick={() => (placing ? useStore.getState().submitCommand('') : void placePart())} data-testid="parts-place">
          {placing ? 'Done placing' : 'Place'}
        </button>
        <MenuButton label={<>Download <UiIcon name="caret-down" size={12} /></>} title="Download this part" testId="parts-download">
          {(close) =>
            FORMATS.map(([id, label]) => (
              <button key={id} onClick={() => (void downloadPart(recipe, id), close())} data-testid={`parts-download-${id}`}>
                {label}
              </button>
            ))
          }
        </MenuButton>
      </div>
      {placing && <p className="pt-hint">Click a hole, a shaft or a face. Enter or Esc ends.</p>}
    </div>
  )
}
