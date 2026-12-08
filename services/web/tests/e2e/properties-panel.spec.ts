import { test, expect, type Page } from '@playwright/test'

/**
 * Paleta de Propiedades estilo CAD clásico: selector de tipo con cantidades, categorías, *VARIES*, edición
 * en bloque con un paso de deshacer, filas de sólo lectura y ningún campo editable sin efecto.
 */

type Ent = { id: string; type: string; layer: string; color?: string; props: Record<string, unknown> }

async function typeCmd(page: Page, ...steps: string[]) {
  const input = page.getByTestId('command-input')
  for (const s of steps) {
    await input.fill(s)
    await input.press('Enter')
    await page.waitForTimeout(30)
  }
}

const entities = (page: Page): Promise<Ent[]> =>
  page.evaluate(() => (window as unknown as { __cotaStore: { getState: () => { doc: { entities: Ent[] } } } }).__cotaStore.getState().doc.entities.map((e) => JSON.parse(JSON.stringify(e))))

const select = (page: Page, ids: string[]) =>
  page.evaluate((ids) => (window as unknown as { __cotaStore: { setState: (p: object) => void } }).__cotaStore.setState({ selection: ids }), ids)

const layerId = (page: Page, name: string) =>
  page.evaluate(
    (name) =>
      (window as unknown as { __cotaStore: { getState: () => { layerSvc: { list: () => { id: string; name: string }[] } } } }).__cotaStore
        .getState()
        .layerSvc.list()
        .find((l) => l.name === name)?.id,
    name,
  )

const props = (page: Page) => page.getByTestId('properties')

test.describe('Paleta de Propiedades estilo CAD clásico', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/')
    await page.waitForFunction(() => !!(window as unknown as { __cotaStore?: unknown }).__cotaStore)
    // La paleta arranca minimizada: estas pruebas miran su contenido.
    await page.evaluate(() => (window as unknown as { __cotaStore: { getState: () => { setPropsPalette: (p: object) => void } } }).__cotaStore.getState().setPropsPalette({ minimized: false }))
    await expect(page.getByTestId('command-input')).toBeVisible()
  })

  test('una línea: Layer, Color y End X cambian el dibujo y cada uno se deshace en un paso', async ({ page }) => {
    await page.evaluate(() => (window as unknown as { __cotaStore: { getState: () => { createLayer: (n: string) => void } } }).__cotaStore.getState().createLayer('Walls'))
    await typeCmd(page, 'LINE', '#0,0', '#30,40', '')
    await typeCmd(page, 'ZOOM', 'E')
    const [line] = await entities(page)
    await select(page, [line.id])

    await expect(page.getByTestId('prop-type-filter')).toHaveText('Line')
    await expect(page.getByTestId('prop-cat-General')).toBeVisible()
    await expect(page.getByTestId('prop-cat-Geometry')).toBeVisible()
    // Derivados en gris, sin editor.
    await expect(page.getByTestId('prop-field-_len')).toContainText('50')
    await expect(page.getByTestId('prop-field-_len').locator('input, select')).toHaveCount(0)

    const walls = await layerId(page, 'Walls')
    await page.getByTestId('prop-layer').selectOption(walls!)
    await expect.poll(async () => (await entities(page))[0].layer).toBe(walls)

    await page.getByTestId('prop-color').selectOption('#ff0000')
    await expect.poll(async () => (await entities(page))[0].color).toBe('#ff0000')

    const canvas = page.locator('canvas').first()
    const before = await canvas.screenshot()
    const endX = page.getByTestId('prop-field-end.x')
    await endX.click()
    await endX.fill('80')
    await endX.press('Enter')
    await expect.poll(async () => ((await entities(page))[0].props.end as number[])[0]).toBe(80)
    await expect.poll(async () => !(await canvas.screenshot()).equals(before)).toBe(true) // se ve en el dibujo
    await expect(page.getByTestId('prop-field-_len')).not.toContainText('50') // el largo se recalcula

    // Deshacer: un paso por cambio, en orden inverso.
    await typeCmd(page, 'U')
    await expect.poll(async () => ((await entities(page))[0].props.end as number[])[0]).toBe(30)
    await typeCmd(page, 'U')
    await expect.poll(async () => (await entities(page))[0].color).toBeUndefined()
    await typeCmd(page, 'U')
    await expect.poll(async () => (await entities(page))[0].layer).toBe('0')
  })

  test('selección mixta: «All (5)», *VARIES*, edición en bloque y filtro por tipo', async ({ page }) => {
    await typeCmd(page, 'LINE', '#0,0', '#10,0', '')
    await typeCmd(page, 'LINE', '#0,5', '#20,5', '')
    await typeCmd(page, 'LINE', '#0,10', '#30,10', '')
    await typeCmd(page, 'CIRCLE', '#50,0', '5')
    await typeCmd(page, 'CIRCLE', '#70,0', '8')
    const es = await entities(page)
    await page.evaluate((id) => {
      const st = (window as unknown as { __cotaStore: { getState: () => { setEntitiesCommon: (ids: string[], k: string, v: string) => void } } }).__cotaStore.getState()
      st.setEntitiesCommon([id], 'color', '#00ff00')
    }, es[3].id)
    await select(page, es.map((e) => e.id))

    const filter = page.getByTestId('prop-type-filter')
    await expect(filter.locator('option')).toHaveText(['All (5)', 'Line (3)', 'Circle (2)'])
    // Con «All» sólo la General; el color difiere.
    await expect(page.getByTestId('prop-cat-Geometry')).toHaveCount(0)
    await expect(page.getByTestId('prop-color')).toHaveValue('')
    await expect(page.getByTestId('prop-color').locator('option').first()).toHaveText('*VARIES*')

    // Color en bloque: las 5, en un solo paso de deshacer.
    await page.getByTestId('prop-color').selectOption('#ff0000')
    await expect.poll(async () => (await entities(page)).map((e) => e.color)).toEqual(Array(5).fill('#ff0000'))
    await typeCmd(page, 'U')
    await expect.poll(async () => (await entities(page)).map((e) => e.color ?? 'BYLAYER')).toEqual(['BYLAYER', 'BYLAYER', 'BYLAYER', '#00ff00', 'BYLAYER'])

    // Filtrar por tipo: los campos de las líneas, End X *VARIES*, y editarlo cambia las 3.
    await select(page, es.map((e) => e.id))
    await filter.selectOption({ label: 'Line (3)' })
    await expect(page.getByTestId('prop-cat-Geometry')).toBeVisible()
    const endX = page.getByTestId('prop-field-end.x')
    await expect(endX).toHaveValue('')
    await expect(endX).toHaveAttribute('placeholder', '*VARIES*')
    await expect(page.getByTestId('prop-field-start.x')).toHaveValue('0')
    await endX.fill('50')
    await endX.press('Enter')
    await expect.poll(async () => (await entities(page)).filter((e) => e.type === 'LINE').map((e) => (e.props.end as number[])[0])).toEqual([50, 50, 50])
    expect((await entities(page)).filter((e) => e.type === 'CIRCLE').map((e) => e.props.radius)).toEqual([5, 8])

    // Plegar una categoría.
    await page.getByTestId('prop-cat-Geometry').click()
    await expect(page.getByTestId('prop-field-end.x')).toHaveCount(0)
    await page.getByTestId('prop-cat-Geometry').click()
    await expect(page.getByTestId('prop-field-end.x')).toBeVisible()
  })

  test('Esc cancela, un valor inválido vuelve al actual y la capa bloqueada no se edita', async ({ page }) => {
    await typeCmd(page, 'CIRCLE', '#0,0', '10')
    const [c] = await entities(page)
    await select(page, [c.id])
    const radius = page.getByTestId('prop-field-radius')
    await radius.fill('25')
    await radius.press('Escape')
    await expect(radius).toHaveValue('10')
    expect((await entities(page))[0].props.radius).toBe(10)
    await expect(props(page)).toBeVisible() // Esc no deselecciona

    await radius.fill('-3')
    await radius.press('Enter')
    await expect(radius).toHaveValue('10')
    expect((await entities(page))[0].props.radius).toBe(10)
    await expect(page.locator('.cmd-output')).toContainText('Invalid value for Radius')

    await page.evaluate(() => {
      const st = (window as unknown as { __cotaStore: { getState: () => { layerSvc: { list: () => { id: string }[] }; toggleLayerLock: (id: string) => void } } }).__cotaStore.getState()
      st.toggleLayerLock(st.layerSvc.list()[0].id)
    })
    await select(page, [c.id])
    await expect(page.getByTestId('prop-_locked')).toBeVisible()
    await expect(props(page).locator('input, select:not([data-testid=prop-type-filter])')).toHaveCount(0)
  })

  test('sólidos: «Solid type» de sólo lectura; las hojas paramétricas se editan', async ({ page }) => {
    await typeCmd(page, 'BOX', '#0,0', '#20,20', '20')
    await typeCmd(page, 'BOX', '#10,10', '#30,30', '20')
    const boxes = await entities(page)
    await select(page, [boxes[0].id])
    await expect(page.getByTestId('prop-type-filter')).toHaveText('3D Solid')
    await expect(page.getByTestId('prop-field-_op')).toContainText('Box')
    // El tipo de línea no se dibuja en un sólido: en gris.
    await expect(page.getByTestId('prop-linetype')).toHaveClass(/prop-ro/)
    await expect(page.getByTestId('prop-linetype').locator('select')).toHaveCount(0)
    await expect(page.getByTestId('prop-ltscale').locator('input')).toHaveCount(0)
    const width = page.getByTestId('prop-field-width')
    await width.fill('35')
    await width.press('Enter')
    await expect.poll(async () => (await entities(page))[0].props.width).toBe(35)

    await select(page, boxes.map((b) => b.id))
    await typeCmd(page, 'UNION')
    const [u] = await entities(page)
    await select(page, [u.id])
    await expect(page.getByTestId('prop-field-_op')).toContainText('Union')
    await expect(page.getByTestId('prop-field-_op').locator('input, select')).toHaveCount(0)
    await expect(props(page).locator('[data-testid^=prop-field-]').locator('input, select')).toHaveCount(0)
  })
})
