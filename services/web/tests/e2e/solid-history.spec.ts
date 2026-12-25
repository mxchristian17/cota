import { test, expect, type Page } from '@playwright/test'

/**
 * Panel de historial de sólidos (SOLIDHISTORY): un empalme sobre una placa agujereada. Se edita el radio del
 * agujero, se suprime la resta (cambia el volumen), se deshace paso a paso y se retrocede y avanza.
 */
async function store<T>(page: Page, body: string, arg?: unknown): Promise<T> {
  return page.evaluate(
    ([b, a]) => {
      const s = (window as unknown as { __cotaStore: { getState: () => unknown } }).__cotaStore.getState()
      return new Function('s', 'arg', b as string)(s, a) as T
    },
    [body, arg] as const,
  )
}

async function typeCmd(page: Page, ...steps: string[]) {
  const input = page.getByTestId('command-input')
  for (const s of steps) {
    await input.fill(s)
    await input.press('Enter')
    await page.waitForTimeout(30)
  }
}

const PLATE = {
  op: 'FILLETEDGE',
  solid: {
    op: 'SUBTRACT',
    operands: [
      { op: 'BOX', origin: [0, 0, 0], width: 100, depth: 60, height: 20 },
      { op: 'CYLINDER', base: [50, 30, 0], radius: 10, height: 20, segments: 48 },
    ],
  },
  edges: [{ at: [50, 0, 20] }],
  radius: 2,
}

const ADD = `
  const e = s.doc.addEntity({ type: 'SOLID3D', layer: s.doc.firstLayerId, props: arg })
  s.doc.touch()
  return e.id`

/** El árbol del sólido, como lo tiene el documento. */
const propsOf = (page: Page, id: string) => store<Record<string, unknown> & { solid: Record<string, unknown> & { operands: Array<Record<string, unknown>> } }>(page, 'return JSON.parse(JSON.stringify(s.doc.getEntity(arg).props))', id)

/** Último volumen que informó MASSPROP. */
async function volume(page: Page): Promise<number> {
  const before = await page.locator('.cmd-output').innerText()
  const n = (before.match(/Volume:/g) ?? []).length
  // Con el sólido preseleccionado MASSPROP no pregunta; si no, se le da todo (cambiar la selección sería un paso de UNDO).
  await typeCmd(page, 'MASSPROP')
  if (/select/i.test(await store<string>(page, 'return String(s.prompt ?? "")'))) await typeCmd(page, 'ALL', '')
  await expect.poll(async () => ((await page.locator('.cmd-output').innerText()).match(/Volume:/g) ?? []).length, { timeout: 30_000 }).toBeGreaterThan(n)
  const all = [...(await page.locator('.cmd-output').innerText()).matchAll(/Volume:\s+([\d.]+)/g)]
  return Number(all[all.length - 1][1])
}

test('SOLIDHISTORY: editar, suprimir, deshacer, retroceder y avanzar desde el panel', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('command-input')).toBeVisible()
  const id = await store<string>(page, ADD, PLATE)
  await typeCmd(page, 'ZOOM', 'E')
  await page.evaluate((x) => (window as unknown as { __cotaStore: { setState: (p: object) => void } }).__cotaStore.setState({ selection: [x] }), id)
  await typeCmd(page, 'SOLIDHISTORY')

  const panel = page.getByTestId('solid-history')
  await expect(panel).toBeVisible()
  await expect(panel.locator('.hist-item')).toHaveCount(4)
  await expect(panel.locator('.hist-item').nth(0)).toContainText('Box')
  await expect(panel.locator('.hist-item').nth(1)).toContainText('Subtract')
  await expect(panel.locator('.hist-item').nth(2)).toContainText('Cylinder')
  await expect(panel.locator('.hist-item').nth(3)).toContainText('Fillet')
  await expect(page.getByTestId('hist-active-0.0')).toBeDisabled() // la base no se suprime

  // Editar el radio del agujero (SOLIDPARAM por debajo).
  await page.getByTestId('hist-item-0.1').locator('.hist-name').click()
  await page.getByTestId('hist-param-0.1.radius').fill('15')
  await page.getByTestId('hist-param-0.1.radius').press('Enter')
  await expect.poll(async () => (await propsOf(page, id)).solid.operands[1].radius).toBe(15)
  const holed = await volume(page)
  expect(holed).toBeLessThan(120_000 - Math.PI * 225 * 20 + 500)

  // Suprimir la resta (con un comando esperando: el panel lo cancela, como un botón de la barra): el volumen vuelve al
  // de la caja (menos el empalme).
  await typeCmd(page, 'LINE')
  await page.getByTestId('hist-active-0').click()
  await expect.poll(async () => (await propsOf(page, id)).solid.suppressed).toBe(true)
  await expect(page.getByTestId('hist-item-0')).toHaveClass(/hist-suppressed/)
  await expect(page.getByTestId('hist-item-0.1')).toHaveClass(/hist-off/)
  expect(await volume(page)).toBeGreaterThan(119_800)

  // Un paso de deshacer por acción: primero vuelve la resta, después el radio.
  await typeCmd(page, 'UNDO')
  await expect.poll(async () => (await propsOf(page, id)).solid.suppressed).toBeUndefined()
  expect((await propsOf(page, id)).solid.operands[1].radius).toBe(15)
  await typeCmd(page, 'UNDO')
  await expect.poll(async () => (await propsOf(page, id)).solid.operands[1].radius).toBe(10)

  // Retroceder a la caja y avanzar.
  await page.getByTestId('hist-open-0.0').click()
  await page.getByTestId('hist-roll-0.0').click()
  await expect(page.getByTestId('hist-rolled')).toContainText('2 operations rolled back')
  await expect.poll(async () => (await propsOf(page, id)).rolledBack).toBe(true)
  expect(await volume(page)).toBeCloseTo(120_000, -1)
  await page.getByTestId('hist-forward').click()
  await expect(page.getByTestId('hist-rolled')).toHaveCount(0)
  await expect.poll(async () => (await propsOf(page, id)).rolledBack).toBeUndefined()

  // Se cierra con su botón.
  await panel.getByRole('button', { name: 'Close' }).click()
  await expect(panel).toHaveCount(0)
})

test('Propiedades muestra la historia del sólido y deja cambiar cualquier paso', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('command-input')).toBeVisible()
  const id = await store<string>(page, ADD, PLATE)
  await typeCmd(page, 'ZOOM', 'E')
  await page.evaluate((x) => {
    const s = (window as unknown as { __cotaStore: { setState: (p: object) => void; getState: () => { openProperties: () => void } } }).__cotaStore
    s.getState().openProperties()
    s.setState({ selection: [x] })
  }, id)
  const panel = page.getByTestId('properties')
  await expect(panel.locator('.hist-item')).toHaveCount(4)

  // Una medida se escribe con cuentas; lo que no es un número se avisa en el campo y no cambia nada.
  await page.getByTestId('prop-hist-open-0.0').click()
  const width = page.getByTestId('prop-hist-param-0.0.width')
  await width.fill('ancho')
  await width.press('Enter')
  await expect(panel.getByRole('alert')).toHaveText('Not a number')
  await width.fill('240/2')
  await width.press('Enter')
  await expect.poll(async () => (await propsOf(page, id)).solid.operands[0].width).toBe(120)
  await expect(panel.getByRole('alert')).toHaveCount(0)

  // El boceto de la base: se abre como objetos 2D, se cambia con un comando y la pieza se rehace.
  await page.getByTestId('prop-hist-edit-sketch-0.0').click()
  const bar = page.getByTestId('feature-edit-bar')
  await expect(bar).toContainText('Editing Box sketch')
  await typeCmd(page, 'SCALE', 'L', '', '0,0', '2')
  await bar.getByRole('button', { name: 'Finish' }).click()
  await expect(bar).toHaveCount(0)
  await expect.poll(async () => (await propsOf(page, id)).solid.operands[0].width).toBe(240)
  expect((await propsOf(page, id)).solid.operands[0].depth).toBe(120)
  await expect(panel.locator('.hist-item')).toHaveCount(4)

  // El empalme pasa a hacerse antes que la resta, con otro nombre; y un paso se borra.
  await page.getByTestId('prop-hist-open-root').click()
  await page.getByTestId('prop-hist-name-root').fill('Front edge')
  await page.getByTestId('prop-hist-name-root').press('Enter')
  await expect(page.getByTestId('prop-hist-open-root')).toContainText('Front edge')
  await page.getByTestId('prop-hist-earlier-root').click()
  await expect(panel.locator('.hist-item').nth(1)).toContainText('Front edge')
  await expect(page.getByTestId('prop-hist-name-0')).toHaveValue('Front edge')
  await page.getByTestId('prop-hist-delete-0').click()
  await expect(panel.locator('.hist-item')).toHaveCount(3)
  await typeCmd(page, 'UNDO')
  await expect(panel.locator('.hist-item')).toHaveCount(4)

  // Deshacer el Edit sketch cierra la edición y vuelve a la UCS de antes.
  await page.getByTestId('prop-hist-open-1').click()
  await page.getByTestId('prop-hist-edit-sketch-1').click()
  await expect(bar).toBeVisible()
  await typeCmd(page, 'UNDO')
  await expect(bar).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => (window as unknown as { __cotaStore: { getState: () => { ucsName: string | null } } }).__cotaStore.getState().ucsName)).toBe('World')
})
