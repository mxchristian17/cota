import type { AnimationDef, AnimTrack } from '../core/document/types'
import type { DocumentModel } from '../core/document/DocumentModel'
import { defaultTrack, MAX_DURATION, MAX_FPS, MIN_DURATION, MIN_FPS, newAnimation, normalizeAnimation, parseTrack, trackKeys, trackProblem, trackText } from '../core/animation/timeline'
import type { RenderSetup } from '../core/render/setup'
import { SETUP_RANGE } from '../core/render/setup'
import { data, n } from './describe'
import { named } from './scene'
import { Report } from './sceneReport'
import type { AgentHost, ToolResult } from './tools'

/** Animaciones para el agente: las mismas pistas que la línea de tiempo, con los cuadros clave como texto. */

interface TrackArg {
  track?: number
  kind?: AnimTrack['kind']
  joint?: string
  dof?: 'angle' | 'offset'
  keys?: string
  easing?: AnimTrack['easing']
  repeat?: AnimTrack['repeat']
  remove?: boolean
}
export interface AnimationArgs {
  animation?: string
  name?: string
  duration?: number
  fps?: number
  remove?: boolean
  tracks?: TrackArg[]
  output?: { format?: RenderSetup['animFormat']; samples?: number; side?: number }
}

/** La pista nueva, con sus cuadros o los de fábrica; un texto dice qué falta. */
function made(doc: DocumentModel, a: AnimationDef, t: TrackArg): AnimTrack | string {
  if (!t.kind) return 'a new track needs kind (joint, orbit, views, camera, sun or explode)'
  const s = doc.renderSetup
  const joint = t.kind === 'joint' ? named(doc.joints, t.joint ?? '') : undefined
  if (t.kind === 'joint' && !joint) return `there is no joint ${data(t.joint ?? '', 60)}. Joints: ${doc.joints.map((j) => data(j.name, 60)).join(', ') || 'none'}`
  const views = doc.namedViews()
  if (t.kind === 'camera' && s.cameras.length < 2) return 'a camera path needs two cameras: add them with edit_render_scene'
  const tr = defaultTrack(t.kind, a, { joint, dof: t.dof, views, cameras: s.cameras, sun: { azimuth: s.sunAzimuth, elevation: s.sunElevation } })
  if (!tr) return t.kind === 'views' ? 'a views track needs two saved views (-VIEW Save)' : 'that joint does not move'
  return tr
}

/** Los cuadros y el ritmo pedidos sobre una pista; un texto dice qué está mal. */
function shaped(doc: DocumentModel, tr: AnimTrack, t: TrackArg): AnimTrack | string {
  const { cameras } = doc.renderSetup
  const keyed = t.keys === undefined ? tr : parseTrack(tr, t.keys, cameras)
  if (typeof keyed === 'string') return keyed
  return { ...keyed, ...(t.easing ? { easing: t.easing } : {}), ...(t.repeat ? { repeat: t.repeat } : {}) }
}

/** Las pistas con lo pedido: los números son los de antes del cambio. */
function editTracks(doc: DocumentModel, a: AnimationDef, list: readonly TrackArg[], r: Report): AnimTrack[] {
  const old: Array<AnimTrack | null> = [...a.tracks]
  const added: AnimTrack[] = []
  for (const t of list) {
    const i = t.track === undefined ? -1 : t.track - 1
    const what = t.track === undefined ? `new ${t.kind ?? ''} track` : `track ${t.track}`
    if (t.track !== undefined && !old[i]) {
      r.no(`there is no track ${t.track} (it has ${a.tracks.length})`)
      continue
    }
    if (t.remove) {
      if (i < 0) r.no('remove needs the number of a track')
      else old[i] = null
      continue
    }
    const base = i < 0 ? made(doc, a, t) : old[i]!
    const next = typeof base === 'string' ? base : shaped(doc, base, t)
    const why = typeof next === 'string' ? next : trackProblem(next, doc.joints, doc.namedViews(), doc.renderSetup.cameras)
    if (why || typeof next === 'string') r.no(`${what}: ${why}`)
    else if (i < 0) added.push(next)
    else old[i] = next
  }
  return [...old.flatMap((t) => t ?? []), ...added]
}

function within(what: string, v: number | undefined, [lo, hi]: readonly [number, number], r: Report): number | undefined {
  if (v === undefined || (v >= lo && v <= hi)) return v
  r.no(`${what} must be from ${lo} to ${hi}`)
  return undefined
}

function describeAnimation(doc: DocumentModel, a: AnimationDef): string {
  return `Animation ${data(a.name, 60)}: ${n(a.duration)} s at ${a.fps} fps${a.tracks.map((t, i) => `\n  track ${i + 1}: ${data(trackText(t, doc.joints, doc.renderSetup.cameras), 300)}`).join('') || ', no tracks yet'}`
}

/** `edit_animation`: crea o cambia una animación, en un paso de deshacer. */
export function editAnimation(host: AgentHost, a: AnimationArgs): ToolResult {
  const r = new Report()
  const { doc } = host
  const all = doc.animations
  const old = a.animation === undefined ? undefined : named(all, a.animation)
  if (a.remove) {
    if (!old) return { text: `There is no animation ${data(a.animation ?? '', 60)}. Animations: ${all.map((x) => data(x.name, 60)).join(', ') || 'none'}.`, isError: true }
    host.editRender!('Animation', 'look', (d) => d.setAnimations(all.filter((x) => x.id !== old.id)))
    return { text: `Removed animation ${data(old.name, 60)}.` }
  }
  const about = a.animation !== undefined || a.name !== undefined || a.duration !== undefined || a.fps !== undefined || !!a.tracks?.length
  let next: AnimationDef | null = null
  if (about) {
    const base = old ?? newAnimation(all, a.animation?.trim() || a.name?.trim() || undefined)
    next = { ...base, name: a.name?.trim() || base.name }
    if (all.some((x) => x.id !== base.id && x.name.toLowerCase() === next!.name.toLowerCase())) {
      r.no(`there is already an animation ${data(next.name, 60)}`)
      if (!old) return r.result(false)
      next.name = base.name
    }
    const duration = within('duration', a.duration, [MIN_DURATION, MAX_DURATION], r)
    next.duration = duration ?? base.duration
    next.fps = within('fps', a.fps, [MIN_FPS, MAX_FPS], r) ?? base.fps
    next.tracks = editTracks(doc, next, a.tracks ?? [], r)
    const end = Math.max(0, ...next.tracks.flatMap((t) => trackKeys(t).map((k) => k.t)))
    // Sin una duración pedida, una animación nueva llega hasta su último cuadro clave.
    if (!old && duration === undefined && end > 0 && a.tracks?.some((t) => t.keys)) next.duration = Math.min(MAX_DURATION, end)
    next = normalizeAnimation(next)
    if (end > next.duration + 1e-6) r.ok(`Note: the last keyframe is at ${n(end)} s, after the end (${n(next.duration)} s).`)
    if (old && JSON.stringify(normalizeAnimation(old)) === JSON.stringify(next)) next = null
  }
  const o = a.output ?? {}
  const setup: Partial<RenderSetup> = {
    ...(o.format ? { animFormat: o.format } : {}),
    ...(within('output.samples', o.samples, SETUP_RANGE.animSamples!, r) ? { animSamples: o.samples } : {}),
    ...(within('output.side', o.side, SETUP_RANGE.animSide!, r) ? { animSide: o.side } : {}),
  }
  const sun = next?.tracks.some((t) => t.kind === 'sun') && doc.renderSetup.lighting !== 'sun'
  if (sun) {
    setup.lighting = 'sun'
    r.ok('Lighting changed to sun: the sun track needs it.')
  }
  const changed = !!next || Object.keys(setup).length > 0
  if (changed)
    host.editRender!('Animation', sun ? 'scene' : 'look', (d) => {
      if (next) d.setAnimations(old ? all.map((x) => (x.id === old.id ? next! : x)) : [...all, next])
      if (Object.keys(setup).length) d.setRenderSetup(setup)
    })
  const now = doc.animations.find((x) => x.id === (next ?? old)?.id)
  if (now) r.ok(describeAnimation(doc, now))
  const s = doc.renderSetup
  if (a.output) r.ok(`It renders as ${s.animFormat}, ${s.animSide} px, ${s.animSamples} samples per frame.`)
  return r.result(changed)
}
