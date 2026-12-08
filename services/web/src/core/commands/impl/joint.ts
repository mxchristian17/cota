import type { Command, CommandContext } from '../types'
import type { JointDef, JointEnd, JointType } from '../../document/types'
import type { DocumentModel } from '../../document/DocumentModel'
import { toVec3, type Vec3 } from '../../math'
import { affineDet, affineDir, affinePoint } from '../../geom/affine'
import { askKeyword, askNumber } from '../ask'
import {
  applyJointSolve,
  componentIds,
  insertMatrix,
  JOINT_LABEL,
  jointValues,
  jointValueText,
  measureNewJoint,
  nextJointId,
  nextJointName,
  solveAssembly,
  statusText,
  type SolveReport,
} from '../../assembly/joints'
import { jointProblem, poseOfAffine } from '../../assembly/jointSolver'
import { invertAffine, refAtPoint, refOnRay, refreshJointRefs, type RefHit } from '../../assembly/jointRefs'

/**
 * JOINT (alias MATE): une dos componentes de un ensamble (inserciones de primer nivel de bloques con sólidos)
 * con una unión o una restricción, eligiendo una cara, arista o punto en cada uno; edita sus valores, la invierte, la
 * borra, fija componentes y vuelve a resolver. Cada JOINT es un paso de deshacer.
 */

const TYPE_KEYWORDS: Record<string, JointType> = {
  RIgid: 'rigid',
  Revolute: 'revolute',
  Slider: 'slider',
  Cylindrical: 'cylindrical',
  cOincident: 'coincident',
  coNcentric: 'concentric',
  DIstance: 'distance',
  Angle: 'angle',
}
const ACTIONS = ['Value', 'Flip', 'Ground', 'DElete', 'Update', 'List']
const KEYWORDS = [...Object.keys(TYPE_KEYWORDS), ...ACTIONS]
const PROMPT = 'Joint type [RIgid/Revolute/Slider/Cylindrical/cOincident/coNcentric/DIstance/Angle] or [Value/Flip/Ground/DElete/Update/List] <Revolute>: '
const DEG = 180 / Math.PI

const blockOf = (doc: DocumentModel, id: string): string => {
  const e = doc.getEntity(id)
  return e?.type === 'INSERT' ? e.props.name : id
}

/** La referencia bajo un clic (rayo de la vista) o en un punto tecleado, en el componente más cercano. */
function findRef(ctx: CommandContext, point: Vec3, ray: { origin: Vec3; dir: Vec3; tol: number } | null, exclude: string | null): (RefHit & { id: string }) | null {
  let best: (RefHit & { id: string }) | null = null
  for (const id of componentIds(ctx.doc)) {
    if (id === exclude) continue
    const e = ctx.doc.getEntity(id)
    if (e?.type !== 'INSERT') continue
    const m = insertMatrix(e.props)
    const inv = poseOfAffine(m) && invertAffine(m)
    if (!inv) continue
    const k = Math.cbrt(Math.abs(affineDet(m)))
    const hit = ray ? refOnRay(ctx.doc.blocks, e.props.name, affinePoint(inv, ray.origin), affineDir(inv, ray.dir), ray.tol / k) : refAtPoint(ctx.doc.blocks, e.props.name, affinePoint(inv, point))
    if (hit && (!best || hit.t < best.t)) best = { ...hit, id }
  }
  return best
}

async function pickEnd(ctx: CommandContext, prompt: string, exclude: string | null): Promise<JointEnd | null> {
  for (;;) {
    const r = await ctx.getPoint(prompt)
    if (r.kind !== 'point') return null
    const ray = r.pick ? (ctx.app.viewRay?.(r.pick.raw) ?? null) : null
    const hit = findRef(ctx, toVec3(r.point), ray, exclude)
    if (hit) {
      ctx.markPicked([hit.id])
      return { id: hit.id, ref: hit.ref }
    }
    ctx.print(exclude ? 'No face, edge or point of another assembly component there.' : 'No face, edge or point of an assembly component there (components are block references with solids).')
  }
}

/** Resuelve y cuenta lo que pasó (y las uniones que no quedaron bien). */
function solveAndReport(ctx: CommandContext, lead: string): SolveReport {
  const r = applyJointSolve(ctx.doc)
  ctx.print(`${lead}${r.moved} component(s) moved.`)
  for (const j of ctx.doc.joints) {
    const s = r.result.status.get(j.id)
    if (s && s.state !== 'ok' && s.state !== 'suppressed') ctx.print(`  ${j.name}: ${statusText(s)}.`)
  }
  return r
}

async function create(ctx: CommandContext, type: JointType): Promise<void> {
  if (!componentIds(ctx.doc).length) return ctx.print('No assembly components: joints join block references that contain solids.')
  const a = await pickEnd(ctx, 'Pick a face, edge or point on the component that moves: ', null)
  if (!a) return
  const b = await pickEnd(ctx, 'Pick a face, edge or point on the component it attaches to: ', a.id)
  if (!b) return
  const joints = ctx.doc.joints
  let j: JointDef = {
    id: nextJointId(joints),
    name: nextJointName(type, joints),
    type,
    a,
    b,
  }
  const problem = jointProblem(j)
  if (problem) return ctx.print(`Cannot create the joint: ${problem}.`)
  j = measureNewJoint(ctx.doc, j)
  if (type === 'distance') {
    const v = await askNumber(ctx, `Distance <${round(j.offset ?? 0)}>: `, {
      def: round(j.offset ?? 0),
    })
    if (!v || v.kind !== 'number') return
    j.offset = v.value
  } else if (type === 'angle') {
    const v = await askNumber(ctx, `Angle <${round((j.angle ?? 0) * DEG)}>: `, {
      def: round((j.angle ?? 0) * DEG),
    })
    if (!v || v.kind !== 'number') return
    j.angle = v.value / DEG
  }
  ctx.doc.setJoints([...joints, j])
  const values = jointValueText(j)
  solveAndReport(ctx, `${j.name}: ${JOINT_LABEL[type].toLowerCase()} between ${blockOf(ctx.doc, a.id)} (${a.ref.kind}) and ${blockOf(ctx.doc, b.id)} (${b.ref.kind})${values ? `, ${values}` : ''}. `)
}

const round = (v: number): number => Math.round(v * 1e6) / 1e6

async function pickJoint(ctx: CommandContext): Promise<JointDef | null> {
  const joints = ctx.doc.joints
  if (!joints.length) {
    ctx.print('The drawing has no joints.')
    return null
  }
  for (;;) {
    const name = await ctx.getString(`Joint name <${joints[joints.length - 1].name}>: `, { default: joints[joints.length - 1].name, word: true })
    if (name === null) return null
    const j = joints.find((x) => x.name.toLowerCase() === name.trim().toLowerCase())
    if (j) return j
    ctx.print(`No joint named "${name}". Joints: ${joints.map((x) => x.name).join(', ')}.`)
  }
}

function replace(ctx: CommandContext, j: JointDef): void {
  ctx.doc.setJoints(ctx.doc.joints.map((x) => (x.id === j.id ? j : x)))
}

async function editValue(ctx: CommandContext): Promise<void> {
  const j = await pickJoint(ctx)
  if (!j) return
  const keys = jointValues(j.type)
  if (!keys.length) return ctx.print(`${j.name} has no values to edit.`)
  for (const k of keys) {
    const cur = k === 'angle' ? (j.angle ?? 0) * DEG : (j.offset ?? 0)
    const label = k === 'angle' ? 'Angle' : j.type === 'distance' ? 'Distance' : 'Offset'
    const v = await askNumber(ctx, `${label} <${round(cur)}>: `, {
      def: round(cur),
    })
    if (!v || v.kind !== 'number') return
    if (k === 'angle') j.angle = v.value / DEG
    else j.offset = v.value
  }
  replace(ctx, j)
  solveAndReport(ctx, `${j.name}: ${jointValueText(j)}. `)
}

async function ground(ctx: CommandContext): Promise<void> {
  const ids = await ctx.getSelection('Select components to ground or unground: ')
  if (!ids?.length) return
  const comps = new Set(componentIds(ctx.doc))
  const set = new Set(ctx.doc.grounded)
  let on = 0
  let off = 0
  for (const id of ids) {
    if (!comps.has(id)) continue
    if (set.delete(id)) off++
    else {
      set.add(id)
      on++
    }
  }
  if (!on && !off) return ctx.print('No assembly components selected.')
  ctx.doc.setGrounded([...set])
  solveAndReport(ctx, `${on} component(s) grounded, ${off} released. `)
}

/** Vuelve a buscar las caras de las uniones (por si las piezas cambiaron) y resuelve. */
function update(ctx: CommandContext): void {
  const { joints, lost } = refreshJointRefs(ctx.doc)
  solveAndReport(ctx, `${joints.length} joint(s) updated${lost ? ` (${lost} reference(s) no longer found on the part: their saved position is used)` : ''}. `)
}

function list(ctx: CommandContext): void {
  const joints = ctx.doc.joints
  if (!joints.length) return ctx.print('The drawing has no joints.')
  const status = solveAssembly(ctx.doc).status
  const grounded = new Set(ctx.doc.grounded)
  for (const j of joints) {
    const values = jointValueText(j)
    ctx.print(`${j.name}: ${j.type}, ${blockOf(ctx.doc, j.a.id)} → ${blockOf(ctx.doc, j.b.id)}${values ? `, ${values}` : ''}${j.flip ? ', flipped' : ''}; ${statusText(status.get(j.id))}`)
  }
  if (grounded.size) ctx.print(`Grounded: ${[...grounded].map((id) => blockOf(ctx.doc, id)).join(', ')}.`)
}

export const jointCommand: Command = {
  name: 'JOINT',
  aliases: ['MATE'],
  description: 'Joint two assembly components (rigid, revolute, slider, cylindrical, coincident, concentric, distance or angle); edit, flip, ground, delete, update or list joints',
  async run(ctx) {
    const kw = await askKeyword(ctx, PROMPT, KEYWORDS, 'Revolute')
    if (!kw) return
    if (TYPE_KEYWORDS[kw]) return create(ctx, TYPE_KEYWORDS[kw])
    if (kw === 'Value') return editValue(ctx)
    if (kw === 'Ground') return ground(ctx)
    if (kw === 'Update') return update(ctx)
    if (kw === 'List') return list(ctx)
    const j = await pickJoint(ctx)
    if (!j) return
    if (kw === 'Flip') {
      replace(ctx, { ...j, flip: !j.flip })
      solveAndReport(ctx, `${j.name} flipped. `)
    } else {
      ctx.doc.setJoints(ctx.doc.joints.filter((x) => x.id !== j.id))
      ctx.print(`${j.name} deleted.`)
    }
  },
}
