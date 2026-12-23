import { useStore } from '../../store/store'
import { useRender, type FilmStatus } from '../../store/render'
import type { DocumentModel } from '../../core/document/DocumentModel'
import type { AnimationDef, AnimTrack } from '../../core/document/types'
import { filmSink, FILM_EXT, filmSize, type FilmSink } from '../../core/animation/film'
import { defaultTrack, evaluateAnimation, frameTimes, keyAt, newAnimation, normalizeAnimation, putKey, sampleKeys, sampleSun, trackKeys } from '../../core/animation/timeline'
import type { Vec3 } from '../../core/math'
import { setupAt, shotOf, startShot, type Shot } from '../../core/render/lens'
import type { RenderSetup, SceneCamera } from '../../core/render/setup'
import { deviceBudget, finalSize } from '../../render/realistic/budget'
import type { RenderSession } from '../../render/realistic/session'
import { newCamera } from '../../core/render/scene'
import { saveFile } from './actions'

/** La animación desde la vista de Render: cuadros clave de cámara y sol sobre la escena, y el video. */
const st = useStore.getState
export type View = Pick<SceneCamera, 'position' | 'target' | 'focalLength'>

export const currentAnimation = (): AnimationDef | null => st().doc.animations.find((a) => a.id === st().anim.id) ?? null

/** La animación elegida, o la primera si no hay ninguna elegida. */
export function openTimeline(on = true): void {
  if (on) {
    const list = st().doc.animations
    if (!list.some((a) => a.id === st().anim.id)) st().animSelect(list[0]?.id ?? null)
  } else st().animStop()
  useRender.getState().set({ timeline: on })
}

/** Un cambio de la animación no hace vieja la imagen: `look` no rehace nada. */
function edit(fn: (doc: DocumentModel) => void, kind: 'look' | 'camera' | 'light' = 'look'): void {
  st().editRender('Animation', kind, fn)
}
const store = (doc: DocumentModel, a: AnimationDef): void => {
  const list = doc.animations
  doc.setAnimations(list.some((x) => x.id === a.id) ? list.map((x) => (x.id === a.id ? normalizeAnimation(a) : x)) : [...list, normalizeAnimation(a)])
}
export const saveAnimation = (a: AnimationDef): void => edit((doc) => store(doc, a))
export const saveTrack = (a: AnimationDef, i: number, tr: AnimTrack | null): void =>
  saveAnimation({ ...a, tracks: tr ? a.tracks.map((x, k) => (k === i ? tr : x)) : a.tracks.filter((_, k) => k !== i) })

export function createAnimation(): AnimationDef {
  const a = newAnimation(st().doc.animations)
  saveAnimation(a)
  st().animSelect(a.id)
  return a
}
export function deleteAnimation(id: string): void {
  st().animStop()
  edit((doc) => doc.setAnimations(doc.animations.filter((a) => a.id !== id)))
  st().animSelect(st().doc.animations[0]?.id ?? null)
}

/** Suma una pista a la animación elegida (o a una nueva). Un recorrido sin cámaras empieza en la vista de ahora. */
export function addTrack(kind: 'camera' | 'sun' | 'orbit' | AnimTrack, view: View | null): void {
  const a = currentAnimation() ?? newAnimation(st().doc.animations)
  edit((doc) => {
    const s = doc.renderSetup
    let track: AnimTrack
    if (typeof kind === 'object') track = kind
    else if (kind === 'camera') {
      let { cameras } = s
      if (!cameras.length && view) {
        cameras = [newCamera(s, view)]
        doc.setRenderSetup({ cameras, activeCamera: cameras[0].id })
      }
      track = defaultTrack('camera', a, { cameras })!
    } else {
      if (kind === 'sun' && s.lighting !== 'sun') doc.setRenderSetup({ lighting: 'sun' })
      track = defaultTrack(kind, a, { sun: { azimuth: s.sunAzimuth, elevation: s.sunElevation } })!
    }
    store(doc, { ...a, tracks: [...a.tracks, track] })
  }, kind === 'sun' ? 'light' : kind === 'camera' ? 'camera' : 'look')
  if (st().anim.id !== a.id) st().animSelect(a.id)
}

/** Un cuadro clave en `t` con lo que hay ahora: la vista, el sol, el valor de la pista. */
export function keyHere(a: AnimationDef, i: number, t: number, view: View | null): void {
  const tr = a.tracks[i]
  const save = (doc: DocumentModel, next: AnimTrack): void => store(doc, { ...a, tracks: a.tracks.map((x, k) => (k === i ? next : x)) })
  if (tr.kind === 'camera') {
    if (!view) return
    edit((doc) => {
      const { cameras } = doc.renderSetup
      const at = trackKeys(tr)[keyAt(tr, t, a.fps)] as { camera: string } | undefined
      // La cámara de ese cuadro se mueve acá, si no la usa otro.
      if (at && tr.cameras.filter((k) => k.camera === at.camera).length === 1) return doc.setRenderSetup({ cameras: cameras.map((c) => (c.id === at.camera ? { ...c, ...view } : c)) })
      const near = evaluateAnimation(a, t, doc.namedViews(), cameras).shot
      const c = newCamera(doc.renderSetup, { ...(near ?? {}), ...view })
      doc.setRenderSetup({ cameras: [...cameras, c] })
      save(doc, putKey(tr, { t, camera: c.id }, a.fps))
    }, 'camera')
    return
  }
  edit((doc) => {
    const s = doc.renderSetup
    if (tr.kind === 'sun') return save(doc, putKey(tr, { t, ...(sampleSun(tr, t) ?? { azimuth: s.sunAzimuth, elevation: s.sunElevation }) }, a.fps))
    if (tr.kind === 'views') return save(doc, putKey(tr, { t, view: doc.namedViews()[0]?.name ?? '' }, a.fps))
    save(doc, putKey(tr, { t, v: sampleKeys(tr.keys, t, tr.easing, tr.repeat) ?? 0 }, a.fps))
  })
}

/** Mover el sol en la escena con su pista a la vista pone el cuadro clave; false si no hay pista. */
export function keySun(azimuth: number, elevation: number): boolean {
  const a = currentAnimation()
  const i = a && st().anim.previewing ? a.tracks.findIndex((t) => t.kind === 'sun') : -1
  if (!a || i < 0) return false
  saveTrack(a, i, putKey(a.tracks[i], { t: st().anim.t, azimuth, elevation }, a.fps))
  return true
}
/** La cámara del cuadro que se muestra, si la animación la mueve. */
export function shotNow(): Shot | null {
  const f = st().animCurrent()
  if (!f?.camera) return null
  const s = st().doc.renderSetup
  const start = f.shot ?? startShot(s)
  return start && shotOf(f, start, s.width / s.height)
}

let route: { key: string; pts: Vec3[] | null } = { key: '', pts: null }
/** Por dónde pasa la cámara de la animación elegida. */
export function cameraRoute(): Vec3[] | null {
  const { doc } = st()
  const a = currentAnimation()
  if (!a) return null
  const key = `${a.id}|${doc.revision}`
  if (route.key === key) return route.pts
  const s = doc.renderSetup
  const N = 72
  const pts: Vec3[] = []
  for (let i = 0; i <= N; i++) {
    const f = evaluateAnimation(a, (a.duration * i) / N, doc.namedViews(), s.cameras)
    const start = f.shot ?? startShot(s)
    if (!f.camera || !start) break
    pts.push(shotOf(f, start, s.width / s.height).position)
  }
  route = { key, pts: pts.length > N ? pts : null }
  return route.pts
}

/** Tamaño de los cuadros en este equipo. */
export function frameSize(s: Pick<RenderSetup, 'width' | 'height' | 'animSide'>): { width: number; height: number } {
  const full = filmSize(s.width, s.height, Math.min(4096, s.animSide))
  const [w, h] = finalSize(full.width, full.height, deviceBudget())
  return filmSize(w, h, Math.max(w, h))
}

const clean = (s: string): string => s.replace(/[^\p{L}\p{N}._ -]+/gu, '-').trim() || 'animation'

/** Renderiza la animación elegida y baja el archivo; si se la detiene, con los cuadros que haya. false = no salió ninguno. */
export async function renderAnimation(session: RenderSession, docName: string): Promise<boolean> {
  const a = currentAnimation()
  const { doc, notify } = st()
  const status = useRender.getState().setStatus
  if (!a) return false
  const setup = doc.renderSetup
  const times = frameTimes(a)
  const size = frameSize(setup)
  const name = clean(`${docName || 'drawing'}-${a.name}`)
  const format = setup.animFormat
  const sink: FilmSink | null = await filmSink(format, name, size, a.fps, times.length).catch(() => null)
  if (!sink) {
    notify('This browser cannot write WebM video. Choose GIF or numbered images.')
    return false
  }
  const frameAt = (t: number) => evaluateAnimation(a, t, doc.namedViews(), doc.renderSetup.cameras)
  let kept = 0
  let failed: string | null = null
  try {
    const done = await session.renderFilm({
      times,
      size,
      samples: setup.animSamples,
      transparent: setup.transparent && format === 'png',
      setupAt: (t) => setupAt(doc.renderSetup, frameAt(t)),
      poseAt: (t) => {
        const f = frameAt(t)
        return JSON.stringify([f.joints && f.values, f.explode])
      },
      show: (t) => st().animFrame(t),
      add: async (canvas) => {
        await sink.add(canvas)
        kept++
      },
    })
    // No había nada para mostrar: la vista ya lo dice.
    if (done === null) {
      sink.cancel()
      return true
    }
  } catch (err) {
    failed = err instanceof Error ? err.message : String(err)
  } finally {
    st().animStop()
  }
  let file: FilmStatus['file']
  // Un video de un cuadro no sirve: se vuelve a la escena, para cambiar lo que haga falta.
  const enough = kept > 1 || kept === times.length
  try {
    if (enough) {
      const url = saveFile(await sink.finish(), `${name}.${FILM_EXT[format]}`)
      file = { url, name: `${name}.${FILM_EXT[format]}`, format }
    } else sink.cancel()
  } catch (err) {
    failed ??= err instanceof Error ? err.message : String(err)
  }
  const { status: now } = useRender.getState()
  if (now.stage !== 'error') status({ mode: file ? 'result' : 'live', stage: file ? 'done' : 'idle', paused: !file, film: file ? { done: kept, total: times.length, left: null, ask: false, file } : null })
  if (failed) notify(`The animation stopped: ${failed}.${file ? ` Saved the ${kept} frames that were ready.` : ''}`)
  else if (file) notify(kept < times.length ? `Saved ${file.name} with the ${kept} frames that were ready.` : `Saved ${file.name}.`)
  // Un error queda a la vista, donde se lo explica.
  return !!file || now.stage === 'error'
}
