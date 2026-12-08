import { test, expect, type Page } from '@playwright/test'

/**
 * Vinculación de piezas: una base y una palanca (bloques con sólidos) unidas con una unión de rotación por
 * JOINT; en el diálogo ASSEMBLY se cambia el ángulo y la palanca gira a la posición esperada; un gesto del deslizador es
 * un paso de deshacer; deshacer vuelve la pieza a donde estaba.
 */
const st = <T>(page: Page, js: string) => page.evaluate((c) => new Function('s', c)((window as any).__cotaStore.getState()), js) as Promise<T>

async function cmd(page: Page, ...steps: string[]) {
  const input = page.getByTestId('command-input')
  for (const s of steps) {
    await input.fill(s)
    await input.press('Enter')
    await page.waitForTimeout(40)
  }
}

const out = (page: Page) => page.locator('.cmd-output')

/** Punta de la palanca (su punto (60,0,0)) en el mundo. */
const tip = (page: Page, id: string) =>
  st<number[]>(
    page,
    `const p = s.doc.getEntity(${JSON.stringify(id)}).props; return [p.position[0] + 60 * Math.cos(p.rotation), p.position[1] + 60 * Math.sin(p.rotation), p.position[2], p.normal ? 1 : 0].map((v) => Math.round(v * 1e6) / 1e6)`,
  )

test('JOINT: bisagra entre dos piezas; el ángulo en ASSEMBLY la gira y deshacer la vuelve', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('command-input')).toBeVisible()
  const lever = await st<string>(
    page,
    `const solid = (id, props) => ({ id, type: 'SOLID3D', layer: '0', props })
     s.doc.setBlock({ name: 'Base', entities: [solid('b1', { op: 'BOX', origin: [0, 0, 0], width: 40, depth: 40, height: 10 })] })
     s.doc.setBlock({ name: 'Lever', entities: [solid('l1', { op: 'BOX', origin: [0, -5, 0], width: 60, depth: 10, height: 5 })] })
     s.doc.addEntity({ type: 'INSERT', layer: '0', props: { name: 'Base', position: [0, 0, 0], scale: [1, 1, 1], rotation: 0 } })
     const l = s.doc.addEntity({ type: 'INSERT', layer: '0', props: { name: 'Lever', position: [100, 0, 0], scale: [1, 1, 1], rotation: 0 } })
     s.doc.touch()
     return l.id`,
  )
  await cmd(page, 'ZOOM', 'E')
  await cmd(page, 'JOINT', 'Revolute', '110,0,0', '30,30,10')
  await expect(out(page)).toContainText('Revolute1: revolute between Lever (plane) and Base (plane)')
  await expect(out(page)).toContainText('1 component(s) moved.')
  expect(await tip(page, lever)).toEqual([80, 30, 10, 0])

  await cmd(page, 'ASSEMBLY')
  await expect(page.getByTestId('assembly-dialog')).toBeVisible()
  await page.getByTestId('asm-joints').click()
  const row = page.getByTestId('asm-joint-row')
  await expect(row).toHaveCount(1)
  await expect(row).toHaveAttribute('data-name', 'Revolute1')
  await expect(row.getByTestId('asm-joint-state')).toHaveText('ok')
  await row.click()
  const angle = page.getByTestId('joint-angle')
  const start = Number(await angle.inputValue())
  await angle.fill(String(start + 90))
  await angle.press('Enter')
  await expect.poll(() => tip(page, lever)).toEqual([30, 80, 10, 0])

  await expect(page.getByTestId('asm-update')).toBeInViewport()
  // Un gesto del deslizador mueve la pieza en vivo y deja un solo paso de deshacer.
  const slider = page.getByTestId('joint-angle-slider')
  const box = (await slider.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height / 2, { steps: 5 })
  await page.mouse.move(box.x + box.width * 0.75, box.y + box.height / 2, { steps: 5 })
  await page.mouse.up()
  await expect.poll(() => tip(page, lever)).not.toEqual([30, 80, 10, 0])

  await page.getByTestId('assembly-dialog').getByRole('button', { name: 'Close' }).click()
  await expect(page.getByTestId('assembly-dialog')).toHaveCount(0)
  await cmd(page, 'U')
  await expect.poll(() => tip(page, lever)).toEqual([30, 80, 10, 0])
  await cmd(page, 'U')
  await expect.poll(() => tip(page, lever)).toEqual([80, 30, 10, 0])
  expect(await st<number>(page, 'return s.doc.joints.length')).toBe(1)
})
