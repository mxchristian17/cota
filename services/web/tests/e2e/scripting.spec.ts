import { expect, test, type Page } from '@playwright/test'

// API de scripting: `window.cota` desde un script de la página, con el panel del agente en una ventana
// ancha (abierto desde la primera visita) para ver la tarjeta de aprobación.
test.use({ viewport: { width: 1800, height: 1000 } })

const st = <T,>(page: Page, js: string) => page.evaluate((c) => new Function('s', c)((window as any).__cotaStore.getState()), js) as Promise<T>
const circles = (page: Page) => st<number>(page, "return s.doc.entities.filter((e) => e.type === 'CIRCLE').length")

/** Arranca una llamada de `window.cota` sin esperarla (puede quedar esperando el OK); `result` la espera. */
async function start(page: Page, js: string) {
  await page.evaluate((c) => {
    ;(window as any).__call = new Function('cota', `return (async () => { ${c} })()`)((window as any).cota)
  }, js)
  return { result: () => page.evaluate(() => (window as any).__call) as Promise<{ ok: boolean; text: string; ids: string[] }> }
}

async function open(page: Page) {
  await page.goto('/')
  await expect(page.getByTestId('command-input')).toBeVisible()
  await expect(page.getByTestId('agent-panel')).toBeVisible()
  await expect.poll(() => page.evaluate(() => typeof (window as any).cota)).toBe('object')
}

test.describe('Scripting API window.cota', () => {
  test('in Ask every batch waits for the OK in the agent panel; each call is one undo step', async ({ page }) => {
    await open(page)
    const first = await start(page, "return cota.run('CIRCLE 50,50 10')")
    const card = page.getByTestId('agent-approve')
    await expect(card).toContainText('A script on this page (window.cota) asks: Run these commands?')
    await expect(card.locator('pre')).toHaveText('CIRCLE 50,50 10')
    await expect(page.getByTestId('agent-preview')).toContainText('Preview:')
    await page.getByTestId('agent-accept').click()
    const r1 = await first.result()
    expect(r1).toMatchObject({ ok: true, warnings: [] })
    expect(r1.ids).toHaveLength(1)
    expect(await circles(page)).toBe(1)

    const second = await start(page, "return cota.run('CIRCLE 80,50 5\\nCIRCLE 20,50 5')")
    await expect(page.getByTestId('agent-preview')).toContainText('Preview:')
    await page.getByTestId('agent-accept').click()
    expect((await second.result()).ids).toHaveLength(2)
    expect(await circles(page)).toBe(3)

    // Rechazado: no corre ni deja un paso de deshacer.
    const rejected = await start(page, "return cota.run('CIRCLE 0,0 99')")
    await expect(page.getByTestId('agent-preview')).toContainText('Preview:')
    await page.getByTestId('agent-reject').click()
    expect(await rejected.result()).toMatchObject({ ok: false, text: expect.stringContaining('rejected') })
    await expect(page.getByTestId('agent-approve')).toHaveCount(0)
    expect(await circles(page)).toBe(3)

    // `undo` no pide OK: cada paso es una llamada entera (los dos círculos del segundo lote juntos).
    expect(await page.evaluate(() => (window as any).cota.undo())).toMatchObject({ ok: true, text: 'Undid 1 step(s).' })
    expect(await circles(page)).toBe(1)
    await page.evaluate(() => (window as any).cota.undo())
    expect(await circles(page)).toBe(0)
  })

  test('in Auto it runs without asking: catalog, validation, policy, parameters, events and no keys', async ({ page }) => {
    await open(page)
    await page.getByTestId('agent-key').fill('sk-test-not-a-real-key')
    await page.getByTestId('agent-save').click()
    await page.getByTestId('agent-key-session').click()
    await page.getByTestId('agent-mode').selectOption('auto')

    const out = await page.evaluate(async () => {
      const cota = (window as any).cota
      const events: unknown[] = []
      cota.on('change', (e: unknown) => events.push(e))
      cota.on('call', (e: unknown) => events.push(e))
      const plate = await cota.run('RECTANGLE 0,0 @100,60\nCIRCLE 50,30 4')
      const holes = await cota.query({ types: ['CIRCLE'] })
      const described = await cota.describe(holes.ids)
      const bad = await cota.run(42)
      const blocked = await cota.run('CIRCLE 10,10 2\nOPTIONS')
      const box = await cota.run('BOX 0,0,0 40,30,0 20')
      const taller = await cota.setParams(box.ids[0], 'height', 35)
      const after = await cota.describe(box.ids[0])
      await cota.undo()
      const undone = await cota.describe(box.ids[0])
      let replaced = 'no'
      try {
        ;(window as any).cota = null
      } catch {
        replaced = 'refused'
      }
      return { plate, holes, described, bad, blocked, box, taller, after: after.text, undone: undone.text, events, replaced, same: (window as any).cota === cota, tools: cota.tools().map((t: { name: string }) => t.name), keys: Object.keys(cota).sort() }
    })
    await expect(page.getByTestId('agent-approve')).toHaveCount(0)
    expect(out.plate).toMatchObject({ ok: true })
    expect(out.plate.ids).toHaveLength(2)
    expect(out.holes.ids).toHaveLength(1)
    expect(out.described.text).toContain('"type":"CIRCLE"')
    expect(out.bad).toEqual({ ok: false, text: 'Invalid arguments for run_commands: script must be a string, got number.', ids: [], warnings: [] })
    expect(out.blocked.ok).toBe(false)
    expect(out.blocked.text).toContain('OPTIONS is not allowed for the agent')
    expect(out.taller).toMatchObject({ ok: true, ids: [out.box.ids[0]] })
    expect(out.after).toContain('height=35')
    expect(out.undone).toContain('height=20')
    expect(out.events).toContainEqual({ type: 'call', tool: 'run_commands', ok: true, ids: out.plate.ids })
    expect(out.events).toContainEqual({ type: 'change', revision: expect.any(Number) })
    expect(out.same).toBe(true)
    expect(out.tools).not.toContain('set_context_boxes')
    expect(out.tools).toContain('run_commands')
    expect(out.keys).toEqual(['apiVersion', 'call', 'describe', 'off', 'on', 'query', 'run', 'setParams', 'tools', 'undo', 'version'])
    // Nada de lo que devuelve lleva la key ni la conversación.
    expect(JSON.stringify(out)).not.toContain('sk-test')

    // En Auto, un comando sensible pide el OK igual.
    const purge = await start(page, "return cota.run('-PURGE A *')")
    await expect(page.getByTestId('agent-sensitive')).toContainText('always needs your OK, also in Auto')
    await page.getByTestId('agent-reject').click()
    expect((await purge.result()).ok).toBe(false)
  })
})
