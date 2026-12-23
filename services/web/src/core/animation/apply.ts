import type { DocumentModel } from '../document/DocumentModel'
import type { AnimationDef, Entity, InsertProps } from '../document/types'
import type { Vec3 } from '../math'
import type { NamedView } from '../view'
import { affinePoint } from '../geom/affine'
import { extentsOf } from '../layout/layouts'
import { applyJointSolve, componentIds, insertMatrix, placeInsert } from '../assembly/joints'
import type { JointStatus } from '../assembly/jointSolver'
import { evaluateAnimation, type AnimFrame } from './timeline'

/**
 * Animaciones: llevar un cuadro al dibujo. Cada cuadro arranca de las mismas posiciones (la base que se tomó al
 * empezar), así el resultado de un instante no depende de los cuadros anteriores y una exportación es determinística.
 */

/** Posiciones de partida de los componentes y el centro de cada bloque (en sus coordenadas) para la explosión. */
export interface AnimBase {
  props: Map<string, InsertProps>
  centers: Map<string, Vec3>
}

/** Lo que pasó al aplicar un cuadro. */
export interface FrameReport {
  /** Nombres de las uniones que no se pudieron cumplir en este cuadro. */
  conflicts: string[]
  /** Componentes que se movieron (por las uniones o por la explosión). */
  moved: number
}

type InsertEntity = Entity & { type: 'INSERT' }
const asInsert = (e: Entity | undefined): InsertEntity | null => (e?.type === 'INSERT' ? e : null)

/** Centro de la caja del contenido de un bloque, en coordenadas del bloque ([0,0,0] si no tiene geometría). */
function blockCenter(doc: DocumentModel, name: string): Vec3 {
  const b = doc.getBlock(name)
  const box = b ? extentsOf(b.entities, doc.blocks) : null
  return box ? [(box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2, (box.min[2] + box.max[2]) / 2] : [0, 0, 0]
}

/** Toma la base: una copia de cada componente (inserción de primer nivel con sólidos) y el centro de su bloque. */
export function captureBase(doc: DocumentModel): AnimBase {
  const props = new Map<string, InsertProps>()
  const centers = new Map<string, Vec3>()
  for (const id of componentIds(doc)) {
    const e = asInsert(doc.getEntity(id))
    if (!e) continue
    props.set(id, structuredClone(e.props))
    if (!centers.has(e.props.name)) centers.set(e.props.name, blockCenter(doc, e.props.name))
  }
  return { props, centers }
}

/** Vuelve los componentes a la base (sin avisar el cambio: lo hace quien llama). */
export function restoreBase(doc: DocumentModel, base: AnimBase): void {
  for (const [id, p] of base.props) {
    const e = asInsert(doc.getEntity(id))
    if (e) (e as { props: InsertProps }).props = structuredClone(p)
  }
}

/** Separa los componentes `factor · (centro − centro del ensamble)`; devuelve cuántos movió. */
function explode(doc: DocumentModel, base: AnimBase, factor: number): number {
  const items: Array<{ e: InsertEntity; c: Vec3 }> = []
  for (const id of base.props.keys()) {
    const e = asInsert(doc.getEntity(id))
    if (e) items.push({ e, c: affinePoint(insertMatrix(e.props), base.centers.get(e.props.name) ?? [0, 0, 0]) })
  }
  if (items.length < 2) return 0
  const mid = [0, 1, 2].map((k) => items.reduce((s, it) => s + it.c[k], 0) / items.length)
  let moved = 0
  for (const { e, c } of items) {
    const d = [0, 1, 2].map((k) => (c[k] - mid[k]) * factor)
    if (Math.hypot(d[0], d[1], d[2]) < 1e-12) continue
    const m = insertMatrix(e.props)
    m[3] += d[0]
    m[7] += d[1]
    m[11] += d[2]
    if (placeInsert(e, m)) moved++
  }
  return moved
}

const conflictNames = (doc: DocumentModel, status: Map<string, JointStatus>): string[] =>
  doc.joints.filter((j) => status.get(j.id)?.state === 'conflict').map((j) => j.name)

/**
 * Lleva un cuadro al dibujo: vuelve a la base, resuelve el ensamble con los valores de las pistas (sólo si hay pistas de
 * uniones) y separa los componentes según la explosión. Sin pasos de deshacer: lo decide quien llama.
 */
export function applyFrame(doc: DocumentModel, base: AnimBase, frame: AnimFrame): FrameReport {
  restoreBase(doc, base)
  const report: FrameReport = { conflicts: [], moved: 0 }
  if (frame.joints) {
    const r = applyJointSolve(doc, frame.values)
    report.moved = r.moved
    report.conflicts = conflictNames(doc, r.result.status)
  }
  if (frame.explode) report.moved += explode(doc, base, frame.explode)
  doc.touch()
  return report
}

/**
 * Deja el cuadro de `t` como estado del dibujo: guarda en las uniones los valores de las pistas y escribe las posiciones
 * (con la explosión). Quien llama guarda el paso de deshacer.
 */
export function keepFrame(doc: DocumentModel, anim: AnimationDef, t: number, views: NamedView[] = []): FrameReport {
  const frame = evaluateAnimation(anim, t, views, doc.renderSetup.cameras)
  if (frame.sun) doc.setRenderSetup({ sunAzimuth: frame.sun.azimuth, sunElevation: frame.sun.elevation })
  if (frame.joints) doc.setJoints(doc.joints.map((j) => (frame.values[j.id] ? { ...j, ...frame.values[j.id] } : j)))
  return applyFrame(doc, captureBase(doc), frame)
}
