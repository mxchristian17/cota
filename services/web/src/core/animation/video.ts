import { sanitizeSegment } from '../io/paths'
import { GifEncoder } from './gif'

/**
 * Video de una animación: GIF con el codificador propio o WebM con `MediaRecorder`. Los cuadros se dibujan de a
 * uno (no en tiempo real) y se entregan a un `FrameSink`; acá están el formato, el tamaño, los retardos y el nombre del
 * archivo, que no dependen del navegador.
 */

export type VideoFormat = 'gif' | 'webm'

export interface VideoSize {
  width: number
  height: number
}

/** Lado máximo de un video (píxeles). */
export const MAX_VIDEO_SIDE = 4096

/** Tamaños ofrecidos en el panel (además del de la vista y uno a medida). */
export const VIDEO_PRESETS: ReadonlyArray<VideoSize> = [
  { width: 640, height: 480 },
  { width: 1280, height: 720 },
  { width: 1920, height: 1080 },
]

/** Tamaño válido para el video: entero, par (los codificadores de video lo prefieren) y entre 2 y `MAX_VIDEO_SIDE`. */
export function videoSize(size: VideoSize): VideoSize {
  const side = (v: number) => Math.min(MAX_VIDEO_SIDE, Math.max(2, 2 * Math.floor((Number.isFinite(v) ? v : 2) / 2)))
  return { width: side(size.width), height: side(size.height) }
}

/** «1280x720», «1280×720» o «1280 720» → tamaño; null si no lo es. */
export function parseVideoSize(text: string): VideoSize | null {
  const m = /^\s*(\d+)\s*[x×*,\s]\s*(\d+)\s*$/i.exec(text)
  if (!m) return null
  const width = Number(m[1])
  const height = Number(m[2])
  if (width < 2 || height < 2 || width > MAX_VIDEO_SIDE || height > MAX_VIDEO_SIDE) return null
  return videoSize({ width, height })
}

/**
 * Retardo de cada cuadro de un GIF en centésimas de segundo: se redondea el tiempo acumulado (la duración total queda
 * bien aunque 1/fps no sea un número entero de centésimas) y nunca menos de 2 (los navegadores frenan los menores).
 */
export function gifDelays(fps: number, frames: number): number[] {
  const out: number[] = []
  let shown = 0
  for (let i = 1; i <= frames; i++) {
    const delay = Math.max(2, Math.round((i * 100) / fps) - shown)
    out.push(delay)
    shown += delay
  }
  return out
}

/** Tipo de WebM que este navegador puede grabar (null si no tiene `MediaRecorder` o no graba WebM). */
export function webmMime(rec: { isTypeSupported(type: string): boolean } | undefined = globalThis.MediaRecorder): string | null {
  if (!rec || typeof rec.isTypeSupported !== 'function') return null
  for (const type of ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']) if (rec.isTypeSupported(type)) return type
  return null
}

/** Nombre del archivo: `<dibujo>-<animación>.<ext>`, sin la extensión del dibujo ni caracteres no admitidos. */
export function videoFileName(drawing: string, animation: string, format: VideoFormat): string {
  const base = sanitizeSegment(drawing.replace(/\.(cota|dwg|dxf|step|stp)$/i, '')) || 'drawing'
  const anim = sanitizeSegment(animation) || 'animation'
  return `${base}-${anim}.${format}`
}

/** Destino de los cuadros: cada uno ya está dibujado en `canvas` cuando se lo agrega. */
export interface FrameSink {
  add(canvas: HTMLCanvasElement): Promise<void>
  finish(): Promise<Blob>
  cancel(): void
  /** Cuadros que llegaron tarde (dibujarlos tardó más que 1/fps): en un WebM el anterior quedó más tiempo. */
  late?(): number
}

/** GIF animado: lee los píxeles de cada cuadro y los codifica al momento (no guarda los cuadros). */
export function gifSink(size: VideoSize, fps: number, frames: number): FrameSink {
  const enc = new GifEncoder(size.width, size.height)
  const delays = gifDelays(fps, frames)
  return {
    add: async (canvas) => {
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      if (!ctx) throw new Error('no 2D canvas for the GIF frames')
      const img = ctx.getImageData(0, 0, size.width, size.height)
      enc.addFrame(img.data, delays[Math.min(enc.frameCount, delays.length - 1)])
      // Un respiro entre cuadros: la interfaz (avance, Cancelar) sigue viva mientras se codifica.
      await new Promise((r) => setTimeout(r, 0))
    },
    finish: async () => new Blob([enc.finish() as BlobPart], { type: 'image/gif' }),
    cancel: () => undefined,
  }
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, Math.max(0, ms)))

/**
 * WebM con `MediaRecorder` sobre `captureStream(0)` de un lienzo propio: cada cuadro se pide a mano (`requestFrame`) y
 * se entrega 1/fps después del anterior, así el video tiene el ritmo de la animación aunque los cuadros se dibujen más
 * rápido. Si un cuadro tarda más que 1/fps en dibujarse, el anterior queda ese tiempo en el video.
 */
export function webmSink(size: VideoSize, fps: number, mime: string): FrameSink {
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('no 2D canvas for the WebM frames')
  const stream = canvas.captureStream(0)
  const track = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack | undefined
  if (!track || typeof track.requestFrame !== 'function') throw new Error('this browser cannot capture canvas frames')
  // Unos 0,3 bits por píxel y cuadro (al menos 4 Mb/s): las líneas finas y los cambios grandes de un cuadro al otro (una
  // órbita) quedan nítidos; con menos, el codificador en tiempo real deja rastros del cuadro anterior.
  const bits = Math.round(Math.min(40e6, Math.max(4e6, size.width * size.height * fps * 0.3)))
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: bits })
  const chunks: Blob[] = []
  rec.ondataavailable = (e) => {
    if (e.data.size) chunks.push(e.data)
  }
  const stopped = new Promise<void>((resolve) => {
    rec.onstop = () => resolve()
  })
  rec.start()
  const interval = 1000 / fps
  let lastAt = 0
  let late = 0
  let last: HTMLCanvasElement | null = null
  const push = (src: HTMLCanvasElement) => {
    // Se pide el cuadro y se dibuja en el mismo paso: el lienzo cambia y la pista lo toma.
    track.requestFrame()
    ctx.drawImage(src, 0, 0)
    lastAt = performance.now()
  }
  const end = () => {
    if (rec.state !== 'inactive') rec.stop()
    track.stop()
  }
  return {
    add: async (src) => {
      const wait = lastAt + interval - performance.now()
      if (lastAt && wait < -interval / 2) late++
      if (lastAt) await sleep(wait)
      push(src)
      last = src
    },
    finish: async () => {
      // El último cuadro dura lo mismo que los demás: se lo vuelve a entregar 1/fps después.
      await sleep(lastAt + interval - performance.now())
      if (last) push(last)
      await sleep(interval)
      end()
      await stopped
      return new Blob(chunks, { type: 'video/webm' })
    },
    cancel: end,
    late: () => late,
  }
}
