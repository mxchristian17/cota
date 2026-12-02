import { existsSync } from 'node:fs'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { captureArgs, checkDeps, DEFAULT_ENCODE, encodeArgs, freeDisplay, output, parseSize, probeArgs, runToEnd, ScreenRecording, sizeText, thumbArgs, videoSeconds, VirtualDisplay, xvfbArgs } from './recorder'

describe('Grabador: argumentos', () => {
  it('tamaño: al menos 1920×1080 y par', () => {
    expect(parseSize('1920x1080')).toEqual({ width: 1920, height: 1080 })
    expect(sizeText(parseSize(' 2560x1440 '))).toBe('2560x1440')
    expect(() => parseSize('1280x720')).toThrow('below 1920x1080')
    expect(() => parseSize('1921x1081')).toThrow('even numbers')
    expect(() => parseSize('big')).toThrow('Invalid size')
  })

  it('Xvfb propio y captura x11grab con el cursor, sin pérdida', () => {
    expect(xvfbArgs(93, { width: 1920, height: 1080 })).toEqual([':93', '-screen', '0', '1920x1080x24', '-nolisten', 'tcp', '-dpi', '96'])
    const cap = captureArgs(93, { width: 1920, height: 1080 }, 30, '/tmp/x.mkv')
    expect(cap.join(' ')).toContain('-f x11grab -draw_mouse 1 -framerate 30 -video_size 1920x1080 -i :93.0+0,0 -c:v libx264rgb -qp 0 -preset ultrafast /tmp/x.mkv')
  })

  it('MP4 final H.264 CRF 18 slow yuv420p faststart a 30 fps, miniatura y duración', () => {
    expect(encodeArgs('in.mkv', 'out.mp4').join(' ')).toBe('-y -loglevel error -i in.mkv -c:v libx264 -preset slow -crf 18 -pix_fmt yuv420p -r 30 -fps_mode cfr -movflags +faststart -an out.mp4')
    expect(encodeArgs('a', 'b', { ...DEFAULT_ENCODE, crf: 22 })).toContain('22')
    expect(thumbArgs('v.mp4', 't.jpg', 12.345).join(' ')).toBe('-y -loglevel error -ss 12.35 -i v.mp4 -frames:v 1 -vf scale=480:-2 -q:v 6 t.jpg')
    expect(probeArgs('v.mp4').at(-1)).toBe('v.mp4')
  })

  it('pantalla libre: salta las que tienen lock o socket', () => {
    const taken = new Set(['/tmp/.X90-lock', '/tmp/.X11-unix/X91'])
    expect(freeDisplay(90, (p) => taken.has(p))).toBe(92)
    expect(() => freeDisplay(90, () => true)).toThrow('No free X display')
  })

  it('dependencias: lo que falta y el apt install que lo trae', async () => {
    const none = async (cmd: string, args: string[]) => (cmd === 'which' && args[0] === 'xdotool' ? null : cmd === 'ffmpeg' ? (args[1] === '-devices' ? 'x11grab' : 'h264') : '/usr/bin/x')
    expect(await checkDeps(none)).toEqual({ missing: ['xdotool', 'ffmpeg libx264'], hint: 'sudo apt install xdotool ffmpeg' })
    const all = async (cmd: string, args: string[]) => (cmd === 'ffmpeg' ? (args[1] === '-devices' ? ' D  x11grab' : ' V libx264') : '/usr/bin/x')
    expect(await checkDeps(all)).toEqual({ missing: [], hint: null })
    const noFfmpeg = async (cmd: string, args: string[]) => (cmd === 'which' && args[0].startsWith('ff') ? null : '/usr/bin/x')
    expect((await checkDeps(noFfmpeg)).hint).toBe('sudo apt install ffmpeg')
  })

  it('comandos: salida, error y fin', async () => {
    expect(await output('node', ['-e', 'process.stdout.write("hi")'])).toBe('hi')
    expect(await output('node', ['-e', 'process.exit(3)'])).toBeNull()
    expect(await output('no-such-command-xyz', [])).toBeNull()
    await expect(runToEnd('node', ['-e', 'process.stderr.write("bad"); process.exit(2)'])).rejects.toThrow('node exited with 2: bad')
    await expect(runToEnd('node', ['-e', '0'])).resolves.toBeUndefined()
    expect(await videoSeconds('x', async () => '12.5\n')).toBe(12.5)
    expect(await videoSeconds('x', async () => null)).toBe(0)
  })
})

/** De punta a punta con Xvfb y ffmpeg reales: sólo en una máquina que los tenga (no en CI). */
const real = !process.env.CI && existsSync('/usr/bin/Xvfb') && !!(await output('which', ['ffmpeg']))

describe.runIf(real)('Grabador real (Xvfb + ffmpeg)', () => {
  let dir = ''
  afterEach(async () => dir && rm(dir, { recursive: true, force: true }))

  it('graba la pantalla virtual y deja un MP4 1080p con miniatura; descartar no deja nada', async () => {
    dir = await mkdtemp(join(tmpdir(), 'rec-'))
    const display = await VirtualDisplay.start({ width: 1920, height: 1080 })
    try {
      expect(display.env.DISPLAY).toBe(`:${display.display}`)
      const rec = await ScreenRecording.start(display, join(dir, 'raw.mkv'))
      await new Promise((r) => setTimeout(r, 1200))
      await rec.finish(join(dir, 'out.mp4'), { ...DEFAULT_ENCODE, preset: 'ultrafast' }, { path: join(dir, 't.jpg'), atSec: 0.5 })
      expect(existsSync(join(dir, 'raw.mkv'))).toBe(false)
      expect((await stat(join(dir, 'out.mp4'))).size).toBeGreaterThan(0)
      expect((await stat(join(dir, 't.jpg'))).size).toBeLessThan(50 * 1024)
      expect(await videoSeconds(join(dir, 'out.mp4'))).toBeGreaterThan(0.5)
      const dropped = await ScreenRecording.start(display, join(dir, 'raw2.mkv'))
      await dropped.discard()
      expect(existsSync(join(dir, 'raw2.mkv'))).toBe(false)
    } finally {
      await display.stop()
    }
  }, 60_000)
})
