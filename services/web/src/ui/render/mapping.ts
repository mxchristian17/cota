import { useStore } from '../../store/store'
import { useRender } from '../../store/render'
import { frameOf } from '../../render/scene/handles'
import { eyeOfView } from '../../core/render/lens'
import { assignMapping, clearFaceMappings, describeMapping, mappingAt, mappingTarget, type MappingSelection } from '../../core/materials/mapAssign'
import { alignMapping, faceView, type Mapping, type MappingTarget } from '../../core/materials/mapping'
import type { Vec3 } from '../../core/math'
import { editing, targets, type Touched } from './actions'

/** Cambios del mapeo de lo elegido: cada uno, un paso de deshacer; un arrastre entero, uno solo. */
const st = useStore.getState

/** `gesture`: qué control se está arrastrando. */
export function setMapping(m: Mapping | null, gesture?: string): void {
  st().editRender('Mapping', 'scene', (doc) => assignMapping(doc, targets(), m), gesture && `map:${gesture}:${editing()}`)
}

/** Lo elegido, para ubicarle un mapeo. */
export const target = (): MappingTarget => mappingTarget(targets())
let seen: { key: unknown[]; is: MappingSelection } | null = null
/** El de lo elegido. El gizmo lo pregunta en cada cuadro: se calcula una vez por cambio. */
export function selected(): MappingSelection {
  const { doc, selection } = st()
  const key = [doc, doc.revision, selection, useRender.getState().faces]
  if (!seen || key.some((k, i) => k !== seen!.key[i])) seen = { key, is: describeMapping(targets()) }
  return seen.is
}
export const current = (): Mapping | null => selected().mapping
export function clearOwnMappings(): void {
  st().editRender('Remove face mappings', 'scene', (doc) => clearFaceMappings(doc, targets()))
}

let dragging = false
/** El mapeo que se arrastra en el modelo. */
export function dragMapping(m: Mapping, last: boolean): void {
  const from = st().doc.revision
  st().editRender(dragging ? null : 'Mapping', 'scene', (doc) => assignMapping(doc, targets(), m))
  dragging = !last && (dragging || st().doc.revision !== from)
  if (last) useRender.getState().set({ mapPick: null })
}
/** El arrastre se cortó: vuelve a como estaba. */
export function undragMapping(): void {
  if (dragging) st().undo()
  dragging = false
}

/** De frente a como se ve ahora el modelo. */
export function mappingFromView(m: Mapping): Mapping {
  const v = st().activeViewport?.getCamera()
  if (!v) return m
  const { right, up } = frameOf(eyeOfView(v), v.target)
  return faceView(m, right, up, target())
}

/** Lo que se tocó en el modelo después de pedir una cara a la que mirar o una pieza de la que copiar. */
export function mappingPicked(h: Touched | null): void {
  const { mapPick, set } = useRender.getState()
  const m = current()
  if (!h) return
  if (mapPick === 'normal' && m) setMapping(alignMapping(m, h.normal as Vec3, target()))
  if (mapPick === 'copy') {
    const e = st().doc.getEntity(h.id)
    const from = e && mappingAt(e, h.point, h.normal)
    if (!from) return st().notify('That one has no mapping of its own. Pick another part or face.')
    setMapping(from)
  }
  set({ mapPick: null })
}
