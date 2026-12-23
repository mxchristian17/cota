import type { DocumentModel } from '../core/document/DocumentModel'
import type { AnimationDef } from '../core/document/types'
import type { ViewState } from '../core/view'
import { applyFrame, captureBase, keepFrame, restoreBase, type AnimBase } from '../core/animation/apply'
import { cameraAt, evaluateAnimation, frameTimes, type AnimFrame } from '../core/animation/timeline'
import { videoFileName, videoSize, type FrameSink, type VideoFormat, type VideoSize } from '../core/animation/video'

/**
 * Reproducción de animaciones: una **vista previa** mueve las piezas y la cámara sin pasos de deshacer y las
 * devuelve al detener; «Keep frame» deja el cuadro como un paso de deshacer. Sin DOM: el store le pasa el dibujo, la vista
 * activa, el reloj y cómo guardar el deshacer, así se prueba con dobles.
 */

/** Lo que el controlador necesita de la vista activa. */
export interface AnimViewport {
  getCamera(): ViewState
  /** Pone la cámara sin registrarla (cuadros de la vista previa). */
  setCamera(s: ViewState): void
  /** Pone la cámara registrando la anterior (ZOOM Previous y deshacer de vista). */
  restoreView(s: ViewState): void
  /** Tamaño de la vista en píxeles (el de un video «del tamaño de la vista»). */
  viewSize(): VideoSize
  /** Video: la vista se dibuja a `width × height` sólo al pedir un cuadro; devuelve el lienzo de los cuadros. */
  beginCapture(width: number, height: number): HTMLCanvasElement
  /** Dibuja el cuadro de ahora en el lienzo de la captura. */
  captureFrame(): void
  endCapture(): void
}

/** Pedido de exportación de video. */
export interface AnimExportOptions {
  format: VideoFormat
  /** Tamaño en píxeles; sin él, el de la vista. */
  size?: VideoSize | null
}

/** Estado del panel (en el store). */
export interface AnimUiState {
  /** Animación elegida en el panel. */
  id: string | null
  /** Instante mostrado (s). */
  t: number
  playing: boolean
  /** ¿Hay una vista previa (piezas o cámara fuera de su lugar)? */
  previewing: boolean
  /** Al llegar al final, volver a empezar. */
  loop: boolean
  /** Uniones que no se cumplieron en algún cuadro de esta vista previa. */
  conflicts: string[]
  /** Avance de una exportación de video. */
  exporting: { done: number; total: number } | null
  /** Último aviso para el panel (sin WebM, exportación cancelada…). */
  message: string | null
}

export const ANIM_IDLE: AnimUiState = { id: null, t: 0, playing: false, previewing: false, loop: false, conflicts: [], exporting: null, message: null }

export interface AnimHost {
  doc: DocumentModel
  /** Vista del modelo activa (null en un layout: la cámara no se anima). */
  viewport(): AnimViewport | null
  /** La vista de un cuadro que mueve la cámara del render; null = la que da la animación desde la vista de partida. */
  shotView(frame: AnimFrame): ViewState | null
  print(line: string): void
  state(): AnimUiState
  update(patch: Partial<AnimUiState>): void
  /** El dibujo cambió de verdad: refrescar la interfaz (cotas asociativas, diálogos). */
  changed(): void
  /** Guarda un paso de deshacer con el dibujo como está. */
  pushUndo(label: string): void
  /** ¿El dibujo está guardado? / Dejarlo como guardado (la vista previa lo devuelve tal cual). */
  isClean(): boolean
  markClean(): void
  frame(cb: (now: number) => void): number
  cancelFrame(id: number): void
  now(): number
  /** Nombre del dibujo (para el archivo del video). */
  drawingName(): string
  /** ¿Este navegador graba WebM? */
  canRecordWebm(): boolean
  /** Destino de los cuadros de un video de ese formato y tamaño. */
  videoSink(format: VideoFormat, size: VideoSize, fps: number, frames: number): FrameSink
  /** Espera el resultado exacto de los sólidos que se dibujan (las piezas movidas cambian de geometría). */
  waitSolids(): Promise<void>
  download(blob: Blob, name: string): void
}

interface Session {
  base: AnimBase
  vp: AnimViewport | null
  cam: ViewState | null
  clean: boolean
  /** ¿Hay piezas fuera de su lugar? Una animación que sólo mueve la cámara no toca el dibujo. */
  moved: boolean
}

const fmtT = (t: number): string => String(Math.round(t * 100) / 100)

export function createAnimationController(host: AnimHost) {
  const { doc } = host
  let session: Session | null = null
  let raf = 0
  let startAt = 0
  /** Uniones en conflicto ya avisadas en esta vista previa (se avisa una vez cada una). */
  const told = new Set<string>()
  /** Último cuadro mostrado (para `-ANIMATE Stop Keep`, que corre después de que el comando detuvo la vista previa). */
  let last: { id: string; t: number } | null = null
  /** Exportación de video en curso: se cancela con Cancel, Stop o un comando; `vp` mientras la vista está capturando. */
  let run: { cancelled: boolean; vp: AnimViewport | null } | null = null

  const current = (): AnimationDef | null => {
    const list = doc.animations
    return list.find((a) => a.id === host.state().id) ?? null
  }

  const ensureSession = (): Session => {
    if (session) return session
    const vp = host.viewport()
    session = { base: captureBase(doc), vp, cam: vp?.getCamera() ?? null, clean: host.isClean(), moved: false }
    told.clear()
    host.update({ previewing: true, conflicts: [], message: null })
    return session
  }

  /** Muestra el instante `t` de la animación elegida (abre la vista previa si hacía falta). */
  const show = (t: number): void => {
    const a = current()
    if (!a) return
    const s = ensureSession()
    const frame = evaluateAnimation(a, t, doc.namedViews(), doc.renderSetup.cameras)
    const moves = frame.joints || frame.explode !== 0
    const report = moves || s.moved ? applyFrame(doc, s.base, frame) : { conflicts: [] }
    s.moved = moves
    if (s.vp && s.cam) s.vp.setCamera(frame.camera ? (host.shotView(frame) ?? cameraAt(frame, s.cam)) : s.cam)
    let fresh = false
    for (const name of report.conflicts) {
      if (told.has(name)) continue
      told.add(name)
      fresh = true
      host.print(`Animation ${a.name}: joint ${name} cannot be met at ${fmtT(t)} s (playback continues).`)
    }
    last = { id: a.id, t }
    host.update(fresh ? { t, conflicts: [...told] } : { t })
  }

  const pause = (): void => {
    if (raf) host.cancelFrame(raf)
    raf = 0
    if (host.state().playing) host.update({ playing: false })
  }

  const tick = (now: number): void => {
    raf = 0
    const a = current()
    if (!a || !host.state().playing) return pause()
    let t = (now - startAt) / 1000
    if (t >= a.duration) {
      if (!host.state().loop) {
        show(a.duration)
        return pause()
      }
      startAt = now
      t = 0
    }
    show(t)
    raf = host.frame(tick)
  }

  const play = (): void => {
    const a = current()
    if (!a || run) return
    pause()
    let t = host.state().t
    if (t >= a.duration - 1e-9 || t < 0) t = 0
    startAt = host.now() - t * 1000
    show(t)
    host.update({ playing: true })
    raf = host.frame(tick)
  }

  const seek = (t: number): void => {
    const a = current()
    if (!a || run) return
    pause()
    show(Math.min(a.duration, Math.max(0, t)))
  }

  /** Corta una exportación en curso: la vista vuelve a dibujarse ya (el video se descarta). */
  const cancelExport = (): void => {
    if (!run) return
    run.cancelled = true
    run.vp?.endCapture()
    run.vp = null
  }

  /** Vuelve las piezas y la cámara a como estaban; si el dibujo estaba guardado, sigue guardado. */
  const stop = (): void => {
    cancelExport()
    pause()
    const s = session
    if (!s) return
    session = null
    if (s.moved) {
      restoreBase(doc, s.base)
      doc.touch()
    }
    if (s.vp && s.cam) s.vp.setCamera(s.cam)
    if (s.clean) host.markClean()
    host.update({ previewing: false, t: 0 })
    host.changed()
  }

  /** Deja el cuadro mostrado como estado del dibujo: un paso de deshacer; la cámara del cuadro, un cambio de vista. */
  const keep = (): boolean => {
    const a = current()
    const s = session
    if (!a || !s || run) return false
    pause()
    const t = host.state().t
    const frameCam = s.vp?.getCamera() ?? null
    session = null
    restoreBase(doc, s.base)
    if (s.vp && s.cam) s.vp.setCamera(s.cam)
    host.pushUndo('ANIMATE')
    keepFrame(doc, a, t, doc.namedViews())
    if (s.vp && frameCam && evaluateAnimation(a, t, doc.namedViews(), doc.renderSetup.cameras).camera) s.vp.restoreView(frameCam)
    host.update({ previewing: false })
    host.changed()
    host.print(`Animation ${a.name}: the frame at ${fmtT(t)} s is now the drawing (joint values and positions; undo brings back the previous state).`)
    return true
  }

  /** Cambia la lista de animaciones (un paso de deshacer); la vista previa sigue en el mismo instante. */
  const edit = (list: AnimationDef[]): void => {
    if (run) stop() // cambiar la animación corta el video que se estaba exportando
    during(() => {
      host.pushUndo('ANIMATE')
      doc.setAnimations(list)
      host.changed()
    })
  }

  /** Cambia el dibujo de verdad, con las piezas en su lugar, y sigue mostrando el mismo instante. */
  const during = (fn: () => void): void => {
    const s = session
    if (!s) return fn()
    const t = host.state().t
    if (s.moved) restoreBase(doc, s.base)
    const rev = doc.revision
    fn()
    if (doc.revision !== rev) s.clean = false
    // Lo que se hizo pudo terminar la vista previa.
    if (session !== s) return
    if (current()) show(t)
    else stop()
  }

  /** El cuadro que se está mostrando; null sin vista previa. */
  const frame = (): AnimFrame | null => {
    const a = session && current()
    return a ? evaluateAnimation(a, host.state().t, doc.namedViews(), doc.renderSetup.cameras) : null
  }

  /** Elige otra animación: la vista previa de la anterior termina. */
  const select = (id: string | null): void => {
    stop()
    host.update({ id, t: 0, conflicts: [], message: null })
  }

  /** Antes de un comando que cambia el dibujo: termina la vista previa (su deshacer es el del dibujo real). */
  const interrupt = (): void => {
    if (session || run) stop()
  }

  const say = (message: string): void => {
    host.print(message)
    host.update({ message })
  }

  /**
   * Exporta la animación elegida como video: cada cuadro se arma desde la base (piezas, cámara, despiece), se esperan
   * los sólidos exactos, se dibuja al tamaño pedido y se entrega al codificador; al final se descarga y la vista previa
   * termina (piezas y cámara vuelven). Devuelve si se descargó.
   */
  const exportVideo = async (opts: AnimExportOptions): Promise<boolean> => {
    const a = current()
    if (!a || run) return false
    const vp = host.viewport()
    if (!vp) {
      say('Video export needs the model view: switch to the Model tab and try again.')
      return false
    }
    if (opts.format === 'webm' && !host.canRecordWebm()) {
      say('This browser cannot record WebM video: export it as GIF instead.')
      return false
    }
    const size = videoSize(opts.size ?? vp.viewSize())
    const times = frameTimes(a)
    pause()
    const me = { cancelled: false, vp: null as AnimViewport | null }
    run = me
    let sink: FrameSink | null = null
    host.update({ exporting: { done: 0, total: times.length }, message: null })
    try {
      ensureSession()
      const canvas = vp.beginCapture(size.width, size.height)
      me.vp = vp
      sink = host.videoSink(opts.format, size, a.fps, times.length)
      for (let i = 0; i < times.length && !me.cancelled; i++) {
        show(times[i])
        await host.waitSolids()
        if (me.cancelled) break
        vp.captureFrame()
        await sink.add(canvas)
        if (!me.cancelled) host.update({ exporting: { done: i + 1, total: times.length } })
      }
      if (me.cancelled) {
        sink.cancel()
        say(`Animation ${a.name}: video export cancelled.`)
        return false
      }
      const blob = await sink.finish()
      const name = videoFileName(host.drawingName(), a.name, opts.format)
      host.download(blob, name)
      const late = sink.late?.() ?? 0
      const slow = late ? ` ${late} frame(s) took longer than 1/${a.fps} s to draw and last longer in the video (GIF keeps the exact timing).` : ''
      say(`Animation ${a.name}: exported "${name}" (${times.length} frames, ${size.width}×${size.height}).${slow}`)
      return true
    } catch (err) {
      sink?.cancel()
      say(`Animation ${a.name}: video export failed (${err instanceof Error ? err.message : String(err)}).`)
      return false
    } finally {
      if (me.vp) me.vp.endCapture()
      me.vp = null
      if (run === me) run = null
      host.update({ exporting: null })
      stop()
    }
  }

  return {
    play,
    pause,
    seek,
    stop,
    keep,
    edit,
    during,
    frame,
    select,
    interrupt,
    exportVideo,
    cancelExport,
    /** ¿Hay una vista previa? */
    active: (): boolean => !!session,
    /** Último cuadro mostrado (aunque la vista previa ya haya terminado). */
    lastShown: () => last,
  }
}

export type AnimationController = ReturnType<typeof createAnimationController>
