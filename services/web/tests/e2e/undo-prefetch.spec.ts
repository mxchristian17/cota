import { test, expect, type Page } from '@playwright/test'

/**
 * La copia para deshacer se prepara mientras el dibujo está quieto y el comando la toma lista (sin copiar el
 * dibujo entero al empezar). Se cuenta cuántas veces se copia el dibujo entero (`toJSON`), no el tiempo.
 */
const st = <T>(page: Page, js: string) => page.evaluate((c) => new Function('s', c)((window as any).__cotaStore.getState()), js) as Promise<T>

async function cmd(page: Page, ...steps: string[]) {
  const input = page.getByTestId('command-input')
  for (const s of steps) {
    await input.fill(s)
    await input.press('Enter')
  }
}

/** Inicio de cada línea del modelo (para comparar el dibujo antes y después). */
const starts = (page: Page) => st<number[]>(page, `return s.doc.entities.filter((e) => e.type === 'LINE').map((e) => e.props.start[0])`)

test('MOVE toma la copia preparada; deshacer y rehacer dejan el dibujo exacto; sin esperar, copia como siempre', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('command-input')).toBeVisible()
  await st(
    page,
    `for (let i = 0; i < 2000; i++) s.doc.addEntity({ type: 'LINE', layer: s.doc.firstLayerId, props: { start: [i, 0, 0], end: [i, 5, 0] } })
     s.doc.touch()
     window.__copies = 0
     const own = s.doc.toJSON.bind(s.doc)
     s.doc.toJSON = () => { window.__copies++; return own() }`,
  )
  const copies = () => page.evaluate(() => (window as any).__copies as number)
  const before = await starts(page)

  // Con el dibujo quieto, la copia queda lista: MOVE no copia el dibujo al empezar.
  await page.waitForTimeout(1500)
  await cmd(page, 'MOVE', 'ALL', '', '0,0', '@100,0')
  await expect.poll(() => starts(page)).toEqual(before.map((x) => x + 100))
  expect(await copies()).toBe(0)

  await cmd(page, 'UNDO')
  await expect.poll(() => starts(page)).toEqual(before)
  await cmd(page, 'REDO')
  await expect.poll(() => starts(page)).toEqual(before.map((x) => x + 100))
  await cmd(page, 'UNDO')
  await expect.poll(() => starts(page)).toEqual(before)

  // Un comando que no cambia nada devuelve su copia: el siguiente, enseguida, tampoco copia.
  await page.waitForTimeout(1500)
  const n0 = await copies()
  await cmd(page, 'MOVE')
  await page.getByTestId('command-input').press('Escape')
  await cmd(page, 'MOVE', 'ALL', '', '0,0', '@0,7')
  await expect.poll(() => st<number>(page, `return s.doc.entities.find((e) => e.type === 'LINE').props.start[1]`)).toBe(7)
  expect(await copies()).toBe(n0)

  // Dos comandos seguidos sin pausa: el segundo copia el dibujo como siempre, y deshacer sigue exacto.
  await cmd(page, 'MOVE', 'ALL', '', '0,0', '@1,0', 'MOVE', 'ALL', '', '0,0', '@1,0')
  await expect.poll(() => starts(page)).toEqual(before.map((x) => x + 2))
  await cmd(page, 'UNDO', 'UNDO', 'UNDO')
  await expect.poll(() => starts(page)).toEqual(before)
  expect(await st<number>(page, `return s.doc.entities.find((e) => e.type === 'LINE').props.start[1]`)).toBe(0)
})
