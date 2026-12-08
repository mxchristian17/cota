import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'

/**
 * EXPORT DXF/DWG con bloques nativos y hojas. Un dibujo con un bloque con atributos en el modelo y dos hojas
 * (rótulo IRAM con atributos, viewport, una línea y una cota en el papel) se exporta, se vuelve a abrir en otra sesión y
 * conserva bloques, inserciones, atributos, hojas, viewports y el papel. Con BLOCKEXPORT 1 sale desarmado, como antes.
 */
test.use({ viewport: { width: 1400, height: 900 } })

const st = <T,>(page: Page, js: string) => page.evaluate((c) => new Function('s', c)((window as any).__cotaStore.getState()), js) as Promise<T>

async function cmd(page: Page, ...steps: string[]) {
  const i = page.getByTestId('command-input')
  for (const s of steps) {
    await i.fill(s)
    await i.press('Enter')
    await page.waitForTimeout(40)
  }
}

/** Lo que tiene que volver igual: bloques, la inserción del modelo y, por hoja, rótulo, viewports y papel. */
const summary = (page: Page) =>
  st<unknown>(
    page,
    `const d = s.doc
     const r = (x) => Math.round(x * 1e6) / 1e6
     const ins = (e) => ({ name: e.props.name, at: e.props.position.map(r), scale: e.props.scale.map(r), rot: r(e.props.rotation), attributes: e.props.attributes })
     return {
       blocks: d.blocks.map((b) => b.name).filter((n) => !n.startsWith('*')).sort(),
       model: d.modelEntities.filter((e) => e.type === 'INSERT').map(ins),
       layouts: d.layouts.filter((l) => l.entities.length).map((l) => ({
         name: l.name,
         inserts: l.entities.filter((e) => e.type === 'INSERT').map(ins),
         viewports: l.entities.filter((e) => e.type === 'VIEWPORT').map((e) => ({ c: e.props.center.map(r), w: r(e.props.width), h: r(e.props.height), scale: r(e.props.scale), on: e.props.on })),
         paper: l.entities.filter((e) => e.type === 'LINE' || e.type === 'DIMENSION').map((e) => e.type).sort(),
       })),
     }`,
  )

async function drawing(page: Page) {
  await page.goto('/')
  await expect(page.getByTestId('command-input')).toBeVisible()
  await st(
    page,
    `const d = s.doc
     const l0 = d.firstLayerId
     d.setBlock({ name: 'PERNO', entities: [
       { id: d.nextEntityId(), type: 'CIRCLE', layer: l0, color: 'BYBLOCK', props: { center: [0, 0, 0], radius: 3, normal: [0, 0, 1] } },
       { id: d.nextEntityId(), type: 'ATTDEF', layer: l0, props: { position: [0, -5, 0], height: 2.5, rotation: 0, justify: 'left', normal: [0, 0, 1], kind: 'text', tag: 'CODIGO', prompt: 'Code', value: 'M8' } },
     ] })
     d.addEntity({ type: 'INSERT', layer: l0, props: { name: 'PERNO', position: [100, 50, 0], scale: [2, 2, 2], rotation: 0.5, attributes: [{ tag: 'CODIGO', value: 'M10' }] } })
     d.addEntity({ type: 'LINE', layer: l0, props: { start: [0, 0, 0], end: [200, 100, 0] } })
     return true`,
  )
  await cmd(page, 'LAYOUT', 'New', 'Hoja2')
  const tabs = await st<string[]>(page, 'return s.doc.layouts.map((l) => l.name)')
  expect(tabs).toHaveLength(2)
  // Cada hoja se arma al abrirla (rótulo IRAM con atributos + viewport); en la primera, una línea y una cota en el papel.
  await page.getByTestId(`tab-${tabs[1]}`).click()
  await page.getByTestId(`tab-${tabs[0]}`).click()
  await expect.poll(() => st<boolean>(page, 'return s.doc.layouts.slice(0, 2).every((l) => l.initialized)')).toBe(true)
  await cmd(page, 'LINE', '#30,30', '#130,30', '')
  await cmd(page, 'DIMLINEAR', '#30,30', '#130,30', '#80,45')
  await expect.poll(() => st<number>(page, `return s.doc.entities.filter((e) => e.type === 'DIMENSION').length`)).toBe(1)
}

async function exportAs(page: Page, format: 'DXF' | 'DWG') {
  const file = page.waitForEvent('download', { timeout: 60_000 })
  await cmd(page, 'EXPORT', format)
  const d = await file
  return { name: d.suggestedFilename(), bytes: readFileSync((await d.path())!) }
}

async function reopen(page: Page, name: string, bytes: Buffer) {
  await page.goto('/')
  await expect(page.getByTestId('command-input')).toBeVisible()
  await page.evaluate(
    async ([n, data]) => {
      const b = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
      await (window as any).__cotaStore.getState().openDeviceFile(new File([b], n))
    },
    [name, bytes.toString('base64')],
  )
  await expect(page.locator('.cmd-output')).toContainText(`Opened "${name}"`, { timeout: 30_000 })
}

test.describe('EXPORT DXF/DWG con bloques y hojas', () => {
  for (const format of ['DXF', 'DWG'] as const)
    test(`${format}: ida y vuelta con bloques, atributos, hojas y viewports`, async ({ page }) => {
      await drawing(page)
      const before = (await summary(page)) as { blocks: string[]; model: unknown[]; layouts: Array<{ viewports: unknown[]; inserts: unknown[] }> }
      expect(before.blocks).toEqual(expect.arrayContaining(['PERNO', 'TITLE_BLOCK']))
      expect(before.layouts.length).toBeGreaterThanOrEqual(2)
      expect(before.layouts.every((l) => l.viewports.length > 0 && l.inserts.length > 0)).toBe(true)
      const out = await exportAs(page, format)
      expect(out.name).toBe(`drawing1.${format.toLowerCase()}`) // el dibujo entero, aunque la pestaña sea una hoja
      await expect(page.locator('.cmd-output')).toContainText('kept as in the drawing')
      await reopen(page, `vuelta.${format.toLowerCase()}`, out.bytes)
      expect(await summary(page)).toEqual(before)
    })

  test('BLOCKEXPORT 1 («Explode blocks»): las inserciones salen desarmadas y sin atributos nativos, como antes', async ({ page }) => {
    await drawing(page)
    await page.getByTestId('tab-Model').click()
    await cmd(page, 'BLOCKEXPORT', '1')
    const text = (await exportAs(page, 'DXF')).bytes.toString('utf8')
    expect(text).not.toMatch(/\n0\n(INSERT|ATTRIB|ATTDEF)\n/)
    expect(text).toContain('\n1\nM10\n') // el valor del atributo, como texto
  })
})
