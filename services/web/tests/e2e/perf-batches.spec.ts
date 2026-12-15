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

test('dibujo grande: cambiar un objeto rehace sólo su tramo y los lotes quedan como armados de cero', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('command-input')).toBeVisible()
  // Sin ratos libres hasta revisar el primer armado (si no, las huellas pueden quedar tomadas antes de mirarlas).
  await st(page, 'const v = s.activeViewport; v.__idleWork = v.idleWork; v.idleWork = () => true')
  await st(
    page,
    `for (let i = 0; i < 9000; i++) s.doc.addEntity({ type: 'LINE', layer: '0', props: { start: [i, 0, 0], end: [i, 5, 0] } })
     s.doc.addEntity({ type: 'TEXT', layer: '0', props: { position: [0, 20, 0], text: 'Planta', height: 2.5, rotation: 0, justify: 'left', normal: [0, 0, 1] } })`,
  )
  const synced = () => st<boolean>(page, 'const v = s.activeViewport; return Math.floor(v.lastRevision) === s.doc.revision')
  await expect.poll(synced).toBe(true)
  const groups = () => st<string[]>(page, 'return s.activeViewport.chunks.map((c) => c.group.uuid)')
  // Sin con qué comparar (primer armado, contexto nuevo), las huellas de los tramos se toman en los ratos libres.
  const printed = () => expect.poll(() => st<boolean>(page, 'return s.activeViewport.chunks.every((c) => c.print !== null)')).toBe(true)
  /** Los lotes (hijos sueltos del grupo del dibujo): clase, orden, color, posiciones y piezas. */
  const batches = () =>
    st<string[]>(
      page,
      `return s.activeViewport.rootGroup.children.filter((o) => o.userData.chunk === undefined).map((o) => {
         const p = o.geometry.attributes.position.array
         let h = 0
         for (let i = 0; i < p.length; i++) h = (h * 31 + Math.round(p[i] * 1000)) | 0
         const r = (o.userData.ranges ?? []).map((x) => x.s + ':' + x.id).join(',')
         return [o.type, o.renderOrder, o.material.color?.getHexString(), o.material.visible, p.length, h, r.length, r.slice(0, 200), r.slice(-200)].join('|')
       })`,
    )
  const first = await groups()
  // 9001 objetos en tramos de 4096: tres tramos. Los lotes siguen siendo uno por clave: las 9000 líneas, en uno solo.
  expect(first).toHaveLength(3)
  expect(await st<number>(page, 'return s.activeViewport.rootGroup.children.filter((o) => o.userData.chunk !== undefined).length')).toBe(3)
  expect(await st<number>(page, "return Math.max(...s.activeViewport.rootGroup.children.filter((o) => o.type === 'LineSegments').map((o) => o.userData.ranges?.length ?? 0))")).toBe(9000)
  // El texto va en un lote con el adelanto común de los textos.
  expect(await st<boolean>(page, "let t = false; s.activeViewport.rootGroup.traverse((o) => { if (o.material?.userData?.rankMode === 'false|true') t = true }); return t")).toBe(true)

  // Un objeto del segundo tramo cambia en el lugar: se rehace ese tramo y los otros se copian de lo armado.
  expect(await st<boolean>(page, 'return s.activeViewport.chunks.every((c) => c.print === null)')).toBe(true)
  expect(await st<boolean>(page, 'const v = s.activeViewport; v.idleWork = v.__idleWork; delete v.__idleWork; return v.idleWork(1000)')).toBe(true)
  await printed()
  await st(page, 'const e = s.doc.entities[5000]; e.props.end = [5000, 77, 0]; s.doc.touch(); s.bump?.()')
  await expect.poll(synced).toBe(true)
  const second = await groups()
  expect(second[0]).toBe(first[0])
  expect(second[1]).not.toBe(first[1])
  expect(second[2]).toBe(first[2])
  const maxY = () =>
    st<number>(page, "let m = -Infinity; for (const o of s.activeViewport.rootGroup.children) if (o.type === 'LineSegments' && o.material.visible) { const p = o.geometry.attributes.position; for (let i = 0; i < p.count; i++) m = Math.max(m, p.getY(i)) } return m")
  expect(await maxY()).toBeCloseTo(77 - (await st<number>(page, 'return s.activeViewport.origin.y')))
  // Lo mismo que armado de cero (REDRAW rehace todos los tramos).
  const incremental = await batches()
  await st(page, 's.redraw()')
  await expect.poll(async () => (await groups())[0]).not.toBe(second[0])
  expect(await batches()).toEqual(incremental)
  const second2 = await groups()

  // Un cambio que no es de los objetos (color de la capa): se rehace todo.
  await st(page, "s.doc.layers.find((l) => l.id === '0').color = '#ff0000'; s.doc.touch(); s.bump?.()")
  await expect.poll(synced).toBe(true)
  const third = await groups()
  for (let c = 0; c < 3; c++) expect(third[c]).not.toBe(second2[c])

  // Objetos agregados al final: sólo el último tramo; los lotes, como armados de cero.
  await printed()
  await st(page, `for (let i = 0; i < 10; i++) s.doc.addEntity({ type: 'LINE', layer: '0', props: { start: [i, 50, 0], end: [i, 55, 0] } })`)
  await expect.poll(synced).toBe(true)
  const fourth = await groups()
  expect(fourth[0]).toBe(third[0])
  expect(fourth[1]).toBe(third[1])
  expect(fourth[2]).not.toBe(third[2])
  const appended = await batches()
  await st(page, 's.redraw()')
  await expect.poll(async () => (await groups())[0]).not.toBe(fourth[0])
  expect(await batches()).toEqual(appended)
  const fourth2 = await groups()
  await printed()

  // El texto elegido se resalta en su lugar. Si se suelta junto con un cambio en otro tramo, su tramo se conserva y el
  // texto deja de verse resaltado.
  const textId = await st<string>(page, "return s.doc.entities.find((e) => e.type === 'TEXT').id")
  const textSel = () => st<boolean | null>(page, `return s.activeViewport.textLabels.find((l) => l.id === '${textId}')?.sel ?? null`)
  await st(page, `s.applyQselect(['${textId}'], false)`)
  await expect.poll(textSel).toBe(true)
  await st(page, 's.doc.entities[10].props.end = [10, 9, 0]; s.doc.touch(); s.applyQselect([], false)')
  await expect.poll(synced).toBe(true)
  const fifth = await groups()
  expect(fifth[0]).not.toBe(fourth2[0])
  expect(fifth[2]).toBe(fourth2[2])
  expect(await textSel()).toBe(false)
})

test('dibujo grande de inserciones: la huella va por inserción y redefinir el bloque rehace todo', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('command-input')).toBeVisible()
  await st(
    page,
    `const ents = []
     for (let i = 0; i < 10; i++) ents.push({ id: 'k' + i, type: 'LINE', layer: '0', props: { start: [i, 0, 0], end: [i, 8, 0] } })
     ents.push({ id: 'kc', type: 'CIRCLE', layer: '0', props: { center: [5, 4, 0], radius: 2, normal: [0, 0, 1] } })
     s.doc.setBlock({ name: 'SILLA', entities: ents })
     for (let i = 0; i < 2000; i++) s.doc.addEntity({ type: 'INSERT', layer: '0', props: { name: 'SILLA', position: [(i % 40) * 20, Math.floor(i / 40) * 20, 0], scale: [1, 1, 1], rotation: 0 } })
     s.doc.touch(); s.bump?.()`,
  )
  const synced = () => st<boolean>(page, 'const v = s.activeViewport; return Math.floor(v.lastRevision) === s.doc.revision')
  await expect.poll(synced).toBe(true)
  const groups = () => st<string[]>(page, 'return s.activeViewport.chunks.map((c) => c.group.uuid)')
  const printed = () => expect.poll(() => st<boolean>(page, 'return s.activeViewport.chunks.every((c) => c.print !== null)')).toBe(true)
  const lines = () =>
    st<string>(
      page,
      `return s.activeViewport.rootGroup.children.filter((o) => o.userData.chunk === undefined).map((o) => {
         const p = o.geometry.attributes.position.array
         let h = 0
         for (let i = 0; i < p.length; i++) h = (h * 31 + Math.round(p[i] * 1000)) | 0
         return o.type + ':' + p.length + ':' + h + ':' + (o.userData.ranges ?? []).map((x) => x.s + x.id).join(',').length
       }).join('|')`,
    )
  // 22 mil piezas de 2000 inserciones: la huella se toma sobre las inserciones, de a 512 (5632 piezas por tramo).
  const spans = await st<number[][]>(page, 'return s.activeViewport.chunks.map((c) => [c.kFrom, c.kTo, c.from, c.to])')
  expect(spans.map((c) => c[1] - c[0])).toEqual([512, 512, 512, 464])
  expect(spans[1][2]).toBe(512 * 11)
  await printed()
  const first = await groups()

  // Una inserción del segundo tramo se mueve: sólo ese tramo; los lotes, como armados de cero.
  await st(page, 's.doc.entities[700].props.position = [900, 900, 0]; s.doc.touch(); s.bump?.()')
  await expect.poll(synced).toBe(true)
  const second = await groups()
  expect([second[0] === first[0], second[1] === first[1], second[2] === first[2], second[3] === first[3]]).toEqual([true, false, true, true])
  const incremental = await lines()
  await st(page, 's.redraw()')
  await expect.poll(async () => (await groups())[0]).not.toBe(second[0])
  expect(await lines()).toEqual(incremental)
  await printed()
  const third = await groups()

  // Redefinir el bloque cambia las piezas de todas: se rehace todo.
  await st(page, "const b = s.doc.getBlock('SILLA'); b.entities[0].props.end = [0, 30, 0]; s.doc.touch(); s.bump?.()")
  await expect.poll(synced).toBe(true)
  const fourth = await groups()
  for (let c = 0; c < 4; c++) expect(fourth[c]).not.toBe(third[c])
})
