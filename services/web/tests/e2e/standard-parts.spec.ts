import { expect, test, type Page } from '@playwright/test'

/** Piezas estándar: el panel, la medida según el agujero, Propiedades, la lista de piezas y las descargas. */

type Store = { getState(): any; setState(p: object): void }
declare const window: Window & { __cotaStore: Store }

const inserts = (page: Page): Promise<Array<[string, number[]]>> =>
  page.evaluate(() =>
    window.__cotaStore
      .getState()
      .doc.entities.filter((e: any) => e.type === 'INSERT')
      .map((e: any) => [e.props.name, e.props.position.map((v: number) => Math.round(v * 100) / 100)]),
  )
const run = (page: Page, line: string): Promise<void> => page.evaluate((l) => window.__cotaStore.getState().runScript(l, { fresh: true }), line)
const screenOf = (page: Page, p: { x: number; y: number; z: number }): Promise<[number, number]> =>
  page.evaluate((q) => {
    const r = document.querySelector('.center canvas')!.getBoundingClientRect()
    const [x, y] = window.__cotaStore.getState().activeViewport.project(q)
    return [x + r.left, y + r.top] as [number, number]
  }, p)

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.waitForFunction(() => !!window.__cotaStore?.getState().activeViewport)
})

test('se busca, se pone en cada agujero con su medida y se termina con Enter', async ({ page }) => {
  await page.evaluate(() => {
    const s = window.__cotaStore.getState()
    const holes = [
      [-35, -15, 4.5],
      [0, 10, 6.75],
      [35, -15, 3.3],
    ].map(([x, y, radius]) => ({ op: 'CYLINDER', base: [x, y, -1], axis: [0, 0, 1], radius, height: 22 }))
    s.doc.addEntity({ type: 'SOLID3D', layer: '0', props: { op: 'SUBTRACT', operands: [{ op: 'BOX', origin: [-60, -40, 0], width: 120, depth: 80, height: 20 }, ...holes] } })
    s.doc.touch()
    const v = s.activeViewport
    v.setCamera({ ...v.getCamera(), target: [0, 0, 10], az: -1.2, el: 0.75, radius: 190 })
  })
  await run(page, 'PARTS')
  const panel = page.getByTestId('parts-panel')
  await expect(panel.locator('.pt-card img').first()).toBeVisible({ timeout: 20_000 })

  await page.getByTestId('parts-search').fill('nothing like this')
  await expect(page.getByTestId('parts-empty')).toBeVisible()
  await page.getByTestId('parts-search').fill('allen m8 30')
  await expect(page.getByTestId('parts-title')).toHaveText('ISO 4762 - M8 x 30')

  await page.getByTestId('parts-place').click()
  await expect(page.getByTestId('parts-place')).toHaveText('Done placing')
  for (const [i, [x, y]] of [[-35, -15], [0, 10], [35, -15]].entries()) {
    const [sx, sy] = await screenOf(page, { x, y, z: 20 })
    await page.mouse.move(sx, sy)
    await page.mouse.click(sx, sy)
    await expect.poll(async () => (await inserts(page)).length).toBe(i + 1)
  }
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('parts-place')).toHaveText('Place')
  expect(await inserts(page)).toEqual([
    ['ISO 4762 - M8 x 30', [-35, -15, 20]],
    ['ISO 4762 - M12 x 35', [0, 10, 20]],
    ['ISO 4762 - M6 x 30', [35, -15, 20]],
  ])

  // Lo guardado y lo último que se usó quedan para la próxima vez.
  await page.getByTestId('parts-save').click()
  await page.getByTestId('parts-search').fill('')
  await expect(page.getByTestId('parts-chip')).toHaveText(['ISO 4762 M6 x 30', 'ISO 4762 M12 x 35', 'ISO 4762 M8 x 30'])
  await page.reload()
  await page.waitForFunction(() => !!window.__cotaStore?.getState().activeViewport)
  await run(page, 'PARTS')
  await expect(page.getByTestId('parts-chip')).toHaveCount(3)
  await expect(page.getByTestId('parts-save')).toHaveAttribute('aria-pressed', 'true')
})

test('Propiedades cambia la medida de todas las iguales y la lista de piezas las describe', async ({ page }) => {
  for (const line of ['-PARTS "ISO 4017 - M8 x 40" 0,0,0 40,0,0 ', '-PARTS "ISO 4017 - M8 x 60" 80,0,0 ']) await run(page, line)
  await run(page, 'PROPERTIES')
  const select = (ix: number[]) =>
    page.evaluate((ix) => {
      const list = window.__cotaStore.getState().doc.entities.filter((e: any) => e.type === 'INSERT')
      window.__cotaStore.setState({ selection: ix.map((i) => list[i].id) })
    }, ix)
  const names = async (): Promise<string[]> => (await inserts(page)).map(([n]) => n)

  await select([0])
  await page.getByTestId('prop-part-same').click()
  await page.getByTestId('prop-part-size').selectOption('M10')
  expect(await names()).toEqual(['ISO 4017 - M10 x 40', 'ISO 4017 - M10 x 40', 'ISO 4017 - M8 x 60'])
  await select([0, 1, 2])
  await expect(page.getByTestId('prop-part-size')).toHaveValue('')
  await page.getByTestId('prop-part-length').selectOption('50')
  expect(await names()).toEqual(['ISO 4017 - M10 x 50', 'ISO 4017 - M10 x 50', 'ISO 4017 - M8 x 50'])
  await page.evaluate(() => window.__cotaStore.getState().undo())
  expect((await names())[2]).toBe('ISO 4017 - M8 x 60')

  await run(page, 'ASSEMBLY')
  await page.getByText('Parts list').click()
  await expect(page.getByTestId('asm-bom')).toContainText('Hexagon head screw, fully threaded')
})

test('la pieza sola se descarga como dibujo, STEP y DXF', async ({ page }) => {
  await run(page, 'PARTS')
  await page.getByTestId('parts-search').fill('nut m10')
  for (const [format, name] of [['drawing', 'ISO 4032 - M10.cota'], ['dxf', 'ISO 4032 - M10.dxf'], ['step', 'ISO 4032 - M10.step']]) {
    await page.getByTestId('parts-download').click()
    const [file] = await Promise.all([page.waitForEvent('download', { timeout: 40_000 }), page.getByTestId(`parts-download-${format}`).click()])
    expect(file.suggestedFilename()).toBe(name)
  }
  expect(await inserts(page)).toEqual([])
})

test('un tornillo hace su agujero con alojamiento y trae las arandelas y la tuerca', async ({ page }) => {
  await page.evaluate(() => {
    const s = window.__cotaStore.getState()
    s.doc.addEntity({ type: 'SOLID3D', layer: '0', props: { op: 'BOX', origin: [-40, -30, 0], width: 80, depth: 60, height: 20 } })
    s.doc.touch()
    const v = s.activeViewport
    v.setCamera({ ...v.getCamera(), target: [0, 0, 10], az: -1.2, el: 0.75, radius: 150 })
  })
  await run(page, 'PARTS')
  await page.getByTestId('parts-search').fill('allen m8 30')
  await page.getByTestId('parts-set').check()
  await page.getByTestId('parts-hole').selectOption('Through')
  await page.getByTestId('parts-place').click()
  // Recién ahora el comando espera el punto: un clic antes elegiría la placa.
  await expect(page.locator('body')).toContainText('Match (on)/Set (on)/Hole (through)')
  const [x, y] = await screenOf(page, { x: 12, y: -6, z: 20 })
  await page.mouse.move(x, y)
  await page.mouse.click(x, y)
  await expect.poll(async () => (await inserts(page)).map(([n]) => n)).toEqual(['ISO 4762 - M8 x 25', 'ISO 7089 - M8', 'ISO 4032 - M8'])
  await page.keyboard.press('Enter')
  const solid = () =>
    page.evaluate(() => {
      const e = window.__cotaStore.getState().doc.entities.find((v: any) => v.type === 'SOLID3D')
      return [e.props.op, e.props.operands?.length ?? 0]
    })
  expect(await solid()).toEqual(['SUBTRACT', 3])

  // Las opciones que no van con una pieza no se ofrecen.
  await page.getByTestId('parts-search').fill('grower m8')
  await expect(page.getByTestId('parts-title')).toHaveText('DIN 127 B - M8')
  await expect(page.getByTestId('parts-hole')).toHaveCount(0)
  await page.getByTestId('parts-search').fill('prisionero m8 punta plana')
  await expect(page.getByTestId('parts-title')).toHaveText(/ISO 4026 - M8/)
  await expect(page.getByTestId('parts-set')).toHaveCount(0)
  await expect(page.getByTestId('parts-hole').locator('option')).toHaveText(['Leave the face as it is', 'Make a tapped hole'])

  await page.evaluate(() => window.__cotaStore.getState().undo())
  expect(await solid()).toEqual(['BOX', 0])
})
