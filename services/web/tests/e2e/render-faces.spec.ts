import { expect, test, type Page } from '@playwright/test'

/** Material y mapeo por cara en Render: elegir caras, pintarlas, y acomodar la textura en el modelo. */
const st = <T>(page: Page, fn: string) => page.evaluate(`(() => { const s = window.__cotaStore.getState(); return ${fn} })()`) as Promise<T>
const T = (page: Page, id: string) => page.getByTestId(id)
const CHECKER = "{ id: 'T', name: 'Tablero', color: '#d9b48a', mapWidth: 40, mapHeight: 20, maps: { color: { proc: 'checker', seed: 1 } } }"

/** Una caja de 160 × 80 × 40 con un tablero, vista de arriba y de costado. */
async function open(page: Page): Promise<void> {
  await page.goto('/')
  await page.waitForFunction(() => !!(window as any).__cotaStore)
  await st(page, `(s.doc.setMaterials([${CHECKER}]), Object.assign(s.doc.addEntity({ type: 'SOLID3D', layer: '0', props: { op: 'BOX', origin: [0, 0, 0], width: 160, depth: 80, height: 40 } }), { material: 'T' }), s.doc.touch())`)
  await page.evaluate(async () => {
    const m = await import(/* @vite-ignore */ `${location.origin}/src/store/render.ts`)
    m.useRender.getState().show({ kind: 'material' })
  })
  await expect(T(page, 'material-empty')).toBeVisible()
  await st(page, 's.activeViewport.setCamera({ ...s.activeViewport.getCamera(), target: [80, 40, 15], az: -1, el: 0.62, radius: 380 })')
}

/** Dónde cae en la pantalla un punto del dibujo. */
const at = (page: Page, x: number, y: number, z: number) =>
  page.evaluate(([x, y, z]) => {
    const v = (window as any).__cotaStore.getState().activeViewport
    const r = v.host.getBoundingClientRect()
    const [a, b] = v.segmentPx([x, y, z], [x, y, z])
    return [r.left + a, r.top + b]
  }, [x, y, z] as const)
const click = async (page: Page, x: number, y: number, z: number) => page.mouse.click(...((await at(page, x, y, z)) as [number, number]))

/** Color del visor en un punto del dibujo. */
const color = (page: Page, x: number, y: number, z: number) =>
  page.evaluate(async ([x, y, z]) => {
    const v = (window as any).__cotaStore.getState().activeViewport
    const shot = await createImageBitmap(await (await fetch(v.captureImage(4096))).blob())
    const c = new OffscreenCanvas(v.host.clientWidth, v.host.clientHeight)
    const q = c.getContext('2d')!
    q.drawImage(shot, 0, 0, c.width, c.height)
    const [a, b] = v.segmentPx([x, y, z], [x, y, z])
    return [...q.getImageData(Math.round(a), Math.round(b), 1, 1).data].slice(0, 3)
  }, [x, y, z] as const)
const setHeight = (page: Page, h: number) =>
  page.evaluate(async (h) => {
    const { setParam } = await import(/* @vite-ignore */ `${location.origin}/src/core/editing/solidParams.ts`)
    const { doc } = (window as any).__cotaStore.getState()
    const r = setParam(doc.entities[0].props, 'height', h)
    if ('error' in r) throw new Error(r.error)
    doc.entities[0].props = r.props
    doc.touch()
  }, h)
const isRed = ([r, g, b]: number[]) => r > 2 * g && r > 2 * b

test('una cara con otro material: se ve, sigue a la cara cuando la pieza cambia y se deshace de una vez', async ({ page }) => {
  await open(page)
  await T(page, 'pick-by-face').click()
  await click(page, 40, 10, 40)
  await T(page, 'library-search').fill('Glossy red')
  await T(page, 'library-glossy-red').click()
  // Lo elegido va teñido: se suelta para ver el material.
  await T(page, 'library-search').blur()
  await page.keyboard.press('Escape')
  await expect.poll(async () => isRed(await color(page, 130, 10, 40))).toBe(true)
  // El frente sigue con el material de la pieza.
  expect(isRed(await color(page, 130, 0, 10))).toBe(false)

  // La altura, como la cambia Propiedades: la tapa sube y el material va con ella.
  await setHeight(page, 60)
  await expect.poll(async () => isRed(await color(page, 130, 10, 60))).toBe(true)
  await setHeight(page, 40)

  await page.keyboard.press('Control+z')
  await expect.poll(() => st<number>(page, '(s.doc.entities[0].props.looks ?? []).length')).toBe(0)
})

test('la textura se acomoda arrastrando en el modelo: un solo paso para deshacer', async ({ page }) => {
  await open(page)
  await click(page, 40, 10, 40)
  await T(page, 'rv-section-mapping').click()
  await T(page, 'map-kind').selectOption('box')
  await T(page, 'map-size-copies').click()
  await T(page, 'map-gizmo-size').click()
  const wide = () => st<number>(page, 's.doc.entities[0].props.mapping.box[1][0]')
  expect(await wide()).toBe(160)
  const [a, b] = [await at(page, 160, 40, 20), await at(page, 120, 40, 20)]
  await page.mouse.move(a[0], a[1])
  await page.mouse.down()
  await page.mouse.move((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, { steps: 4 })
  await page.mouse.move(b[0], b[1], { steps: 4 })
  await page.mouse.up()
  await expect.poll(async () => Math.round(await wide())).toBe(120)
  await page.keyboard.press('Control+z')
  await expect.poll(wide).toBe(160)
})
