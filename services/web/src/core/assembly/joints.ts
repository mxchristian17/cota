import type { DocumentModel } from '../document/DocumentModel'
import type { Entity, InsertProps, JointDef, JointType } from '../document/types'
import { affineOf, type Affine } from '../geom/affine'
import { pointMap } from '../editing/block'
import { insertOfMatrix } from '../io/stepRead'
import { assemblyIndex } from './structure'
import { FRAME_JOINTS, frameOfAffine, measureJoint, solveJoints, type DriveValues, type JointStatus, type SolveResult } from './jointSolver'

/**
 * Uniones de ensamble en el dibujo: qué es un componente, cómo se resuelve el ensamble y se escriben las
 * nuevas posiciones en las inserciones, y la interfaz que va a usar una animación (`jointDrives` y `solveAssembly`
 * con valores).
 */

export const JOINT_TYPES: readonly JointType[] = ['rigid', 'revolute', 'slider', 'cylindrical', 'coincident', 'concentric', 'distance', 'angle']

export const JOINT_LABEL: Record<JointType, string> = {
  rigid: 'Rigid',
  revolute: 'Revolute',
  slider: 'Slider',
  cylindrical: 'Cylindrical',
  coincident: 'Coincident',
  concentric: 'Concentric',
  distance: 'Distance',
  angle: 'Angle',
}

/** Grado de libertad libre de una unión: lo que mueve un usuario con el diálogo o una animación con el tiempo. */
export interface JointDrive {
  joint: string
  name: string
  dof: 'angle' | 'offset'
  /** Valor guardado (radianes o unidades del dibujo). */
  value: number
}

/** Valores que se pueden editar de cada tipo (las uniones de marco guardan los dos; libres o fijos según el tipo). */
export function jointValues(type: JointType): Array<'angle' | 'offset'> {
  if (FRAME_JOINTS.has(type)) return ['angle', 'offset']
  if (type === 'distance') return ['offset']
  if (type === 'angle') return ['angle']
  return []
}

/** Grados de libertad libres de las uniones activas, en orden: ángulo de las de rotación, recorrido de las correderas. */
export function jointDrives(joints: JointDef[]): JointDrive[] {
  const out: JointDrive[] = []
  for (const j of joints) {
    if (j.suppressed) continue
    if (j.type === 'revolute' || j.type === 'cylindrical')
      out.push({
        joint: j.id,
        name: j.name,
        dof: 'angle',
        value: j.angle ?? 0,
      })
    if (j.type === 'slider' || j.type === 'cylindrical')
      out.push({
        joint: j.id,
        name: j.name,
        dof: 'offset',
        value: j.offset ?? 0,
      })
  }
  return out
}

const isComponentRef = (e: Entity): e is Entity & { type: 'INSERT' } => e.type === 'INSERT' && !e.props.view

/** Ids de los componentes del espacio modelo: inserciones de primer nivel de un bloque con contenido 3D. */
export function componentIds(doc: DocumentModel): string[] {
  const index = assemblyIndex(doc.blocks)
  return doc.modelEntities.filter((e) => isComponentRef(e) && index.info(e.props.name).solids > 0).map((e) => e.id)
}

/** Matriz bloque → mundo de una inserción. */
export const insertMatrix = (p: InsertProps): Affine => affineOf(pointMap(p))

/** Lo que el solver necesita del dibujo: matrices de los componentes que usan las uniones, uniones y fijos. */
export function solveInputOf(doc: DocumentModel, joints: JointDef[] = doc.joints) {
  const components = new Map<string, Affine>()
  for (const j of joints) {
    for (const id of [j.a.id, j.b.id]) {
      const e = doc.getEntity(id)
      if (e && isComponentRef(e)) components.set(id, insertMatrix(e.props))
    }
  }
  return { components, joints, grounded: doc.grounded }
}

/** Resuelve sin tocar el dibujo (diagnóstico del diálogo, cuadros de una animación). */
export function solveAssembly(doc: DocumentModel, values?: DriveValues): SolveResult {
  return solveJoints(solveInputOf(doc), values)
}

export interface SolveReport {
  result: SolveResult
  /** Componentes que se movieron. */
  moved: number
}

/** Pone una matriz rígida (o semejanza) en una inserción, conservando el resto de sus datos. */
export function placeInsert(e: Entity & { type: 'INSERT' }, m: Affine): boolean {
  const ins = insertOfMatrix(m)
  if (!ins) return false
  const next: InsertProps = {
    ...e.props,
    position: ins.position,
    rotation: ins.rotation,
    scale: ins.scale,
  }
  if (ins.normal) next.normal = ins.normal
  else delete next.normal
  ;(e as { props: InsertProps }).props = next
  return true
}

/**
 * Resuelve el ensamble y escribe las nuevas posiciones en las inserciones (el llamador guarda el paso de deshacer).
 * `values` reemplaza ángulos y desplazamientos sin guardarlos.
 */
export function applyJointSolve(doc: DocumentModel, values?: DriveValues): SolveReport {
  const result = solveAssembly(doc, values)
  let moved = 0
  for (const [id, m] of result.moved) {
    const e = doc.getEntity(id)
    if (e && isComponentRef(e) && placeInsert(e, m)) moved++
  }
  if (moved) doc.touch()
  return { result, moved }
}

/** Valores medidos de una unión nueva con la posición actual de sus componentes (la pieza se mueve lo mínimo). */
export function measureNewJoint(doc: DocumentModel, j: JointDef): JointDef {
  const ea = doc.getEntity(j.a.id)
  const eb = doc.getEntity(j.b.id)
  if (!ea || !eb || !isComponentRef(ea) || !isComponentRef(eb)) return j
  const fa = frameOfAffine(j.a.ref, insertMatrix(ea.props))
  const fb = frameOfAffine(j.b.ref, insertMatrix(eb.props))
  if (!fa || !fb) return j
  const out: JointDef = { ...j, ...measureJoint(j, fa, fb) }
  for (const k of ['angle', 'offset', 'flip'] as const) if (out[k] === undefined || out[k] === false) delete out[k]
  if (out.angle !== undefined) out.angle = clean(out.angle)
  if (out.offset !== undefined) out.offset = clean(out.offset)
  return out
}

/** Redondea el ruido numérico (1e-12 relativo) para que un valor medido de 30° quede en 30°. */
function clean(v: number): number {
  const r = Math.round(v * 1e9) / 1e9
  return Math.abs(r - v) < 1e-12 * Math.max(1, Math.abs(v)) ? r : v
}

/** Nombre libre para una unión nueva de ese tipo: `Revolute1`, `Revolute2`… */
export function nextJointName(type: JointType, joints: JointDef[]): string {
  const base = JOINT_LABEL[type]
  const used = new Set(joints.map((j) => j.name.toLowerCase()))
  let n = 1
  while (used.has(`${base}${n}`.toLowerCase())) n++
  return `${base}${n}`
}

/** Id libre para una unión nueva. */
export function nextJointId(joints: JointDef[]): string {
  const used = new Set(joints.map((j) => j.id))
  let n = joints.length + 1
  while (used.has(`J${n}`)) n++
  return `J${n}`
}

const DEG = 180 / Math.PI

/** Valores de una unión para mostrar: «angle 30°, offset 5». */
export function jointValueText(j: JointDef): string {
  const parts: string[] = []
  for (const k of jointValues(j.type)) {
    if (k === 'angle') parts.push(`angle ${fmt((j.angle ?? 0) * DEG)}°`)
    else parts.push(`${j.type === 'distance' ? 'distance' : 'offset'} ${fmt(j.offset ?? 0)}`)
  }
  return parts.join(', ')
}

const fmt = (v: number): string => String(Math.round(v * 1e6) / 1e6)

/** Estado para mostrar: «ok», «redundant: …». */
export function statusText(s: JointStatus | undefined): string {
  if (!s) return 'ok'
  return s.message ? `${s.state}: ${s.message}` : s.state
}
