import { expect, test } from '@playwright/test'

type Store = { getState: () => { submitCommand: (s: string) => void; createLayer?: (n: string) => void }; setState: (s: object) => void }

/** La barra de estado no se corre: los botones quedan donde están con cualquier coordenada. */
test('the status bar buttons stay put whatever the coordinates say', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('command-input')).toBeVisible()
  const cursor = (x: number, y: number, z = 0) => page.evaluate((c) => (window as unknown as { __cotaStore: Store }).__cotaStore.setState({ cursor: c }), { x, y, z })
  const cmd = (s: string) => page.evaluate((c) => (window as unknown as { __cotaStore: Store }).__cotaStore.getState().submitCommand(c), s)
  const spots = async () => {
    const out: number[] = []
    for (const id of ['open-layers', 'grid-toggle', 'esnap-toggle', 'ucs-toggle', 'anno-scale']) out.push((await page.getByTestId(id).boundingBox())!.x)
    return out
  }
  const coords = page.getByTestId('coords')
  const fits = () => coords.evaluate((e) => [e, ...e.querySelectorAll('.coord')].every((x) => x.scrollWidth <= x.clientWidth + 1))
  await cursor(0, 0)
  const start = await spots()
  for (const c of [[5, 3], [1234.5, -987.25], [-123456.78, 654321.5], [6123456.78, -5654321.5, 12], [-1e12, 1e15, 1e300]] as const) {
    await cursor(c[0], c[1], c[2])
    expect(await spots()).toEqual(start)
    expect(await fits()).toBe(true)
  }
  await cursor(1234.5, -987.25)
  await expect(coords).toHaveText(/X\s+1234\.50\s+Y\s+-987\.25\s+Z\s+0\.00/)
  // En un comando, el modo relativo ocupa la misma caja (también con Δz, que suma un número).
  await cmd('LINE')
  await cmd('0,0')
  for (const c of [[5, 3], [-1234.5, -987.25], [6123456.78, -5654321.5], [-123456.78, 654321.5, -5000.25]] as const) {
    await cursor(c[0], c[1], c[2])
    await expect(coords).toContainText('‹')
    expect(await spots()).toEqual(start)
    expect(await fits()).toBe(true)
  }
  await page.setViewportSize({ width: 800, height: 700 })
  expect(await fits()).toBe(true)
})
