import { readFileSync } from 'node:fs'
import { test, expect, type Page } from '@playwright/test'
import { OcctKernel } from 'occt-wasm'

/**
 * Ensambles: un STEP con un subensamble repetido (Soporte = Caja + Eje) y una caja suelta se abre como bloques; el
 * diálogo ASSEMBLY muestra su estructura, aísla, oculta y selecciona componentes y da la lista de piezas en CSV;
 * BCOUNT cuenta las inserciones y EXPORT STEP lo vuelve a escribir con su ensamble.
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
const rows = (page: Page) => page.getByTestId('asm-row')

let step = ''
test.beforeAll(async () => {
  const k = await OcctKernel.init()
  const doc = k.createXCAFDocument()
  const caja = doc.addShape(k.makeBox(10, 20, 30), { name: 'Caja', color: [1, 0, 0] })
  const eje = doc.addShape(k.makeCylinder(3, 40), { name: 'Eje' })
  const sop = doc.addShape(k.makeCompound([]), { name: 'Soporte' })
  doc.addChild(sop, doc.getLabelInfo(caja).shapeHandle!, { location: { tx: 5 } })
  doc.addChild(sop, doc.getLabelInfo(eje).shapeHandle!, { location: { tx: 30, ty: 30 } })
  const root = doc.addShape(k.makeCompound([]), { name: 'Maquina' })
  const s = doc.getLabelInfo(sop).shapeHandle!
  doc.addChild(root, s, { location: { tx: 100 } })
  doc.addChild(root, s, { location: { tx: 200, rz: 0.5 } })
  doc.addChild(root, doc.getLabelInfo(caja).shapeHandle!, { location: { ty: -100 } })
  step = doc.exportSTEP()
  doc.close()
})

async function openFile(page: Page, name: string, buffer: Buffer) {
  const chooser = page.waitForEvent('filechooser')
  await cmd(page, 'OPEN')
  await (await chooser).setFiles({ name, mimeType: 'application/octet-stream', buffer })
}

test('ASSEMBLY: estructura, aislar, ocultar, seleccionar y lista de piezas; BCOUNT y EXPORT STEP con ensamble', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('command-input')).toBeVisible()
  await cmd(page, 'SOLIDIDLE', '0')
  await openFile(page, 'maquina.step', Buffer.from(step))
  await expect(out(page)).toContainText('Opened "maquina.step" from the device (5 exact solid(s), with 3 block(s) for its parts and assemblies).', { timeout: 60_000 })

  // Estructura: tres componentes de primer nivel; el Soporte se expande en su caja y su eje.
  await cmd(page, 'ASSEMBLY')
  await expect(page.getByTestId('assembly-dialog')).toBeVisible()
  await expect(rows(page)).toHaveCount(3)
  expect(await rows(page).evaluateAll((l) => l.map((r) => r.getAttribute('data-name')))).toEqual(['Soporte', 'Soporte', 'Caja'])
  await rows(page).first().getByTestId('asm-twisty').click()
  await expect(rows(page)).toHaveCount(5)
  await expect(rows(page).nth(1)).toHaveAttribute('data-depth', '1')
  await expect(rows(page).nth(1)).toContainText('×1')

  // Aislar el eje del primer Soporte: queda a la vista ese Soporte (la inserción de primer nivel que lo contiene).
  await rows(page).nth(2).click()
  await page.getByTestId('asm-isolate').click()
  await expect(page.getByTestId('assembly-dialog')).toHaveCount(0)
  await expect(out(page)).toContainText('1 object(s) isolated.')
  await cmd(page, 'ASSEMBLY')
  await page.getByTestId('asm-show').click()
  await expect(out(page)).toContainText('Object isolation ended.')

  // Ocultar la caja suelta y volver a mostrar; seleccionar el segundo Soporte.
  await cmd(page, 'ASSEMBLY')
  await rows(page).last().click()
  await page.getByTestId('asm-hide').click()
  await expect(out(page)).toContainText('1 object(s) hidden.')
  await cmd(page, 'UNISOLATEOBJECTS')
  await cmd(page, 'ASSEMBLY')
  await rows(page).nth(1).click()
  await page.getByTestId('asm-select').click()
  expect(await st(page, 'return s.selection.map((id) => s.doc.getEntity(id).props.name)')).toEqual(['Soporte'])

  // Lista de piezas: las cantidades con las anidadas, y el CSV.
  await cmd(page, 'ASSEMBLY')
  await page.getByTestId('asm-tab-bom').click()
  const table = await page.getByTestId('asm-bom').locator('tbody tr').evaluateAll((l) => l.map((r) => [...r.querySelectorAll('td')].map((td) => td.textContent)))
  expect(table).toEqual([
    ['1', 'Soporte', 'Assembly', '2', '2'],
    ['2', 'Caja', 'Part', '3', '1'],
    ['3', 'Eje', 'Part', '2', '1'],
  ])
  const csv = page.waitForEvent('download')
  await page.getByTestId('asm-csv').click()
  const file = await csv
  expect(file.suggestedFilename()).toBe('maquina-parts.csv')
  expect(readFileSync((await file.path())!, 'utf8')).toBe('Item,Name,Type,Quantity,Solids per unit\n1,Soporte,assembly,2,2\n2,Caja,part,3,1\n3,Eje,part,2,1\n')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('assembly-dialog')).toHaveCount(0)

  // BCOUNT en todo el dibujo.
  await cmd(page, 'BCOUNT', '')
  await expect(out(page)).toContainText('3 block(s), 7 reference(s) in all.')

  // EXPORT STEP con su ensamble: un producto por bloque más la raíz, y vuelve igual.
  const download = page.waitForEvent('download', { timeout: 60_000 })
  await cmd(page, 'EXPORT', 'STEP')
  const saved = readFileSync((await (await download).path())!).toString('latin1')
  await expect(out(page)).toContainText('5 solid(s) written as exact STEP solids in an assembly of 2 part(s).')
  expect(saved.match(/PRODUCT\('/g)).toHaveLength(4)
  await openFile(page, 'guardado.step', Buffer.from(saved))
  await cmd(page, 'N')
  await expect(out(page)).toContainText('Opened "guardado.step" from the device (5 exact solid(s), with 3 block(s) for its parts and assemblies).', { timeout: 60_000 })
  expect(await st(page, `return s.doc.blocks.map((b) => b.name).sort()`)).toEqual(['Caja', 'Eje', 'Soporte'])
})
