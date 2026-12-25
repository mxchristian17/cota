import type { Entity, Layer, SolidEntity } from '../document/types'
import { faceAt, faceMaterials, lookIds, paintFaces, withoutFaceMaterials, type FacePick } from '../editing/faceLooks'
import { hasLooks } from '../editing/solidActive'
import { solidTopology } from '../editing/topology'
import { freeName, paramOf, sameLook, setMap, setParam } from './material'
import { materialsIn } from './transfer'
import type { MapSlot, MaterialDef, MaterialParam, MaterialParams, TextureRef } from './types'

/** Lo que hace falta del dibujo para asignar y editar materiales (`DocumentModel` lo cumple). */
export interface MaterialHost {
  readonly materials: readonly MaterialDef[]
  readonly layers: readonly Layer[]
  /** Todas las entidades que pueden llevar un material: modelo, hojas y bloques. */
  everyEntity(): Iterable<Entity>
  setMaterials(list: MaterialDef[]): void
  nextMaterialId(): string
  touch(): void
}

/** Tipos de objeto que se ven en el render. */
export const RENDERED: ReadonlySet<string> = new Set(['SOLID3D', 'MESH3D', 'INSERT', 'REGION'])
export const isRendered = (e: Pick<Entity, 'type'>): boolean => RENDERED.has(e.type)

/** Id del material que le toca a un objeto: el propio o el de su capa (el bloque ya se resolvió al expandirlo). */
export function materialIdOf(e: Pick<Entity, 'material' | 'layer'>, layers: readonly Layer[]): string | undefined {
  return e.material ?? layers.find((l) => l.id === e.layer)?.material
}

/** Unas caras de un sólido: lo demás de la pieza no cambia. */
export interface FaceTarget {
  entity: SolidEntity
  faces: readonly FacePick[]
}
/** Lo que se pinta: un objeto entero o algunas de sus caras. */
export type PaintTarget = Entity | FaceTarget
export const isFaces = (t: PaintTarget): t is FaceTarget => 'entity' in t
const entityOf = (t: PaintTarget): Entity => (isFaces(t) ? t.entity : t)

/** Lo que lleva un mismo material dentro de lo elegido. */
interface Slot {
  entity: Entity
  /** Las caras, si no es el objeto entero. */
  faces?: FacePick[]
  material: MaterialDef | undefined
  /** ¿Es suyo? Una cara sin pintar muestra el de su pieza, y un objeto sin material, el de por defecto. */
  own: boolean
}

function slotsOf(host: MaterialHost, targets: readonly PaintTarget[]): Slot[] {
  const byId = new Map(host.materials.map((m) => [m.id, m]))
  const whole = (e: Entity): MaterialDef | undefined => byId.get(materialIdOf(e, host.layers) ?? '')
  return targets.flatMap((t): Slot[] => {
    if (!isFaces(t)) return [{ entity: t, material: whole(t), own: !!whole(t) }]
    const { entity } = t
    const topo = solidTopology(entity.props)
    if (!topo) return []
    const looks = faceMaterials(entity.props)
    const groups = new Map<string, Slot>()
    for (const pick of t.faces) {
      const f = faceAt(topo, pick.at, pick.n)
      if (f < 0) continue
      const own = byId.get(looks.get(f) ?? '')
      const slot = groups.get(own?.id ?? '') ?? { entity, faces: [], material: own ?? whole(entity), own: !!own }
      slot.faces!.push(pick)
      groups.set(own?.id ?? '', slot)
    }
    return [...groups.values()]
  })
}

/** Los materiales que usan las caras no elegidas de una pieza. */
function restOf(host: MaterialHost, { entity, faces }: FaceTarget): Set<string> {
  const out = new Set<string>()
  const topo = solidTopology(entity.props)
  if (!topo) return out
  const chosen = new Set(faces.map((p) => faceAt(topo, p.at, p.n)))
  const looks = faceMaterials(entity.props)
  const base = materialIdOf(entity, host.layers)
  for (let f = 0; f < topo.faceCount; f++) {
    const id = looks.get(f) ?? base
    if (id && !chosen.has(f)) out.add(id)
  }
  return out
}

/** Lo que comparte una selección. `null` = difiere (`*VARIES*`). */
export interface MaterialSelection {
  /** Objetos o caras. */
  count: number
  /** ¿Son caras? */
  faces: boolean
  /** Los distintos, en el orden en que aparecen. `undefined` = el de por defecto. */
  materials: Array<MaterialDef | undefined>
  value<K extends MaterialParam>(key: K): MaterialParams[K] | null
  /** `undefined` = ninguno tiene textura en ese parámetro. */
  map(slot: MapSlot): TextureRef | undefined | null
  /** Piezas no elegidas que usan alguno de estos materiales: cambiarían también. */
  others: number
  /** Otras caras de las mismas piezas los usan. */
  rest: boolean
  /** ¿Algo de lo elegido muestra un material que no es suyo? Al editarlo, pasa a tener uno. */
  bare: boolean
  /** Caras con material propio en los objetos elegidos: conservan el suyo. */
  painted: number
}

export function describeSelection(host: MaterialHost, targets: readonly PaintTarget[]): MaterialSelection {
  const slots = slotsOf(host, targets)
  const materials = [...new Set(slots.map((s) => s.material))]
  const chosen = new Set(targets.map((t) => entityOf(t).id))
  const ids = new Set(slots.flatMap((s) => (s.own && s.material ? [s.material.id] : [])))
  let others = 0
  if (ids.size) for (const e of host.everyEntity()) if (isRendered(e) && !chosen.has(e.id) && usedBy(host, e).some((id) => ids.has(id))) others++
  const common = <T>(f: (m: MaterialDef | undefined) => T): T | null => {
    if (!materials.length) return null
    const v = f(materials[0])
    return materials.every((m) => JSON.stringify(f(m)) === JSON.stringify(v)) ? v : null
  }
  const faces = targets.some(isFaces)
  return {
    count: faces ? slots.reduce((n, s) => n + (s.faces?.length ?? 1), 0) : targets.length,
    faces,
    materials,
    others,
    rest: ids.size > 0 && targets.some((t) => isFaces(t) && [...restOf(host, t)].some((id) => ids.has(id))),
    bare: slots.some((s) => !s.own),
    painted: targets.reduce((n, t) => n + (!isFaces(t) && t.type === 'SOLID3D' && hasLooks(t.props) ? faceMaterials(t.props).size : 0), 0),
    value: (key) => common((m) => paramOf(m, key)),
    map: (slot) => common((m) => m?.maps?.[slot]),
  }
}

/** Los materiales de un objeto: el suyo (o el de su capa) y los de sus caras. */
const usedBy = (host: MaterialHost, e: Entity): string[] => [materialIdOf(e, host.layers) ?? '', ...(e.type === 'SOLID3D' ? lookIds(e.props) : [])]

/** Asigna un material (null = el de la capa, o el de la pieza en una cara) a lo elegido. Devuelve cuántos objetos cambiaron. */
export function assignMaterial(host: MaterialHost, targets: readonly PaintTarget[], id: string | null): number {
  if (id !== null && !host.materials.some((m) => m.id === id)) return 0
  let n = 0
  for (const t of targets) {
    if (isFaces(t)) {
      const props = paintFaces(t.entity.props, t.faces, id)
      if (props !== t.entity.props) n++
      t.entity.props = props
      continue
    }
    if ((t.material ?? null) === id) continue
    if (id === null) delete t.material
    else t.material = id
    n++
  }
  if (n) host.touch()
  return n
}

/** Saca los materiales de las caras de unos objetos: vuelven a ser enteros del suyo. Devuelve cuántos cambiaron. */
export function clearFaces(host: MaterialHost, ents: readonly Entity[]): number {
  let n = 0
  for (const e of ents) {
    const bare = e.type === 'SOLID3D' ? withoutFaceMaterials(e.props) : e.props
    if (bare === e.props) continue
    e.props = bare
    n++
  }
  if (n) host.touch()
  return n
}

/** Agrega un material con un nombre libre; devuelve el agregado. */
export function addMaterial(host: MaterialHost, def: Omit<MaterialDef, 'id'> & { group?: string }): MaterialDef {
  // La subfamilia es de la biblioteca.
  const { group: _group, ...own } = structuredClone(def)
  void _group
  const made: MaterialDef = { ...own, id: host.nextMaterialId(), name: freeName(def.name, host.materials.map((m) => m.name)) }
  host.setMaterials([...host.materials, made])
  return made
}

/** ¿Es el mismo material, por nombre y aspecto? */
export const sameMaterial = (a: Omit<MaterialDef, 'id'>, b: Omit<MaterialDef, 'id'>): boolean => a.name === b.name && sameLook(a as MaterialDef, b as MaterialDef)

/** El material del dibujo que corresponde a uno del dibujo o de una biblioteca. Si el del dibujo se editó, se agrega otro igual al de la biblioteca. */
export function ownMaterial(host: MaterialHost, m: MaterialDef | (Omit<MaterialDef, 'id'> & { group?: string })): MaterialDef {
  return host.materials.find((x) => ('id' in m ? x.id === m.id : sameMaterial(x, m))) ?? addMaterial(host, m)
}

/** Los que ninguna pieza ni capa usa. */
export function unusedMaterials(host: MaterialHost): MaterialDef[] {
  const used = new Set<string | undefined>(host.layers.map((l) => l.material))
  for (const e of host.everyEntity()) for (const id of materialsIn(e)) used.add(id)
  return host.materials.filter((m) => !used.has(m.id))
}

/** Pone una textura en un material, con el valor que hace que se vea: sobre un color oscuro o un parámetro en 0, no se vería nada. */
export function putMap(m: MaterialDef, slot: MapSlot, tex: TextureRef | null): boolean {
  if (!setMap(m, slot, tex)) return false
  if (tex && slot === 'color' && 'image' in tex) setParam(m, 'color', '#ffffff')
  if (tex && slot === 'emission') setParam(m, 'emission', 5)
  if (tex && (slot === 'metalness' || slot === 'roughness')) setParam(m, slot, 1)
  return true
}

/**
 * Lo que no tiene material propio pasa a tenerlo: sin eso no habría qué editar. Una cara, uno igual al de su pieza, que así no
 * cambia con ella.
 */
function ownDefault(host: MaterialHost, targets: readonly PaintTarget[]): void {
  const copies = new Map<MaterialDef | undefined, string>()
  for (const s of slotsOf(host, targets)) {
    if (s.own) continue
    const id = copies.get(s.material) ?? addMaterial(host, s.material ?? { name: 'Material' }).id
    copies.set(s.material, id)
    assignMaterial(host, [targetOf(s)], id)
  }
}
const targetOf = (s: Slot): PaintTarget => (s.faces ? { entity: s.entity as SolidEntity, faces: s.faces } : s.entity)

/** Edita los materiales de una selección con `fn`, cada uno una sola vez. Devuelve cuántos materiales cambiaron. */
function editEach(host: MaterialHost, targets: readonly PaintTarget[], fn: (m: MaterialDef) => boolean): number {
  ownDefault(host, targets)
  const ids = new Set(slotsOf(host, targets).flatMap((s) => (s.material ? [s.material.id] : [])))
  let n = 0
  const next = host.materials.map((m) => {
    if (!ids.has(m.id)) return m
    const copy = structuredClone(m)
    if (!fn(copy)) return m
    n++
    return copy
  })
  if (n) host.setMaterials(next)
  return n
}

/** Un parámetro para todos los materiales de la selección; cada uno conserva el resto de sus valores. */
export function editParam(host: MaterialHost, targets: readonly PaintTarget[], key: MaterialParam, value: unknown): number {
  return editEach(host, targets, (m) => setParam(m, key, value))
}

export function editMap(host: MaterialHost, targets: readonly PaintTarget[], slot: MapSlot, tex: TextureRef | null): number {
  return editEach(host, targets, (m) => putMap(m, slot, tex))
}

/**
 * *Change only the selected*: los materiales que también usa algo no elegido se duplican para lo elegido, que deja de
 * compartirlos. Devuelve cuántos se separaron.
 */
export function makeUnique(host: MaterialHost, targets: readonly PaintTarget[]): number {
  const chosen = new Set(targets.map((t) => entityOf(t).id))
  const shared = new Set<string>()
  for (const e of host.everyEntity()) if (isRendered(e) && !chosen.has(e.id)) for (const id of usedBy(host, e)) shared.add(id)
  for (const t of targets) if (isFaces(t)) for (const id of restOf(host, t)) shared.add(id)
  const copies = new Map<string, string>()
  for (const s of slotsOf(host, targets)) {
    const m = s.material
    if (!m || !shared.has(m.id)) continue
    let id = copies.get(m.id)
    if (!id) copies.set(m.id, (id = addMaterial(host, m).id))
    assignMaterial(host, [targetOf(s)], id)
  }
  return copies.size
}
