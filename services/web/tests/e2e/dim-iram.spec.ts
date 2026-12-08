import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'

/**
 * Acotación según IRAM e ISO: una cota lineal y una radial con el estilo `IRAM 4513` (texto, flechas y líneas
 * auxiliares medidas en el bloque `*Dn` del DXF exportado), los símbolos normalizados (`DIMSYMBOL` y el submenú
 * *Symbol*) y los estilos normalizados en `DIMSTYLE`.
 */

async function typeCmd(page: Page, ...steps: string[]) {
  const input = page.getByTestId('command-input')
  for (const s of steps) {
    await input.fill(s)
    await input.press('Enter')
    await page.waitForTimeout(40)
  }
}

type Dim = { id: string; dimType: string; style: string; override: string | null }
const dims = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __cotaStore: { getState: () => { doc: { entities: { id: string; type: string; props: { dimType: string; styleName: string; textOverride?: string | null } }[] } } } }
    return w.__cotaStore
      .getState()
      .doc.entities.filter((e) => e.type === 'DIMENSION')
      .map((e) => ({ id: e.id, dimType: e.props.dimType, style: e.props.styleName, override: e.props.textOverride ?? null }))
  }) as Promise<Dim[]>

const select = (page: Page, ids: string[]) => page.evaluate((sel) => (window as unknown as { __cotaStore: { setState: (p: object) => void } }).__cotaStore.setState({ selection: sel }), ids)

async function exportDxf(page: Page): Promise<string> {
  const input = page.getByTestId('command-input')
  const [d] = await Promise.all([
    page.waitForEvent('download', { timeout: 30_000 }),
    (async () => {
      for (const s of ['EXPORT', 'DXF']) {
        await input.fill(s)
        await input.press('Enter')
        await page.waitForTimeout(40)
      }
    })(),
  ])
  return readFileSync((await d.path())!, 'utf8')
}

type DxfEnt = { type: string; g: Map<number, string[]> }
/** Entidades de cada bloque `*Dn` del DXF (pares código/valor). */
function dimBlocks(dxf: string): DxfEnt[][] {
  const lines = dxf.split(/\r?\n/)
  const pairs: [number, string][] = []
  for (let i = 0; i + 1 < lines.length; i += 2) pairs.push([Number(lines[i].trim()), lines[i + 1]])
  const blocks: DxfEnt[][] = []
  let cur: DxfEnt[] | null = null
  let ent: DxfEnt | null = null
  for (let i = 0; i < pairs.length; i++) {
    const [c, v] = pairs[i]
    if (c === 0) {
      if (v === 'BLOCK') {
        const name = pairs.slice(i + 1, i + 12).find(([k]) => k === 2)?.[1] ?? ''
        cur = /^\*D\d+$/.test(name) ? [] : null
        ent = null
        continue
      }
      if (v === 'ENDBLK') {
        if (cur) blocks.push(cur)
        cur = null
        ent = null
        continue
      }
      ent = cur ? { type: v, g: new Map() } : null
      if (ent && cur) cur.push(ent)
      continue
    }
    if (ent) ent.g.set(c, [...(ent.g.get(c) ?? []), v])
  }
  return blocks
}
const num = (e: DxfEnt, c: number) => Number(e.g.get(c)?.[0])
const pt = (e: DxfEnt, base: number): [number, number] => [num(e, base), num(e, base + 10)]
const near = (a: [number, number], b: [number, number], tol = 1e-3) => Math.abs(a[0] - b[0]) < tol && Math.abs(a[1] - b[1]) < tol
const textsOf = (b: DxfEnt[]) => b.filter((e) => e.type === 'TEXT').map((e) => e.g.get(1)?.[0])

test.describe('Cotas IRAM e ISO', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/')
    await page.waitForFunction(() => !!(window as unknown as { __cotaStore?: unknown }).__cotaStore)
    await expect(page.getByTestId('command-input')).toBeVisible()
  })

  test('IRAM 4513: cota lineal y radial con su texto, flechas rellenas 2,5 × 0,625 y auxiliares a 1 y 2 mm', async ({ page }) => {
    await typeCmd(page, 'DIMLINEAR', '#0,0', '#40,0', '#20,10')
    await typeCmd(page, 'CIRCLE', '#-40,-30', '10')
    await typeCmd(page, 'DIMRADIUS')
    const box = (await page.locator('canvas').boundingBox())!
    const [cx, cy, sc] = [box.x + box.width / 2, box.y + box.height / 2, box.height / 200]
    const at = (x: number, y: number): [number, number] => [cx + x * sc, cy - y * sc]
    await page.mouse.move(...at(-30, -27))
    await page.mouse.move(...at(-30, -30))
    await page.mouse.click(...at(-30, -30))
    await typeCmd(page, '#-10,-20')
    await expect.poll(async () => (await dims(page)).map((d) => `${d.dimType}:${d.style}`)).toEqual(['LINEAR:IRAM 4513', 'RADIUS:IRAM 4513'])

    const blocks = dimBlocks(await exportDxf(page))
    expect(blocks).toHaveLength(2)
    const [lin, rad] = blocks
    expect(textsOf(lin)).toEqual(['40'])
    expect(textsOf(rad)).toEqual(['R10'])

    // Auxiliares: arrancan a 1 mm del punto acotado (DIMEXO) y pasan 2 mm la línea de cota (DIMEXE).
    const lines = lin.filter((e) => e.type === 'LINE').map((e) => [pt(e, 10), pt(e, 11)] as const)
    for (const x of [0, 40]) {
      const ext = lines.find(([a, b]) => Math.abs(a[0] - x) < 1e-6 && Math.abs(b[0] - x) < 1e-6)
      expect(ext, `auxiliar en x=${x}`).toBeTruthy()
      const ys = [ext![0][1], ext![1][1]].sort((a, b) => a - b)
      expect(ys[0]).toBeCloseTo(1, 6)
      expect(ys[1]).toBeCloseTo(12, 6)
    }
    // Línea de cota en y = 10 entre las dos auxiliares.
    expect(lines.some(([a, b]) => Math.abs(a[1] - 10) < 1e-6 && Math.abs(b[1] - 10) < 1e-6 && Math.abs(Math.abs(a[0] - b[0]) - 40) < 1e-3)).toBe(true)
    // Flechas IRAM: rellenas (SOLID), largo DIMASZ 2,5 y ancho 2,5 / 4.
    const solids = lin.filter((e) => e.type === 'SOLID').map((e) => [pt(e, 10), pt(e, 11), pt(e, 12)])
    for (const [tip, dir] of [[[0, 10], 1], [[40, 10], -1]] as const) {
      const s = solids.find((q) => q.some((v) => near(v, tip as [number, number])))
      expect(s, `flecha en x=${tip[0]}`).toBeTruthy()
      const bx = tip[0] + dir * 2.5
      expect(s!.some((v) => near(v, [bx, 10.3125]))).toBe(true)
      expect(s!.some((v) => near(v, [bx, 9.6875]))).toBe(true)
    }
    // La radial también lleva flecha rellena con la punta sobre el círculo (centro -40,-30, radio 10).
    const onCircle = (v: [number, number]) => Math.abs(Math.hypot(v[0] + 40, v[1] + 30) - 10) < 1e-3
    expect(rad.some((e) => e.type === 'SOLID' && [pt(e, 10), pt(e, 11), pt(e, 12)].some(onCircle))).toBe(true)

    // Radio esférico con DIMSYMBOL (un paso de deshacer).
    const [, r] = await dims(page)
    await select(page, [r.id])
    await typeCmd(page, 'DIMSYMBOL', 'S')
    await expect.poll(async () => (await dims(page))[1].override).toBe('S<>')
    expect(textsOf(dimBlocks(await exportDxf(page))[1])).toEqual(['SR10'])
    await typeCmd(page, 'U')
    await expect.poll(async () => (await dims(page))[1].override).toBeNull()
  })

  test('submenú Symbol de la cota y estilos normalizados en DIMSTYLE', async ({ page }) => {
    await typeCmd(page, 'DIMLINEAR', '#0,0', '#40,0', '#20,10')
    const box = (await page.locator('canvas').boundingBox())!
    const [cx, cy, sc] = [box.x + box.width / 2, box.y + box.height / 2, box.height / 200]
    const at = (x: number, y: number): [number, number] => [cx + x * sc, cy - y * sc]
    const [d] = await dims(page)
    await select(page, [d.id])
    await page.mouse.click(...at(20, 10), { button: 'right' })
    await expect(page.getByTestId('dim-menu')).toBeVisible()
    await page.getByTestId('dim-menu-symbol').hover()
    await page.getByTestId('dim-menu-sym-reference').click()
    await expect.poll(async () => (await dims(page))[0].override).toBe('(<>)')

    await typeCmd(page, 'DIMSTYLE')
    await expect(page.getByTestId('dimstyle-item-ISO-35')).toBeVisible()
    await page.getByTestId('dimstyle-load-standard').click()
    await expect(page.getByTestId('dimstyle-dialog')).toContainText('All standard styles are already in the drawing.')
  })
})
