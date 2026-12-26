import { create } from 'zustand'
import type { PartRecipe } from '../core/document/types'
import { designation, isPart } from '../core/parts/library'
import type { HoleKind } from '../core/parts/hole'
import { sameRecipe } from '../core/parts/search'

/** El panel de piezas estándar. Lo elegido, lo guardado y lo último que se usó son de la persona: quedan en su navegador. */
export interface PartsUi {
  open: boolean
  recipe: PartRecipe
  /** Tomar la medida del agujero o de la espiga. */
  match: boolean
  /** Un tornillo trae sus arandelas y su tuerca. */
  set: boolean
  /** El agujero que se hace donde la cara no lo tiene. */
  hole: HoleKind
  saved: PartRecipe[]
  recent: PartRecipe[]
  toggle(on?: boolean): void
  choose(recipe: PartRecipe): void
  setMatch(on: boolean): void
  setSet(on: boolean): void
  setHole(kind: HoleKind): void
  /** Guarda la pieza elegida, o la saca si ya estaba. */
  save(recipe: PartRecipe): void
  used(recipe: PartRecipe): void
}

const KEY = 'cota.parts'
const RECENT = 6
type Kept = Pick<PartsUi, 'recipe' | 'match' | 'set' | 'hole' | 'saved' | 'recent'>
const FIRST: Kept = { recipe: { family: 'ISO4017', size: 'M8', length: 40 }, match: true, set: false, hole: 'None', saved: [], recent: [] }

/** Lo guardado, sin lo que esta versión no conoce. */
export function readParts(json: string | null | undefined): Kept {
  try {
    const v = JSON.parse(json ?? '{}') as Partial<Record<keyof Kept, unknown>>
    const list = (x: unknown): PartRecipe[] => (Array.isArray(x) ? (x as PartRecipe[]).filter((r) => r && isPart(r)) : [])
    return {
      recipe: isPart(v.recipe as PartRecipe) ? (v.recipe as PartRecipe) : FIRST.recipe,
      match: v.match !== false,
      set: v.set === true,
      hole: v.hole === 'Through' || v.hole === 'Tapped' ? v.hole : 'None',
      saved: list(v.saved).slice(0, 60),
      recent: list(v.recent).slice(0, RECENT),
    }
  } catch {
    return FIRST
  }
}

function stored(): Kept {
  try {
    return readParts(globalThis.localStorage?.getItem(KEY))
  } catch {
    return FIRST // almacenamiento bloqueado: vale por esta sesión
  }
}

export const useParts = create<PartsUi>((set, get) => {
  const keep = (patch: Partial<Kept>): void => {
    set(patch)
    const { recipe, match, set: whole, hole, saved, recent } = get()
    try {
      globalThis.localStorage?.setItem(KEY, JSON.stringify({ recipe, match, set: whole, hole, saved, recent }))
    } catch {
      // Sin lugar o bloqueado: vale por esta sesión.
    }
  }
  return {
    open: false,
    ...stored(),
    toggle: (on) => set((s) => ({ open: on ?? !s.open })),
    choose: (recipe) => keep({ recipe }),
    setMatch: (match) => keep({ match }),
    setSet: (on) => keep({ set: on }),
    setHole: (hole) => keep({ hole }),
    save: (r) => {
      const { saved } = get()
      const rest = saved.filter((x) => !sameRecipe(x, r))
      keep({ saved: rest.length < saved.length ? rest : [...saved, r] })
    },
    used: (r) => keep({ recipe: r, recent: [r, ...get().recent.filter((x) => !sameRecipe(x, r))].slice(0, RECENT) }),
  }
})

/** Etiqueta corta, para los botones: `ISO 4017 M8 x 40`. */
export const shortName = (r: PartRecipe): string => designation(r).replace(' - ', ' ')
