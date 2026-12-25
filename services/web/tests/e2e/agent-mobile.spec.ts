import { devices, expect, test, type Page } from '@playwright/test'

/** El agente en la vista de celular y «seleccionar lo de la capa» en los menús. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const { defaultBrowserType: _phoneBrowser, ...phone } = devices['Pixel 5']
const st = <T,>(page: Page, js: string) => page.evaluate((c) => new Function('s', c)((window as any).__cotaStore.getState()), js) as Promise<T>

/** Proveedor simulado: respuestas guionadas, nunca una clave ni un servicio real. */
async function fakeProvider(page: Page): Promise<void> {
  const replies = [
    { content: [{ type: 'text', text: 'I will draw the plate.' }, { type: 'tool_use', id: 't1', name: 'run_commands', input: { script: 'RECTANGLE 0,0 @100,60\nCIRCLE 50,30 4' } }], usage: { input_tokens: 4000, output_tokens: 60 } },
    { content: [{ type: 'text', text: 'Plate ready.' }], usage: { input_tokens: 4300, output_tokens: 20 } },
  ]
  await page.route('https://api.anthropic.com/v1/messages', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(replies.shift()) }),
  )
}

test.describe('Agente en el celular', () => {
  test.use(phone)
  test('se abre, se le pide algo, se aprueba viendo el dibujo y se deshace', async ({ page }) => {
    await fakeProvider(page)
    await page.goto('/')
    // Arranca cerrado: no tapa el dibujo.
    await expect(page.getByTestId('m-agent-btn')).toBeVisible()
    await expect(page.getByTestId('m-agent')).toHaveCount(0)
    await page.getByTestId('m-agent-btn').tap()
    const [w, h] = [page.viewportSize()!.width, page.viewportSize()!.height]
    expect(await page.getByTestId('m-agent').boundingBox()).toMatchObject({ x: 0, y: 0, width: w, height: h })
    await page.getByTestId('agent-key').fill('sk-test-not-a-real-key')
    await page.getByTestId('agent-save').tap()
    await page.getByTestId('agent-key-session').tap()
    // Enter es un renglón nuevo: se manda con el botón.
    await page.getByTestId('agent-input').fill('A plate')
    await page.getByTestId('agent-input').press('Enter')
    await expect(page.getByTestId('agent-input')).toHaveValue('A plate\n')
    await expect(page.getByTestId('agent-send')).toBeInViewport()
    await page.getByTestId('agent-send').tap()
    // Al pedir permiso deja a la vista el dibujo, con los dos botones a mano.
    await expect(page.getByTestId('agent-preview')).toContainText('Preview:')
    const half = (await page.getByTestId('m-agent').boundingBox())!
    expect(half.height).toBeLessThan(h * 0.6)
    expect((await page.locator('.m-canvas canvas').first().boundingBox())!.height).toBeGreaterThan(h * 0.3)
    // Tocables sin desplazar nada: lo que está debajo del dedo es el botón, no el cuadro de texto.
    const atFinger = (id: string) =>
      page.getByTestId(id).evaluate((e) => {
        const r = e.getBoundingClientRect()
        return e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
      })
    for (const id of ['agent-accept', 'agent-reject']) await expect.poll(() => atFinger(id)).toBe(true)
    // Apaisado, el dibujo y el agente van lado a lado, con los botones siempre a mano.
    await page.setViewportSize({ width: 750, height: 342 })
    await expect.poll(async () => (await page.getByTestId('m-agent').boundingBox())!.x).toBe(375)
    await expect.poll(async () => (await page.locator('.m-canvas canvas').first().boundingBox())!.width).toBe(375)
    for (const id of ['agent-accept', 'agent-reject']) await expect.poll(() => atFinger(id)).toBe(true)
    await page.setViewportSize({ width: w, height: h })
    await page.getByTestId('agent-accept').tap()
    await expect(page.getByTestId('agent-feed')).toContainText('Plate ready.')
    await expect.poll(() => atFinger('agent-turn-undo')).toBe(true)
    expect(await st(page, "return s.doc.entities.filter((e) => e.type === 'CIRCLE').length")).toBe(1)
    await page.getByTestId('agent-turn-undo').tap()
    expect(await st(page, 'return s.doc.entities.length')).toBe(0)
    // Nada se sale de costado, ni a media pantalla ni entera.
    await page.getByTestId('agent-half').tap()
    await expect.poll(async () => (await page.getByTestId('m-agent').boundingBox())!.height).toBe(h)
    expect(await page.getByTestId('agent-panel').evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0)
    await page.getByTestId('agent-close').tap()
    await expect(page.getByTestId('m-agent')).toHaveCount(0)
    await page.getByTestId('m-menu').tap()
    await expect(page.getByTestId('m-save')).toBeVisible()
    await expect(page.getByTestId('m-undo')).toBeVisible()
  })
})

test.describe('Seleccionar todo lo de la capa', () => {
  const draw = `
    s.runScript('-LAYER M Pipes ""\\nBOX 0,0,0 100,100 50\\nBOX 300,0,0 400,100 50\\nLINE 0,300 400,300 ""\\n-LAYER M Other ""\\nBOX 600,0,0 700,100 50', { finish: 'cancel', fresh: true })`
  const names = "return s.selection.map((id) => s.doc.layers.find((l) => l.id === s.doc.getEntity(id).layer).name + ' ' + s.doc.getEntity(id).type).sort()"
  const pick = async (page: Page) => {
    await page.goto('/')
    await expect(page.getByTestId('command-input')).toBeVisible()
    await st(page, draw)
    await expect.poll(() => st(page, 'return s.doc.entities.length')).toBe(4)
    await page.evaluate(() => {
      const store = (window as any).__cotaStore
      store.setState({ selection: [store.getState().doc.entities[0].id] })
      store.getState().activeViewport.zoomExtents()
    })
  }
  const menu = async (page: Page) => {
    const [x, y] = await page.evaluate(() => {
      const s = (window as any).__cotaStore.getState()
      const r = document.querySelector('.viewport canvas')!.getBoundingClientRect()
      const p = s.activeViewport.project({ x: 50, y: 50, z: 50 })
      return [p[0] + r.left, p[1] + r.top]
    })
    await page.mouse.click(x, y, { button: 'right' })
  }
  test('en el modelo, con el nombre de la capa', async ({ page }) => {
    await pick(page)
    await menu(page)
    await expect(page.getByTestId('ctx-selectlayer')).toHaveText('Select All on Layer “Pipes”')
    await page.getByTestId('ctx-selectlayer').click()
    await expect.poll(() => st(page, names)).toEqual(['Pipes LINE', 'Pipes SOLID3D', 'Pipes SOLID3D'])
  })
})
