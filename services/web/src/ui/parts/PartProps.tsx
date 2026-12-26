import type { Entity, PartRecipe } from '../../core/document/types'
import { VARIES } from '../../core/editing/propertyGrid'
import { partOfEntity, sameParts } from '../../core/parts/change'
import { FAMILIES, partFamily } from '../../core/parts/library'
import { useStore } from '../../store/store'
import { groupOf, resizeParts } from './actions'

/** Propiedades de una o varias piezas estándar: otra norma, medida o largo sin moverlas de lugar. */
export function PartProps({ ents }: { ents: Entity[] }) {
  const doc = useStore((s) => s.doc)
  const parts = ents.map((e) => partOfEntity(doc, e))
  if (!parts.length || parts.some((r) => !r)) return null
  const all = parts as PartRecipe[]
  const [first] = all
  const ids = ents.map((e) => e.id)
  const same = <K extends keyof PartRecipe>(k: K): PartRecipe[K] | null => (all.every((r) => r[k] === first[k]) ? first[k] : null)
  const family = same('family')
  const sameGroup = all.every((r) => groupOf(r) === groupOf(first))
  const size = same('size')
  // Los largos que existen en todas las elegidas; ninguno si alguna no tiene largo.
  const lengths = all.map((r) => partFamily(r.family)!.lengths?.(r.size) ?? []).reduce((a, b) => a.filter((l) => b.includes(l)))
  const more = ents[0].type === 'INSERT' ? sameParts(doc, ents[0].props.name).filter((id) => !ids.includes(id)) : []
  const row = (label: string, k: keyof PartRecipe, value: string | null, options: Array<[string, string]>) => (
    <label className="prop-row">
      <span className="prop-key">{label}</span>
      <select className="field prop-value" value={value ?? ''} onChange={(e) => e.target.value && resizeParts(ids, { [k]: k === 'length' ? Number(e.target.value) : e.target.value })} data-testid={`prop-part-${k}`}>
        {value === null && <option value="">{VARIES}</option>}
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    </label>
  )
  const length = same('length')
  return (
    <>
      {sameGroup && row('Standard', 'family', family, FAMILIES.filter((x) => x.group === groupOf(first)).map((x) => [x.id, `${x.standard}  ${x.name}`]))}
      {sameGroup && row('Size', 'size', size, partFamily(first.family)!.sizes.map((s) => [s, s]))}
      {lengths.length > 0 && row('Length', 'length', length ? String(length) : null, lengths.map((l) => [String(l), `${l} mm`]))}
      {ents.length === 1 && more.length > 0 && (
        <button className="btn btn-sm pt-same" onClick={() => useStore.setState({ selection: [...ids, ...more] })} data-testid="prop-part-same">
          Select all {more.length + 1} like this
        </button>
      )}
    </>
  )
}
