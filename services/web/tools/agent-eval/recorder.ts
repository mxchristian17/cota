import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process'
import { existsSync } from 'node:fs'
import { rm } from 'node:fs/promises'

/**
 * Grabación de pantalla de la eval: un Xvfb propio (no toca el escritorio del usuario) y ffmpeg `x11grab` con el
 * cursor del sistema (`-draw_mouse 1`). Dos pasos para que la calidad no dependa de la CPU:
 * 1. captura en tiempo real sin pérdida y barata (`libx264rgb -qp 0 -preset ultrafast`, MKV temporal);
 * 2. al terminar el caso, codificación final MP4 H.264 (`libx264 -crf 18 -preset slow -pix_fmt yuv420p
 *    -movflags +faststart`, 30 fps constantes). Si se codificara `slow` en tiempo real, una CPU lenta perdería cuadros.
 */

export interface Size {
  width: number
  height: number
}

export interface EncodeOptions {
  fps: number
  crf: number
  preset: string
}

export const DEFAULT_ENCODE: EncodeOptions = { fps: 30, crf: 18, preset: 'slow' }
export const MIN_SIZE: Size = { width: 1920, height: 1080 }

/** `1920x1080` → tamaño (par, al menos 1920×1080: los videos son para marketing). */
export function parseSize(s: string): Size {
  const m = /^(\d{3,5})x(\d{3,5})$/.exec(s.trim())
  if (!m) throw new Error(`Invalid size "${s}": use WIDTHxHEIGHT, e.g. 1920x1080`)
  const size = { width: Number(m[1]), height: Number(m[2]) }
  if (size.width < MIN_SIZE.width || size.height < MIN_SIZE.height) throw new Error(`Size ${s} is below 1920x1080`)
  if (size.width % 2 || size.height % 2) throw new Error(`Size ${s} must have even numbers (H.264 with yuv420p)`)
  return size
}

export const sizeText = (s: Size): string => `${s.width}x${s.height}`

export function xvfbArgs(display: number, size: Size): string[] {
  return [`:${display}`, '-screen', '0', `${sizeText(size)}x24`, '-nolisten', 'tcp', '-dpi', '96']
}

/** Captura sin pérdida (rápida) de la pantalla virtual, con el cursor. */
export function captureArgs(display: number, size: Size, fps: number, out: string): string[] {
  return ['-y', '-loglevel', 'error', '-f', 'x11grab', '-draw_mouse', '1', '-framerate', String(fps), '-video_size', sizeText(size), '-i', `:${display}.0+0,0`, '-c:v', 'libx264rgb', '-qp', '0', '-preset', 'ultrafast', out]
}

/** Video final: H.264 de buena calidad, reproducible en cualquier lado y listo para la web. */
export function encodeArgs(input: string, out: string, enc: EncodeOptions = DEFAULT_ENCODE): string[] {
  return ['-y', '-loglevel', 'error', '-i', input, '-c:v', 'libx264', '-preset', enc.preset, '-crf', String(enc.crf), '-pix_fmt', 'yuv420p', '-r', String(enc.fps), '-fps_mode', 'cfr', '-movflags', '+faststart', '-an', out]
}

/** Miniatura JPEG chica (para el índice: ≤ 50 KB). */
export function thumbArgs(video: string, out: string, atSec: number): string[] {
  return ['-y', '-loglevel', 'error', '-ss', atSec.toFixed(2), '-i', video, '-frames:v', '1', '-vf', 'scale=480:-2', '-q:v', '6', out]
}

export function probeArgs(video: string): string[] {
  return ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', video]
}

/** Programas que hacen falta para grabar y el paquete de apt que los trae. */
export const DEPS: ReadonlyArray<{ bin: string; pkg: string }> = [
  { bin: 'Xvfb', pkg: 'xvfb' },
  { bin: 'ffmpeg', pkg: 'ffmpeg' },
  { bin: 'ffprobe', pkg: 'ffmpeg' },
  { bin: 'xdotool', pkg: 'xdotool' },
]

export interface DepsCheck {
  missing: string[]
  /** Qué instalar (null si no falta nada). */
  hint: string | null
}

/** Verifica los programas y que ffmpeg tenga `x11grab` y `libx264`. */
export async function checkDeps(run: (cmd: string, args: string[]) => Promise<string | null> = output): Promise<DepsCheck> {
  const missing: string[] = []
  for (const d of DEPS) if ((await run('which', [d.bin])) === null) missing.push(d.bin)
  if (!missing.includes('ffmpeg')) {
    const devices = (await run('ffmpeg', ['-hide_banner', '-devices'])) ?? ''
    const encoders = (await run('ffmpeg', ['-hide_banner', '-encoders'])) ?? ''
    if (!/x11grab/.test(devices)) missing.push('ffmpeg x11grab')
    if (!/libx264/.test(encoders)) missing.push('ffmpeg libx264')
  }
  const pkgs = [...new Set(DEPS.filter((d) => missing.includes(d.bin)).map((d) => d.pkg))]
  if (missing.some((m) => m.startsWith('ffmpeg ')) && !pkgs.includes('ffmpeg')) pkgs.push('ffmpeg')
  return { missing, hint: missing.length ? `sudo apt install ${pkgs.join(' ')}` : null }
}

/** Salida de un comando (null si no existe o falla). */
export function output(cmd: string, args: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    let out = ''
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'ignore'] })
    p.stdout?.on('data', (d: Buffer) => (out += d.toString()))
    p.on('error', () => resolve(null))
    p.on('close', (code) => resolve(code === 0 ? out : null))
  })
}

/** Corre un comando hasta el final; falla con su salida de error. */
export function runToEnd(cmd: string, args: string[], opts: SpawnOptions = {}): Promise<void> {
  return new Promise((resolve, reject) => {
    let err = ''
    const p = spawn(cmd, args, { ...opts, stdio: ['ignore', 'ignore', 'pipe'] })
    p.stderr?.on('data', (d: Buffer) => (err += d.toString()))
    p.on('error', reject)
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} exited with ${code}: ${err.trim().slice(-500)}`))))
  })
}

/** Primer número de pantalla libre desde `from` (sin lock de X ni socket). */
export function freeDisplay(from = 90, exists: (p: string) => boolean = existsSync): number {
  for (let n = from; n < from + 200; n++) if (!exists(`/tmp/.X${n}-lock`) && !exists(`/tmp/.X11-unix/X${n}`)) return n
  throw new Error('No free X display number')
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function waitFor(check: () => boolean, ms: number, what: string): Promise<void> {
  const end = Date.now() + ms
  while (!check()) {
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`)
    await sleep(50)
  }
}

function stopProcess(p: ChildProcess, signal: NodeJS.Signals = 'SIGTERM'): Promise<void> {
  if (p.exitCode !== null || p.signalCode !== null) return Promise.resolve()
  return new Promise((resolve) => {
    const t = setTimeout(() => p.kill('SIGKILL'), 5000)
    p.once('exit', () => {
      clearTimeout(t)
      resolve()
    })
    p.kill(signal)
  })
}

/** Pantalla virtual propia (Xvfb). */
export class VirtualDisplay {
  private constructor(
    readonly display: number,
    readonly size: Size,
    private readonly proc: ChildProcess,
  ) {}

  static async start(size: Size): Promise<VirtualDisplay> {
    const display = freeDisplay()
    const proc = spawn('Xvfb', xvfbArgs(display, size), { stdio: 'ignore' })
    let failed: Error | null = null
    proc.on('error', (e) => (failed = e))
    await waitFor(() => !!failed || proc.exitCode !== null || existsSync(`/tmp/.X11-unix/X${display}`), 10_000, `Xvfb :${display}`)
    if (failed || proc.exitCode !== null) throw new Error(`Xvfb :${display} did not start${failed ? `: ${(failed as Error).message}` : ''}`)
    return new VirtualDisplay(display, size, proc)
  }

  get env(): NodeJS.ProcessEnv {
    return { ...process.env, DISPLAY: `:${this.display}` }
  }

  stop(): Promise<void> {
    return stopProcess(this.proc)
  }
}

/** Una grabación: captura mientras corre el caso; `finish` codifica el MP4 final y borra la captura. */
export class ScreenRecording {
  private constructor(
    private readonly proc: ChildProcess,
    readonly raw: string,
    readonly startedAt: number,
  ) {}

  static async start(display: VirtualDisplay, raw: string, fps = DEFAULT_ENCODE.fps): Promise<ScreenRecording> {
    const proc = spawn('ffmpeg', captureArgs(display.display, display.size, fps, raw), { stdio: ['pipe', 'ignore', 'pipe'] })
    let err = ''
    proc.stderr?.on('data', (d: Buffer) => (err += d.toString()))
    await waitFor(() => proc.exitCode !== null || existsSync(raw), 10_000, 'ffmpeg to start capturing')
    if (proc.exitCode !== null) throw new Error(`ffmpeg could not capture the screen: ${err.trim().slice(-500)}`)
    return new ScreenRecording(proc, raw, Date.now())
  }

  private stoppedAfter: number | null = null

  /** Corta la captura (con `q`, para que el archivo cierre bien); devuelve los segundos grabados. */
  async stop(): Promise<number> {
    const seconds = (this.stoppedAfter ??= (Date.now() - this.startedAt) / 1000)
    if (this.proc.exitCode === null && this.proc.signalCode === null) {
      const done = new Promise<void>((r) => this.proc.once('exit', () => r()))
      this.proc.stdin?.end('q')
      await Promise.race([done, sleep(15_000)])
      await stopProcess(this.proc, 'SIGINT')
    }
    return seconds
  }

  /** MP4 final y miniatura; borra la captura sin pérdida. */
  async finish(mp4: string, enc: EncodeOptions, thumb?: { path: string; atSec: number }): Promise<void> {
    await this.stop()
    try {
      await runToEnd('ffmpeg', encodeArgs(this.raw, mp4, enc))
      if (thumb) await runToEnd('ffmpeg', thumbArgs(mp4, thumb.path, thumb.atSec)).catch(() => undefined)
    } finally {
      await rm(this.raw, { force: true })
    }
  }

  /** Descarta todo (una guarda vio una key o un email). */
  async discard(): Promise<void> {
    await this.stop()
    await rm(this.raw, { force: true })
  }
}

/** Duración de un video en segundos (ffprobe). */
export async function videoSeconds(path: string, run: (cmd: string, args: string[]) => Promise<string | null> = output): Promise<number> {
  const out = await run('ffprobe', probeArgs(path))
  const n = Number(out?.trim())
  return Number.isFinite(n) ? n : 0
}
