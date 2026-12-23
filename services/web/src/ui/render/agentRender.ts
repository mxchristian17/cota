import type { PictureArgs } from '../../agent/sceneTools'
import type { ToolResult } from '../../agent/tools'
import { data, n } from '../../agent/describe'
import { named } from '../../agent/scene'
import { duration, filmSize } from '../../core/animation/film'
import { evaluateAnimation } from '../../core/animation/timeline'
import type { AnimationDef } from '../../core/document/types'
import { setupAt } from '../../core/render/lens'
import { patchSetup } from '../../core/render/setup'
import { RenderSession } from '../../render/realistic/session'
import { RENDER_IDLE, useRender, type RenderStatus } from '../../store/render'
import { useStore } from '../../store/store'
import { renderControl, type RenderControl } from './control'

/** Las imágenes que piden los agentes: una rápida para ellos, y la final en la vista de Render. */
const st = useStore.getState
const fail = (text: string): ToolResult => ({ text, isError: true })
const STOPPED = 'Stopped before the picture was ready.'
const BUSY = 'This computer is already rendering an image or an animation. Wait until it ends, or ask the user to stop it.'

/** Lado largo, rayos por píxel y segundos de cálculo como mucho. */
const QUALITY = { draft: { side: 768, webgpu: 32, webgl2: 64, limit: 25 }, good: { side: 1024, webgpu: 128, webgl2: 200, limit: 75 } } as const

const busy = (): boolean => ['final', 'film'].includes(useRender.getState().status.mode)

interface Chosen {
  camera?: string
  animation?: AnimationDef
}
/** La cámara y la animación pedidas, o qué falta. */
function chosenIn(a: PictureArgs): Chosen | string {
  const { doc } = st()
  const { cameras } = doc.renderSetup
  const camera = a.camera === undefined ? undefined : named(cameras, a.camera)
  if (a.camera !== undefined && !camera) return `There is no camera ${data(a.camera, 60)}. Cameras: ${cameras.map((c) => `${c.id} ${data(c.name, 60)}`).join(', ') || 'none'}.`
  const list = doc.animations
  const animation = a.animation === undefined ? undefined : named(list, a.animation)
  if (a.animation !== undefined && !animation) return `There is no animation ${data(a.animation, 60)}. Animations: ${list.map((x) => data(x.name, 60)).join(', ') || 'none'}.`
  return { camera: camera?.id, animation }
}

/** Por qué no salió, según el estado en que quedó el motor. */
function whyNot(s: RenderStatus): string {
  if (s.stage === 'empty') return 'There is nothing to render: it shows solids, meshes, regions and blocks with them, on visible layers.'
  if (s.stage === 'heavy') return `The drawing is too large for this device (${s.message}). Turn off layers that are not needed, or the user can choose Render anyway in Render.`
  return s.stage === 'error' ? `It could not render: ${s.message}` : STOPPED
}

/** Una imagen chica, en un motor aparte: la vista de la persona y el dibujo quedan como están. */
export async function renderPreview(a: PictureArgs, signal?: AbortSignal): Promise<ToolResult> {
  if (busy()) return fail(BUSY)
  const pick = chosenIn(a)
  if (typeof pick === 'string') return fail(pick)
  const { doc } = st()
  const { animation } = pick
  const t = animation ? Math.min(animation.duration, Math.max(0, a.time ?? 0)) : 0
  const base = pick.camera ? patchSetup(doc.renderSetup, { activeCamera: pick.camera }) : doc.renderSetup
  const q = QUALITY[a.quality ?? 'draft']
  const chosen = st().anim.id
  const view = renderControl()
  if (view && !view.rest()) return fail('The finished image is still open in Render, and this phone cannot hold it and make another. Ask the user to save it and go back to Scene.')
  let status = RENDER_IDLE
  let image = ''
  const session = new RenderSession({
    doc: () => st().doc,
    setup: () => base,
    status: () => status,
    setStatus: (p) => (status = { ...status, ...p }),
    saveCamera: () => {},
    cast: () => null,
    auto: () => false,
    setStale: () => {},
    notify: () => {},
  })
  const stop = (): void => session.stopFilm()
  signal?.addEventListener('abort', stop)
  try {
    await session.start(document.createElement('div'), true)
    if (signal?.aborted) return fail(STOPPED)
    if (!status.engine) return fail(whyNot(status))
    if (animation) st().animSelect(animation.id)
    else st().animStop()
    await session.renderFilm({
      times: [t],
      size: filmSize(base.width, base.height, q.side),
      samples: q[status.engine],
      limit: q.limit,
      transparent: false,
      setupAt: () => (animation ? setupAt(base, evaluateAnimation(animation, t, doc.namedViews(), base.cameras)) : base),
      poseAt: () => '',
      show: async () => {
        if (animation) await st().animFrame(t)
      },
      add: async (canvas) => {
        image = canvas.toDataURL('image/jpeg', 0.88)
      },
    })
    if (!image) return fail(signal?.aborted ? STOPPED : whyNot(status))
    const cam = base.cameras.find((c) => c.id === base.activeCamera)
    const from = animation ? `animation ${data(animation.name, 60)} at ${n(t)} s` : cam ? `camera ${cam.id} ${data(cam.name, 60)}` : 'an automatic view (there are no cameras yet)'
    return { text: `Quick render of ${from}. It has some noise that the final image does not.`, image }
  } finally {
    signal?.removeEventListener('abort', stop)
    session.dispose()
    if (animation) st().animSelect(chosen)
    view?.resume()
  }
}

/** Abre Render si hace falta y espera a que esté lista. */
async function openRender(): Promise<RenderControl | null> {
  if (!useRender.getState().open) {
    useRender.getState().show()
    // Quien lo pidió sigue a la vista, para detenerlo o contestarle.
    useRender.getState().set({ agent: true })
  }
  for (let i = 0; i < 100 && !renderControl(); i++) await new Promise((r) => setTimeout(r, 50))
  return renderControl()
}

/** Espera a que la imagen final termine, se cancele o falle. */
const finished = (): Promise<RenderStatus> =>
  new Promise((resolve) => {
    const look = (): boolean => {
      const s = useRender.getState().status
      const over = s.mode !== 'final' || ['error', 'heavy', 'empty', 'idle'].includes(s.stage)
      if (over) resolve(s)
      return over
    }
    if (look()) return
    const off = useRender.subscribe(() => look() && off())
  })

/** La imagen o la animación final, a la vista: la persona ve cuánto falta y la puede detener. */
export async function renderImage(a: PictureArgs, signal?: AbortSignal): Promise<ToolResult> {
  if (busy()) return fail(BUSY)
  const pick = chosenIn(a)
  if (typeof pick === 'string') return fail(pick)
  const view = await openRender()
  if (!view) return fail('The Render view did not open.')
  if (pick.camera && pick.camera !== st().doc.renderSetup.activeCamera) st().editRender('Render camera', 'camera', (doc) => doc.setRenderSetup({ activeCamera: pick.camera }))
  const stop = (): void => view.cancel()
  signal?.addEventListener('abort', stop)
  try {
    if (pick.animation) {
      st().animSelect(pick.animation.id)
      await view.film()
      const s = useRender.getState().status
      const f = s.film
      if (s.mode !== 'result' || !f?.file) return fail(whyNot(s))
      return { text: `${f.done < f.total ? `The user stopped it: saved the first ${f.done} of ${f.total} frames` : `Rendered the ${f.total} frames`} as ${data(f.file.name)}, already downloaded and shown in Render.` }
    }
    await view.image()
    const s = await finished()
    if (s.mode !== 'result') return fail(whyNot(s))
    const { width, height } = st().doc.renderSetup
    const saved = a.save ? await view.savePng() : false
    return { text: `The final image (${width}×${height}) is ready in Render after ${duration(s.seconds)}. ${saved ? 'It was downloaded as PNG.' : 'The user can save it there.'}` }
  } finally {
    signal?.removeEventListener('abort', stop)
  }
}
