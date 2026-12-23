import type { Entity, Layer } from '../document/types'
import { freeName, paramOf, sameLook, setMap, setParam } from './material'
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

/** Material de cada objeto, `undefined` si usa el de por defecto. */
function materialsOf(host: MaterialHost, ents: readonly Entity[]): Array<MaterialDef | undefined> {
  const byId = new Map(host.materials.map((m) => [m.id, m]))
  return ents.map((e) => byId.get(materialIdOf(e, host.layers) ?? ''))
}

/** Lo que comparte una selección. `null` = difiere (`*VARIES*`). */
export interface MaterialSelection {
  count: number
  /** Los distintos, en el orden en que aparecen. `undefined` = el de por defecto. */
  materials: Array<MaterialDef | undefined>
  value<K extends MaterialParam>(key: K): MaterialParams[K] | null
  /** `undefined` = ninguno tiene textura en ese parámetro. */
  map(slot: MapSlot): TextureRef | undefined | null
  /** Piezas no elegidas que usan alguno de estos materiales: cambiarían también. */
  others: number
}

export function describeSelection(host: MaterialHost, ents: readonly Entity[]): MaterialSelection {
  const materials = [...new Set(materialsOf(host, ents))]
  const chosen = new Set(ents.map((e) => e.id))
  const ids = new Set(materials.flatMap((m) => (m ? [m.id] : [])))
  let others = 0
  if (ids.size) for (const e of host.everyEntity()) if (isRendered(e) && !chosen.has(e.id) && ids.has(materialIdOf(e, host.layers) ?? '')) others++
  const common = <T>(f: (m: MaterialDef | undefined) => T): T | null => {
    if (!materials.length) return null
    const v = f(materials[0])
    return materials.every((m) => JSON.stringify(f(m)) === JSON.stringify(v)) ? v : null
  }
  return { count: ents.length, materials, others, value: (key) => common((m) => paramOf(m, key)), map: (slot) => common((m) => m?.maps?.[slot]) }
}

/** Asigna un material (null = el de la capa) a unos objetos. Devuelve cuántos cambiaron. */
export function assignMaterial(host: MaterialHost, ents: readonly Entity[], id: string | null): number {
  if (id !== null && !host.materials.some((m) => m.id === id)) return 0
  let n = 0
  for (const e of ents) {
    if ((e.material ?? null) === id) continue
    if (id === null) delete e.material
    else e.material = id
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
  for (const e of host.everyEntity()) used.add(e.material)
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

/** Los objetos con el material por defecto pasan a tener uno propio: sin eso no habría qué editar. */
function ownDefault(host: MaterialHost, ents: readonly Entity[]): void {
  const bare = materialsOf(host, ents).flatMap((m, i) => (m ? [] : [ents[i]]))
  if (bare.length) assignMaterial(host, bare, addMaterial(host, { name: 'Material' }).id)
}

/** Edita los materiales de una selección con `fn`, cada uno una sola vez. Devuelve cuántos materiales cambiaron. */
function editEach(host: MaterialHost, ents: readonly Entity[], fn: (m: MaterialDef) => boolean): number {
  ownDefault(host, ents)
  const ids = new Set(materialsOf(host, ents).flatMap((m) => (m ? [m.id] : [])))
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
export function editParam(host: MaterialHost, ents: readonly Entity[], key: MaterialParam, value: unknown): number {
  return editEach(host, ents, (m) => setParam(m, key, value))
}

export function editMap(host: MaterialHost, ents: readonly Entity[], slot: MapSlot, tex: TextureRef | null): number {
  return editEach(host, ents, (m) => putMap(m, slot, tex))
}

/**
 * *Change only the selected*: los materiales que también usan piezas no elegidas se duplican para las elegidas, que
 * dejan de compartirlos. Devuelve cuántos se separaron.
 */
export function makeUnique(host: MaterialHost, ents: readonly Entity[]): number {
  const chosen = new Set(ents.map((e) => e.id))
  const shared = new Set<string>()
  for (const e of host.everyEntity()) {
    const id = materialIdOf(e, host.layers)
    if (id && isRendered(e) && !chosen.has(e.id)) shared.add(id)
  }
  const mine = materialsOf(host, ents)
  const copies = new Map<string, string>()
  ents.forEach((e, i) => {
    const m = mine[i]
    if (!m || !shared.has(m.id)) return
    let id = copies.get(m.id)
    if (!id) copies.set(m.id, (id = addMaterial(host, m).id))
    e.material = id
  })
  if (copies.size) host.touch()
  return copies.size
}
