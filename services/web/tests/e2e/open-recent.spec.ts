import { test, expect, type Page } from '@playwright/test'

/**
 * *File ▸ Open recent* y OPENRECENT. Dos carpetas de trabajo en memoria (con la forma de la File System Access
 * API, como en `localfolder.spec.ts`); `window.__pick` elige cuál devuelve el selector de carpetas.
 */
const INSTALL_MEMFS = () => {
  type Node = MemDir | MemFile
  interface MemFile {
    kind: 'file'
    name: string
    contents: string
    getFile(): Promise<{ text(): Promise<string>; lastModified: number }>
    createWritable(): Promise<{ write(d: string): Promise<void>; close(): Promise<void> }>
    queryPermission(): Promise<string>
    requestPermission(): Promise<string>
  }
  interface MemDir {
    kind: 'directory'
    name: string
    entries: Map<string, Node>
    getDirectoryHandle(n: string, o?: { create?: boolean }): Promise<MemDir>
    getFileHandle(n: string, o?: { create?: boolean }): Promise<MemFile>
    values(): AsyncGenerator<Node>
    queryPermission(): Promise<string>
    requestPermission(): Promise<string>
  }
  const granted = async () => 'granted'
  const makeFile = (name: string): MemFile => {
    const file: MemFile = {
      kind: 'file',
      name,
      contents: '',
      getFile: async () => ({ text: async () => file.contents, lastModified: Date.now() }),
      createWritable: async () => ({
        write: async (d: string) => {
          file.contents = d
        },
        close: async () => {},
      }),
      queryPermission: granted,
      requestPermission: granted,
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
      queryPermission: granted,
      requestPermission: granted,
    }
    return dir
  }
  const w = window as unknown as { __roots: MemDir[]; __pick: number; showDirectoryPicker: () => Promise<MemDir> }
  w.__roots = [makeDir('obra-2026'), makeDir('taller')]
  w.__pick = 0
  w.showDirectoryPicker = async () => w.__roots[w.__pick]
}

async function typeCmd(page: Page, ...steps: string[]) {
  const input = page.getByTestId('command-input')
  for (const s of steps) {
    await input.fill(s)
    await input.press('Enter')
    await page.waitForTimeout(40)
  }
}

const st = <T>(page: Page, js: string) => page.evaluate((c) => new Function('s', c)((window as any).__cotaStore.getState()), js) as Promise<T>
const entities = (page: Page) => st<number>(page, 'return s.doc.entities.length')

test.describe('File ▸ Open recent', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(INSTALL_MEMFS)
    await page.goto('/')
    await expect(page.getByTestId('command-input')).toBeVisible()
  })

  test('el último guardado arriba; abrir uno del menú, también de otra carpeta, y OPENRECENT', async ({ page }) => {
    // Vacía al empezar.
    await page.getByTestId('command-cat-File').click()
    await page.getByTestId('menu-open-recent').click()
    await expect(page.getByTestId('menu-recent-list')).toContainText('No recent drawings')
    await page.keyboard.press('Escape')

    await typeCmd(page, 'OPENFOLDER')
    await typeCmd(page, 'LINE', '0,0', '#50,0', '', 'SAVE', 'primero')
    await expect(page.locator('.cmd-output')).toContainText('Saved "primero.cota"')
    await typeCmd(page, 'CIRCLE', '0,0', '10', 'SAVE', 'segundo')
    await expect(page.locator('.cmd-output')).toContainText('Saved "segundo.cota"')
    // Otra carpeta de trabajo, con su dibujo.
    await page.evaluate(() => ((window as unknown as { __pick: number }).__pick = 1))
    await typeCmd(page, 'NEW', 'OPENFOLDER')
    await typeCmd(page, 'LINE', '0,0', '#5,5', '', 'SAVE', 'tercero')
    await expect(page.locator('.cmd-output')).toContainText('Saved "tercero.cota"')

    // El último arriba, con su carpeta.
    await page.getByTestId('command-cat-File').click()
    await page.getByTestId('menu-open-recent').hover()
    const list = page.getByTestId('menu-recent-list')
    await expect(page.getByTestId('menu-recent-0')).toContainText('tercero')
    await expect(page.getByTestId('menu-recent-0')).toContainText('taller')
    await expect(page.getByTestId('menu-recent-1')).toContainText('segundo')
    await expect(page.getByTestId('menu-recent-2')).toContainText('primero')
    await expect(list.locator('[data-testid^="menu-recent-"]').filter({ hasNotText: 'Clear' })).toHaveCount(3)

    // «primero» está en la otra carpeta: se abre y esa pasa a ser la de trabajo.
    await page.getByTestId('menu-recent-2').click()
    await expect(page.locator('.cmd-output')).toContainText('Opened "primero.cota"')
    await expect(page.getByTestId('workspace-button')).toContainText('obra-2026')
    expect(await entities(page)).toBe(1)
    expect(await st<string>(page, 'return s.recent[0].name')).toBe('primero')

    // OPENRECENT 2 = «tercero» (ahora segundo en la lista), de vuelta en «taller».
    await typeCmd(page, 'OPENRECENT', '2')
    await expect(page.locator('.cmd-output')).toContainText('Opened "tercero.cota"')
    await expect(page.getByTestId('workspace-button')).toContainText('taller')
    expect(await st<string[]>(page, 'return s.recent.map((e) => e.name)')).toEqual(['tercero', 'primero', 'segundo'])

    // Con cambios sin guardar pregunta antes; No descarta y abre.
    await typeCmd(page, 'LINE', '0,0', '#1,1', '')
    await typeCmd(page, 'OPENRECENT', '3')
    await expect(page.locator('.cmd-prompt')).toHaveText('Save changes to tercero? [Yes/No] <Yes>:')
    await typeCmd(page, 'No')
    await expect(page.locator('.cmd-output')).toContainText('Opened "segundo.cota"')
    expect(await entities(page)).toBe(2)

    // Clear vacía la lista.
    await typeCmd(page, 'OPENRECENT', 'C')
    expect(await st<number>(page, 'return s.recent.length')).toBe(0)
  })

  test('un archivo que ya no está se saca de la lista', async ({ page }) => {
    await typeCmd(page, 'OPENFOLDER')
    await typeCmd(page, 'LINE', '0,0', '#50,0', '', 'SAVE', 'borrado')
    await expect(page.locator('.cmd-output')).toContainText('Saved "borrado.cota"')
    await page.evaluate(() => (window as unknown as { __roots: { entries: Map<string, unknown> }[] }).__roots[0].entries.delete('borrado.cota'))
    await typeCmd(page, 'OPENRECENT', '1')
    await expect(page.locator('.cmd-output')).toContainText('no longer in "obra-2026"')
    expect(await st<number>(page, 'return s.recent.length')).toBe(0)
  })

  test('un dibujo de la nube: se anota al guardar y se vuelve a abrir desde la lista', async ({ page }) => {
    const docData = { schemaVersion: 1, layers: [], ucs: [], entities: [], meta: {} }
    await page.route('**/auth/login', (route) =>
      route.fulfill({ json: { user: { id: 1, email: 'a@x.com', subscription: { plan: 'free', status: 'free', document_limit: 15, documents_used: 0 } } } }),
    )
    await page.route('**/documents/**', (route) =>
      route.fulfill({ json: { id: 'd7', name: 'pieza', folder: 'obras', data: docData, created_at: 'x', updated_at: 'x' } }),
    )
    await page.route('**/documents', (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({ status: 201, json: { id: 'd7', name: 'pieza', folder: 'obras', data: {}, created_at: 'x', updated_at: 'x' } })
        : route.fulfill({ json: [] }),
    )
    await page.getByTestId('login-button').click()
    await page.getByTestId('login-email').fill('a@x.com')
    await page.getByTestId('login-password').fill('secret123')
    await page.getByTestId('login-submit').click()
    await expect(page.getByTestId('logout-button')).toBeVisible()
    await typeCmd(page, 'LINE', '0,0', '#50,0', '', 'SAVE', 'obras/pieza')
    await expect(page.locator('.cmd-output')).toContainText('pieza')
    await expect.poll(() => st<string>(page, 'return s.recent[0]?.kind + ":" + s.recent[0]?.id')).toBe('cloud:d7')
    await typeCmd(page, 'NEW')
    await page.getByTestId('command-cat-File').click()
    await page.getByTestId('menu-open-recent').hover()
    await expect(page.getByTestId('menu-recent-0')).toContainText('Cloud/obras')
    await page.getByTestId('menu-recent-0').click()
    await expect(page.locator('.cmd-output')).toContainText('Opened "pieza"')
    expect(await st<string>(page, 'return s.docId')).toBe('d7')
  })

  test('el submenú aguanta un cruce por otro ítem y se cierra si el mouse se queda ahí', async ({ page }) => {
    await typeCmd(page, 'OPENFOLDER')
    await typeCmd(page, 'LINE', '0,0', '#50,0', '', 'SAVE', 'uno')
    await expect(page.locator('.cmd-output')).toContainText('Saved "uno.cota"')
    await page.getByTestId('command-cat-File').click()
    await page.getByTestId('menu-open-recent').hover()
    await expect(page.getByTestId('menu-recent-0')).toBeVisible()
    // De paso por OPENFOLDER hacia el submenú: sigue abierto.
    await page.getByTestId('command-dropdown-File').getByText('OPENFOLDER', { exact: true }).hover()
    await page.getByTestId('menu-recent-0').hover()
    await page.waitForTimeout(450)
    await expect(page.getByTestId('menu-recent-list')).toBeVisible()
    // Quedarse en otro ítem lo cierra.
    await page.getByTestId('command-dropdown-File').getByText('OPENFOLDER', { exact: true }).hover()
    await expect(page.getByTestId('menu-recent-list')).toHaveCount(0)
  })
})
