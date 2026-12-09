import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'

/**
 * Tolerancias geométricas: el diálogo «Geometric Tolerance» de `TOLERANCE` (símbolo, ⌀, valor, condición de
 * material y referencias), la ubicación del marco con un clic, la edición con doble clic, `DATUM` y el export DXF.
 */

async function typeCmd(page: Page, ...steps: string[]) {
  const input = page.getByTestId('command-input')
  for (const s of steps) {
    await input.fill(s)
    await input.press('Enter')
    await page.waitForTimeout(40)
  }
}

type Dim = { id: string; dimType: string; override: string | null; textPos: number[] }
const dims = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __cotaStore: { getState: () => { doc: { entities: { id: string; type: string; props: { dimType: string; textOverride?: string | null; textPos: number[] } }[] } } } }
    return w.__cotaStore
      .getState()
      .doc.entities.filter((e) => e.type === 'DIMENSION')
      .map((e) => ({ id: e.id, dimType: e.props.dimType, override: e.props.textOverride ?? null, textPos: e.props.textPos }))
  }) as Promise<Dim[]>

async function exportDxf(page: Page): Promise<string> {
  const [d] = await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), typeCmd(page, 'EXPORT', 'DXF')])
  return readFileSync((await d.path())!, 'utf8')
}

test.describe('Tolerancias geométricas', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/')
    await page.waitForFunction(() => !!(window as unknown as { __cotaStore?: unknown }).__cotaStore)
    await expect(page.getByTestId('command-input')).toBeVisible()
  })

  test('TOLERANCE: diálogo, ubicación con un clic, edición con doble clic y export DXF', async ({ page }) => {
    await typeCmd(page, 'TOLERANCE')
    const dlg = page.getByTestId('tol-dialog')
    await expect(dlg).toBeVisible()
    await expect(dlg.getByRole('dialog')).toContainText('Geometric Tolerance')
    await expect(page.getByTestId('tol-ok')).toBeDisabled()
    // Símbolo de posición, zona ⌀0.2 con máximo material y referencias A y B.
    await page.getByTestId('tol-sym-0').click()
    await expect(page.getByTestId('tol-symbols')).toBeVisible()
    await page.getByTestId('tol-symbol-position').click()
    await expect(page.getByTestId('tol-symbols')).toBeHidden()
    await page.getByTestId('tol-dia-0-0').click()
    await page.getByTestId('tol-val-0-0').fill('0.2')
    await page.getByTestId('tol-mc-0-0').selectOption('M')
    await page.getByTestId('tol-datum-0-0').fill('a')
    await expect(page.getByTestId('tol-datum-0-0')).toHaveValue('A')
    await page.getByTestId('tol-datum-0-1').fill('B')
    await expect(page.getByTestId('tol-preview').locator('line')).toHaveCount(3 + 4)
    await page.getByTestId('tol-ok').click()
    await expect(dlg).toBeHidden()

    // Ubicación con un clic sobre el dibujo (la vista muestra 200 unidades de alto centradas en el origen).
    const box = (await page.locator('canvas').boundingBox())!
    const [cx, cy, sc] = [box.x + box.width / 2, box.y + box.height / 2, box.height / 200]
    const at = (x: number, y: number): [number, number] => [cx + x * sc, cy - y * sc]
    await page.mouse.move(...at(18, 8))
    await page.mouse.move(...at(20, 10))
    await page.mouse.click(...at(20, 10))
    await expect.poll(async () => (await dims(page)).map((d) => `${d.dimType}:${d.override}`)).toEqual(['TOLERANCE:{\\Fgdt;j}%%v{\\Fgdt;n}0.2{\\Fgdt;m}%%v%%vA%%vB%%v'])
    const [f] = await dims(page)
    expect(Math.abs(f.textPos[0] - 20)).toBeLessThan(3)
    expect(Math.abs(f.textPos[1] - 10)).toBeLessThan(3)

    // Doble clic sobre el marco: el diálogo vuelve con el cuadro cargado; se cambia el valor.
    await page.evaluate((id) => (window as unknown as { __cotaStore: { getState: () => { entityDoubleClick: (id: string) => void } } }).__cotaStore.getState().entityDoubleClick(id), f.id)
    await expect(dlg).toBeVisible()
    await expect(page.getByTestId('tol-val-0-0')).toHaveValue('0.2')
    await expect(page.getByTestId('tol-datum-0-1')).toHaveValue('B')
    await page.getByTestId('tol-val-0-0').fill('0.3')
    await page.getByTestId('tol-ok').click()
    await expect.poll(async () => (await dims(page))[0].override).toBe('{\\Fgdt;j}%%v{\\Fgdt;n}0.3{\\Fgdt;m}%%v%%vA%%vB%%v')

    // Cancel no dibuja nada y deja la línea de comandos libre.
    await typeCmd(page, 'TOLERANCE')
    await page.getByTestId('tol-cancel').click()
    await expect(dlg).toBeHidden()
    await typeCmd(page, 'DATUM', '', '#0,-20', '#0,-40')
    await expect.poll(async () => (await dims(page)).map((d) => `${d.dimType}:${d.override}`)).toEqual(['TOLERANCE:{\\Fgdt;j}%%v{\\Fgdt;n}0.3{\\Fgdt;m}%%v%%vA%%vB%%v', 'DATUM:A'])

    // DXF: dos entidades TOLERANCE nativas (el símbolo de referencia con su XDATA).
    const dxf = await exportDxf(page)
    expect(dxf.match(/\n\s*0\r?\nTOLERANCE\r?\n/g)).toHaveLength(2)
    expect(dxf).toContain('{\\Fgdt;j}%%v{\\Fgdt;n}0.3{\\Fgdt;m}%%v%%vA%%vB%%v')
  })
})
