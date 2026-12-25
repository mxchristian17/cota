import { FINISH_DEFAULTS, FINISHES, MAP_PROJECTIONS, MAP_SLOTS, MATERIAL_DEFAULTS, PARAM_RANGE, PROCEDURAL_KINDS } from './types'
import type { FinishParam, MapSlot, MaterialDef, MaterialParam, MaterialParams, TextureRef } from './types'

/** Valor inicial de un parámetro: las medidas de un mecanizado dependen de cuál es. */
export const defaultOf = <K extends MaterialParam>(m: MaterialDef | undefined, key: K): MaterialParams[K] => ({ ...MATERIAL_DEFAULTS, ...FINISH_DEFAULTS[m?.finish ?? 'none'] })[key]

/** Valor de un parámetro, con el inicial si el material no lo define. */
export function paramOf<K extends MaterialParam>(m: MaterialDef | undefined, key: K): MaterialParams[K] {
  return (m?.[key] as MaterialParams[K] | undefined) ?? (key.startsWith('finish') ? defaultOf(m, key) : MATERIAL_DEFAULTS[key])
}

const FINISH_KEYS = Object.keys(MATERIAL_DEFAULTS).filter((k) => k.startsWith('finish') && k !== 'finish') as FinishParam[]
const HEX = /^#[0-9a-f]{6}$/

/** El valor listo para guardar (dentro de su rango), o `undefined` si no sirve para ese parámetro. */
export function cleanParam(key: MaterialParam, value: unknown): string | number | boolean | undefined {
  const def = MATERIAL_DEFAULTS[key]
  if (typeof def === 'boolean') return typeof value === 'boolean' ? value : undefined
  if (key === 'mapProjection') return MAP_PROJECTIONS.find((p) => p === value)
  if (key === 'finish') return FINISHES.find((f) => f === value)
  if (typeof def === 'string') {
    const c = typeof value === 'string' ? value.toLowerCase() : ''
    return HEX.test(c) ? c : undefined
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
  const [lo, hi] = PARAM_RANGE[key] ?? [-Infinity, Infinity]
  return Math.min(hi, Math.max(lo, value))
}

/** Cambia un parámetro en el lugar; el valor inicial no se guarda. Devuelve si cambió. */
export function setParam(m: MaterialDef, key: MaterialParam, value: unknown): boolean {
  const v = cleanParam(key, value)
  if (v === undefined || v === paramOf(m, key)) return false
  // El paso de un moleteado no le sirve a un torneado: cada terminación empieza con lo suyo.
  if (key === 'finish') for (const k of FINISH_KEYS) delete m[k]
  if (v === defaultOf(m, key)) delete m[key]
  else Object.assign(m, { [key]: v })
  return true
}

function cleanTexture(t: unknown): TextureRef | undefined {
  if (!t || typeof t !== 'object') return undefined
  const r = t as { image?: unknown; proc?: unknown; seed?: unknown }
  if (typeof r.image === 'string' && r.image) return { image: r.image }
  const proc = PROCEDURAL_KINDS.find((k) => k === r.proc)
  if (!proc) return undefined
  return typeof r.seed === 'number' && Number.isFinite(r.seed) ? { proc, seed: r.seed } : { proc }
}

/** Pone (o quita, con null) la textura de un parámetro. Devuelve si cambió. */
export function setMap(m: MaterialDef, slot: MapSlot, tex: TextureRef | null): boolean {
  const next = tex ? cleanTexture(tex) : undefined
  if (tex && !next) return false
  if (JSON.stringify(m.maps?.[slot]) === JSON.stringify(next)) return false
  const maps = { ...m.maps }
  if (next) maps[slot] = next
  else delete maps[slot]
  if (Object.keys(maps).length) m.maps = maps
  else delete m.maps
  return true
}

/** Un material leído de un archivo: sólo lo que se entiende, con cada valor en su rango; null si no es un material. */
export function readMaterial(raw: unknown): MaterialDef | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (typeof r.id !== 'string' || !r.id || typeof r.name !== 'string' || !r.name.trim()) return null
  const out: MaterialDef = { id: r.id, name: r.name.trim() }
  if (typeof r.category === 'string' && r.category) out.category = r.category
  for (const key of Object.keys(MATERIAL_DEFAULTS) as MaterialParam[]) if (r[key] !== undefined) setParam(out, key, r[key])
  const maps = r.maps as Record<string, unknown> | undefined
  if (maps && typeof maps === 'object') for (const s of MAP_SLOTS) {
    const t = cleanTexture(maps[s])
    if (t) setMap(out, s, t)
  }
  return out
}

/** ¿Se ven igual? (No compara el id ni el nombre.) */
export function sameLook(a: MaterialDef, b: MaterialDef): boolean {
  const keys = Object.keys(MATERIAL_DEFAULTS) as MaterialParam[]
  return keys.every((k) => paramOf(a, k) === paramOf(b, k)) && MAP_SLOTS.every((s) => JSON.stringify(a.maps?.[s]) === JSON.stringify(b.maps?.[s]))
}

/** Primer nombre libre: `Oak`, `Oak 2`, `Oak 3`… */
export function freeName(name: string, taken: Iterable<string>): string {
  const used = new Set([...taken].map((n) => n.toLowerCase()))
  const base = name.trim() || 'Material'
  if (!used.has(base.toLowerCase())) return base
  const root = base.replace(/ \d+$/, '')
  let i = 2
  while (used.has(`${root} ${i}`.toLowerCase())) i++
  return `${root} ${i}`
}

/** Claves de las imágenes que usan unos materiales. */
export function imagesUsed(list: Iterable<MaterialDef>): Set<string> {
  const out = new Set<string>()
  for (const m of list) for (const t of Object.values(m.maps ?? {})) if (t && 'image' in t) out.add(t.image)
  return out
}
