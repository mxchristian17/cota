import type { Command, CommandContext } from '../types'
import type { AnimationDef, AnimEasing, AnimKey, AnimRepeat, AnimTrack, JointDef } from '../../document/types'
import { askKeyword, askNumber } from '../ask'
import { matchKeyword } from '../keywords'
import { parseVideoSize, type VideoSize } from '../../animation/video'
import { jointValues } from '../../assembly/joints'
import { keepFrame } from '../../animation/apply'
import {
  cameraAt,
  defaultTrack,
  evaluateAnimation,
  findAnimation,
  formatTrack,
  frameCount,
  MAX_DURATION,
  MAX_FPS,
  MIN_DURATION,
  MIN_FPS,
  newAnimation,
  nextAnimationName,
  normalizeAnimation,
  parseKeys,
  parseSun,
  trackProblem,
  trackText,
} from '../../animation/timeline'

/**
 * ANIMATE (alias ANIM) abre el panel de animaciones; -ANIMATE hace lo mismo por línea de comandos y scripts:
 * crear, cambiar y borrar animaciones y pistas, listarlas, reproducir o mostrar un instante, dejar un cuadro y
 * exportar video. Cada cambio de la definición es un paso de deshacer; la vista previa no.
 */

const OPTIONS = ['New', 'Track', 'Edit', 'DElete', 'List', 'Play', 'Time', 'Stop', 'eXport']
const PROMPT = 'Animation option [New/Track/Edit/DElete/List/Play/Time/Stop/eXport] <List>: '
const DEG = 180 / Math.PI
const round = (v: number): number => Math.round(v * 1e4) / 1e4

const durationCheck = (v: number): string | null => (v >= MIN_DURATION && v <= MAX_DURATION ? null : `Requires a duration between ${MIN_DURATION} and ${MAX_DURATION} seconds.`)
const fpsCheck = (v: number): string | null => (Number.isInteger(v) && v >= MIN_FPS && v <= MAX_FPS ? null : `Requires a whole number of frames per second between ${MIN_FPS} and ${MAX_FPS}.`)

function save(ctx: CommandContext, list: AnimationDef[]): void {
  ctx.doc.setAnimations(list.map(normalizeAnimation))
}

function replace(ctx: CommandContext, a: AnimationDef): void {
  save(
    ctx,
    ctx.doc.animations.map((x) => (x.id === a.id ? a : x)),
  )
}

async function askName(ctx: CommandContext, prompt: string, def: string): Promise<string | null> {
  const s = await ctx.getString(`${prompt} <${def}>: `, { default: def })
  return s === null ? null : s.trim() || def
}

/** Una animación por nombre (Enter = la última). */
async function pickAnimation(ctx: CommandContext): Promise<AnimationDef | null> {
  const list = ctx.doc.animations
  if (!list.length) {
    ctx.print('The drawing has no animations (-ANIMATE New creates one).')
    return null
  }
  for (;;) {
    const name = await askName(ctx, 'Animation name', list[list.length - 1].name)
    if (name === null) return null
    const a = findAnimation(list, name)
    if (a) return a
    ctx.print(`No animation named "${name}". Animations: ${list.map((x) => x.name).join(', ')}.`)
  }
}

async function create(ctx: CommandContext): Promise<void> {
  const list = ctx.doc.animations
  let name: string | null
  for (;;) {
    name = await askName(ctx, 'Animation name', nextAnimationName(list))
    if (name === null) return
    if (!findAnimation(list, name)) break
    ctx.print(`An animation named "${name}" already exists.`)
  }
  const d = await askNumber(ctx, 'Duration in seconds <4>: ', { def: 4, check: durationCheck })
  if (d?.kind !== 'number') return
  const f = await askNumber(ctx, 'Frames per second <24>: ', { def: 24, check: fpsCheck })
  if (f?.kind !== 'number') return
  const a = newAnimation(list, name, d.value, f.value)
  save(ctx, [...list, a])
  ctx.print(`${a.name}: ${round(a.duration)} s at ${a.fps} fps, no tracks yet (-ANIMATE Track or the ANIMATE panel adds them).`)
}

/** Cuadros clave: valor inicial y final (en `t` = 0 y la duración) o `Keys` con `t:v, …`. Valores en la escala de la vista. */
async function askKeys(ctx: CommandContext, a: AnimationDef, scale: number, start: number, end: number, unit: string): Promise<AnimKey[] | null> {
  const s = await askNumber(ctx, `Start value${unit} or [Keys] <${round(start)}>: `, { def: round(start), keywords: ['Keys'] })
  if (!s) return null
  if (s.kind === 'keyword') {
    for (;;) {
      const text = await ctx.getString(`Keyframes as time:value${unit}, separated by commas: `)
      if (text === null) return null
      const keys = parseKeys(text, scale)
      if (keys) return keys
      ctx.print('Write keyframes as time:value pairs, e.g. 0:0, 2:90, 4:0 (time in seconds, not negative).')
    }
  }
  const e = await askNumber(ctx, `End value${unit} <${round(end)}>: `, { def: round(end) })
  if (e?.kind !== 'number') return null
  return [
    { t: 0, v: s.value / scale },
    { t: a.duration, v: e.value / scale },
  ]
}

async function askEasing(ctx: CommandContext, def: AnimEasing): Promise<{ easing: AnimEasing; repeat: AnimRepeat } | null> {
  const e = await askKeyword(ctx, `Easing [Linear/Smooth] <${def === 'smooth' ? 'Smooth' : 'Linear'}>: `, ['Linear', 'Smooth'], def === 'smooth' ? 'Smooth' : 'Linear')
  if (!e) return null
  const r = await askKeyword(ctx, 'Repeat [None/Loop/Pingpong] <None>: ', ['None', 'Loop', 'Pingpong'], 'None')
  if (!r) return null
  return { easing: e === 'Smooth' ? 'smooth' : 'linear', repeat: r.toLowerCase() as AnimRepeat }
}

/** Pista de una unión: nombre, grado (si tiene ángulo y desplazamiento) y cuadros clave. */
async function jointTrack(ctx: CommandContext, a: AnimationDef): Promise<AnimTrack | null> {
  const joints = ctx.doc.joints.filter((j) => jointValues(j.type).length)
  if (!joints.length) {
    ctx.print('No joints with an angle or an offset to animate (JOINT creates them).')
    return null
  }
  let j: JointDef | undefined
  for (;;) {
    const name = await askName(ctx, 'Joint name', joints[0].name)
    if (name === null) return null
    j = joints.find((x) => x.name.toLowerCase() === name.toLowerCase())
    if (j) break
    ctx.print(`No joint named "${name}" with values to animate. Joints: ${joints.map((x) => x.name).join(', ')}.`)
  }
  const dofs = jointValues(j.type)
  let dof = dofs[0]
  if (dofs.length > 1) {
    const k = await askKeyword(ctx, 'Value [Angle/Offset] <Angle>: ', ['Angle', 'Offset'], 'Angle')
    if (!k) return null
    dof = k === 'Angle' ? 'angle' : 'offset'
  }
  const angle = dof === 'angle'
  const scale = angle ? DEG : 1
  const now = ((angle ? j.angle : j.offset) ?? 0) * scale
  const keys = await askKeys(ctx, a, scale, now, now + (angle ? 90 : 10), angle ? ' (degrees)' : '')
  if (!keys) return null
  const opts = await askEasing(ctx, 'smooth')
  return opts && { kind: 'joint', joint: j.id, dof, keys, ...opts }
}

/** Pista de vistas guardadas: nombres en orden, repartidos en la duración. */
async function viewsTrack(ctx: CommandContext, a: AnimationDef): Promise<AnimTrack | null> {
  const saved = ctx.doc.namedViews()
  if (saved.length < 2) {
    ctx.print('Needs at least two saved views (-VIEW Save).')
    return null
  }
  let names: string[]
  for (;;) {
    const def = saved.map((v) => v.name).join(', ')
    const text = await ctx.getString(`Saved views in order, separated by commas <${def}>: `, { default: def })
    if (text === null) return null
    names = (text.trim() || def)
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean)
    const missing = names.filter((n) => !ctx.doc.getNamedView(n))
    if (names.length >= 2 && !missing.length) break
    ctx.print(missing.length ? `No saved view named ${missing.join(', ')}.` : 'Requires at least two views.')
  }
  const opts = await askEasing(ctx, 'smooth')
  return opts && { kind: 'views', views: names.map((view, i) => ({ t: (a.duration * i) / (names.length - 1), view })), ...opts }
}

/** Recorrido por cámaras del render: nombres en orden, repartidos en la duración. */
async function cameraTrack(ctx: CommandContext, a: AnimationDef): Promise<AnimTrack | null> {
  const { cameras } = ctx.doc.renderSetup
  if (cameras.length < 2) {
    ctx.print('Needs at least two cameras in the render scene (RENDER places them).')
    return null
  }
  const def = cameras.map((c) => c.name).join(', ')
  for (;;) {
    const text = await ctx.getString(`Render cameras in order, separated by commas <${def}>: `, { default: def })
    if (text === null) return null
    const names = (text.trim() || def).split(',').map((x) => x.trim()).filter(Boolean)
    const found = names.map((n) => cameras.find((c) => c.name.toLowerCase() === n.toLowerCase()))
    if (names.length >= 2 && found.every((c) => c)) {
      const opts = await askEasing(ctx, 'smooth')
      return opts && { kind: 'camera', cameras: found.map((c, i) => ({ t: (a.duration * i) / (names.length - 1), camera: c!.id })), ...opts }
    }
    ctx.print(names.length < 2 ? 'Requires at least two cameras.' : `No camera named ${names.filter((_, i) => !found[i]).join(', ')}. Cameras: ${def}.`)
  }
}

/** El sol del render, por rumbo y altura. */
async function sunTrack(ctx: CommandContext, a: AnimationDef): Promise<AnimTrack | null> {
  const { sunAzimuth, sunElevation } = ctx.doc.renderSetup
  const def = formatTrack(defaultTrack('sun', a, { sun: { azimuth: sunAzimuth, elevation: sunElevation } })!)
  for (;;) {
    const text = await ctx.getString(`Sun as time:direction/height in degrees (0 = +Y, 90 = +X), separated by commas <${def}>: `, { default: def })
    if (text === null) return null
    const sun = parseSun(text.trim() || def)
    if (!sun) {
      ctx.print('Write time:direction/height, e.g. 0:90/10, 4:180/50.')
      continue
    }
    const opts = await askEasing(ctx, 'linear')
    if (opts && ctx.doc.renderSetup.lighting !== 'sun') ctx.print('The sun only shows with Sunlight lighting in RENDER.')
    return opts && { kind: 'sun', sun, ...opts }
  }
}

async function addTrack(ctx: CommandContext): Promise<void> {
  const a = await pickAnimation(ctx)
  if (!a) return
  const kind = await askKeyword(ctx, 'Track type [Joint/Orbit/Views/Explode/Camera/Sun] <Joint>: ', ['Joint', 'Orbit', 'Views', 'Explode', 'Camera', 'Sun'], 'Joint')
  if (!kind) return
  let track: AnimTrack | null = null
  if (kind === 'Joint') track = await jointTrack(ctx, a)
  else if (kind === 'Views') track = await viewsTrack(ctx, a)
  else if (kind === 'Camera') track = await cameraTrack(ctx, a)
  else if (kind === 'Sun') track = await sunTrack(ctx, a)
  else {
    const orbit = kind === 'Orbit'
    const keys = await askKeys(ctx, a, orbit ? DEG : 1, 0, orbit ? 360 : 1, orbit ? ' (degrees around Z)' : ' (explosion factor)')
    const opts = keys && (await askEasing(ctx, orbit ? 'linear' : 'smooth'))
    if (keys && opts) track = orbit ? { kind: 'orbit', keys, ...opts } : { kind: 'explode', keys, ...opts }
  }
  if (!track) return
  replace(ctx, { ...a, tracks: [...a.tracks, track] })
  ctx.print(`${a.name}: track ${a.tracks.length + 1} added: ${trackText(track, ctx.doc.joints, ctx.doc.renderSetup.cameras)}.`)
}

async function editAnimation(ctx: CommandContext): Promise<void> {
  const a = await pickAnimation(ctx)
  if (!a) return
  const k = await askKeyword(ctx, 'Change [Name/Duration/Fps] <Duration>: ', ['Name', 'Duration', 'Fps'], 'Duration')
  if (!k) return
  if (k === 'Name') {
    const name = await askName(ctx, 'New name', a.name)
    if (name === null) return
    const other = findAnimation(ctx.doc.animations, name)
    if (other && other.id !== a.id) return ctx.print(`An animation named "${name}" already exists.`)
    replace(ctx, { ...a, name })
  } else if (k === 'Duration') {
    const d = await askNumber(ctx, `Duration in seconds <${round(a.duration)}>: `, { def: round(a.duration), check: durationCheck })
    if (d?.kind !== 'number') return
    replace(ctx, { ...a, duration: d.value })
  } else {
    const f = await askNumber(ctx, `Frames per second <${a.fps}>: `, { def: a.fps, check: fpsCheck })
    if (f?.kind !== 'number') return
    replace(ctx, { ...a, fps: f.value })
  }
  const b = ctx.doc.animations.find((x) => x.id === a.id)
  if (b) ctx.print(`${b.name}: ${round(b.duration)} s at ${b.fps} fps.`)
}

async function remove(ctx: CommandContext): Promise<void> {
  const what = await askKeyword(ctx, 'Delete [Animation/Track] <Animation>: ', ['Animation', 'Track'], 'Animation')
  if (!what) return
  const a = await pickAnimation(ctx)
  if (!a) return
  if (what === 'Animation') {
    save(
      ctx,
      ctx.doc.animations.filter((x) => x.id !== a.id),
    )
    return ctx.print(`${a.name} deleted.`)
  }
  if (!a.tracks.length) return ctx.print(`${a.name} has no tracks.`)
  a.tracks.forEach((tr, i) => ctx.print(`  ${i + 1}. ${trackText(tr, ctx.doc.joints, ctx.doc.renderSetup.cameras)}`))
  const n = await askNumber(ctx, `Track number <${a.tracks.length}>: `, {
    def: a.tracks.length,
    check: (v) => (Number.isInteger(v) && v >= 1 && v <= a.tracks.length ? null : `Requires a track number from 1 to ${a.tracks.length}.`),
  })
  if (n?.kind !== 'number') return
  replace(ctx, { ...a, tracks: a.tracks.filter((_, i) => i !== n.value - 1) })
  ctx.print(`${a.name}: track ${n.value} deleted.`)
}

function list(ctx: CommandContext): void {
  const anims = ctx.doc.animations
  if (!anims.length) return ctx.print('The drawing has no animations (-ANIMATE New creates one).')
  const joints = ctx.doc.joints
  const views = ctx.doc.namedViews()
  const { cameras } = ctx.doc.renderSetup
  for (const a of anims) {
    ctx.print(`${a.name}: ${round(a.duration)} s at ${a.fps} fps, ${a.tracks.length} track(s).`)
    a.tracks.forEach((tr, i) => {
      const problem = trackProblem(tr, joints, views, cameras)
      ctx.print(`  ${i + 1}. ${trackText(tr, joints, cameras)}${problem ? ` — ${problem}` : ''}`)
    })
  }
}

async function preview(ctx: CommandContext, kw: 'Play' | 'Time'): Promise<void> {
  if (!ctx.app.animatePreview) return ctx.print('Playing an animation needs the drawing window.')
  const a = await pickAnimation(ctx)
  if (!a) return
  if (kw === 'Play') {
    ctx.app.animatePreview(a.id, null)
    return ctx.print(`Playing ${a.name} (${round(a.duration)} s): Stop in the ANIMATE panel or any command brings the parts and the camera back.`)
  }
  const t = await askNumber(ctx, 'Time in seconds <0>: ', {
    def: 0,
    check: (v) => (v >= 0 && v <= a.duration ? null : `Requires a time between 0 and ${round(a.duration)} seconds.`),
  })
  if (t?.kind !== 'number') return
  ctx.app.animatePreview(a.id, t.value)
  ctx.print(`${a.name} at ${round(t.value)} s (preview: not saved; -ANIMATE Stop Keep keeps it).`)
}

/** Stop: el comando ya terminó la vista previa (piezas y cámara volvieron); `Keep` deja el último cuadro mostrado. */
async function stop(ctx: CommandContext): Promise<void> {
  const k = await askKeyword(ctx, 'Stop [Restore/Keep] <Restore>: ', ['Restore', 'Keep'], 'Restore')
  if (!k) return
  if (k === 'Restore') return ctx.print('Animation preview stopped: the parts and the camera are back.')
  const last = ctx.app.animateLast?.() ?? null
  const a = last && ctx.doc.animations.find((x) => x.id === last.id)
  if (!last || !a) return ctx.print('No animation frame has been shown (-ANIMATE Time shows one).')
  const views = ctx.doc.namedViews()
  keepFrame(ctx.doc, a, last.t, views)
  const frame = evaluateAnimation(a, last.t, views, ctx.doc.renderSetup.cameras)
  const cam = ctx.app.getViewState?.()
  if (frame.camera && cam) ctx.app.restoreViewState?.(cameraAt(frame, cam))
  ctx.print(`${a.name}: the frame at ${round(last.t)} s is now the drawing (joint values and positions).`)
}

/** eXport: GIF o WebM, del tamaño de la vista o del pedido; se exporta después del comando (sin paso de deshacer). */
async function exportVideo(ctx: CommandContext): Promise<void> {
  if (!ctx.app.animateExport) return ctx.print('Exporting video needs the drawing window.')
  const a = await pickAnimation(ctx)
  if (!a) return
  const f = await askKeyword(ctx, 'Video format [Gif/Webm] <Gif>: ', ['Gif', 'Webm'], 'Gif')
  if (!f) return
  let size: VideoSize | null = null
  for (;;) {
    const text = await ctx.getString('Size in pixels as width x height or [View] <View>: ', { default: 'View' })
    if (text === null) return
    if (!text.trim() || matchKeyword(text, ['View'])) break
    size = parseVideoSize(text)
    if (size) break
    ctx.print('Requires a size such as 1280x720 (2 to 4096 pixels per side) or View.')
  }
  const format = f === 'Webm' ? 'webm' : 'gif'
  ctx.app.animateExport(a.id, { format, size })
  ctx.print(
    `Exporting ${a.name} as ${format.toUpperCase()} (${frameCount(a)} frames, ${size ? `${size.width}×${size.height}` : 'view size'}): the ANIMATE panel shows the progress; any command cancels it.`,
  )
}

export const animateCommand: Command = {
  name: 'ANIMATE',
  aliases: ['ANIM'],
  description: 'Animation panel: animate assembly joints, the camera, the sun and an exploded view; play, keep a frame and export video (WebM or GIF)',
  async run(ctx) {
    if (!ctx.app.animatePanel) return ctx.print('The animation panel needs the drawing window.')
    ctx.app.animatePanel()
  },
}

export const dashAnimateCommand: Command = {
  name: '-ANIMATE',
  aliases: ['-ANIM'],
  description: 'Animations from the command line: new, track, edit, delete, list, play, show a time, stop (restore or keep the frame), export video',
  async run(ctx) {
    const kw = await askKeyword(ctx, PROMPT, OPTIONS, 'List')
    if (kw === 'New') return create(ctx)
    if (kw === 'Track') return addTrack(ctx)
    if (kw === 'Edit') return editAnimation(ctx)
    if (kw === 'DElete') return remove(ctx)
    if (kw === 'List') return list(ctx)
    if (kw === 'Play' || kw === 'Time') return preview(ctx, kw)
    if (kw === 'Stop') return stop(ctx)
    if (kw === 'eXport') return exportVideo(ctx)
  },
}
