import { Zip, ZipPassThrough } from 'fflate'
import { writeWebm, type VideoChunk } from '../io/webm'
import type { FilmFormat } from '../render/setup'
import { gifSink, type VideoSize } from './video'

/** Destino de los cuadros de una animación hiperrealista: pueden tardar minutos en llegar, y cortarse antes. */
export interface FilmSink {
  add(canvas: HTMLCanvasElement): Promise<void>
  /** El archivo con los cuadros que haya. */
  finish(): Promise<Blob>
  cancel(): void
}

/** Tamaño de los cuadros: la proporción de la imagen, con `side` de lado largo; pares, como los pide el video. */
export function filmSize(width: number, height: number, side: number): VideoSize {
  const k = side / Math.max(width, height)
  const even = (v: number): number => Math.max(2, 2 * Math.round((v * k) / 2))
  return { width: even(width), height: even(height) }
}

/** Un tiempo en palabras cortas: `42 s`, `3 min 20 s`, `14 min`, `1 h 8 min`. */
export function duration(s: number): string {
  const n = Math.max(1, Math.round(s))
  if (n < 60) return `${n} s`
  if (n < 600) return n % 60 ? `${Math.floor(n / 60)} min ${n % 60} s` : `${n / 60} min`
  const m = Math.round(n / 60)
  if (m < 60) return `${m} min`
  return m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`
}

/** Cuadros numerados en un zip, sin volver a comprimir: un PNG ya lo está. */
export function pngSink(name: string): FilmSink {
  const parts: Uint8Array[] = []
  let failed: Error | null = null
  const zip = new Zip((err, data) => (err ? (failed = err) : parts.push(data)))
  let n = 0
  return {
    add: async (canvas) => {
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'))
      if (!blob) throw new Error('a frame could not be saved')
      const file = new ZipPassThrough(`${name}-${String(++n).padStart(4, '0')}.png`)
      zip.add(file)
      file.push(new Uint8Array(await blob.arrayBuffer()), true)
      if (failed) throw failed
    },
    finish: async () => {
      zip.end()
      if (failed) throw failed
      return new Blob(parts as BlobPart[], { type: 'application/zip' })
    },
    cancel: () => zip.terminate(),
  }
}

const CODECS: ReadonlyArray<[string, string]> = [
  ['vp09.00.51.08', 'V_VP9'],
  ['vp09.00.41.08', 'V_VP9'],
  ['vp8', 'V_VP8'],
]

/** Cómo comprime video este navegador, o null si no puede. */
export async function videoConfig(size: VideoSize, fps: number): Promise<{ config: VideoEncoderConfig; codec: string } | null> {
  if (typeof VideoEncoder === 'undefined') return null
  const bitrate = Math.round(Math.min(80e6, Math.max(6e6, size.width * size.height * fps * 0.25)))
  for (const [name, codec] of CODECS) {
    const config: VideoEncoderConfig = { codec: name, ...size, framerate: fps, bitrate, latencyMode: 'quality' }
    try {
      if ((await VideoEncoder.isConfigSupported(config)).supported) return { config, codec }
    } catch {
      // Un nombre que este navegador no conoce.
    }
  }
  return null
}

export function webmFilmSink(size: VideoSize, fps: number, how: { config: VideoEncoderConfig; codec: string }): FilmSink {
  const chunks: VideoChunk[] = []
  let failed: Error | null = null
  let n = 0
  const enc = new VideoEncoder({
    output: (c) => {
      const data = new Uint8Array(c.byteLength)
      c.copyTo(data)
      chunks.push({ data, key: c.type === 'key' })
    },
    error: (e) => (failed = e),
  })
  enc.configure(how.config)
  return {
    add: async (canvas) => {
      if (failed) throw failed
      const frame = new VideoFrame(canvas, { timestamp: Math.round((n * 1e6) / fps), duration: Math.round(1e6 / fps) })
      enc.encode(frame, { keyFrame: n % Math.max(1, Math.round(fps * 2)) === 0 })
      frame.close()
      n++
    },
    finish: async () => {
      await enc.flush()
      enc.close()
      if (failed) throw failed
      return new Blob(writeWebm(chunks, { codec: how.codec, ...size, fps }) as BlobPart[], { type: 'video/webm' })
    },
    cancel: () => enc.state !== 'closed' && enc.close(),
  }
}

export const FILM_EXT: Record<FilmFormat, string> = { webm: 'webm', gif: 'gif', png: 'zip' }

/** El destino que corresponde al formato; null si este navegador no lo puede escribir. */
export async function filmSink(format: FilmFormat, name: string, size: VideoSize, fps: number, frames: number): Promise<FilmSink | null> {
  if (format === 'png') return pngSink(name)
  if (format === 'gif') return gifSink(size, fps, frames)
  const how = await videoConfig(size, fps)
  return how && webmFilmSink(size, fps, how)
}
