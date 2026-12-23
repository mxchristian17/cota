import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'

/** Temas de toda la interfaz. */
async function ready(page: Page) {
  await page.goto('/')
  await page.waitForFunction(() => (window as any).__cotaStore?.getState().activeViewport)
}
const cssVar = (page: Page, v: string) => page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), v)
const theme = (page: Page) => page.evaluate(() => (window as any).__cotaStore.getState().theme as { id: string; name: string; background: string })
async function cmd(page: Page, ...lines: string[]) {
  for (const l of lines) {
    await page.getByTestId('command-input').fill(l)
    await page.getByTestId('command-input').press('Enter')
  }
}

test.describe('Temas', () => {
  test('la bienvenida cambia el tema al instante, y al recargar sigue y sin destello', async ({ page }) => {
    await ready(page)
    const official = await cssVar(page, '--c-shell')
    await cmd(page, 'WELCOME')
    await page.getByTestId('welcome').getByTestId('theme-pick-light').click()
    expect(await cssVar(page, '--c-shell')).toBe('#eef0f3')
    await expect(page.getByTestId('theme-pick-light')).toHaveAttribute('aria-checked', 'true')
    // Antes de que cargue la aplicación, el fondo ya es el del tema.
    await page.route('**/src/main.tsx*', (r) => r.abort())
    await page.reload()
    expect(await cssVar(page, '--c-ground')).toMatch(/^#e[0-9a-f]{5}$/)
    await page.unroute('**/src/main.tsx*')
    await ready(page)
    expect((await theme(page)).id).toBe('light')
    await cmd(page, 'THEME', 'cota')
    expect(await cssVar(page, '--c-shell')).toBe(official)
    expect(await page.evaluate(() => localStorage.getItem('cota.themeBoot'))).toBeNull()
  })

  test('las líneas blancas se ven negras apenas se pasa a un fondo claro', async ({ page }) => {
    await ready(page)
    await cmd(page, 'RECTANGLE', '0,0', '100,60', 'ZOOM', 'E')
    const darkest = async () => {
      const png = (await page.screenshot({ clip: { x: 200, y: 60, width: 820, height: 480 } })).toString('base64')
      return page.evaluate(async (b64) => {
        const img = new Image()
        img.src = `data:image/png;base64,${b64}`
        await img.decode()
        const c = document.createElement('canvas')
        ;[c.width, c.height] = [img.width, img.height]
        const g = c.getContext('2d')!
        g.drawImage(img, 0, 0)
        const d = g.getImageData(0, 0, img.width, img.height).data
        let n = 0
        for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] < 300) n++
        return n
      }, png)
    }
    await page.evaluate(() => (window as any).__cotaStore.getState().pickTheme('light'))
    await expect.poll(darkest).toBeGreaterThan(300)
  })

  test('un color cambiado hace un tema propio, que se nombra, se exporta, se borra y se importa', async ({ page }) => {
    await ready(page)
    await cmd(page, 'OPTIONS')
    const color = page.getByTestId('theme-surface')
    await color.fill('#103040')
    expect(await theme(page)).toMatchObject({ name: 'My colors' })
    expect(await cssVar(page, '--c-shell')).toBe('#103040')
    await page.getByTestId('theme-name').fill('Obra')
    await page.getByTestId('theme-name').press('Enter')
    const [d] = await Promise.all([page.waitForEvent('download'), page.getByTestId('theme-export').click()])
    expect(d.suggestedFilename()).toBe('Obra.theme.json')
    const text = readFileSync((await d.path())!, 'utf8')
    page.once('dialog', (x) => void x.accept())
    await page.getByTestId('theme-delete').click()
    expect((await theme(page)).id).toBe('cota')
    const pick = async (name: string, body: string) => {
      const chooser = page.waitForEvent('filechooser')
      await page.getByTestId('theme-import').click()
      await (await chooser).setFiles({ name, mimeType: 'application/json', buffer: Buffer.from(body) })
    }
    await pick('otro.json', '{}')
    await expect(page.getByText('"otro.json" is not a theme file.')).toBeVisible()
    await pick('Obra.theme.json', text)
    await expect.poll(async () => (await theme(page)).name).toBe('Obra')
    expect(await cssVar(page, '--c-shell')).toBe('#103040')
    // Con un texto que no se lee, avisa.
    await page.getByTestId('theme-text').fill('#204050')
    await expect(page.getByTestId('theme-warn')).toBeVisible()
  })

  test('en el celular también se elige', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 780 })
    await page.goto('/?mobile=1')
    await expect(page.getByTestId('mobile-app')).toBeVisible()
    await page.getByTestId('m-menu').click()
    await page.getByTestId('m-theme').click()
    await page.getByTestId('theme-pick-contrast').click()
    expect(await cssVar(page, '--c-shell')).toBe('#000000')
  })
})
