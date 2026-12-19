import { expect, test } from '@playwright/test'

// Un pedido largo en la línea de comandos (INSERT lista todos los bloques) no puede ensanchar la fila ni correr la
// página de costado: se recorta con «…» y el texto entero queda en el title.
test('a long command prompt is clipped and never scrolls the page sideways', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 640 })
  await page.goto('/')
  const input = page.getByTestId('command-input')
  await expect(input).toBeVisible()
  const cmd = async (...s: string[]) => {
    for (const x of s) {
      await input.fill(x)
      await input.press('Enter')
    }
  }
  const nombres = Array.from({ length: 30 }, (_, i) => `BLOQUE_DE_NOMBRE_LARGO_${String(i).padStart(2, '0')}`)
  for (const n of nombres) await cmd('LINE', '0,0', '1,1', '', 'BLOCK', 'ALL', '', n, '0,0', 'ERASE', 'ALL', '')

  await cmd('INSERT')
  await expect(page.locator('.cmd-prompt')).toContainText(nombres[0])
  const m = await page.evaluate(() => {
    const doc = document.scrollingElement!
    const r = (sel: string) => document.querySelector(sel)!.getBoundingClientRect()
    const p = document.querySelector('.cmd-prompt') as HTMLElement
    return {
      scroll: doc.scrollWidth - doc.clientWidth,
      scrollX: window.scrollX,
      row: r('.cmd-input-row').right,
      input: r('[data-testid="command-input"]'),
      clipped: p.scrollWidth > p.clientWidth,
      vw: window.innerWidth,
    }
  })
  expect(m.scroll).toBeLessThanOrEqual(0)
  expect(m.scrollX).toBe(0)
  expect(m.row).toBeLessThanOrEqual(m.vw)
  expect(m.clipped).toBe(true)
  expect(m.input.width).toBeGreaterThanOrEqual(100)
  expect(m.input.right).toBeLessThanOrEqual(m.vw)
  await expect(page.getByTestId('cmd-prompt')).toHaveAttribute('title', new RegExp(nombres.at(-1)!))

  // La entrada sigue funcionando: el bloque se inserta.
  await cmd(nombres[3], '5,5', '1', '1', '0')
  const n = await page.evaluate(() => (window as any).__cotaStore.getState().doc.entities.filter((e: any) => e.type === 'INSERT').length)
  expect(n).toBe(1)
})
