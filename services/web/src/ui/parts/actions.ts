import { MODEL_TAB } from '../../core/document/DocumentModel'
import type { PartRecipe } from '../../core/document/types'
import { unitToMm } from '../../core/layout/scale'
import { changeParts } from '../../core/parts/change'
import { partDocument } from '../../core/parts/files'
import { designation, partFamily } from '../../core/parts/library'
import { holeKinds, type HoleKind } from '../../core/parts/hole'
import { takesSet } from '../../core/parts/stack'
import { DRAWING_EXT } from '../../core/io/paths'
import { useStore } from '../../store/store'
import { useParts } from '../../store/parts'

const COMMAND = '-PARTS'
/** ¿Se está poniendo una pieza? */
export const isPlacing = (): boolean => useStore.getState().engine.activeName === COMMAND

/** Empieza a poner la pieza elegida en el dibujo; si ya se estaba poniendo otra, sigue con ésta. */
export async function placePart(): Promise<void> {
  const { recipe, match, set, hole } = useParts.getState()
  const s = useStore.getState()
  // Las piezas van en el modelo: desde un plano, primero vuelve.
  if (s.doc.activeLayout) s.setActiveTab(MODEL_TAB)
  ;(document.activeElement as HTMLElement | null)?.blur?.()
  await s.runScript(`${COMMAND} "${designation(recipe)}"${match ? ' Match' : ''}${set && takesSet(recipe) ? ' Set' : ''}${hole !== 'None' && holeKinds(recipe).includes(hole) ? ` Hole ${hole}` : ''}`, { fresh: true })
}

/** Elige otra pieza o medida; si se estaba poniendo, lo que sigue es lo nuevo. */
export function choosePart(recipe: PartRecipe): void {
  useParts.getState().choose(recipe)
  if (isPlacing()) void placePart()
}

export function setMatch(on: boolean): void {
  useParts.getState().setMatch(on)
  if (isPlacing()) void placePart()
}

export function setHole(kind: HoleKind): void {
  useParts.getState().setHole(kind)
  if (isPlacing()) void placePart()
}

export function setSet(on: boolean): void {
  useParts.getState().setSet(on)
  if (isPlacing()) void placePart()
}

/** Cambia la medida de las piezas elegidas, en un paso de deshacer. */
export function resizeParts(ids: string[], to: Partial<PartRecipe>): void {
  const s = useStore.getState()
  let n = 0
  try {
    s.editDoc('Change part size', (doc) => (n = changeParts(doc, ids, to)))
    if (n) s.notify(`${n} part${n > 1 ? 's' : ''} changed.`)
  } catch (err) {
    s.notify(`${err instanceof Error ? err.message : String(err)}.`)
  }
}

export type PartFormat = 'drawing' | 'step' | 'dxf'

function download(content: BlobPart, name: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: mime }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Descarga la pieza sola, sin ponerla en el dibujo. */
export async function downloadPart(r: PartRecipe, format: PartFormat): Promise<void> {
  const { notify } = useStore.getState()
  const name = designation(r)
  const doc = partDocument(r)
  try {
    if (format === 'drawing') return download(JSON.stringify(doc.toJSON()), `${name}${DRAWING_EXT}`, 'application/json')
    if (format === 'dxf') {
      const [{ exportDxf }, { solidMesh }] = await Promise.all([import('../../core/io/dxf'), import('../../render/csg')])
      const blocks = doc.blocks.map((b) => ({ ...b, entities: b.entities.map((e) => (e.type === 'SOLID3D' ? { ...e, type: 'MESH3D' as const, props: solidMesh(e.props) } : e)) }))
      return download(exportDxf([...doc.modelEntities], doc.layers, '0', doc.dimStyles, { linetypes: doc.linetypes, vars: doc.toJSON().vars, units: doc.units, blocks }), `${name}.dxf`, 'application/dxf')
    }
    const [{ stepAssemblyOf }, { writeStepFile }] = await Promise.all([import('../../core/io/stepTree'), import('../../core/io/stepExact')])
    const step = await writeStepFile(stepAssemblyOf([...doc.modelEntities], doc.blocks, doc.layers, name), {}, doc.units, unitToMm(doc.units))
    if (!step.written) throw new Error('the exact solids kernel is not available')
    download(step.step, `${name}.step`, 'model/step')
  } catch (err) {
    notify(`Could not download ${name}: ${err instanceof Error ? err.message : String(err)}.`)
  }
}

/** Familias que pueden reemplazar a ésta sin cambiar para qué sirve. */
export const groupOf = (r: PartRecipe): string | undefined => partFamily(r.family)?.group
