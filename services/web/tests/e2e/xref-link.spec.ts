import { test, expect, type Page } from '@playwright/test'

/**
 * Piezas vinculadas: carpeta de trabajo en memoria (como en localfolder.spec), pero con la fecha de cada
 * archivo estable (cambia sólo al escribirlo), que es lo que mira el aviso de cambios.
 */
const INSTALL_MEMFS = () => {
  interface MemFile {
    kind: 'file'
    name: string
    contents: string
    lastModified: number
    getFile(): Promise<{ name: string; text(): Promise<string>; arrayBuffer(): Promise<ArrayBuffer>; lastModified: number; size: number }>
    createWritable(): Promise<{ write(d: string): Promise<void>; close(): Promise<void> }>
    queryPermission(): Promise<string>
    requestPermission(): Promise<string>
  }
  interface MemDir {
    kind: 'directory'
    name: string
    entries: Map<string, MemDir | MemFile>
    getDirectoryHandle(n: string, o?: { create?: boolean }): Promise<MemDir>
    getFileHandle(n: string, o?: { create?: boolean }): Promise<MemFile>
    values(): AsyncGenerator<MemDir | MemFile>
    queryPermission(): Promise<string>
    requestPermission(): Promise<string>
  }
  let clock = 1_700_000_000_000
  const makeFile = (name: string, contents = ''): MemFile => {
    const file: MemFile = {
      kind: 'file',
      name,
      contents,
      lastModified: clock,
      getFile: async () => {
        const bytes = new TextEncoder().encode(file.contents)
        return { name: file.name, text: async () => file.contents, arrayBuffer: async () => bytes.buffer as ArrayBuffer, lastModified: file.lastModified, size: bytes.length }
      },
      createWritable: async () => {
        let next = ''
        return {
          write: async (d: string) => {
            next = d
          },
          close: async () => {
            file.contents = next
            file.lastModified = clock += 1000
          },
        }
      },
      queryPermission: async () => 'granted',
      requestPermission: async () => 'granted',
    }
    return file
  }
  const makeDir = (name: string): MemDir => {
    const dir: MemDir = {
      kind: 'directory',
      name,
      entries: new Map(),
      getDirectoryHandle: async (n, o) => {
        const found = dir.entries.get(n)
        if (found && found.kind === 'directory') return found
        if (!o?.create) throw new Error('no dir')
        const created = makeDir(n)
        dir.entries.set(n, created)
        return created
      },
      getFileHandle: async (n, o) => {
        const found = dir.entries.get(n)
        if (found && found.kind === 'file') return found
        if (!o?.create) throw new Error('no file')
        const created = makeFile(n)
        dir.entries.set(n, created)
        return created
      },
      values: async function* () {
        for (const entry of dir.entries.values()) yield entry
      },
      queryPermission: async () => 'granted',
      requestPermission: async () => 'granted',
    }
    return dir
  }
  const root = makeDir('taller')
  const w = window as unknown as { __memfs: MemDir; showDirectoryPicker: () => Promise<MemDir>; __touch: (path: string, edit: (text: string) => string) => void }
  w.__memfs = root
  w.showDirectoryPicker = async () => root
  // Otro programa cambia un archivo: contenido nuevo y fecha posterior.
  w.__touch = (path, edit) => {
    const f = root.entries.get(path) as MemFile
    f.contents = edit(f.contents)
    f.lastModified = clock += 1000
  }
}

async function typeCmd(page: Page, ...steps: string[]) {
  const input = page.getByTestId('command-input')
  for (const s of steps) {
    await input.fill(s)
    await input.press('Enter')
    await page.waitForTimeout(40)
  }
}

const st = <T,>(page: Page, js: string) => page.evaluate((c) => new Function('s', c)((window as any).__cotaStore.getState()), js) as Promise<T>
const blockCount = (page: Page, name: string) => st<number>(page, `return s.doc.getBlock(${JSON.stringify(name)})?.entities.length ?? -1`)

/** Pieza `pieza.cota` (una línea) y el ensamble `planta.cota` abierto, vacío, en la carpeta de trabajo. */
async function seed(page: Page) {
  await typeCmd(page, 'OPENFOLDER')
  await expect(page.getByTestId('workspace-button')).toContainText('taller')
  await typeCmd(page, 'LINE', '0,0', '#50,0', '')
  await typeCmd(page, 'SAVE', 'pieza')
  await expect(page.locator('.cmd-output')).toContainText('Saved "pieza.cota"')
  await typeCmd(page, 'ERASE', 'ALL', '')
  await typeCmd(page, 'SAVE', 'planta')
  await expect(page.locator('.cmd-output')).toContainText('Saved "planta.cota"')
}

test.describe('Linked parts (external references)', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(INSTALL_MEMFS)
    await page.goto('/')
    await expect(page.getByTestId('command-input')).toBeVisible()
  })

  test('-XATTACH vincula la pieza; al cambiar su archivo aparece el aviso y Reload trae el contenido nuevo', async ({ page }) => {
    await seed(page)
    await typeCmd(page, '-XATTACH', 'pieza.cota', '', '', '100,0', '', '')
    await expect(page.locator('.cmd-output')).toContainText('Attached "pieza.cota" as pieza (Attachment, path ".\\pieza.cota")')
    expect(await blockCount(page, 'pieza')).toBe(1)

    // Otro programa (u otra pestaña) agrega una línea a la pieza: el aviso llega al volver a la ventana.
    await page.evaluate(() =>
      (window as unknown as { __touch: (p: string, e: (t: string) => string) => void }).__touch('pieza.cota', (text) => {
        const d = JSON.parse(text)
        d.entities.push({ ...d.entities[0], id: 'nueva', props: { ...d.entities[0].props, start: [0, 10, 0], end: [50, 10, 0] } })
        return JSON.stringify(d)
      }),
    )
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(page.getByTestId('xref-notice')).toContainText('An external reference has changed: pieza')
    await typeCmd(page, 'XREF')
    await expect(page.getByTestId('xref-mgr-status-pieza')).toHaveText('Needs reloading')
    await page.getByTestId('xref-manager-close').click()

    await page.getByTestId('xref-notice-reload').click()
    await expect.poll(() => blockCount(page, 'pieza')).toBe(2)
    await expect(page.getByTestId('xref-notice')).toHaveCount(0)
    // La inserción es la misma (mismo id, mismo punto) y se deshace en un paso.
    expect(await st<number[]>(page, `return s.doc.modelEntities.find((e) => e.type === 'INSERT').props.position`)).toEqual([100, 0, 0])
    await typeCmd(page, 'U')
    expect(await blockCount(page, 'pieza')).toBe(1)
  })

  test('el .cota guarda el vínculo: al abrirlo con la pieza cambiada, se recarga como parte de abrir', async ({ page }) => {
    await seed(page)
    await typeCmd(page, '-XATTACH', 'pieza.cota', '', '', '0,0', '', '')
    await typeCmd(page, 'SAVE', '')
    await expect(page.locator('.cmd-output')).toContainText('Saved "planta.cota"')
    await page.evaluate(() =>
      (window as unknown as { __touch: (p: string, e: (t: string) => string) => void }).__touch('pieza.cota', (text) => {
        const d = JSON.parse(text)
        d.entities.push({ ...d.entities[0], id: 'nueva' })
        return JSON.stringify(d)
      }),
    )
    await st(page, `return s.openLocalDrawing('planta.cota')`)
    await expect(page.locator('.cmd-output')).toContainText('External references: 1 updated from their files.')
    expect(await blockCount(page, 'pieza')).toBe(2)
    expect(await st<boolean>(page, `return s.isDirty()`)).toBe(false)
  })

  test('XATTACH con el diálogo, y el administrador: Unload, Reload, Detach', async ({ page }) => {
    await seed(page)
    await typeCmd(page, 'XATTACH')
    await expect(page.getByTestId('xattach-dialog')).toBeVisible()
    await page.getByTestId('xattach-file').selectOption('pieza.cota')
    await expect(page.getByTestId('xattach-name')).toHaveValue('pieza')
    await page.getByTestId('xattach-overlay').check()
    await page.getByTestId('xattach-on-screen').uncheck()
    await page.getByTestId('xattach-x').fill('20')
    await page.getByTestId('xattach-y').fill('30')
    await page.getByTestId('xattach-ok').click()
    await expect(page.locator('.cmd-output')).toContainText('Attached "pieza.cota" as pieza (Overlay')
    expect(await st<number[]>(page, `return s.doc.modelEntities.find((e) => e.type === 'INSERT').props.position`)).toEqual([20, 30, 0])

    await typeCmd(page, 'XREF')
    const status = page.getByTestId('xref-mgr-status-pieza')
    await expect(status).toHaveText('Loaded')
    await expect(page.getByTestId('xref-mgr-row-pieza')).toContainText('Overlay')
    await page.getByTestId('xref-mgr-unload').click()
    await expect(status).toHaveText('Unloaded')
    expect(await blockCount(page, 'pieza')).toBe(0)
    await page.getByTestId('xref-mgr-reload').click()
    await expect(status).toHaveText('Loaded')
    expect(await blockCount(page, 'pieza')).toBe(1)
    await page.getByTestId('xref-mgr-detach').click()
    await expect(page.getByTestId('xref-mgr-row-pieza')).toHaveCount(0)
    expect(await st<number>(page, `return s.doc.modelEntities.filter((e) => e.type === 'INSERT').length`)).toBe(0)
  })
})
