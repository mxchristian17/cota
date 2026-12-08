import { test, expect, type Page } from '@playwright/test'

/**
 * Las cotas en trazos van a los lotes del dibujo (antes, dos objetos y dos draw calls por cota). Se cuenta lo
 * que arma el viewport, no el tiempo: no depende de la carga de la máquina.
 */
const st = <T>(page: Page, js: string) => page.evaluate((c) => new Function('s', c)((window as any).__cotaStore.getState()), js) as Promise<T>

/** Agrega `n` cotas lineales en fila (de 10 de largo, cada 20) y espera el redibujo. */
async function addDims(page: Page, n: number, x0: number): Promise<void> {
  await st(
    page,
    `for (let i = 0; i < ${n}; i++) {
       const x = ${x0} + i * 20
       s.doc.addEntity({ type: 'DIMENSION', layer: '0', props: { ...s.doc.newDimStyleProps(), dimType: 'LINEAR', points: [[x, 0, 0], [x + 10, 0, 0]], textPos: [x + 5, -5, 0], rotation: 0 } })
     }`,
  )
  await expect.poll(() => st<boolean>(page, 'const v = s.activeViewport; return Math.floor(v.lastRevision) === s.doc.revision')).toBe(true)
}

const objects = (page: Page) => st<number>(page, 'return s.activeViewport.entityGroup.children.length')

test('cotas en lotes: los objetos del viewport no crecen con la cantidad de cotas, y una se elige con un clic', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('command-input')).toBeVisible()
  await addDims(page, 5, 0)
  const few = await objects(page)
  await addDims(page, 300, 100)
  const many = await objects(page)
  // Antes: un objeto por cota (+300). Ahora, los mismos lotes (línea y flechas por color).
  expect(many - few).toBeLessThanOrEqual(2)

  // Un clic sobre la línea de cota de la primera la elige (el lote guarda qué tramo es de cuál).
  const input = page.getByTestId('command-input')
  await input.fill('ZOOM')
  await input.press('Enter')
  await input.fill('W')
  await input.press('Enter')
  await input.fill('-5,-15')
  await input.press('Enter')
  await input.fill('15,10')
  await input.press('Enter')
  const at = await st<[number, number]>(
    page,
    `const d = s.doc.entities[0]
     const v = s.activeViewport
     const r = v.renderer.domElement.getBoundingClientRect()
     const p = v.project({ x: d.props.textPos[0], y: d.props.textPos[1], z: 0 })
     return [r.x + p[0], r.y + p[1]]`,
  )
  // Sobre la línea de cota (y = -5), a un costado del texto.
  const right = await st<number>(
    page,
    `const v = s.activeViewport
     const r = v.renderer.domElement.getBoundingClientRect()
     return r.x + v.project({ x: 8.5, y: -5, z: 0 })[0]`,
  )
  await page.mouse.click(right, at[1])
  await expect.poll(() => st<string[]>(page, 'return s.selection')).toEqual([await st<string>(page, 'return s.doc.entities[0].id')])
})
