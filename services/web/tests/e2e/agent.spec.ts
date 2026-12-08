import { devices, expect, test, type Page } from '@playwright/test'
import { parseTrace, replayInPage } from '../../tools/replay-traceback.mjs'

// El panel abre solo en la primera visita en pantallas anchas (≥ 1680 px, propuesta de interfaz 2026-11-17): estas
// pruebas usan una ventana ancha; la última describe la ventana angosta, donde arranca cerrado.
test.use({ viewport: { width: 1800, height: 1000 } })

const st = <T,>(page: Page, js: string) => page.evaluate((c) => new Function('s', c)((window as any).__cotaStore.getState()), js) as Promise<T>

/** Proveedor simulado (API de Anthropic): respuestas guionadas, nunca una key ni un servicio real. */
async function fakeProvider(page: Page, replies: unknown[]) {
  const bodies: string[] = []
  await page.route('https://api.anthropic.com/v1/messages', async (route) => {
    bodies.push(route.request().postData() ?? '')
    const body = replies.shift() ?? { content: [{ type: 'text', text: 'Done.' }], usage: { input_tokens: 10, output_tokens: 2 } }
    await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) })
  })
  return bodies
}

const plate = {
  content: [
    { type: 'text', text: 'I will draw the plate and a hole.' },
    { type: 'tool_use', id: 't1', name: 'run_commands', input: { script: 'RECTANGLE 0,0 @100,60\nCIRCLE 50,30 4' } },
  ],
  usage: { input_tokens: 4000, output_tokens: 60 },
}

test.describe('Cota agent panel (browser mode, own API key)', () => {
  test('DeepSeek is a provider of its own: its model and where to get the key', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByTestId('agent-settings')).toBeVisible()
    await page.getByTestId('agent-provider').selectOption('deepseek')
    await expect(page.getByTestId('agent-model')).toHaveValue('deepseek-flash')
    await expect(page.getByTestId('agent-key-note')).toContainText('DeepSeek')
    await expect(page.getByTestId('agent-key-note').getByRole('link', { name: 'Get a key' })).toHaveAttribute('href', 'https://platform.deepseek.com/api_keys')
    await expect(page.getByTestId('agent-provider-note')).toHaveCount(0)
  })

  test('Kimi and GLM presets: free GLM model by default, the CORS note, no base URL field, and the call goes to Z.ai', async ({ page }) => {
    const calls: string[] = []
    await page.route('https://api.z.ai/**', async (route) => {
      calls.push(route.request().url())
      await route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify({ choices: [{ message: { content: 'Hello from GLM.' } }], usage: { prompt_tokens: 900, completion_tokens: 5 } }) })
    })
    await page.goto('/')
    await expect(page.getByTestId('agent-settings')).toBeVisible()
    await page.getByTestId('agent-provider').selectOption('kimi')
    await expect(page.getByTestId('agent-model')).toHaveValue('kimi-k3')
    await expect(page.getByTestId('agent-key-note').getByRole('link', { name: 'Get a key' })).toHaveAttribute('href', 'https://platform.kimi.ai/console/api-keys')
    await page.getByTestId('agent-provider').selectOption('glm')
    await expect(page.getByTestId('agent-model')).toHaveValue('glm-4.7-flash')
    await expect(page.getByTestId('agent-key-note').getByRole('link', { name: 'Get a key' })).toHaveAttribute('href', 'https://z.ai/manage-apikey/apikey-list')
    await expect(page.getByTestId('agent-provider-note')).toContainText('server mode or OpenRouter')
    await expect(page.getByTestId('agent-base')).toHaveCount(0)
    await page.getByTestId('agent-key').fill('zai-test-key')
    await page.getByTestId('agent-save').click()
    await page.getByTestId('agent-key-session').click()
    await page.getByTestId('agent-input').fill('Say hello')
    await page.getByTestId('agent-send').click()
    await expect(page.getByTestId('agent-feed')).toContainText('Hello from GLM.')
    expect(calls).toEqual(['https://api.z.ai/api/paas/v4/chat/completions'])
  })

  test('first key asks once whether to remember it; asks before running; the conversation survives a reload', async ({ page }) => {
    const bodies = await fakeProvider(page, [
      plate,
      { content: [{ type: 'text', text: 'Plate 100×60 with a Ø8 hole in the middle.' }], usage: { input_tokens: 4300, output_tokens: 20 } },
    ])
    await page.goto('/')
    const input = page.getByTestId('command-input')
    await expect(input).toBeVisible()
    await expect(page.getByTestId('agent-panel')).toBeVisible() // abierto desde la primera visita
    await expect(page.getByTestId('agent-panel')).toBeVisible()
    await page.getByTestId('agent-key').fill('sk-test-not-a-real-key')
    await page.getByTestId('agent-save').click()
    await expect(page.getByTestId('agent-key-decision')).toBeVisible()
    await page.getByTestId('agent-key-session').click()
    await expect(page.getByTestId('agent-settings')).toHaveCount(0)
    await page.getByTestId('agent-input').fill('A 100x60 plate with a hole of 8 mm in the middle')
    await page.getByTestId('agent-send').click()
    // Modo preguntar (por defecto): el lote se muestra y corre al aprobarlo.
    await expect(page.getByTestId('agent-approve')).toContainText('CIRCLE 50,30 4')
    // La vista previa corre sobre una copia del dibujo: se mira el dibujo cuando terminó.
    await expect(page.getByTestId('agent-preview')).toContainText('Preview:')
    expect(await st<number>(page, 'return s.doc.entities.length')).toBe(0)
    await page.getByTestId('agent-accept').click()
    await expect(page.getByTestId('agent-feed')).toContainText('Plate 100×60 with a Ø8 hole in the middle.')
    expect(await st<number>(page, "return s.doc.entities.filter((e) => e.type === 'CIRCLE').length")).toBe(1)
    // El modelo recibió las herramientas, el resultado del lote y la key sólo en la cabecera.
    expect(JSON.parse(bodies[0]).tools.map((t: { name: string }) => t.name)).toContain('run_commands')
    expect(bodies[1]).toContain('CIRCLE center 50,30,0 r 4')
    await expect(page.getByTestId('agent-meter')).toContainText('Context 2%')
    // Recargar: la conversación sigue (IndexedDB); la key de "sólo esta sesión" no, y la decisión no se vuelve a preguntar.
    await page.reload()
    await expect(input).toBeVisible()
    await expect(page.getByTestId('agent-panel')).toBeVisible() // abierto desde la primera visita
    await expect(page.getByTestId('agent-feed')).toContainText('Plate 100×60 with a Ø8 hole in the middle.')
    await expect(page.getByTestId('agent-settings')).toBeVisible()
    await page.getByTestId('agent-key').fill('sk-test-2')
    await page.getByTestId('agent-save').click()
    await expect(page.getByTestId('agent-key-decision')).toHaveCount(0)
    await expect(page.getByTestId('agent-settings')).toHaveCount(0)
  })

  test('rejected script does not run; automatic mode runs it; COMPACT summarizes the conversation', async ({ page }) => {
    await fakeProvider(page, [
      plate,
      { content: [{ type: 'text', text: 'Ok, tell me what to change.' }], usage: { input_tokens: 10, output_tokens: 2 } },
      plate,
      { content: [{ type: 'text', text: 'Done.' }], usage: { input_tokens: 10, output_tokens: 2 } },
      { content: [{ type: 'text', text: 'Summary: plate and hole built.' }], usage: { input_tokens: 10, output_tokens: 2 } },
    ])
    await page.goto('/')
    const input = page.getByTestId('command-input')
    await expect(input).toBeVisible()
    await expect(page.getByTestId('agent-panel')).toBeVisible() // abierto desde la primera visita
    await page.getByTestId('agent-key').fill('sk-test')
    await page.getByTestId('agent-save').click()
    await page.getByTestId('agent-key-remember').click()
    await page.getByTestId('agent-input').fill('plate')
    await page.getByTestId('agent-send').click()
    await page.getByTestId('agent-reject').click()
    await expect(page.getByTestId('agent-feed')).toContainText('Ok, tell me what to change.')
    expect(await st<number>(page, 'return s.doc.entities.length')).toBe(0)
    await page.getByTestId('agent-mode').selectOption('auto')
    await page.getByTestId('agent-input').fill('plate, go ahead')
    await page.getByTestId('agent-send').click()
    await expect(page.getByTestId('agent-feed')).toContainText('Done.')
    expect(await st<number>(page, "return s.doc.entities.filter((e) => e.type === 'CIRCLE').length")).toBe(1)
    // Un solo paso de deshacer para el lote del agente.
    await input.fill('U')
    await input.press('Enter')
    await expect.poll(() => st<number>(page, 'return s.doc.entities.length')).toBe(0)
    await input.fill('COMPACT')
    await input.press('Enter')
    await expect(page.getByTestId('agent-feed')).toContainText('Summary: plate and hole built.')
  })

  test('an invalid key says so and leads to the key field; the message is kept for the next try', async ({ page }) => {
    await page.route('https://api.anthropic.com/v1/messages', (route) =>
      route.fulfill({ status: 401, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ error: { message: 'invalid x-api-key' } }) }),
    )
    await page.goto('/')
    await page.getByTestId('agent-key').fill('sk-wrong')
    await page.getByTestId('agent-save').click()
    await page.getByTestId('agent-key-session').click()
    await page.getByTestId('agent-input').fill('plate')
    await page.getByTestId('agent-send').click()
    const err = page.getByTestId('agent-error')
    await expect(err).toContainText('The provider rejected the API key.')
    await expect(err).toContainText('Check the key in the agent settings')
    await page.getByTestId('agent-error-settings').click()
    await expect(page.getByTestId('agent-key')).toBeFocused()
  })

  test('at the step limit the turn pauses and Continue resumes it without a new message', async ({ page }) => {
    const look = { content: [{ type: 'tool_use', id: 'g', name: 'get_drawing', input: {} }], usage: { input_tokens: 50, output_tokens: 5 } }
    const bodies = await fakeProvider(page, [...Array.from({ length: 30 }, () => look), { content: [{ type: 'text', text: 'All checked.' }], usage: { input_tokens: 60, output_tokens: 5 } }])
    await page.goto('/')
    await page.getByTestId('agent-key').fill('sk-test')
    await page.getByTestId('agent-save').click()
    await page.getByTestId('agent-key-session').click()
    await page.getByTestId('agent-mode').selectOption('auto')
    await page.getByTestId('agent-input').fill('look around')
    await page.getByTestId('agent-send').click()
    await expect(page.getByTestId('agent-error')).toContainText('Paused after 30 steps.')
    await page.getByTestId('agent-continue').click()
    await expect(page.getByTestId('agent-feed')).toContainText('All checked.')
    expect(bodies).toHaveLength(31)
    // Continue no agrega un mensaje del usuario: la última llamada sigue desde los resultados de las herramientas.
    const last = JSON.parse(bodies[30]) as { messages: Array<{ role: string; content: unknown }> }
    expect(last.messages.filter((m) => m.role === 'user' && typeof m.content === 'string')).toHaveLength(1)
  })

  test('PROMPT opens the agent panel with the request written in the message box', async ({ page }) => {
    await page.goto('/')
    await page.getByTestId('agent-close').click()
    await expect(page.getByTestId('agent-panel')).toBeHidden()
    const input = page.getByTestId('command-input')
    await input.fill('PROMPT')
    await input.press('Enter')
    await input.fill('a plate with four holes')
    await input.press('Enter')
    await expect(page.getByTestId('agent-panel')).toBeVisible()
    await expect(page.getByTestId('agent-input')).toHaveValue('a plate with four holes')
    await expect(page.getByTestId('agent-input')).toBeFocused()
  })

  test('after a batch the agent and the panel get its geometry warnings, and what is left at the end of the turn', async ({ page }) => {
    await fakeProvider(page, [
      {
        content: [{ type: 'tool_use', id: 't1', name: 'run_commands', input: { script: 'CIRCLE 50,30 4\nCIRCLE 50,30 4' } }],
        usage: { input_tokens: 4000, output_tokens: 30 },
      },
      { content: [{ type: 'text', text: 'Done.' }], usage: { input_tokens: 10, output_tokens: 2 } },
    ])
    await page.goto('/')
    await expect(page.getByTestId('agent-panel')).toBeVisible()
    await page.getByTestId('agent-key').fill('sk-test')
    await page.getByTestId('agent-save').click()
    await page.getByTestId('agent-key-remember').click()
    await page.getByTestId('agent-mode').selectOption('auto')
    await page.getByTestId('agent-input').fill('one hole')
    await page.getByTestId('agent-send').click()
    await expect(page.getByTestId('agent-feed')).toContainText('Done.')
    const checks = page.getByTestId('agent-check')
    await expect(checks).toHaveCount(2)
    await expect(checks.first()).toContainText('Geometry warnings')
    await expect(checks.first()).toContainText('exact duplicate')
    await expect(checks.last()).toContainText('Still to review at the end of the turn')
    await expect(checks.last()).toContainText('exact duplicate')
  })

  test('with the server (Docker): the model is called by the backend with the saved key; conversations are stored there', async ({ page }) => {
    const steps: Array<{ messages: unknown[]; tools: Array<{ name: string }> }> = []
    const saved: Record<string, { title: string }> = {}
    await page.route('**/api/auth/me', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 1, email: 'demo@example.com' }) }))
    await page.route('**/api/config', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: {} }) }))
    await page.route('**/api/ai/config', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ provider: 'anthropic', api_base: null, model: 'claude', has_key: true }) }))
    await page.route('**/api/agent/conversations', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(Object.entries(saved).map(([id, c]) => ({ id, ...c, updated_at: new Date().toISOString() }))) }))
    await page.route('**/api/agent/conversations/*', async (r) => {
      saved[decodeURIComponent(r.request().url().split('/').pop()!)] = JSON.parse(r.request().postData() ?? '{}')
      await r.fulfill({ status: 200, contentType: 'application/json', body: '{"id":"x"}' })
    })
    await page.route('**/api/agent/step', async (r) => {
      steps.push(JSON.parse(r.request().postData() ?? '{}'))
      const first = steps.length === 1
      await r.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(first ? { text: 'Drawing.', tool_calls: [{ id: 't1', name: 'run_commands', args: { script: 'CIRCLE 0,0 12' } }], usage: { input: 3000, output: 20 } } : { text: 'Circle done.', tool_calls: [], usage: { input: 3100, output: 5 } }),
      })
    })
    let direct = 0
    await page.route('https://api.anthropic.com/**', (r) => {
      direct++
      return r.abort()
    })
    await page.goto('/')
    const input = page.getByTestId('command-input')
    await expect(input).toBeVisible()
    await expect(page.getByTestId('agent-panel')).toBeVisible() // abierto desde la primera visita
    await expect(page.getByTestId('agent-settings')).toHaveCount(0) // la key ya está en el servidor
    await page.getByTestId('agent-mode').selectOption('auto')
    await page.getByTestId('agent-input').fill('a circle of radius 12')
    await page.getByTestId('agent-send').click()
    await expect(page.getByTestId('agent-feed')).toContainText('Circle done.')
    expect(await st<number>(page, "return s.doc.entities.filter((e) => e.type === 'CIRCLE').length")).toBe(1)
    expect(steps[0].tools.map((t) => t.name)).toContain('query_objects')
    expect(JSON.stringify(steps[1].messages)).toContain('CIRCLE center 0,0,0 r 12')
    expect(direct).toBe(0) // el navegador no llamó al proveedor
    await expect.poll(() => Object.values(saved).map((c) => c.title)).toEqual(['a circle of radius 12'])
  })

  test('opens on the first visit; closed it leaves an Agents tab, which Options can hide; all of it is remembered', async ({ page }) => {
    await page.goto('/')
    const input = page.getByTestId('command-input')
    await expect(input).toBeVisible()
    await expect(page.getByTestId('agent-panel')).toBeVisible()
    await page.getByTestId('agent-close').click()
    await expect(page.getByTestId('agent-panel')).toHaveCount(0)
    await expect(page.getByTestId('agent-tab')).toContainText('Agents')
    await expect(page.getByTestId('agent-tab')).toContainText('beta')
    await page.reload()
    await expect(input).toBeVisible()
    await expect(page.getByTestId('agent-panel')).toHaveCount(0) // sigue cerrado
    await page.getByTestId('agent-tab').click()
    await expect(page.getByTestId('agent-panel')).toBeVisible()
    await input.fill('AGENT') // el comando también lo alterna
    await input.press('Enter')
    await expect(page.getByTestId('agent-tab')).toBeVisible()
    await input.fill('OPTIONS')
    await input.press('Enter')
    await page.getByTestId('options-tab-user').click()
    await page.getByTestId('options-agent-tab').uncheck()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('agent-tab')).toHaveCount(0)
    await page.reload()
    await expect(input).toBeVisible()
    await expect(page.getByTestId('agent-tab')).toHaveCount(0)
    expect(await st<boolean>(page, 'return s.agentTab')).toBe(false)
  })
})

test.describe('External agent (OpenCode, Claude Code…) through the Cota MCP bridge', () => {
  test('the agent starts the bridge, Cota connects from the panel and the agent draws, asking first', async ({ page }) => {
    const { spawn } = await import('node:child_process')
    const { createInterface } = await import('node:readline')
    const port = 19068 + Math.floor(Math.random() * 500)
    // Lo que hace OpenCode: arranca el puente y le habla MCP por stdio.
    const bridge = spawn(process.execPath, ['public/cota-mcp.mjs', '--port', String(port)])
    // El puente anuncia su sesión al arrancar; el panel muestra el mismo código al pedir el OK.
    const session = new Promise<string>((resolve) => bridge.stderr.on('data', (d) => /session ([0-9a-f]{8})/.exec(String(d)) && resolve(/session ([0-9a-f]{8})/.exec(String(d))![1])))
    const replies = new Map<number, (m: any) => void>()
    createInterface({ input: bridge.stdout }).on('line', (l) => {
      const m = JSON.parse(l)
      replies.get(m.id)?.(m)
    })
    let id = 0
    const rpc = (method: string, params?: unknown) =>
      new Promise<any>((resolve) => {
        replies.set(++id, resolve)
        bridge.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
      })
    try {
      await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'opencode', version: 'test' } })
      await page.goto('/')
      await expect(page.getByTestId('agent-settings')).toBeVisible()
      await expect(page.getByTestId('agent-external')).toContainText('OpenCode')
      await expect(page.getByTestId('agent-external-file')).toHaveAttribute('href', 'cota-mcp.mjs')
      await page.getByTestId('agent-external-port').fill(String(port))
      await page.getByTestId('agent-external-on').click()
      await expect(page.getByTestId('agent-pair')).toContainText(`session ${await session}`, { timeout: 10_000 })
      await expect(page.getByTestId('agent-external-bar')).toContainText('asks to connect')
      await page.getByTestId('agent-pair-allow').click()
      await expect(page.getByTestId('agent-external-bar')).toContainText('External agent connected', { timeout: 10_000 })
      await expect(page.getByTestId('agent-pair')).toHaveCount(0)
      // Con "Ask before running" (por defecto), el script del agente externo espera el OK en el panel.
      const drawn = rpc('tools/call', { name: 'run_commands', arguments: { script: 'RECTANGLE 0,0 100,60\nCIRCLE 50,30 4' } })
      await expect(page.getByTestId('agent-approve')).toContainText('CIRCLE 50,30 4')
      await page.screenshot({ path: test.info().outputPath('external-approve.png') })
      await page.getByTestId('agent-accept').click()
      const r = await drawn
      expect(r.result.content[0].text).toMatch(/^OK/)
      expect(await st<string[]>(page, 'return s.doc.entities.map((e) => e.type)')).toEqual(['RECTANGLE', 'CIRCLE'])
      await expect(page.getByTestId('agent-feed')).toContainText('external run_commands')
      // Lo rechazado no corre y el agente se entera.
      const rejected = rpc('tools/call', { name: 'run_commands', arguments: { script: 'ERASE ALL ""' } })
      await page.getByTestId('agent-reject').click()
      expect((await rejected).result.isError).toBe(true)
      expect(await st<number>(page, 'return s.doc.entities.length')).toBe(2)
      // La vista llega como imagen; las consultas no piden permiso.
      const view = await rpc('tools/call', { name: 'capture_view', arguments: {} })
      expect(view.result.content.some((c: any) => c.type === 'image' && c.mimeType === 'image/png')).toBe(true)
      const q = await rpc('tools/call', { name: 'query_objects', arguments: { types: ['CIRCLE'] } })
      expect(q.result.content[0].text).toContain('CIRCLE center 50,30,0 r 4')
      // Queda encendido al recargar y reusa el token de la pestaña (no vuelve a preguntar); desconectar lo apaga.
      await page.reload()
      await expect(page.getByTestId('agent-external-bar')).toContainText('External agent connected', { timeout: 10_000 })
      await expect(page.getByTestId('agent-pair')).toHaveCount(0)
      // Otra pestaña no puede emparejarse con el mismo puente.
      const other = await page.context().newPage()
      await other.goto('/')
      await other.getByTestId('agent-pair-allow').click({ timeout: 10_000 })
      await expect(other.getByTestId('agent-external-bar')).toContainText('already paired with another Cota tab', { timeout: 10_000 })
      await other.close()
      await page.getByTestId('agent-external-off').click()
      await expect(page.getByTestId('agent-external-bar')).toHaveCount(0)
    } finally {
      bridge.kill()
    }
  })

  test('if the browser was told not to let the page reach this computer, the panel says how to allow it', async ({ page }) => {
    await page.addInitScript(() => {
      const q = navigator.permissions.query.bind(navigator.permissions)
      navigator.permissions.query = ((d: { name: string }) => (d.name === 'loopback-network' ? Promise.resolve({ state: 'denied' }) : q(d as PermissionDescriptor))) as typeof navigator.permissions.query
    })
    await page.goto('/')
    await page.getByTestId('agent-external-port').fill('19999') // sin puente: el pedido falla
    await page.getByTestId('agent-external-on').click()
    await expect(page.getByTestId('agent-external-bar')).toContainText('allow local network access', { timeout: 10_000 })
  })
})

const said = (text: string) => ({ content: [{ type: 'text', text }], usage: { input_tokens: 100, output_tokens: 10 } })

/** Key de mentira sólo para esta sesión (el proveedor está simulado). */
async function sessionKey(page: Page) {
  await page.getByTestId('agent-key').fill('sk-test-not-a-real-key')
  await page.getByTestId('agent-save').click()
  await page.getByTestId('agent-key-session').click()
  await expect(page.getByTestId('agent-settings')).toHaveCount(0)
}

test.describe('Security and usage limits', () => {
  test('the privacy notice says what is sent and, once read, stays hidden', async ({ page }) => {
    await page.goto('/')
    const notice = page.getByTestId('agent-privacy')
    await expect(notice).toContainText('What is sent')
    await expect(notice).toContainText('free tiers of some providers may use requests for training')
    await page.getByTestId('agent-privacy-ok').click()
    await expect(notice).toHaveCount(0)
    await page.reload()
    await expect(page.getByTestId('agent-panel')).toBeVisible()
    await expect(page.getByTestId('agent-privacy')).toHaveCount(0)
  })

  test('in Auto a batch with SAVE still asks first; a batch with AGENT is refused by the engine', async ({ page }) => {
    const bodies = await fakeProvider(page, [
      { content: [{ type: 'tool_use', id: 't1', name: 'run_commands', input: { script: 'CIRCLE 0,0 5\nQSAVE' } }], usage: { input_tokens: 100, output_tokens: 10 } },
      { content: [{ type: 'tool_use', id: 't2', name: 'run_commands', input: { script: 'CIRCLE 0,0 7\nAGENT' } }], usage: { input_tokens: 100, output_tokens: 10 } },
      { content: [{ type: 'text', text: 'Stopped there.' }], usage: { input_tokens: 100, output_tokens: 2 } },
    ])
    await page.goto('/')
    await expect(page.getByTestId('agent-panel')).toBeVisible()
    await page.getByTestId('agent-key').fill('sk-test')
    await page.getByTestId('agent-save').click()
    await page.getByTestId('agent-key-remember').click()
    await page.getByTestId('agent-mode').selectOption('auto')
    await page.getByTestId('agent-input').fill('a circle, then save')
    await page.getByTestId('agent-send').click()
    await expect(page.getByTestId('agent-sensitive')).toContainText('SAVE writes a file. It always needs your OK, also in Auto.')
    await page.getByTestId('agent-reject').click()
    await expect(page.getByTestId('agent-feed')).toContainText('Stopped there.')
    expect(bodies[1]).toContain('The user rejected this script')
    expect(bodies[2]).toContain('AGENT is not allowed for the agent')
    // Del lote rechazado no corrió nada; del bloqueado, sólo lo de antes de AGENT.
    expect(await st<number[]>(page, "return s.doc.entities.map((e) => e.props.radius)")).toEqual([7])
  })

  test('with the server: the usage limit (429 limit) shows its wait and Continue', async ({ page }) => {
    await page.route('**/api/auth/me', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 1, email: 'demo@example.com' }) }))
    await page.route('**/api/config', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: {} }) }))
    await page.route('**/api/ai/config', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ provider: 'anthropic', api_base: null, model: 'claude', has_key: true }) }))
    await page.route('**/api/agent/conversations', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '[]' }))
    await page.route('**/api/agent/conversations/*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"id":"x"}' }))
    let limited = true
    await page.route('**/api/agent/step', (r) =>
      limited
        ? r.fulfill({
            status: 429,
            contentType: 'application/json',
            headers: { 'x-agent-error': 'limit', 'retry-after': '40', 'access-control-expose-headers': 'Retry-After, X-Agent-Error' },
            body: JSON.stringify({ detail: 'Too many agent steps: the limit is 30 per minute. Try again in 40 s.' }),
          })
        : r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ text: 'Back again.', tool_calls: [], usage: { input: 10, output: 2 } }) }),
    )
    await page.goto('/')
    await expect(page.getByTestId('agent-panel')).toBeVisible()
    await page.getByTestId('agent-input').fill('a circle')
    await page.getByTestId('agent-send').click()
    const err = page.getByTestId('agent-error')
    await expect(err).toContainText('the limit is 30 per minute')
    await expect(err).toContainText('Wait 40 s and press Continue.')
    limited = false
    await page.getByTestId('agent-continue').click()
    await expect(page.getByTestId('agent-feed')).toContainText('Back again.')
  })
})

/** El texto de TRACEBACK de la pestaña (el mismo módulo que usa la app, servido por Vite). */
const traceText = (page: Page) =>
  page.evaluate(async () => {
    const url = '/src/core/session/traceLog.ts'
    const m = await import(/* @vite-ignore */ url)
    return m.formatTrace(m.traceLog.window('Lines', 5000), { test: 'observability' }) as string
  })

/** Repite un TRACEBACK en una pestaña nueva con `tools/replay-traceback.mjs` y devuelve cuántos objetos quedan. */
async function replayed(page: Page, text: string) {
  const other = await page.context().newPage()
  await other.goto('/')
  await other.waitForFunction(() => (window as any).__cotaStore)
  const r = await replayInPage(other, parseTrace(text), 20)
  const count = () => other.evaluate(() => (window as any).__cotaStore.getState().doc.entities.length as number)
  return { other, notes: r.notes.filter((n) => !n.includes('selection differs')), agent: r.agent, count }
}

test.describe('Observability', () => {
  test('the turn card shows calls, tokens and time; TRACEBACK has the turn and replays it, undo included', async ({ page }) => {
    const twoBatches = {
      content: [
        { type: 'tool_use', id: 't1', name: 'run_commands', input: { script: 'RECTANGLE 0,0 @100,60' } },
        { type: 'tool_use', id: 't2', name: 'run_commands', input: { script: 'CIRCLE 50,30 4' } },
      ],
      usage: { input_tokens: 1000, output_tokens: 50 },
    }
    await fakeProvider(page, [twoBatches, said('Plate done.')])
    await page.goto('/')
    await sessionKey(page)
    await page.getByTestId('agent-mode').selectOption('auto')
    await page.getByTestId('agent-input').fill('a plate with a hole')
    await page.getByTestId('agent-send').click()
    const usage = page.getByTestId('agent-turn').last().getByTestId('agent-turn-usage')
    await expect(usage).toHaveText(/^2 calls · \d+(\.\d)? s · 1,160 tokens$/)
    await expect(usage).toHaveAttribute('title', /^2 model calls: 1,100 input \+ 60 output tokens, \d+\.\d\d s$/)

    const text = await traceText(page)
    expect(text).toContain(' agent ["turn-start",{"turn":1,"provider":"anthropic"')
    expect(text).toContain('"prompt":"a plate with a hole"')
    expect(text).toContain(' runAgentScript ["RECTANGLE 0,0 @100,60"]')
    expect(text).toContain(' agent ["result",{"turn":1,"tool":"run_commands","ok":true')
    expect(text).toMatch(/ agent \["turn-end",\{"turn":1,"calls":2,"tokens":1160,"ms":\d+,"created":2,"changed":0,"deleted":0\}\]/)
    expect(text).not.toContain('sk-test-not-a-real-key')
    expect(text).not.toMatch(/ (previewScript|agentTurnBegin|agentTurnEnd|setAgentOverlay) /)

    // La repetición deja el dibujo igual y el turno es un solo paso de deshacer, como en la pestaña original.
    const first = await replayed(page, text)
    expect(first.notes).toEqual([])
    expect(first.agent.map((a) => a.split(' ')[1])).toEqual(['turn-start', 'result', 'result', 'turn-end'])
    expect(await first.count()).toBe(2)
    await first.other.evaluate(() => (window as any).__cotaStore.getState().undo())
    expect(await first.count()).toBe(0)
    await first.other.close()

    await page.getByTestId('agent-turn-undo').click()
    await expect.poll(() => st<number>(page, 'return s.doc.entities.length')).toBe(0)
    const undone = await traceText(page)
    expect(undone).toContain(' agent ["undo-turn",{"turn":1}]')
    const second = await replayed(page, undone)
    expect(second.notes).toEqual([])
    expect(await second.count()).toBe(0)
  })

  test('with the server: the settings show the usage of today and of the last 30 days', async ({ page }) => {
    await page.route('**/api/auth/me', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 1, email: 'demo@example.com' }) }))
    await page.route('**/api/config', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: {} }) }))
    await page.route('**/api/ai/config', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ provider: 'anthropic', api_base: null, model: 'claude', has_key: true }) }))
    await page.route('**/api/agent/conversations', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '[]' }))
    const usage = { today: { requests: 12, tokens: 3400 }, last_30_days: { requests: 140, tokens: 51000 }, rate_per_minute: 30, daily_token_budget: 50000 }
    await page.route('**/api/agent/usage', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(usage) }))
    await page.goto('/')
    await expect(page.getByTestId('agent-panel')).toBeVisible()
    await page.getByTestId('agent-settings-btn').click()
    const box = page.getByTestId('agent-usage')
    await expect(box.getByTestId('agent-usage-today')).toHaveText('Today: 12 steps · 3,400 of 50,000 tokens')
    await expect(box.getByTestId('agent-usage-month')).toHaveText('Last 30 days: 140 steps · 51,000 tokens')
    await expect(box).toContainText('Limits: 30 steps per minute and 50,000 tokens per day (UTC days).')
  })

  test('in browser mode the settings do not ask the server for usage', async ({ page }) => {
    let asked = false
    await page.route('**/api/agent/usage', (r) => {
      asked = true
      return r.abort()
    })
    await page.goto('/')
    await expect(page.getByTestId('agent-settings')).toBeVisible()
    await expect(page.getByTestId('agent-usage')).toHaveCount(0)
    expect(asked).toBe(false)
  })
})

test.describe('Review, accept and undo', () => {
  test('Ask previews the batch as a ghost; Reject leaves no trace in the drawing, undo, selection or saved state', async ({ page }) => {
    await fakeProvider(page, [plate, said('Ok, tell me what to change.'), plate, said('Ok.')])
    await page.goto('/')
    await expect(page.getByTestId('command-input')).toBeVisible()
    await sessionKey(page)
    const output = await st<number>(page, 'return s.output.length')
    await page.getByTestId('agent-input').fill('plate')
    await page.getByTestId('agent-send').click()
    await expect(page.getByTestId('agent-preview')).toHaveText('Preview: 2 created.')
    expect(await st<string>(page, "const o = s.agentOverlay; return o.tone + ' ' + o.ghosts.map((e) => e.type).sort().join(',')")).toBe('preview CIRCLE,RECTANGLE')
    expect(await st<number>(page, 'return s.doc.entities.length')).toBe(0)
    expect(await st<boolean>(page, 'return s.isDirty()')).toBe(false)
    expect(await st<number>(page, 'return s.output.length')).toBe(output) // la vista previa no escribe en la línea de comandos
    // Esc (con el foco en la tarjeta) rechaza.
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('agent-feed')).toContainText('Ok, tell me what to change.')
    expect(await st<unknown>(page, 'return s.agentOverlay')).toBeNull()
    expect(await st<number>(page, 'return s.doc.entities.length')).toBe(0)
    expect(await st<boolean>(page, 'return s.isDirty()')).toBe(false)
    // Con un objeto elegido: la selección y la pila de deshacer quedan como estaban.
    await st(page, "s.runScript('LINE 0,0 10,0 \"\"', { finish: 'cancel', fresh: true })")
    await expect.poll(() => st<number>(page, 'return s.doc.entities.length')).toBe(1)
    const id = await st<string>(page, 'return s.doc.entities[0].id')
    await page.evaluate((x) => (window as any).__cotaStore.setState({ selection: [x] }), id)
    await page.getByTestId('agent-input').fill('plate again')
    await page.getByTestId('agent-send').click()
    await expect(page.getByTestId('agent-preview')).toHaveText('Preview: 2 created.')
    expect(await st<string[]>(page, 'return s.selection')).toEqual([id])
    await page.getByTestId('agent-reject').click()
    await expect(page.getByTestId('agent-feed')).toContainText('Ok.')
    expect(await st<string[]>(page, 'return s.selection')).toEqual([id])
    expect(await st<number>(page, 'return s.doc.entities.length')).toBe(1)
    await st(page, 's.undo()')
    expect(await st<string>(page, 'return s.output.at(-1)')).toBe('Undo: selection.')
    await st(page, 's.undo()')
    expect(await st<number>(page, 'return s.doc.entities.length')).toBe(0)
  })

  test('a batch with a command that acts outside the drawing is shown as text only', async ({ page }) => {
    await fakeProvider(page, [{ content: [{ type: 'tool_use', id: 't1', name: 'run_commands', input: { script: 'ZOOM E' } }], usage: { input_tokens: 10, output_tokens: 2 } }, said('Ok.')])
    await page.goto('/')
    await expect(page.getByTestId('command-input')).toBeVisible()
    await sessionKey(page)
    await page.getByTestId('agent-input').fill('zoom')
    await page.getByTestId('agent-send').click()
    await expect(page.getByTestId('agent-preview')).toHaveText('ZOOM acts outside the drawing or on the view: no preview.')
    expect(await st<unknown>(page, 'return s.agentOverlay')).toBeNull()
    await page.getByTestId('agent-reject').click()
  })

  test('Enter runs; the turn card sums it up, shows it and undoes the whole turn in one step', async ({ page }) => {
    const twoBatches = {
      content: [
        { type: 'tool_use', id: 't1', name: 'run_commands', input: { script: 'RECTANGLE 0,0 @100,60' } },
        { type: 'tool_use', id: 't2', name: 'run_commands', input: { script: 'CIRCLE 50,30 4' } },
      ],
      usage: { input_tokens: 1000, output_tokens: 50 },
    }
    const bodies = await fakeProvider(page, [twoBatches, said('Plate done.'), said('Sure.'), plate, said('Again.')])
    await page.goto('/')
    const input = page.getByTestId('command-input')
    await expect(input).toBeVisible()
    await sessionKey(page)
    await page.getByTestId('agent-input').fill('plate')
    await page.getByTestId('agent-send').click()
    for (const n of [1, 2]) {
      await expect(page.getByTestId('agent-preview')).toHaveText('Preview: 1 created.')
      await expect(page.getByTestId('agent-accept')).toBeFocused()
      await page.keyboard.press('Enter')
      await expect.poll(() => st<number>(page, 'return s.doc.entities.length')).toBe(n)
    }
    const card = page.getByTestId('agent-turn').last()
    await expect(card).toContainText('Created: 1 CIRCLE, 1 RECTANGLE')
    await expect(card.getByTestId('agent-turn-usage')).toContainText('1,160 tokens')
    // Resaltado temporal al terminar y con "Show".
    expect(await st<string>(page, 'return s.agentOverlay?.tone')).toBe('touched')
    await card.getByTestId('agent-turn-show').click()
    expect(await st<number>(page, 'return s.agentOverlay.marks.length')).toBe(2)
    await card.getByTestId('agent-turn-undo').click()
    await expect.poll(() => st<number>(page, 'return s.doc.entities.length')).toBe(0)
    await expect(card.getByTestId('agent-turn-undone')).toBeVisible()
    expect(await st<string>(page, 'return s.output.at(-1)')).toBe('Undo: AGENT turn.')
    // El próximo mensaje le avisa al modelo que el turno se deshizo.
    await page.getByTestId('agent-input').fill('thanks')
    await page.getByTestId('agent-send').click()
    await expect(page.getByTestId('agent-feed')).toContainText('Sure.')
    expect(bodies.at(-1)).toContain('I undid your last turn')
    await expect(page.getByTestId('agent-feed')).not.toContainText('I undid your last turn')
    // Con un cambio encima, "Undo turn" queda deshabilitado y dice por qué.
    await page.getByTestId('agent-mode').selectOption('auto')
    await page.getByTestId('agent-input').fill('plate')
    await page.getByTestId('agent-send').click()
    await expect(page.getByTestId('agent-feed')).toContainText('Again.')
    await st(page, "s.runScript('LINE 0,0 5,5 \"\"', { finish: 'cancel', fresh: true })")
    await expect.poll(() => st<number>(page, 'return s.doc.entities.length')).toBe(3)
    const last = page.getByTestId('agent-turn').last()
    await expect(last.getByTestId('agent-turn-undo')).toBeDisabled()
    await expect(last.getByTestId('agent-turn-why')).toHaveText('The drawing changed after this turn: undo those changes first.')
  })
})

test.describe('Agent conversations on a phone', () => {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { defaultBrowserType: _browser, ...phone } = devices['Pixel 5']
  test.use(phone)
  test('preview and Run, undo the turn, then rename, export without keys and delete the conversation', async ({ page }) => {
    await fakeProvider(page, [plate, said('Plate done.')])
    await page.goto('/')
    await page.getByTestId('m-menu').tap()
    await page.getByTestId('m-full-editor').tap()
    const input = page.getByTestId('command-input')
    await expect(input).toBeVisible()
    await input.fill('AGENT')
    await input.press('Enter')
    await expect(page.getByTestId('agent-panel')).toBeVisible()
    await sessionKey(page)
    await page.getByTestId('agent-input').fill('plate')
    await page.getByTestId('agent-send').tap()
    await expect(page.getByTestId('agent-preview')).toHaveText('Preview: 2 created.')
    await page.getByTestId('agent-accept').tap()
    await expect(page.getByTestId('agent-feed')).toContainText('Plate done.')
    await page.getByTestId('agent-turn-undo').tap()
    await expect.poll(() => st<number>(page, 'return s.doc.entities.length')).toBe(0)
    await page.getByTestId('agent-rename').tap()
    await page.getByTestId('agent-rename-input').fill('Placa base')
    await page.getByTestId('agent-rename-save').tap()
    await expect(page.getByTestId('agent-convs').locator('option:checked')).toHaveText('Placa base')
    const download = page.waitForEvent('download')
    await page.getByTestId('agent-export').tap()
    const file = await download
    expect(file.suggestedFilename()).toBe('placa-base.json')
    const json = await (await file.createReadStream()).toArray().then((c) => Buffer.concat(c).toString('utf8'))
    expect(json).not.toContain('sk-test-not-a-real-key')
    expect(JSON.parse(json)).toMatchObject({ format: 'cota-agent-conversation', title: 'Placa base', evalCase: { prompt: 'plate' } })
    await page.getByTestId('agent-delete').tap()
    await page.getByTestId('agent-delete-confirm').tap()
    await expect(page.getByTestId('agent-convs').locator('option')).toHaveCount(1) // sólo "New conversation"
    await page.reload() // el editor completo quedó elegido
    await page.getByTestId('command-input').fill('AGENT')
    await page.getByTestId('command-input').press('Enter')
    await expect(page.getByTestId('agent-convs').locator('option')).toHaveCount(1)
  })
})

test.describe('Agent panel on a narrower window', () => {
  test.use({ viewport: { width: 1280, height: 800 } })
  test('starts closed with the Agents rail in view; opened by hand it stays open after a reload', async ({ page }) => {
    await page.goto('/')
    const input = page.getByTestId('command-input')
    await expect(input).toBeVisible()
    await expect(page.getByTestId('agent-panel')).toHaveCount(0)
    await expect(page.getByTestId('agent-tab')).toContainText('Agents')
    await page.getByTestId('agent-tab').click()
    await expect(page.getByTestId('agent-panel')).toBeVisible()
    await page.reload()
    await expect(input).toBeVisible()
    await expect(page.getByTestId('agent-panel')).toBeVisible()
  })
})

test.describe('Scene context boxes', () => {
  test('AGENTBOX and "Limit to selection" set boxes shown as chips and strokes; the agent sees only what they touch; they are saved with the conversation', async ({ page }) => {
    const bodies = await fakeProvider(page, [
      {
        content: [
          { type: 'tool_use', id: 't1', name: 'get_drawing', input: {} },
          { type: 'tool_use', id: 't2', name: 'query_objects', input: {} },
        ],
        usage: { input_tokens: 100, output_tokens: 10 },
      },
      said('I see one circle.'),
    ])
    await page.goto('/')
    const input = page.getByTestId('command-input')
    await expect(input).toBeVisible()
    const type = async (...inputs: string[]) => {
      for (const t of inputs) {
        await input.fill(t)
        await input.press('Enter')
      }
    }
    await type('CIRCLE', '0,0', '10', 'CIRCLE', '200,0', '10')
    const bar = page.getByTestId('agent-boxes')
    await expect(bar).toContainText('Agent sees the whole drawing')
    await expect(page.getByTestId('agent-limit-selection')).toBeDisabled()
    // Una ventana con AGENTBOX: ficha en el panel y trazos en la vista.
    await type('AGENTBOX', '-20,-20', '20,20')
    await expect(page.getByTestId('agent-box-chip')).toHaveCount(1)
    await expect(page.getByTestId('agent-box-chip')).toHaveAttribute('title', 'B1 -20,-20,0 .. 20,20,0')
    await expect.poll(() => st<number>(page, 'return s.activeViewport.boxGroup.children.length')).toBe(1)
    // El agente sólo ve lo que toca la caja.
    await sessionKey(page)
    await page.getByTestId('agent-input').fill('what is there?')
    await page.getByTestId('agent-send').click()
    await expect(page.getByTestId('agent-feed')).toContainText('I see one circle.')
    expect(bodies[1]).toContain('Objects outside the boxes: 1 (not listed)')
    expect(bodies[1]).toContain('1 object(s) inside the context boxes (1 more outside, not listed)')
    // Las cajas quedan en la conversación: vuelven al recargar.
    await page.reload()
    await expect(page.getByTestId('agent-box-chip')).toHaveAttribute('title', 'B1 -20,-20,0 .. 20,20,0')
    // «Limit to selection» las reemplaza por una caja alrededor de lo seleccionado; Clear las quita.
    // (El dibujo sin guardar no vuelve: se dibuja otro círculo para elegirlo.)
    await type('CIRCLE', '200,0', '10')
    const second = await st<string>(page, 'return s.doc.entities.at(-1).id')
    await page.evaluate((id) => (window as any).__cotaStore.setState({ selection: [id] }), second)
    await page.getByTestId('agent-limit-selection').click()
    await expect(page.getByTestId('agent-box-chip')).toHaveAttribute('title', 'B1 189,-11,-1 .. 211,11,1')
    await page.getByTestId('agent-boxes-clear').click()
    await expect(page.getByTestId('agent-box-chip')).toHaveCount(0)
    await expect(bar).toContainText('Agent sees the whole drawing')
    await expect.poll(() => st<number>(page, 'return s.activeViewport.boxGroup.children.length')).toBe(0)
  })
})

test.describe('Parametric solids', () => {
  test('set_params is previewed and approved like a script; the solid changes in one undo step and the fillet follows', async ({ page }) => {
    const call = (id: string) => ({
      content: [{ type: 'tool_use', id: 't1', name: 'set_params', input: { id, path: '0.depth', value: 80 } }],
      usage: { input_tokens: 3000, output_tokens: 30 },
    })
    await page.goto('/')
    await expect(page.getByTestId('command-input')).toBeVisible()
    await sessionKey(page)
    await st(page, "s.runScript('BOX 0,0,0 100,60,0 20\\nFILLETEDGE R 2 50,60,20 \"\" \"\"', { finish: 'cancel', fresh: true })")
    await expect.poll(() => st<string>(page, 'return s.doc.entities[0]?.props.op')).toBe('FILLETEDGE')
    const id = await st<string>(page, 'return s.doc.entities[0].id')
    await fakeProvider(page, [call(id), said('Done: the block is 80 deep.')])
    await page.getByTestId('agent-input').fill('make it 80 deep')
    await page.getByTestId('agent-send').click()
    await expect(page.getByTestId('agent-panel')).toContainText(`SOLIDPARAM ${id} 0.depth 80`)
    await expect(page.getByTestId('agent-preview')).toHaveText('Preview: 1 changed.')
    expect(await st<number>(page, 'return s.doc.entities[0].props.solid.depth')).toBe(60)
    await page.getByTestId('agent-accept').click()
    await expect(page.getByTestId('agent-feed')).toContainText('Done: the block is 80 deep.')
    expect(await st<number>(page, 'return s.doc.entities[0].props.solid.depth')).toBe(80)
    // El empalme de la arista trasera siguió a la cara que se movió (y = 80).
    expect(await st<number>(page, 'return s.doc.entities[0].props.edges[0].at[1]')).toBeCloseTo(80, 6)
    await st(page, 's.undo()')
    expect(await st<number>(page, 'return s.doc.entities[0].props.solid.depth')).toBe(60)
  })
})

test.describe('Sub-agents', () => {
  const TASK = 'Task from the main agent:\n'
  /** Proveedor simulado por hilo: el del agente principal (`main`) y el de cada sub-agente (su tarea). */
  async function fakeThreads(page: Page, script: Record<string, unknown[]>) {
    const seen: Array<{ thread: string; model: string; tools: string[] }> = []
    await page.route('https://api.anthropic.com/v1/messages', async (route) => {
      const body = JSON.parse(route.request().postData() ?? '{}') as { model: string; tools?: Array<{ name: string }>; messages: Array<{ content: unknown }> }
      const first = String(body.messages[0]?.content ?? '')
      const thread = first.startsWith(TASK) ? first.slice(TASK.length) : 'main'
      seen.push({ thread, model: body.model, tools: (body.tools ?? []).map((t) => t.name) })
      const reply = script[thread]?.shift() ?? said('Done.')
      await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(reply) })
    })
    return seen
  }
  const use = (id: string, name: string, input: Record<string, unknown>) => ({ type: 'tool_use', id, name, input })
  const step = (...blocks: unknown[]) => ({ content: blocks, usage: { input_tokens: 2000, output_tokens: 40 } })
  const LEFT = 'Draw a 100x60 plate with its corner at 0,0'
  const RIGHT = 'Draw a 100x60 plate with its corner at 200,0'
  const plates = () => ({
    main: [step(use('d1', 'delegate', { task: LEFT, profile: 'fast' }), use('d2', 'delegate', { task: RIGHT })), said('Two plates, one per sub-agent.')],
    [LEFT]: [step(use('l', 'run_commands', { script: 'RECTANGLE 0,0 @100,60' })), said('Left plate built.')],
    [RIGHT]: [step(use('r', 'run_commands', { script: 'RECTANGLE 200,0 @100,60' })), said('Right plate built.')],
  })

  /** Key de sesión y un perfil «fast» (Anthropic, con la misma key), desde los ajustes del panel. */
  async function withProfile(page: Page) {
    await page.goto('/')
    await expect(page.getByTestId('command-input')).toBeVisible()
    await sessionKey(page)
    await page.getByTestId('agent-settings-btn').click()
    await page.getByTestId('agent-profile-add').click()
    await page.getByTestId('agent-profile-name').fill('fast')
    await page.getByTestId('agent-profile-model').fill('fast-model')
    await page.getByTestId('agent-settings-btn').click()
    await expect(page.getByTestId('agent-settings')).toHaveCount(0)
  }

  test('two sub-agents in parallel: approvals queue in Ask, collapsible threads, and Undo turn reverts both', async ({ page }) => {
    await withProfile(page)
    const seen = await fakeThreads(page, plates())
    await page.getByTestId('agent-input').fill('two plates, in parallel')
    await page.getByTestId('agent-send').click()
    // La primera aprobación dice quién la pide; la del otro sub-agente espera en la cola.
    await expect(page.getByTestId('agent-approve')).toContainText(/Sub-agent \d · .* asks: Run these commands\?/)
    await expect(page.getByTestId('agent-preview')).toHaveText('Preview: 1 created.')
    await expect(page.getByTestId('agent-queued')).toHaveText('1 more step of the sub-agents waiting their turn.')
    await page.getByTestId('agent-accept').click()
    await expect(page.getByTestId('agent-preview')).toHaveText('Preview: 1 created.')
    await expect(page.getByTestId('agent-queued')).toHaveCount(0)
    await page.getByTestId('agent-accept').click()
    await expect(page.getByTestId('agent-feed')).toContainText('Two plates, one per sub-agent.')
    expect(await st<number>(page, "return s.doc.entities.filter((e) => e.type === 'RECTANGLE').length")).toBe(2)
    // El principal tiene `delegate`; el perfil usa su modelo y ningún sub-agente puede delegar.
    expect(seen.find((x) => x.thread === 'main')!.tools).toContain('delegate')
    expect(seen.filter((x) => x.thread === LEFT).map((x) => x.model)).toEqual(['fast-model', 'fast-model'])
    expect(seen.filter((x) => x.thread !== 'main').every((x) => !x.tools.includes('delegate') && !x.tools.includes('undo'))).toBe(true)
    // Un hilo por sub-agente, plegado: se abre y se vuelve a cerrar.
    const threads = page.getByTestId('agent-thread')
    await expect(threads).toHaveCount(2)
    await expect(threads.getByTestId('agent-thread-status')).toHaveText(['done · 1 step', 'done · 1 step'])
    await expect(page.getByTestId('agent-thread-body')).toHaveCount(0)
    const left = threads.filter({ hasText: LEFT })
    await expect(left).toContainText('fast (fast-model)')
    await left.getByTestId('agent-thread-toggle').click()
    await expect(left.getByTestId('agent-thread-toggle')).toHaveAttribute('aria-expanded', 'true')
    await expect(left.getByTestId('agent-thread-body')).toContainText('run_commands · OK')
    await expect(left.getByTestId('agent-thread-body')).toContainText('Left plate built.')
    await left.getByTestId('agent-thread-toggle').click()
    await expect(page.getByTestId('agent-thread-body')).toHaveCount(0)
    // La tarjeta del turno cuenta a los sub-agentes y deshace todo en un paso.
    await expect(page.getByTestId('agent-turn-usage')).toContainText('2 sub-agents')
    await page.getByTestId('agent-turn-undo').click()
    await expect(page.getByTestId('agent-turn-undone')).toBeVisible()
    expect(await st<number>(page, 'return s.doc.entities.length')).toBe(0)
  })

  test('Stop reaches the sub-agents: nothing else runs and their threads say so', async ({ page }) => {
    await withProfile(page)
    await fakeThreads(page, plates())
    await page.getByTestId('agent-input').fill('two plates, in parallel')
    await page.getByTestId('agent-send').click()
    await expect(page.getByTestId('agent-queued')).toBeVisible()
    await page.getByTestId('agent-stop').click()
    await expect(page.getByTestId('agent-thread-status')).toHaveText(['stopped · 1 step', 'stopped · 1 step'])
    await expect(page.getByTestId('agent-approve')).toHaveCount(0)
    expect(await st<number>(page, 'return s.doc.entities.length')).toBe(0)
  })
})
