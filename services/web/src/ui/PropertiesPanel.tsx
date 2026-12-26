import { assocState } from '../core/dimension/assoc'
import { useState } from 'react'
import { useStore } from '../store/store'
import type { DimensionEntity, Entity } from '../core/document/types'
import { partOfEntity } from '../core/parts/change'
import { PartProps } from './parts/PartProps'
import { ALL, fieldError, propertyGrid, VARIES, type CommonKey, type GridCat, type GridRow } from '../core/editing/propertyGrid'
import { ColorSelect } from './ColorSelect'
import { DIM_TABS, DIM_VAR_INFO, type DimTab } from '../core/dimension/style'
import { formatDim } from '../core/dimension/dimGeometry'
import { DimVarInput } from './DimVarInput'
import { SolidHistory } from './SolidHistory'
import { UiIcon } from './uiIcons'
import { useRender } from '../store/render'
import { assignMaterial, isRendered } from '../core/materials/assign'

/**
 * Paleta de Propiedades como la del CAD clásico: selector de tipo con cantidades, categorías plegables y
 * una grilla nombre/valor. Lo editable confirma con Enter o al salir del campo y Esc lo cancela; cada confirmación es
 * un paso de deshacer. Lo derivado, lo que no se dibuja y lo de una capa bloqueada se ve en gris, sin editor.
 * El armado (qué filas, cuáles editables, `*VARIES*`) vive en `core/editing/propertyGrid.ts`.
 */

/** Categorías plegadas: se recuerdan mientras dure la sesión. */
const HISTORY = 'History'
const PART = 'Standard part'
type Fold = GridCat | typeof HISTORY | typeof PART
const collapsed = new Set<Fold>()

const COMMON_TESTID: Record<string, string> = {
  color: 'prop-color',
  layer: 'prop-layer',
  lineType: 'prop-linetype',
  ltScale: 'prop-ltscale',
  lineWeight: 'prop-lineweight',
  transparency: 'prop-transparency',
}
const testIdOf = (r: GridRow): string => (r.scope === 'common' ? (COMMON_TESTID[r.key] ?? `prop-${r.key}`) : `prop-field-${r.key}`)

/** Número para mostrar: sin ruido de punto flotante (0.832572 y no 0.8325718347040308). */
const fmt = (v: number, digits: number): string => String(Number(v.toFixed(digits)))

function shownValue(r: GridRow): string {
  if (r.value === null) return VARIES
  if (typeof r.value === 'boolean') return r.value ? 'Yes' : 'No'
  if (typeof r.value === 'number') return fmt(r.value, 4)
  return r.options?.find((o) => o.value === r.value)?.label ?? r.value
}

/** Fila de sólo lectura: el valor en gris, sin editor. */
function ReadOnlyRow({ r }: { r: GridRow }) {
  return (
    <div className="prop-row prop-ro" data-testid={testIdOf(r)}>
      <span className="prop-key">{r.label}</span>
      <span className="prop-value">{shownValue(r)}</span>
    </div>
  )
}

/**
 * Campo de texto o número: muestra el valor actual hasta que se escribe; Enter o salir del campo confirma, Esc
 * vuelve al actual. Si el valor no se acepta, el campo vuelve a mostrar el actual (no queda escrito lo rechazado).
 */
function EditBox({ r, onCommit }: { r: GridRow; onCommit: (text: string) => void }) {
  const number = r.kind === 'number'
  const shown = r.value === null ? '' : number ? fmt(r.value as number, 6) : String(r.value)
  const [draft, setDraft] = useState<string | null>(null)
  const commit = (): void => {
    if (draft === null) return
    setDraft(null)
    if (draft !== shown && !(r.value === null && draft === '')) onCommit(draft)
  }
  return (
    <label className="prop-row">
      <span className="prop-key">{r.label}</span>
      <input
        className="field prop-value"
        type={number ? 'number' : 'text'}
        step={number ? 'any' : undefined}
        value={draft ?? shown}
        placeholder={r.value === null ? VARIES : undefined}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            commit()
          } else if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation() // Esc cancela la edición del campo, no la selección del dibujo
            setDraft(null)
          }
        }}
        onBlur={commit}
        data-testid={testIdOf(r)}
      />
    </label>
  )
}

/** Lista desplegable (capa, tipo de línea, grosor, justificación, estilos… y Sí/No de los booleanos). */
function ComboRow({ r, onPick }: { r: GridRow; onPick: (v: string) => void }) {
  const options = r.kind === 'bool' ? [{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }] : (r.options ?? [])
  const value = r.value === null ? '' : String(r.value)
  return (
    <label className="prop-row">
      <span className="prop-key">{r.label}</span>
      <select className="field prop-value" value={value} onChange={(e) => e.target.value !== '' && onPick(e.target.value)} data-testid={testIdOf(r)}>
        {r.value === null && <option value="">{VARIES}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
        {r.key === 'lineType' && r.scope === 'common' && <option value="__other">Other…</option>}
      </select>
    </label>
  )
}

function Row({ r, ids, ents }: { r: GridRow; ids: string[]; ents: Entity[] }) {
  const setCommon = useStore((s) => s.setEntitiesCommon)
  const setField = useStore((s) => s.setEntitiesField)
  const notify = useStore((s) => s.notify)
  if (r.readOnly) return <ReadOnlyRow r={r} />
  const invalid = (why: string): void => notify(`Invalid value for ${r.label}: ${why}.`)
  const commitCommon = (v: string | number): void => {
    if (r.key === 'lineType' && v === '__other') {
      useStore.getState().openLinetypeDialog()
      return
    }
    if (r.key === 'ltScale' && !(Number(v) > 0)) return invalid('must be greater than 0')
    if (r.key === 'transparency' && !(Number(v) >= 0 && Number(v) <= 90)) return invalid('must be between 0 and 90')
    setCommon(ids, r.key as CommonKey, v)
  }
  const commitField = (v: number | string | boolean): void => {
    const why = ents.map((e) => fieldError(e, r.key, v)).find((x) => x !== null)
    if (!setField(ids, r.key, v) && why) invalid(why)
  }
  if (r.scope === 'common') {
    if (r.kind === 'color')
      return <ColorSelect value={r.value === null ? undefined : String(r.value)} onPick={commitCommon} testId={testIdOf(r)} className="field prop-value" label={r.label} />
    if (r.kind === 'enum') return <ComboRow r={r} onPick={(v) => commitCommon(r.key === 'lineWeight' ? Number(v) : v)} />
    return <EditBox r={r} onCommit={(t) => (t.trim() === '' || !Number.isFinite(Number(t)) ? invalid('not a number') : commitCommon(Number(t)))} />
  }
  switch (r.kind) {
    case 'action':
      return (
        <div className="prop-row">
          <span className="prop-key">{r.label}</span>
          <span className="prop-value prop-action">
            <span className="muted">{String(r.value)}</span>
            <button className="btn btn-sm" onClick={() => useStore.getState().submitCommand(r.command!)} data-testid={`prop-action-${r.key}`}>
              {r.button}
            </button>
          </span>
        </div>
      )
    case 'bool':
      return <ComboRow r={r} onPick={(v) => commitField(v === 'true')} />
    case 'enum':
      return <ComboRow r={r} onPick={commitField} />
    case 'number':
      return <EditBox r={r} onCommit={(t) => (t.trim() === '' || !Number.isFinite(Number(t)) ? invalid('not a number') : commitField(Number(t)))} />
    default:
      return <EditBox r={r} onCommit={commitField} />
  }
}

/**
 * Cotas en la paleta: estilo, texto y las categorías del CAD clásico (*Lines & Arrows, Text, Fit,
 * Primary Units, Alternate Units, Tolerances*). Edita una o varias cotas a la vez; lo que difiere del
 * estilo (override) se marca, y volver al valor del estilo quita el override.
 */
/** Cotas cuyo contenido es el texto (marcos, referencias y símbolos): el nombre del renglón que lo muestra. */
const CONTENT_KEY: Partial<Record<string, string>> = { TOLERANCE: 'Frame', DATUM: 'Datum', SURFACE: 'Symbol', WELD: 'Symbol', EDGE: 'Symbol' }

function DimensionPanel({ dims }: { dims: DimensionEntity[] }) {
  const doc = useStore((s) => s.doc)
  const setStyle = useStore((s) => s.setDimensionsStyle)
  const setVar = useStore((s) => s.setDimensionsVar)
  const update = useStore((s) => s.updateEntityField)
  const [open, setOpen] = useState<DimTab | null>('Text')
  const first = dims[0]
  const ids = dims.map((d) => d.id)
  const same = <T,>(f: (d: DimensionEntity) => T): T | undefined => (dims.every((d) => f(d) === f(first)) ? f(first) : undefined)
  const styleName = same((d) => d.props.styleName ?? 'Standard')
  return (
    <>
      <label className="prop-row">
        <span className="prop-key">Dim style</span>
        <select className="field prop-value" value={styleName ?? ''} onChange={(e) => setStyle(ids, e.target.value)} data-testid="prop-dimstyle">
          {styleName === undefined && <option value="">{VARIES}</option>}
          {doc.dimStyles.map((st) => (
            <option key={st.name} value={st.name}>
              {st.name}
            </option>
          ))}
        </select>
      </label>
      <div className="prop-row prop-ro">
        <span className="prop-key">Associative</span>
        <span className="prop-value" data-testid="prop-dimassoc">
          {same((d) => assocState(d.props)) ?? VARIES}
        </span>
      </div>
      {dims.length === 1 && (
        <>
          <div className="prop-row prop-ro">
            {/* Marco de tolerancia, referencia o símbolo: su contenido en vez de una medida. */}
            <span className="prop-key">{CONTENT_KEY[first.props.dimType] ?? 'Measurement'}</span>
            <span className="prop-value">{formatDim(CONTENT_KEY[first.props.dimType] ? first.props : { ...first.props, textOverride: null })}</span>
          </div>
          <label className="prop-row">
            <span className="prop-key">Text override</span>
            <input
              className="field prop-value"
              defaultValue={first.props.textOverride ?? ''}
              key={first.props.textOverride ?? ''}
              placeholder="<>"
              onKeyDown={(e) => e.key === 'Enter' && update(first.id, 'textOverride', e.currentTarget.value)}
              onBlur={(e) => e.target.value !== (first.props.textOverride ?? '') && update(first.id, 'textOverride', e.target.value)}
              data-testid="prop-textoverride"
            />
          </label>
        </>
      )}
      {DIM_TABS.map((tab) => (
        <div key={tab}>
          <div className="dim-category" onClick={() => setOpen(open === tab ? null : tab)} data-testid={`prop-dimcat-${tab}`}>
            <UiIcon name={open === tab ? 'caret-down' : 'chevron-right'} size={12} /> {tab === 'Lines' || tab === 'Symbols and Arrows' ? (tab === 'Lines' ? 'Lines' : 'Arrows & symbols') : tab}
          </div>
          {open === tab &&
            DIM_VAR_INFO.filter((v) => v.tab === tab).map((info) => {
              const value = same((d) => d.props.style[info.name])
              const overridden = dims.some((d) => d.props.overrides && info.name in d.props.overrides)
              return (
                <DimVarInput
                  key={info.name}
                  info={info}
                  value={value ?? first.props.style[info.name]}
                  overridden={overridden}
                  lazy
                  onChange={(v) => setVar(ids, info.name, v)}
                />
              )
            })}
        </div>
      ))}
    </>
  )
}

/** Material de render: los del dibujo, y el panel con la biblioteca y el editor. */
function MaterialRow({ ents }: { ents: Entity[] }) {
  const doc = useStore((s) => s.doc)
  const solid = ents.filter(isRendered)
  if (!solid.length || solid.length !== ents.length) return null
  const first = solid[0].material ?? ''
  const value = solid.every((e) => (e.material ?? '') === first) ? first : null
  const pick = (v: string): void => {
    if (v === '__library') useRender.getState().toggleMaterials(true)
    else if (v !== '__varies') useStore.getState().editRender('Material', 'scene', (d) => assignMaterial(d, solid, v || null))
  }
  return (
    <label className="prop-row">
      <span className="prop-key">Render material</span>
      <select className="field prop-value" value={value ?? '__varies'} onChange={(e) => pick(e.target.value)} data-testid="prop-material">
        {value === null && <option value="__varies">{VARIES}</option>}
        <option value="">ByLayer</option>
        {doc.materials.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name}
          </option>
        ))}
        <option value="__library">Library and editor…</option>
      </select>
    </label>
  )
}

/** Título de una categoría, que la pliega y la despliega. */
function CategoryHead({ name, toggle }: { name: Fold; toggle: () => void }) {
  const folded = collapsed.has(name)
  return (
    <div
      className="prop-cat"
      role="button"
      tabIndex={0}
      aria-expanded={!folded}
      onClick={toggle}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return
        e.preventDefault()
        toggle()
      }}
      data-testid={`prop-cat-${name}`}
    >
      <UiIcon name={folded ? 'chevron-right' : 'caret-down'} size={12} /> {name}
    </div>
  )
}

export function PropertiesPanel() {
  useStore((s) => s.version)
  const selection = useStore((s) => s.selection)
  const doc = useStore((s) => s.doc)
  const layerSvc = useStore((s) => s.layerSvc)
  // El tipo elegido vale para esta selección; al cambiarla vuelve a «All».
  const selKey = selection.join(',')
  const [pick, setPick] = useState<{ sel: string; type: string }>({ sel: '', type: ALL })
  const [, setFolds] = useState(0)

  if (selection.length === 0) {
    return (
      <div className="panel">
        <div className="empty-state">
          <UiIcon name="cursor" />
          <p className="empty-title">No selection.</p>
          <p>Select objects in the drawing to see and edit their properties here.</p>
        </div>
      </div>
    )
  }
  const all = selection.map((id) => doc.getEntity(id)).filter((e): e is Entity => !!e)
  if (!all.length) return <p className="muted">—</p>
  const grid = propertyGrid(all, pick.sel === selKey ? pick.type : ALL, { layers: layerSvc.list(), linetypes: doc.linetypes.map((d) => d.name) })
  const ids = grid.ents.map((e) => e.id)
  // Un solo sólido: su historia va primero, que es lo que se viene a cambiar.
  const solid = grid.ents.length === 1 && grid.ents[0].type === 'SOLID3D' && !grid.locked ? grid.ents[0] : null
  const isPart = !grid.locked && grid.ents.every((e) => partOfEntity(doc, e))
  const toggle = (c: Fold): void => {
    if (collapsed.has(c)) collapsed.delete(c)
    else collapsed.add(c)
    setFolds((n) => n + 1)
  }
  return (
    <div className="panel">
      <div className="props props-grid" data-testid="properties">
        <select
          className="field prop-type"
          value={grid.filter}
          onChange={(e) => setPick({ sel: selKey, type: e.target.value })}
          disabled={grid.types.length < 2}
          title="Object type: choose one to see and edit only those"
          data-testid="prop-type-filter"
        >
          {grid.types.map((t) => (
            <option key={t.key} value={t.key}>
              {t.label}
            </option>
          ))}
        </select>
        {solid && (
          <section className="prop-section">
            <CategoryHead name={HISTORY} toggle={() => toggle(HISTORY)} />
            {!collapsed.has(HISTORY) && <SolidHistory solid={solid} scope="prop-hist" />}
          </section>
        )}
        {isPart && (
          <section className="prop-section">
            <CategoryHead name={PART} toggle={() => toggle(PART)} />
            {!collapsed.has(PART) && <PartProps ents={grid.ents} />}
          </section>
        )}
        {grid.categories.map((c) => (
          <section key={c.name} className="prop-section">
            <CategoryHead name={c.name} toggle={() => toggle(c.name)} />
            {!collapsed.has(c.name) && c.rows.map((r) => <Row key={`${r.scope}:${r.key}`} r={r} ids={ids} ents={grid.ents} />)}
            {!collapsed.has(c.name) && c.name === 'General' && !grid.locked && <MaterialRow ents={grid.ents} />}
          </section>
        ))}
        {grid.dimensions && !grid.locked && <DimensionPanel dims={grid.ents as DimensionEntity[]} />}
      </div>
    </div>
  )
}
