import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, type BrowserContext, type Locator, type Page, type Route } from '@playwright/test'
import type { DocumentData } from '../../src/core/document/types'
import type { ProviderId } from '../../src/agent/providers'
import type { ApplyMode } from '../../src/agent/loop'
import { AGENT_STORAGE } from '../../src/agent/storage'
import { DB_NAME, STORE } from '../../src/core/io/idb'
import { PREFS_KEY } from '../../src/core/ui/prefs'
import { GUARD_BINDING, GUARD_SCAN, GUARD_SCRIPT, type ScreenGuard } from './screenGuards'
import type { Size, VirtualDisplay } from './recorder'
import { XdoPointer, type Point, type Pointer } from './xdo'

/**
 * Un caso de la eval en la app real (build de producción servido por `vite preview`), en Chromium:
 * - con grabación: *headed* en el Xvfb propio, en modo kiosco, sin la barra de automatización, DPR 1, y el "usuario"
 *   mueve el puntero del sistema con xdotool;
 * - sin grabación (replay sin `--record`): *headless*, con el mouse de Playwright.
 * Perfil temporal: la key y la decisión de guardarla se escriben antes de cargar la app (el diálogo no aparece y la
 * key nunca se ve); el perfil se borra al cerrar. Las llamadas al modelo pasan por `ModelGate` (el runner las
 * reenvía, las contesta desde un cassette o las frena).
 */

export interface ModelGate {
  /** URL que se intercepta (la del proveedor o `/api/agent/step`). */
  pattern: string | RegExp
  handle: (route: Route) => Promise<void>
  /** Motivo para frenar el turno (tope de llamadas, cuota, espera larga) o null. */
  stopReason: () => string | null
  /** El turno ya se frenó en la app: los pedidos retenidos pueden cortarse. */
  release: () => void
}

export interface ServerLogin {
  email: string
  password: string
  ai: { provider: string; api_base: string | null; model: string; api_key: string }
}

export interface SessionConfig {
  url: string
  size: Size
  display: VirtualDisplay | null
  chrome?: string
  agent: { provider: ProviderId; model: string; baseUrl?: string; mode: ApplyMode }
  /** Key para la app (modo navegador o la de mentira del replay); nunca se escribe en pantalla. */
  key?: string
  /** Modo servidor: usuario sintético y configuración de IA del backend. */
  server?: ServerLogin
  gate: ModelGate
  guard: ScreenGuard
}

/** Cómo terminó el turno: `done` o el motivo por el que se frenó. */
export type TurnEnd = 'done' | 'guard' | 'timeout' | string

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Argumentos de Chromium: kiosco a pantalla completa en la pantalla virtual, sin carteles ni restauración. */
export function chromeArgs(size: Size, headed: boolean): string[] {
  // GL por software (Xvfb no tiene GPU) y sin el tráfico de fondo del navegador (sincronización, autocompletar…).
  const gl = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-networking', '--disable-component-update', '--disable-sync', '--disable-features=AutofillServerCommunication,OptimizationHints']
  if (!headed) return gl
  return [
    '--kiosk',
    `--window-size=${size.width},${size.height}`,
    '--window-position=0,0',
    '--force-device-scale-factor=1',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-infobars',
    '--hide-crash-restore-bubble',
    '--disable-translate',
    '--password-store=basic',
    ...gl,
  ]
}

/** Lo que se escribe en el perfil antes de cargar la app (en la página, sin pasar por la pantalla). */
export interface ProfileSeed {
  local: Record<string, string>
  idb?: { db: string; store: string; key: string; value: Record<string, string> }
}

export function profileSeed(cfg: Pick<SessionConfig, 'agent' | 'key'>, now = Date.now()): ProfileSeed {
  const { provider, model, baseUrl, mode } = cfg.agent
  return {
    local: {
      [AGENT_STORAGE.settings]: JSON.stringify({ provider, model, baseUrl: baseUrl ?? '', mode }),
      [AGENT_STORAGE.keyDecision]: JSON.stringify('remember'),
      // Panel abierto, pestaña lateral y email de la cuenta ocultos; la marca de tiempo gana sobre la de la cuenta.
      [PREFS_KEY]: JSON.stringify({ agentOpen: true, hideAccount: true, savedAt: now }),
    },
    ...(cfg.key ? { idb: { db: DB_NAME, store: STORE, key: AGENT_STORAGE.keys, value: { [provider]: cfg.key } } } : {}),
  }
}

/** Corre en la página: localStorage e IndexedDB del perfil temporal. */
async function applyProfileSeed(seed: ProfileSeed): Promise<void> {
  for (const [k, v] of Object.entries(seed.local)) localStorage.setItem(k, v)
  const idb = seed.idb
  if (!idb) return
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.open(idb.db, 1)
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(idb.store)) req.result.createObjectStore(idb.store)
    }
    req.onerror = () => reject(req.error)
    req.onsuccess = () => {
      const tx = req.result.transaction(idb.store, 'readwrite')
      tx.objectStore(idb.store).put(idb.value, idb.key)
      tx.oncomplete = () => {
        req.result.close()
        resolve()
      }
      tx.onerror = () => reject(tx.error)
    }
  })
}

/** Mouse de Playwright (sin grabación no hace falta mover el puntero del sistema). */
export class PagePointer implements Pointer {
  constructor(private readonly page: Page) {}
  moveTo = (p: Point) => this.page.mouse.move(p.x, p.y, { steps: 8 })
  click = (p: Point) => this.page.mouse.click(p.x, p.y)
  async drag(from: Point, to: Point, button: 1 | 2 | 3): Promise<void> {
    const b = button === 1 ? 'left' : button === 2 ? 'middle' : 'right'
    await this.page.mouse.move(from.x, from.y)
    await this.page.mouse.down({ button: b })
    await this.page.mouse.move(to.x, to.y, { steps: 30 })
    await this.page.mouse.up({ button: b })
  }
}

async function center(l: Locator): Promise<Point> {
  const box = await l.boundingBox()
  if (!box) throw new Error('element is not on screen')
  return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) }
}

const visible = (l: Locator): Promise<boolean> => l.isVisible().catch(() => false)

export class BrowserSession {
  private constructor(
    private readonly cfg: SessionConfig,
    private readonly ctx: BrowserContext,
    readonly page: Page,
    private readonly profile: string,
    private readonly pointer: Pointer,
  ) {}

  static async open(cfg: SessionConfig): Promise<BrowserSession> {
    const profile = await mkdtemp(join(tmpdir(), 'cota-eval-profile-'))
    const headed = !!cfg.display
    let ctx: BrowserContext | null = null
    try {
      ctx = await chromium.launchPersistentContext(profile, {
        headless: !headed,
        ...(cfg.chrome ? { executablePath: cfg.chrome } : {}),
        ...(cfg.display ? { env: cfg.display.env } : {}),
        viewport: headed ? null : { width: cfg.size.width, height: cfg.size.height },
        colorScheme: 'dark',
        locale: 'en-US',
        args: chromeArgs(cfg.size, headed),
        ignoreDefaultArgs: ['--enable-automation'],
      })
      await ctx.exposeBinding(GUARD_BINDING, (_src, text: string) => void cfg.guard.check(String(text)))
      await ctx.addInitScript(GUARD_SCRIPT)
      await ctx.route(cfg.gate.pattern, (r) => cfg.gate.handle(r))
      if (cfg.server) await serverLogin(ctx, cfg.url, cfg.server)
      const page = ctx.pages()[0] ?? (await ctx.newPage())
      await page.goto(cfg.url)
      await page.evaluate(applyProfileSeed, profileSeed(cfg))
      await page.reload()
      await page.getByTestId('command-input').waitFor({ timeout: 60_000 })
      let pointer: Pointer = new PagePointer(page)
      if (cfg.display) {
        const xdo = XdoPointer.forDisplay(cfg.display.env)
        await xdo.fitWindow(cfg.size)
        // Arranca fuera del área de trabajo, abajo a la derecha del dibujo.
        await xdo.moveTo({ x: Math.round(cfg.size.width * 0.45), y: Math.round(cfg.size.height * 0.6) })
        pointer = xdo
      }
      const s = new BrowserSession(cfg, ctx, page, profile, pointer)
      await s.ensurePanel()
      return s
    } catch (err) {
      await ctx?.close().catch(() => undefined)
      await rm(profile, { recursive: true, force: true })
      throw err
    }
  }

  private async ensurePanel(): Promise<void> {
    const panel = this.page.getByTestId('agent-panel')
    if (await visible(panel)) return
    await this.page.getByTestId('agent-tab').click()
    await panel.waitFor({ timeout: 10_000 })
  }

  /** Abre el dibujo inicial del caso (antes de grabar) y lo encuadra. */
  async openSeed(name: string, data: DocumentData): Promise<void> {
    const input = this.page.getByTestId('command-input')
    const chooser = this.page.waitForEvent('filechooser', { timeout: 20_000 })
    await input.fill('OPEN')
    await input.press('Enter')
    await (await chooser).setFiles({ name, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) })
    await this.page.locator('.cmd-output').getByText(`Opened "${name}"`).first().waitFor({ timeout: 30_000 })
    if (data.entities.length) {
      await input.fill('ZOOM')
      await input.press('Enter')
      await input.fill('E')
      await input.press('Enter')
    }
    await input.press('Escape')
  }

  /** Texto visible de toda la pantalla (barrido completo de las guardas). */
  async scanScreen(): Promise<string> {
    return this.page.evaluate((fn) => ((window as unknown as Record<string, () => string>)[fn]?.() ?? ''), GUARD_SCAN)
  }

  async brand(): Promise<string> {
    return (await this.page.title()).split(/\s+[—-]\s+/)[0]?.trim() ?? ''
  }

  /** El turno del caso como lo haría una persona: escribe el pedido, *Send*, *Run* en cada lote; frena si hace falta. */
  async playTurn(prompt: string, timeoutMs: number): Promise<TurnEnd> {
    const t = (id: string) => this.page.getByTestId(id)
    await this.pointer.click(await center(t('agent-input')))
    await this.page.keyboard.type(prompt, { delay: 35 })
    await sleep(500)
    await this.pointer.click(await center(t('agent-send')))
    await t('agent-stop')
      .waitFor({ timeout: 15_000 })
      .catch(() => undefined)
    const deadline = Date.now() + timeoutMs
    let stopped: string | null = null
    for (;;) {
      if (this.cfg.guard.fatal) return 'guard'
      const reason: string | null = stopped ? null : (this.cfg.gate.stopReason() ?? (Date.now() > deadline ? 'timeout' : null))
      if (reason) {
        stopped = reason
        if (await visible(t('agent-stop'))) await this.pointer.click(await center(t('agent-stop')))
        this.cfg.gate.release()
      } else if (!stopped && (await visible(t('agent-approve')))) {
        await sleep(1500) // que se lea el lote
        if (await visible(t('agent-accept'))) await this.pointer.click(await center(t('agent-accept')))
        await t('agent-approve')
          .waitFor({ state: 'hidden', timeout: 10_000 })
          .catch(() => undefined)
      }
      if (!(await visible(t('agent-stop')))) return stopped ?? 'done'
      await sleep(250)
    }
  }

  /** Cierre del video: encuadra todo (doble clic central) y, en 3D, una órbita lenta (botón derecho) y vuelve a encuadrar. */
  async endScene(orbit: boolean): Promise<void> {
    const vp = this.page.locator('.viewport canvas').first()
    if (!(await visible(vp))) return
    const c = await center(vp)
    const fit = async () => {
      if (this.pointer instanceof XdoPointer) await this.pointer.doubleClick(c, 2)
      else await this.page.mouse.dblclick(c.x, c.y, { button: 'middle' })
      await sleep(900)
    }
    await sleep(800)
    await fit()
    if (orbit) {
      await this.pointer.drag({ x: c.x - 120, y: c.y + 130 }, { x: c.x + 140, y: c.y - 110 }, 3)
      await sleep(500)
      await fit()
    }
    await sleep(1200)
  }

  async close(): Promise<void> {
    await this.ctx.close().catch(() => undefined)
    await rm(this.profile, { recursive: true, force: true })
  }
}

/** Modo servidor: crea el usuario sintético, inicia sesión (la cookie queda en el contexto) y guarda la config de IA. */
async function serverLogin(ctx: BrowserContext, url: string, s: ServerLogin): Promise<void> {
  const api = (p: string) => new URL(`api${p}`, url).href
  const reg = await ctx.request.post(api('/auth/register'), { data: { email: s.email, password: s.password } })
  if (!reg.ok() && reg.status() !== 409) throw new Error(`Server mode: could not create the synthetic user (${reg.status()}). Is the local backend up with registration open?`)
  const login = await ctx.request.post(api('/auth/login'), { data: { email: s.email, password: s.password } })
  if (!login.ok()) throw new Error(`Server mode: login failed (${login.status()})`)
  const cfg = await ctx.request.put(api('/ai/config'), { data: s.ai })
  if (!cfg.ok()) throw new Error(`Server mode: the backend refused the AI config (${cfg.status()}). Add the base URL to AI_ALLOWED_BASE_URLS.`)
}
