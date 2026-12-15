import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'

/**
 * Símbolos de fabricación: los diálogos «Surface Texture», «Welding Symbol» y «Edge Symbol» con su vista
 * previa, la ubicación con clics o por la línea de comandos, la edición con doble clic, el botón de la barra
 * «Dimension», la variante `-SURFTEXTURE` y el export DXF (INSERT con XDATA `COTA`).
 */

async function typeCmd(page: Page, ...steps: string[]) {
  const input = page.getByTestId('command-input')
  for (const s of steps) {
    await input.fill(s)
    await input.press('Enter')
    await page.waitForTimeout(40)
  }
}

type Dim = { id: string; dimType: string; override: string | null; textPos: number[]; points: number[][] }
const dims = (page: Page) =>
  page.evaluate(() => {
    type E = { id: string; type: string; props: { dimType: string; textOverride?: string | null; textPos: number[]; points: number[][] } }
    const w = window as unknown as { __cotaStore: { getState: () => { doc: { entities: E[] } } } }
    return w.__cotaStore
      .getState()
      .doc.entities.filter((e) => e.type === 'DIMENSION')
      .map((e) => ({ id: e.id, dimType: e.props.dimType, override: e.props.textOverride ?? null, textPos: e.props.textPos, points: e.props.points }))
  }) as Promise<Dim[]>

const summary = async (page: Page) => (await dims(page)).map((d) => `${d.dimType}:${d.override}`)

const doubleClick = (page: Page, id: string) =>
  page.evaluate((x) => (window as unknown as { __cotaStore: { getState: () => { entityDoubleClick: (id: string) => void } } }).__cotaStore.getState().entityDoubleClick(x), id)

async function exportDxf(page: Page): Promise<string> {
  const [d] = await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), typeCmd(page, 'EXPORT', 'DXF')])
  return readFileSync((await d.path())!, 'utf8')
}

test.describe('Símbolos de fabricación', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/')
    await page.waitForFunction(() => !!(window as unknown as { __cotaStore?: unknown }).__cotaStore)
    await expect(page.getByTestId('command-input')).toBeVisible()
  })

  test('SURFTEXTURE desde la barra Dimension: diálogo, ubicación con un clic, giro, doble clic y -SURFTEXTURE', async ({ page }) => {
    await page.getByTestId('command-cat-Tools').click()
    await page.getByTestId('menu-toolbar-dimension').click()
    await page.getByTestId('tb-dimension-surftexture').click()
    const dlg = page.getByTestId('sym-dialog')
    await expect(dlg).toBeVisible()
    await expect(dlg.getByRole('dialog')).toContainText('Surface Texture')
    await expect(page.getByTestId('surf-line-0')).toHaveValue('Ra 3,2')
    await expect(page.getByTestId('surf-process-MRR')).toHaveAttribute('aria-checked', 'true')
    await page.getByTestId('surf-process-NMR').click()
    await page.getByTestId('surf-line-1').fill('U Rz 12,5')
    await page.getByTestId('surf-lay').selectOption('M')
    await page.getByTestId('surf-around').check()
    // Vista previa: el símbolo con la misma geometría del dibujo (trazos de los textos incluidos).
    await expect(page.getByTestId('sym-preview').locator('polyline').first()).toBeVisible()
    await page.getByTestId('sym-ok').click()
    await expect(dlg).toBeHidden()

    // Ubicación con un clic sobre el dibujo (la vista muestra 200 unidades de alto centradas en el origen); Enter = sin giro.
    const box = (await page.locator('canvas').boundingBox())!
    const [cx, cy, sc] = [box.x + box.width / 2, box.y + box.height / 2, box.height / 200]
    const at = (x: number, y: number): [number, number] => [cx + x * sc, cy - y * sc]
    await page.mouse.move(...at(18, 8))
    await page.mouse.move(...at(20, 10))
    await page.mouse.click(...at(20, 10))
    await typeCmd(page, '')
    await expect.poll(() => summary(page)).toEqual(['SURFACE:NMR|Ra 3,2|U Rz 12,5|LAY=M|AROUND'])
    const [s] = await dims(page)
    expect(Math.abs(s.textPos[0] - 20)).toBeLessThan(3)
    expect(Math.abs(s.textPos[1] - 10)).toBeLessThan(3)

    // Doble clic: el diálogo vuelve con el símbolo cargado; se cambia el primer requisito.
    await doubleClick(page, s.id)
    await expect(dlg).toBeVisible()
    await expect(page.getByTestId('surf-process-NMR')).toHaveAttribute('aria-checked', 'true')
    await expect(page.getByTestId('surf-line-1')).toHaveValue('U Rz 12,5')
    await page.getByTestId('surf-line-0').fill('Ra 1,6')
    await page.getByTestId('sym-ok').click()
    await expect.poll(async () => (await dims(page))[0].override).toBe('NMR|Ra 1,6|U Rz 12,5|LAY=M|AROUND')

    // Cancel no dibuja; la variante de línea de comandos acepta la especificación entera y el giro.
    await typeCmd(page, 'SURFTEXTURE')
    await page.getByTestId('sym-cancel').click()
    await expect(dlg).toBeHidden()
    await typeCmd(page, '-SURFTEXTURE', 'MRR|Ra 6,3', '#-40,0', '90')
    await expect.poll(() => summary(page)).toEqual(['SURFACE:NMR|Ra 1,6|U Rz 12,5|LAY=M|AROUND', 'SURFACE:MRR|Ra 6,3'])
  })

  test('WELDSYMBOL y EDGESYMBOL: diálogos, directriz, nota general y export DXF', async ({ page }) => {
    await typeCmd(page, 'WELDSYMBOL')
    const dlg = page.getByTestId('sym-dialog')
    await expect(dlg.getByRole('dialog')).toContainText('Welding Symbol')
    await expect(page.getByTestId('weld-kind-arrow')).toHaveValue('fillet')
    await expect(page.getByTestId('weld-size-arrow')).toHaveValue('a5')
    await expect(page.getByTestId('weld-size-other')).toBeDisabled()
    await page.getByTestId('weld-kind-other').selectOption('fillet')
    await page.getByTestId('weld-size-other').fill('a5')
    await page.getByTestId('weld-length-arrow').fill('100')
    await page.getByTestId('weld-field').check()
    await page.getByTestId('weld-tail').fill('111')
    await page.getByTestId('sym-ok').click()
    await expect(dlg).toBeHidden()
    await typeCmd(page, '#0,0', '#20,10')
    await expect.poll(() => summary(page)).toEqual(['WELD:ARROW=a5 FILLET 100|OTHER=a5 FILLET|FIELD|TAIL=111'])
    const [w] = await dims(page)
    expect(w.points).toEqual([[0, 0, 0]])

    // Sin ningún lado no hay símbolo: OK queda deshabilitado.
    await doubleClick(page, w.id)
    await page.getByTestId('weld-kind-arrow').selectOption('')
    await page.getByTestId('weld-kind-other').selectOption('')
    await expect(page.getByTestId('sym-ok')).toBeDisabled()
    await page.getByTestId('weld-kind-other').selectOption('v')
    await page.getByTestId('sym-ok').click()
    await expect.poll(async () => (await dims(page))[0].override).toBe('OTHER=a5 V|FIELD|TAIL=111')

    // Aristas: un tamaño sin signo no vale; con signo y área A2, con directriz.
    await typeCmd(page, 'EDGESYMBOL')
    await expect(dlg.getByRole('dialog')).toContainText('Edge Symbol')
    await expect(page.getByTestId('edge-size')).toHaveValue('-0,3')
    await page.getByTestId('edge-size').fill('0,3')
    await expect(page.getByTestId('edge-error')).toBeVisible()
    await expect(page.getByTestId('sym-ok')).toBeDisabled()
    await page.getByTestId('edge-size').fill('+0,3')
    await page.getByTestId('edge-area').selectOption('a2')
    await page.getByTestId('sym-ok').click()
    await typeCmd(page, '#40,0', '#45,5')

    // Nota general para el rótulo, con una excepción: sin directriz.
    await typeCmd(page, 'EDGESYMBOL')
    await page.getByTestId('edge-general').check()
    await expect(page.getByTestId('edge-area')).toBeDisabled()
    await page.getByTestId('edge-exceptions').fill('-0,1')
    await page.getByTestId('sym-ok').click()
    await typeCmd(page, '#80,-60')
    await expect.poll(() => summary(page)).toEqual(['WELD:OTHER=a5 V|FIELD|TAIL=111', 'EDGE:+0,3|A2', 'EDGE:-0,3|GENERAL|(-0,1)'])
    const note = (await dims(page))[2]
    expect(note.points).toEqual([])

    // DXF: cada símbolo es un INSERT de un bloque anónimo con XDATA COTA (otros programas ven la geometría).
    const dxf = await exportDxf(page)
    expect(dxf).toMatch(/\n\s*1001\r?\nCOTA\r?\n\s*1000\r?\nSYMBOL\r?\n\s*1000\r?\nWELD\r?\n/)
    expect(dxf.match(/\n\s*1000\r?\nSYMBOL\r?\n/g)).toHaveLength(3)
    expect(dxf).toMatch(/\n\s*2\r?\n\*U\d+\r?\n/)
  })
})
