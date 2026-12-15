import { test, expect, type Page } from '@playwright/test'

/**
 * Autoversionado. Carpeta de trabajo en memoria (con la forma de la File System Access API, como en
 * `open-recent.spec.ts`) y la nube con la API simulada.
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

/** Archivos de una subcarpeta de la carpeta de trabajo simulada (vacío si no existe). */
const filesIn = (page: Page, ...path: string[]) =>
  page.evaluate((segs) => {
    type D = { kind: string; entries: Map<string, D> }
    let d = (window as unknown as { __roots: D[] }).__roots[0] as D | undefined
    for (const s of segs) d = d?.entries.get(s)
    return d && d.kind === 'directory' ? [...d.entries.keys()].sort() : []
  }, path)
const output = (page: Page) => page.locator('.cmd-output')

test.describe('Autoversionado', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(INSTALL_MEMFS)
    await page.goto('/')
    await expect(page.getByTestId('command-input')).toBeVisible()
  })

  test('el primer guardado pregunta sin frenar; con Yes cada SAVE deja una versión y VERSIONS abre una', async ({ page }) => {
    await typeCmd(page, 'OPENFOLDER')
    await typeCmd(page, 'LINE', '0,0', '#50,0', '', 'SAVE', 'pieza')
    await expect(output(page)).toContainText('<Saved "pieza.cota">')
    await expect(page.getByTestId('version-ask')).toContainText('Keep a version of pieza on every save?')
    // La línea de comandos sigue libre mientras tanto.
    await typeCmd(page, 'CIRCLE', '0,0', '10')
    expect(await entities(page)).toBe(2)
    await typeCmd(page, 'U')
    expect(await entities(page)).toBe(1)
    await expect(page.getByTestId('version-ask')).toBeVisible()

    // Yes sin cambios: lo guardado queda como versión 1.
    await typeCmd(page, 'SAVE', '')
    await page.getByTestId('version-ask-yes').click()
    await expect(page.getByTestId('version-ask')).toHaveCount(0)
    await expect(output(page)).toContainText('<Saved "pieza.cota" · version 1>')
    expect(await filesIn(page, '.versions', 'pieza')).toEqual(['pieza v001.cota'])
    expect(await st<boolean>(page, 'return s.doc.meta.autoVersion')).toBe(true)

    await typeCmd(page, 'CIRCLE', '0,0', '10', 'SAVE', '')
    await expect(output(page)).toContainText('<Saved "pieza.cota" · version 2>')
    // El autoguardado no deja versión.
    await typeCmd(page, 'CIRCLE', '5,5', '2')
    await page.evaluate(() => (window as any).__cotaStore.getState().saveDocument({ auto: true }))
    expect(await filesIn(page, '.versions', 'pieza')).toEqual(['pieza v001.cota', 'pieza v002.cota'])

    await typeCmd(page, 'VERSIONS')
    await expect(output(page)).toContainText('v2')
    await expect(output(page)).toContainText('v1')
    await typeCmd(page, '1')
    await expect(output(page)).toContainText('Opened version 1 of "pieza"')
    expect(await entities(page)).toBe(1)
    expect(await st<string>(page, 'return s.docName')).toBe('pieza')
    // SAVE la vuelve el dibujo actual y la guarda como versión nueva.
    await typeCmd(page, 'SAVE', '')
    await expect(output(page)).toContainText('<Saved "pieza.cota" · version 3>')
    expect(await filesIn(page, '.versions', 'pieza')).toEqual(['pieza v001.cota', 'pieza v002.cota', 'pieza v003.cota'])
    const main = await page.evaluate(() => (window as any).__roots[0].entries.get('pieza.cota').contents as string)
    expect(JSON.parse(main).entities.length).toBe(1)
    await expect(page.getByTestId('version-ask')).toHaveCount(0)
  })

  test('con No no se escribe ninguna ni se vuelve a preguntar; VERSIONING On las prende', async ({ page }) => {
    await typeCmd(page, 'OPENFOLDER')
    await typeCmd(page, 'LINE', '0,0', '#50,0', '', 'SAVE', 'otra')
    await page.getByTestId('version-ask-no').click()
    await expect(output(page)).toContainText('No versions for "otra"')
    expect(await st<boolean>(page, 'return s.isDirty()')).toBe(false)
    await typeCmd(page, 'CIRCLE', '0,0', '10', 'SAVE', '')
    await expect(output(page)).toContainText('<Saved "otra.cota">')
    await expect(page.getByTestId('version-ask')).toHaveCount(0)
    expect(await filesIn(page, '.versions')).toEqual([])
    // El «No» viajó con el archivo.
    const main = await page.evaluate(() => (window as any).__roots[0].entries.get('otra.cota').contents as string)
    expect(JSON.parse(main).meta.autoVersion).toBe(false)

    await typeCmd(page, 'VERSIONS')
    await expect(output(page)).toContainText('No versions of this drawing. VERSIONING On keeps one on every save.')
    await typeCmd(page, 'VERSIONING', 'On')
    await expect(output(page)).toContainText('Versioning on')
    await typeCmd(page, 'SAVE', '')
    await expect(output(page)).toContainText('<Saved "otra.cota" · version 1>')
    await typeCmd(page, 'VERSIONING', 'Off', 'SAVE', '')
    await expect(output(page).getByText('<Saved "otra.cota">')).toHaveCount(3)
    expect(await filesIn(page, '.versions', 'otra')).toEqual(['otra v001.cota'])
  })

  test('en la cuenta: el servidor guarda la versión y VERSIONS la trae', async ({ page }) => {
    const docData = { schemaVersion: 1, layers: [], ucs: [], entities: [], meta: { autoVersion: true } }
    const posted: string[] = []
    await page.route('**/auth/login', (route) =>
      route.fulfill({ json: { user: { id: 1, email: 'a@x.com', subscription: { plan: 'free', status: 'free', document_limit: 15, documents_used: 0 } } } }),
    )
    await page.route('**/documents/d7/versions/1', (route) =>
      route.fulfill({ json: { number: 1, name: 'pieza', folder: '', data: docData, created_at: '2026-12-15T10:00:00Z' } }),
    )
    await page.route('**/documents/d7/versions', (route) => {
      if (route.request().method() === 'POST') {
        posted.push('v')
        return route.fulfill({ status: 201, json: { number: posted.length, created_at: '2026-12-15T10:00:00Z' } })
      }
      return route.fulfill({ json: posted.map((_, i) => ({ number: posted.length - i, created_at: '2026-12-15T10:00:00Z' })) })
    })
    await page.route('**/documents/d7', (route) =>
      route.fulfill({ json: { id: 'd7', name: 'pieza', folder: '', data: docData, created_at: 'x', updated_at: 'x' } }),
    )
    await page.route('**/documents', (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({ status: 201, json: { id: 'd7', name: 'pieza', folder: '', data: {}, created_at: 'x', updated_at: 'x' } })
        : route.fulfill({ json: [] }),
    )
    await page.getByTestId('login-button').click()
    await page.getByTestId('login-email').fill('a@x.com')
    await page.getByTestId('login-password').fill('secret123')
    await page.getByTestId('login-submit').click()
    await expect(page.getByTestId('logout-button')).toBeVisible()
    await typeCmd(page, 'LINE', '0,0', '#50,0', '', 'SAVE', 'pieza')
    await page.getByTestId('version-ask-yes').click()
    await expect(output(page)).toContainText('<Saved "pieza" · version 1>')
    await typeCmd(page, 'CIRCLE', '0,0', '10', 'SAVE', '')
    await expect(output(page)).toContainText('<Saved "pieza" · version 2>')
    await typeCmd(page, 'VERSIONS', '1')
    await expect(output(page)).toContainText('Opened version 1 of "pieza"')
    expect(await entities(page)).toBe(0)
    expect(await st<string>(page, 'return s.docId')).toBe('d7')
    expect(await st<boolean>(page, 'return s.isDirty()')).toBe(true)
  })
})
