import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

/** Limpieza del ruido con el motor de respaldo, el de los navegadores sin WebGPU. */
const T = (page: Page, id: string) => page.getByTestId(id)
const status = (page: Page) => T(page, 'render-status')
// Sin placa de video, cada imagen se calcula en el procesador.
test.slow()

const setup = (page: Page, kind: 'output' | 'look', patch: object) =>
  page.evaluate(async ([kind, patch]) => {
    const m = await import(/* @vite-ignore */ `${location.origin}/src/ui/render/actions.ts`)
    m.setSetup(kind, patch)
  }, [kind, patch] as const)

/** Una caja con un tablero, en una imagen chica y con pocas muestras: mucho ruido. */
async function open(page: Page): Promise<void> {
  await page.goto('/')
  await page.waitForFunction(() => !!(window as any).__cotaStore?.getState().activeViewport)
  await page.evaluate(() => {
    const { doc } = (window as any).__cotaStore.getState()
    doc.setMaterials([{ id: 'T', name: 'Tablero', color: '#d9b48a', mapWidth: 80, mapHeight: 80, maps: { color: { proc: 'checker', seed: 1 } } }])
    Object.assign(doc.addEntity({ type: 'SOLID3D', layer: '0', props: { op: 'BOX', origin: [0, 0, 0], width: 160, depth: 80, height: 60 } }), { material: 'T' })
    doc.touch()
  })
  await setup(page, 'output', { width: 256, height: 160, samples: 4 })
  await T(page, 'command-input').fill('RENDER')
  await T(page, 'command-input').press('Enter')
  await T(page, 'view-image').click()
  await expect(status(page)).toHaveAttribute('data-engine', 'webgl2', { timeout: 60_000 })
}

/** Rinde la imagen final y devuelve las etapas por las que pasó. */
async function render(page: Page): Promise<string[]> {
  await page.evaluate(() => {
    const el = document.querySelector('[data-testid="render-status"]')!.parentElement!
    const seen = ((window as any).__stages = [] as string[])
    new MutationObserver(() => {
      const s = document.querySelector('[data-testid="render-status"]')
      if (s?.getAttribute('data-mode') === 'live') return
      const stage = s?.getAttribute('data-stage')
      if (stage && seen.at(-1) !== stage) seen.push(stage)
    }).observe(el, { subtree: true, childList: true, attributes: true })
  })
  await T(page, 'render-final').click()
  await expect(status(page)).toHaveAttribute('data-mode', 'result', { timeout: 120_000 })
  return page.evaluate(() => (window as any).__stages)
}

/** Brillo medio de la imagen (0 a 255) y su ruido: cuánto se aparta cada punto de sus vecinos, en la mitad más pareja. */
const picture = (page: Page) =>
  page.evaluate(() => {
    const src = [...document.querySelectorAll('canvas')].find((c) => c.width === 256 && c.height === 160)!
    const c = document.createElement('canvas')
    ;[c.width, c.height] = [256, 160]
    const q = c.getContext('2d')!
    q.drawImage(src, 0, 0)
    const d = q.getImageData(0, 0, 256, 160).data
    const l = (x: number, y: number): number => (d[4 * (y * 256 + x)] + d[4 * (y * 256 + x) + 1] + d[4 * (y * 256 + x) + 2]) / 3
    const off: number[] = []
    let sum = 0
    for (let y = 1; y < 159; y++) for (let x = 1; x < 255; x++) {
      sum += l(x, y)
      off.push(Math.abs(l(x, y) - (l(x - 1, y) + l(x + 1, y) + l(x, y - 1) + l(x, y + 1)) / 4))
    }
    off.sort((a, b) => a - b)
    return { light: sum / off.length, noise: off.slice(0, off.length / 2).reduce((a, b) => a + b) / (off.length / 2) }
  })

/** Luz media de la imagen EXR: sin revelar, el ruido no la cambia. Las filas van al final, sin comprimir: A, B, G y R de media precisión. */
async function exrLight(page: Page): Promise<number> {
  const saved = page.waitForEvent('download')
  await T(page, 'render-save').click()
  await T(page, 'render-save-exr').click()
  const b = readFileSync(await (await saved).path())
  const line = 8 + 8 * 256
  const half = (v: number): number => (v >> 10 ? 2 ** ((v >> 10) - 15) * (1 + (v & 1023) / 1024) : (v & 1023) * 2 ** -24)
  let sum = 0
  for (let y = 0; y < 160; y++) for (let x = 0; x < 256; x++) sum += half(b.readUInt16LE(b.length - (160 - y) * line + 8 + 2 * (2 * 256 + x)))
  return sum / (160 * 256)
}

test('la imagen final sale limpia, se revela de nuevo sin calcular y el interruptor la deja con ruido', async ({ page }) => {
  await open(page)
  await T(page, 'scene-image').click()
  await T(page, 'image-denoise').click()
  expect(await render(page)).not.toContain('denoising')
  const raw = await picture(page)
  const rawLight = await exrLight(page)

  await T(page, 'image-denoise').click()
  expect(await render(page)).toContain('denoising')
  const clean = await picture(page)
  expect(clean.noise).toBeLessThan(raw.noise / 4)
  // El EXR también sale limpio, con la misma luz: entre dos imágenes de 4 muestras cambia hasta un quinto por azar; con las mismas, 0,5 %.
  const light = await exrLight(page)
  expect(light).not.toBe(rawLight)
  expect(Math.abs(light / rawLight - 1)).toBeLessThan(0.35)

  // Más exposición: cambia al momento, sigue limpia y no vuelve a rendir.
  await setup(page, 'look', { exposure: 1 })
  await expect.poll(async () => (await picture(page)).light).toBeGreaterThan(clean.light + 10)
  expect((await picture(page)).noise).toBeLessThan(raw.noise / 3)
  await expect(status(page)).toHaveAttribute('data-mode', 'result')
})

test('sin la red, la imagen queda como estaba y se puede guardar', async ({ page }) => {
  await page.route('**/render/denoise-guided.tza', (r) => r.abort())
  await open(page)
  expect(await render(page)).toContain('denoising')
  expect((await picture(page)).light).toBeGreaterThan(5)
  const saved = page.waitForEvent('download')
  await T(page, 'render-save').click()
  await T(page, 'render-save-png').click()
  await saved
})
