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

test('siluetas por pieza: elegir una pieza no las recalcula y mover una sólo recalcula la suya', async ({ page }) => {
  await page.goto('/')
  const input = page.getByTestId('command-input')
  await expect(input).toBeVisible()
  const cmd = async (...xs: string[]) => {
    for (const x of xs) {
      await input.fill(x)
      await input.press('Enter')
    }
  }
  await cmd('CYLINDER', '0,0', '5', '20', 'CYLINDER', '30,0', '5', '20', 'CYLINDER', '60,0', '5', '20', '-VIEW', 'SWISO', 'ZOOM', 'E')
  const ids = await st<string[]>(page, "return s.doc.entities.filter((e) => e.type === 'SOLID3D').map((e) => e.id)")
  expect(ids.length).toBe(3)
  // Las siluetas de las tres piezas, guardadas en la página para comparar por identidad.
  const keep = () =>
    page.evaluate(() => {
      const v = (window as any).__cotaStore.getState().activeViewport
      ;(window as any).__sil = new Map([...v.silhouetteCache].map(([k, x]: [string, { seg: Float32Array }]) => [k, x.seg]))
      return (window as any).__sil.size
    })
  const same = () =>
    page.evaluate(() => {
      const v = (window as any).__cotaStore.getState().activeViewport
      const old = (window as any).__sil as Map<string, Float32Array>
      return [...v.silhouetteCache].filter(([k, x]: [string, { seg: Float32Array }]) => old.get(k) === x.seg).map(([k]: [string]) => k).sort()
    })
  const lines = () => st<number>(page, 'let n = 0; s.activeViewport.silhouetteGroup.traverse((o) => { if (o.isLineSegments) n += o.geometry.getAttribute("position").count }); return n')
  await expect.poll(() => st<number>(page, 'return s.activeViewport.silhouetteCache.size')).toBe(3)
  await expect.poll(lines).toBeGreaterThan(0)
  const total = await lines()
  expect(await keep()).toBe(3)
  const rev = await st<number>(page, 'return s.activeViewport.silhouetteKey')
  // Elegir una pieza: se redibuja (resaltada) con las mismas siluetas, sin recalcular ninguna.
  await st(page, `s.selectEntity(${JSON.stringify(ids[1])})`)
  await expect.poll(() => st<string>(page, 'return s.activeViewport.silhouetteKey')).not.toBe(rev)
  expect(await same()).toEqual([...ids].sort())
  expect(await lines()).toBe(total)
  // Mover la primera (elegida antes, como en el CAD clásico): sólo se recalcula la suya.
  await st(page, 's.clearSelection()')
  await expect.poll(() => st<string>(page, 'return s.activeViewport.lastSelectionKey')).toBe('')
  await keep()
  await st(page, `s.selectEntity(${JSON.stringify(ids[0])})`)
  await cmd('MOVE', '#0,0', '@0,-3')
  await expect.poll(() => st<boolean>(page, 'return s.engine.busy')).toBe(false)
  await expect.poll(same).toEqual([ids[1], ids[2]].sort())
})

test('dibujo grande: elegir un texto o una cota con fuente lo resalta encima, sin rehacer los lotes', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('command-input')).toBeVisible()
  // Más de 5000 objetos (dibujo grande): líneas, un texto y una cota con fuente TrueType.
  await st(
    page,
    `for (let i = 0; i < 5200; i++) s.doc.addEntity({ type: 'LINE', layer: '0', props: { start: [i, 0, 0], end: [i, 5, 0] } })
     s.doc.addEntity({ type: 'TEXT', layer: '0', props: { position: [10, 20, 0], text: 'RESALTAR', height: 5, rotation: 0, justify: 'left', normal: [0, 0, 1] } })
     s.doc.addEntity({ type: 'DIMENSION', layer: '0', props: { ...s.doc.newDimStyleProps(), textFont: 'Arial', dimType: 'LINEAR', points: [[0, 40, 0], [50, 40, 0]], textPos: [25, 50, 0], rotation: 0 } })`,
  )
  await expect.poll(() => st<boolean>(page, 'const v = s.activeViewport; return Math.floor(v.lastRevision) === s.doc.revision')).toBe(true)
  const [text, dim] = await st<string[]>(page, "return s.doc.entities.filter((e) => e.type !== 'LINE').map((e) => e.id)")
  const seq = await st<number>(page, 'return s.activeViewport.rebuildSeq')
  const label = (id: string) => st<{ sel: boolean } | null>(page, `const l = s.activeViewport.textLabels.find((l) => l.id === ${JSON.stringify(id)}); return l ? { sel: l.sel } : null`)
  expect(await label(text)).toEqual({ sel: false })
  expect(await label(dim)).toEqual({ sel: false })
  for (const [id, other] of [[text, dim], [dim, text]]) {
    await st(page, `s.selectEntity(${JSON.stringify(id)})`)
    await expect.poll(() => label(id)).toEqual({ sel: true })
    expect(await label(other)).toEqual({ sel: false })
    // Sin rehacer los lotes: el resaltado va encima.
    expect(await st<number>(page, 'return s.activeViewport.rebuildSeq')).toBe(seq)
    expect(await st<number>(page, 'return s.activeViewport.textLabels.length')).toBe(2)
  }
  await st(page, 's.clearSelection()')
  await expect.poll(() => label(dim)).toEqual({ sel: false })
  expect(await label(text)).toEqual({ sel: false })
  expect(await st<number>(page, 'return s.activeViewport.rebuildSeq')).toBe(seq)
})

test('dibujo grande: COPY de piezas elegidas rehace los lotes una sola vez y lo elegido va encima', async ({ page }) => {
  await page.goto('/')
  const input = page.getByTestId('command-input')
  await expect(input).toBeVisible()
  await st(
    page,
    `for (let i = 0; i < 5200; i++) s.doc.addEntity({ type: 'LINE', layer: '0', props: { start: [i, 0, 0], end: [i, 5, 0] } })
     for (let i = 0; i < 2; i++) s.doc.addEntity({ type: 'CIRCLE', layer: '0', props: { center: [i * 20, 30, 0], radius: 5, normal: [0, 0, 1] } })`,
  )
  const synced = () => st<boolean>(page, 'const v = s.activeViewport; return Math.floor(v.lastRevision) === s.doc.revision')
  await expect.poll(synced).toBe(true)
  const circles = () => st<number>(page, "return s.doc.entities.filter((e) => e.type === 'CIRCLE').length")
  const overlay = () => st<number>(page, 'return s.activeViewport.selOverlay.children.length')
  const seq = () => st<number>(page, 'return s.activeViewport.rebuildSeq')
  await st(page, "s.applyQselect(s.doc.entities.filter((e) => e.type === 'CIRCLE').map((e) => e.id), false)")
  await expect.poll(overlay).toBeGreaterThan(0)
  const before = await seq()
  for (const t of ['COPY', '0,0', '@0,10']) {
    await input.fill(t)
    await input.press('Enter')
  }
  // Las copias ya están y la selección sigue (el comando espera otro punto): un solo redibujo, lo elegido encima.
  await expect.poll(circles).toBe(4)
  await expect.poll(synced).toBe(true)
  expect(await seq()).toBe(before + 1)
  expect(await overlay()).toBeGreaterThan(0)
  await input.fill('')
  await input.press('Enter')
  // Al terminar se suelta la selección: se saca el resaltado, sin rehacer los lotes.
  await expect.poll(overlay).toBe(0)
  expect(await st<number>(page, 'return s.selection.length')).toBe(0)
  expect(await seq()).toBe(before + 1)
})

test('dibujo grande: miles de trazos elegidos se resaltan en un solo objeto', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('command-input')).toBeVisible()
  await st(
    page,
    `for (let i = 0; i < 5200; i++) s.doc.addEntity({ type: 'LINE', layer: '0', props: { start: [i, 0, 0], end: [i, 5, 0] } })
     for (let i = 0; i < 2; i++) s.doc.addEntity({ type: 'CIRCLE', layer: '0', props: { center: [i * 20, 30, 0], radius: 5, normal: [0, 0, 1] } })`,
  )
  await expect.poll(() => st<boolean>(page, 'const v = s.activeViewport; return Math.floor(v.lastRevision) === s.doc.revision')).toBe(true)
  const seq = await st<number>(page, 'return s.activeViewport.rebuildSeq')
  await st(page, 's.applyQselect(s.doc.entities.map((e) => e.id), false)')
  const overlay = () => st<number[]>(page, 'return s.activeViewport.selOverlay.children.map((c) => c.geometry?.attributes.position.count ?? -1)')
  // Un solo objeto con todos los tramos: 5200 líneas (2 vértices) y 2 círculos de 96 segmentos (192 vértices).
  await expect.poll(overlay).toEqual([5200 * 2 + 2 * 96 * 2])
  expect(await st<number>(page, 'return s.activeViewport.rebuildSeq')).toBe(seq)
  await st(page, 's.applyQselect([], false)')
  await expect.poll(overlay).toEqual([])
})
