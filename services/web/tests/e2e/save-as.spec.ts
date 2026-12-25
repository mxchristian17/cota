import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

/**
 * Guardar como DXF o DWG (una copia: el dibujo sigue en su archivo) y abrir por contenido un dibujo al que le cambiaron
 * la extensión, por cada entrada de archivos. La carpeta de trabajo es una carpeta real del navegador (OPFS).
 */
const st = <T,>(page: Page, js: string) => page.evaluate((c) => new Function('s', c)((window as any).__cotaStore.getState()), js) as Promise<T>
const out = (page: Page) => page.locator('.cmd-output')
const types = (page: Page) => st<string[]>(page, 'return s.doc.entities.map((e) => e.type)')
const status = (page: Page) => st(page, 'return { name: s.docName, dirty: s.isDirty() }')

async function cmd(page: Page, ...steps: string[]) {
  const i = page.getByTestId('command-input')
  for (const s of steps) {
    await i.fill(s)
    await i.press('Enter')
  }
}

async function ready(page: Page) {
  await page.addInitScript(() => {
    ;(window as any).showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('obra', { create: true })
  })
  await page.goto('/')
  await expect(page.getByTestId('command-input')).toBeVisible()
}

/** Contenido de un archivo de la carpeta de trabajo, o null. */
const inFolder = (page: Page, name: string) =>
  page.evaluate(async (n) => {
    const dir = await (window as any).showDirectoryPicker()
    return dir.getFileHandle(n).then(async (h: any) => (await h.getFile()).text()).catch(() => null) as Promise<string | null>
  }, name)
const putInFolder = (page: Page, name: string, text: string) =>
  page.evaluate(async ([n, t]) => {
    const w = await (await (await (window as any).showDirectoryPicker()).getFileHandle(n, { create: true })).createWritable()
    await w.write(t)
    await w.close()
  }, [name, text])

/** Abrir desde la lista de la carpeta (sin esperar: con cambios pregunta en la línea de comandos). */
const openInFolder = (page: Page, name: string) => page.evaluate((n) => void (window as any).__cotaStore.getState().openLocalDrawing(n), name)

/** Un dibujo de Cota con un círculo. */
const drawing = (page: Page) =>
  st<string>(page, `const d = s.doc.toJSON(); d.entities = [{ id: 'c1', type: 'CIRCLE', layer: '0', props: { center: [0, 0, 0], radius: 5, normal: [0, 0, 1] } }]; return JSON.stringify(d)`)

async function choose(page: Page, command: string, name: string, text: string) {
  const chooser = page.waitForEvent('filechooser')
  await cmd(page, command)
  await (await chooser).setFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(text) })
}

test.describe('Guardar una copia DXF o DWG', () => {
  test('SAVE plano.dxf en la carpeta: DXF de verdad, y el dibujo sigue siendo el suyo con sus cambios sin guardar', async ({ page }) => {
    await ready(page)
    await cmd(page, 'OPENFOLDER')
    await cmd(page, 'LINE', '0,0', '#50,0', '')
    const before = await status(page)
    await cmd(page, 'SAVE', 'plano.dxf')
    await expect(out(page)).toContainText('Saved a DXF copy: "plano.dxf"')
    const dxf = (await inFolder(page, 'plano.dxf'))!
    expect(dxf.startsWith('0\nSECTION\n2\nHEADER\n9\n$ACADVER\n1\nAC1018\n')).toBe(true)
    expect(dxf).toContain('\n100\nAcDbLine\n')
    expect(await status(page)).toEqual(before)
    expect(before).toMatchObject({ dirty: true })

    // Otra vez: pregunta antes de reemplazar, y por defecto no lo hace.
    await cmd(page, 'CIRCLE', '0,0', '10')
    await cmd(page, 'SAVE', 'plano.dxf')
    await expect(page.locator('.cmd-prompt')).toContainText('Replace it?') // mira la carpeta antes de preguntar
    await cmd(page, '')
    expect(await inFolder(page, 'plano.dxf')).toBe(dxf)
    await cmd(page, 'SAVE', 'plano.dxf')
    await expect(page.locator('.cmd-prompt')).toContainText('Replace it?') // mira la carpeta antes de preguntar
    await cmd(page, 'Y')
    await expect.poll(() => inFolder(page, 'plano.dxf')).toContain('\n100\nAcDbCircle\n')

    // Y al abrirlo está el dibujo.
    await openInFolder(page, 'plano.dxf')
    await expect(page.locator('.cmd-prompt')).toContainText('Save changes to')
    await cmd(page, 'No')
    await expect(out(page)).toContainText('Imported "plano.dxf" (2 entities)')
    expect(await types(page)).toEqual(['LINE', 'CIRCLE'])
  })

  test('sin carpeta, Ctrl+S abre el diálogo: elegir el tipo DXF o DWG descarga la copia', async ({ page }) => {
    await ready(page)
    await cmd(page, 'LINE', '0,0', '#50,0', '')
    await page.keyboard.press('Control+s')
    await expect(page.getByTestId('saveas-dialog')).toBeVisible()
    await page.getByTestId('saveas-name').fill('casa')
    await page.getByTestId('saveas-type').selectOption('DXF')
    let download = page.waitForEvent('download')
    await page.getByTestId('saveas-ok').click()
    const dxf = await download
    expect(dxf.suggestedFilename()).toBe('casa.dxf')
    expect(readFileSync((await dxf.path())!, 'latin1')).toContain('\nAC1018\n')
    await expect(page.getByTestId('saveas-dialog')).toHaveCount(0)

    // La extensión escrita en el nombre también elige el tipo.
    await page.keyboard.press('Control+Shift+s')
    await page.getByTestId('saveas-name').fill('casa.dwg')
    await expect(page.getByTestId('saveas-type')).toHaveValue('DWG')
    download = page.waitForEvent('download')
    await page.getByTestId('saveas-ok').click()
    const dwg = await download
    expect(dwg.suggestedFilename()).toBe('casa.dwg')
    expect(readFileSync((await dwg.path())!, 'latin1').slice(0, 4)).toBe('AC10')
    expect(await status(page)).toMatchObject({ dirty: true })
  })
})

test.describe('Abrir por contenido', () => {
  for (const ext of ['dxf', 'dwg'])
    test(`un dibujo de Cota llamado .${ext} abre como dibujo: OPEN, soltar, IMPORT y la carpeta`, async ({ page }) => {
      await ready(page)
      const text = await drawing(page)
      await choose(page, 'OPEN', `plano.${ext}`, text)
      await expect.poll(() => types(page)).toEqual(['CIRCLE'])

      await page.goto('/')
      await page.evaluate(([t, n]) => {
        const dt = new DataTransfer()
        dt.items.add(new File([t], n))
        window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }))
      }, [text, `plano.${ext}`])
      await expect.poll(() => types(page)).toEqual(['CIRCLE'])

      await page.goto('/')
      await choose(page, 'IMPORT', `plano.${ext}`, text)
      await expect.poll(() => types(page)).toEqual(['CIRCLE'])

      await page.goto('/')
      await putInFolder(page, `plano.${ext}`, text)
      await cmd(page, 'OPENFOLDER')
      await expect(page.getByTestId('workspace-button')).toContainText('obra')
      await openInFolder(page, `plano.${ext}`)
      await expect.poll(() => types(page)).toEqual(['CIRCLE'])
    })

  test('un .dxf que no es DXF da un error y no toca el dibujo', async ({ page }) => {
    await ready(page)
    await cmd(page, 'LINE', '0,0', '#50,0', '')
    await choose(page, 'IMPORT', 'roto.dxf', 'esto no es un plano\n')
    await expect(out(page)).toContainText('it is not a DXF file')
    expect(await types(page)).toEqual(['LINE'])
  })
})
