import { spawn } from 'node:child_process'
import type { Size } from './recorder'

/**
 * El puntero del sistema en la pantalla virtual, con `xdotool`: los clics de Playwright no lo mueven, y en el video
 * tiene que verse el cursor yendo al panel, a *Send* o a *Run*. Movimientos suaves (aceleración y frenado), en un
 * solo proceso por movimiento.
 */

export interface Point {
  x: number
  y: number
}

/** Qué hace el "usuario" en el video. Con grabación es `XdoPointer`; sin grabación, el mouse de Playwright. */
export interface Pointer {
  moveTo: (p: Point) => Promise<void>
  click: (p: Point) => Promise<void>
  /** Arrastre con un botón (1 izquierdo, 2 central, 3 derecho), p. ej. el derecho orbita la vista. */
  drag: (from: Point, to: Point, button: 1 | 2 | 3) => Promise<void>
}

const ease = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)

/** Puntos de un movimiento suave de `from` a `to` (sin repetir el de partida). */
export function easePath(from: Point, to: Point, steps: number): Point[] {
  const n = Math.max(1, Math.round(steps))
  return Array.from({ length: n }, (_, i) => {
    const t = ease((i + 1) / n)
    return { x: Math.round(from.x + (to.x - from.x) * t), y: Math.round(from.y + (to.y - from.y) * t) }
  })
}

/** Pasos de un movimiento según la distancia (más lejos, más largo; entre 0,25 y 0,9 s a 60 pasos por segundo). */
export function stepsFor(from: Point, to: Point): number {
  const d = Math.hypot(to.x - from.x, to.y - from.y)
  return Math.round(Math.min(54, Math.max(15, d / 25)))
}

/** Argumentos de `xdotool` para recorrer los puntos (encadenados con `sleep`). */
export function moveArgs(path: readonly Point[], stepSec = 1 / 60): string[] {
  return path.flatMap((p, i) => ['mousemove', String(p.x), String(p.y), ...(i < path.length - 1 ? ['sleep', stepSec.toFixed(3)] : [])])
}

export type Exec = (args: string[]) => Promise<string>

export class XdoPointer implements Pointer {
  private at: Point | null = null

  constructor(private readonly exec: Exec) {}

  /** `xdotool` en la pantalla virtual `env.DISPLAY`. */
  static forDisplay(env: NodeJS.ProcessEnv): XdoPointer {
    return new XdoPointer(
      (args) =>
        new Promise((resolve, reject) => {
          let out = ''
          const p = spawn('xdotool', args, { env, stdio: ['ignore', 'pipe', 'pipe'] })
          p.stdout.on('data', (d: Buffer) => (out += d.toString()))
          p.on('error', reject)
          p.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(`xdotool ${args[0]} exited with ${code}`))))
        }),
    )
  }

  async position(): Promise<Point> {
    if (this.at) return this.at
    const out = await this.exec(['getmouselocation', '--shell'])
    const n = (k: string) => Number(new RegExp(`^${k}=(\\d+)`, 'm').exec(out)?.[1] ?? 0)
    return (this.at = { x: n('X'), y: n('Y') })
  }

  async moveTo(p: Point): Promise<void> {
    const from = await this.position()
    await this.exec(moveArgs(easePath(from, p, stepsFor(from, p))))
    this.at = { ...p }
  }

  async click(p: Point): Promise<void> {
    await this.moveTo(p)
    await this.exec(['sleep', '0.12', 'click', '1'])
  }

  /** Doble clic (con el botón central, la app encuadra todo el dibujo). */
  async doubleClick(p: Point, button: 1 | 2 | 3 = 1): Promise<void> {
    await this.moveTo(p)
    await this.exec(['sleep', '0.1', 'click', '--repeat', '2', '--delay', '120', String(button)])
  }

  async drag(from: Point, to: Point, button: 1 | 2 | 3): Promise<void> {
    await this.moveTo(from)
    await this.exec(['mousedown', String(button)])
    // Lento a propósito: es el gesto final del video.
    await this.exec(moveArgs(easePath(from, to, 90), 1 / 45))
    await this.exec(['mouseup', String(button)])
    this.at = { ...to }
  }

  /** Lleva la ventana del navegador a la pantalla entera (sin gestor de ventanas, Chromium queda 1 px corto). */
  async fitWindow(size: Size, windowClass = 'chrom'): Promise<void> {
    const ids = (await this.exec(['search', '--onlyvisible', '--class', windowClass])).split(/\s+/).filter(Boolean)
    for (const id of ids) await this.exec(['windowsize', id, String(size.width), String(size.height), 'windowmove', id, '0', '0'])
  }
}
