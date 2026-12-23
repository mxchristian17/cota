import { expect, test, type Page } from '@playwright/test'
import { inflateSync } from 'node:zlib'

/** Imprimir: la hoja del ploteo, sola, en un papel de su tamaño y a escala real. */
async function ready(page: Page) {
  // El diálogo de impresión del sistema no se puede manejar: se cuenta la llamada y el PDF lo hace Chromium con lo mismo.
  await page.addInitScript(() => {
    ;(window as any).__prints = 0
    window.print = () => void (window as any).__prints++
  })
  await page.goto('/')
  await page.waitForFunction(() => (window as any).__cotaStore?.getState().activeViewport)
}

async function cmd(page: Page, ...lines: string[]) {
  for (const l of lines) {
    await page.getByTestId('command-input').fill(l)
    await page.getByTestId('command-input').press('Enter')
  }
}

const prints = (page: Page) => page.evaluate(() => (window as any).__prints as number)

interface Printed {
  /** Cada hoja, en mm. */
  sheets: Array<[number, number]>
  /** Largo en mm de cada trazo recto de dos puntos. */
  lines: number[]
  text: boolean
}

/** Lo que Chromium imprime de la página, medido en el PDF. */
async function printed(page: Page): Promise<Printed> {
  const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1')
  const mm = 25.4 / 72
  const sheets = [...pdf.matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)].map((m): [number, number] => [Number(m[1]) * mm, Number(m[2]) * mm])
  const lines: number[] = []
  let text = false
  for (const m of pdf.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    let s: string
    try {
      s = inflateSync(Buffer.from(m[1], 'latin1')).toString('latin1')
    } catch {
      continue // no es un contenido comprimido
    }
    if (!/ (cm|re|Tf)\s/.test(s)) continue
    text ||= /\bT[jJ]\b/.test(s)
    let ctm = [1, 0, 0, 1, 0, 0]
    const stack: number[][] = []
    let path: number[][] = []
    let ops: number[] = []
    for (const t of s.split(/\s+/)) {
      if (t !== '' && Number.isFinite(Number(t))) {
        ops.push(Number(t))
        continue
      }
      const [a, b, c, d, e, f] = ctm
      if (t === 'q') stack.push(ctm)
      else if (t === 'Q') ctm = stack.pop() ?? ctm
      else if (t === 'cm') {
        const [A, B, C, D, E, F] = ops
        ctm = [A * a + B * c, A * b + B * d, C * a + D * c, C * b + D * d, E * a + F * c + e, E * b + F * d + f]
      } else if (t === 'm' || t === 'l') path.push([ops[0] * a + ops[1] * c + e, ops[0] * b + ops[1] * d + f])
      else if (/^[SfFBbn]\*?$/.test(t)) {
        if (t === 'S' && path.length === 2) lines.push(Math.hypot(path[1][0] - path[0][0], path[1][1] - path[0][1]) * mm)
        path = []
      }
      ops = []
    }
  }
  return { sheets, lines, text }
}

const near = (v: number) => expect.closeTo(v, 0) // la hoja, al medio milímetro

test.describe('Imprimir', () => {
  test('PLOT ▸ Print desde Model: sólo la hoja, en su papel, y 100 mm miden 100 mm', async ({ page }) => {
    await ready(page)
    await cmd(page, 'LINE', '0,0', '100,0', '')
    await page.getByTestId('command-input').press('Control+p')
    await expect(page.getByTestId('plot-dialog')).toBeVisible()
    await page.getByTestId('plot-paper').selectOption('A3')
    await page.getByTestId('plot-fit').uncheck()
    await page.getByTestId('plot-scale').selectOption({ label: '1:1' })
    await expect(page.getByTestId('plot-print-note')).toContainText('420 × 297 mm')
    await page.getByTestId('plot-print').click()
    await expect.poll(() => prints(page)).toBe(1)
    await expect(page.getByTestId('plot-dialog')).toBeHidden()
    const p = await printed(page)
    expect(p.sheets).toEqual([[near(420), near(297)]])
    expect(p.lines).toHaveLength(1)
    expect(Math.abs(p.lines[0] - 100)).toBeLessThan(0.1)
    expect(p.text).toBe(false) // nada de la interfaz: el dibujo no tiene textos
    // En pantalla no cambia nada.
    await expect(page.locator('#print-sheet')).toBeHidden()
    await expect(page.getByTestId('command-input')).toBeVisible()
  })

  test('desde el menú del navegador, y desde una hoja: la pestaña actual y nunca la interfaz', async ({ page }) => {
    await ready(page)
    await cmd(page, 'LINE', '0,0', '100,0', '')
    let p = await printed(page) // nadie abrió PLOT: últimas opciones (A4 apaisada)
    expect(p.sheets).toEqual([[near(297), near(210)]])
    expect(p.lines).toHaveLength(1)
    expect(p.text).toBe(false)
    await page.getByTestId('tab-Layout1').click()
    await cmd(page, 'PS', 'LINE', '50,50', '150,50', '')
    p = await printed(page)
    expect(p.sheets).toEqual([[near(420), near(297)]])
    expect(p.lines.some((l) => Math.abs(l - 100) < 0.1)).toBe(true)
    expect(await prints(page)).toBe(0)
  })

  test('Plot… está en el clic derecho de Model y de la hoja, con imprimir y guardar', async ({ page }) => {
    await ready(page)
    await cmd(page, 'LINE', '0,0', '100,0', '')
    await page.getByTestId('tab-Layout1').click({ button: 'right' })
    await page.getByTestId('layout-plot').click()
    await expect(page.locator('#plot-title')).toHaveText('Plot — Layout1')
    await page.getByTestId('plot-cancel').click()
    await page.getByTestId('tab-Model').click({ button: 'right' })
    await page.getByTestId('model-plot').click()
    await expect(page.locator('#plot-title')).toHaveText('Plot — Model')
    const [d] = await Promise.all([page.waitForEvent('download'), page.getByTestId('plot-ok').click()])
    expect(d.suggestedFilename()).toBe('drawing1.pdf')
    expect(await prints(page)).toBe(0)
  })
})
