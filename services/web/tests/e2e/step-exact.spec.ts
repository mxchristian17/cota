import { readFileSync } from 'node:fs'
import { test, expect, type Page } from '@playwright/test'
import { OcctKernel } from 'occt-wasm'

/**
 * STEP exacto: un ensamble (armado acá con el núcleo: una caja repetida y un eje, con nombres y un color) se abre con
 * su árbol (un bloque por pieza) y sus piezas exactas, sin el diálogo de conversión; una pieza explotada se edita con
 * el núcleo (una resta) y EXPORT STEP la vuelve a escribir exacta.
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

let step = ''
let cil = ''
test.beforeAll(async () => {
  const k = await OcctKernel.init()
  const doc = k.createXCAFDocument()
  const root = doc.addShape(k.makeCompound([]), { name: 'Maquina' })
  const caja = k.makeBox(10, 20, 30)
  doc.addChild(root, caja, { name: 'Caja', color: [1, 0, 0] })
  doc.addChild(root, caja, { name: 'Caja', location: { tx: 100 } })
  doc.addChild(root, k.makeCylinder(3, 40), { name: 'Eje', location: { tx: 50, ty: 10 } })
  step = doc.exportSTEP()
  doc.close()
  // Un cilindro r=10, h=40.
  const doc2 = k.createXCAFDocument()
  doc2.addChild(doc2.addShape(k.makeCompound([]), { name: 'Cil' }), k.makeCylinder(10, 40), { name: 'Cilindro' })
  cil = doc2.exportSTEP()
  doc2.close()
})

/**
 * Largo de las siluetas del viewport activo (`silhouetteGroup`, en mundo) paralelas al eje Z y a distancia `r` del eje
 * (x, y) = (0, 0): las generatrices de un cilindro vertical en el origen.
 */
const generatrices = (page: Page, r: number) =>
  page.evaluate((r) => {
    const vp = (window as any).__cotaStore.getState().activeViewport
    const g = vp.silhouetteGroup
    g.updateMatrixWorld(true)
    let len = 0
    g.traverse((o: any) => {
      if (!o.isLineSegments) return
      const p = o.geometry.getAttribute('position')
      const e = o.matrixWorld.elements
      const w = (i: number) => {
        const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)]
        return [e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]]
      }
      for (let i = 0; i + 1 < p.count; i += 2) {
        const [a, b] = [w(i), w(i + 1)]
        const l = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
        const onSide = [a, b].every((q) => Math.abs(Math.hypot(q[0], q[1]) - r) < 0.05 * r)
        if (onSide && Math.abs(a[2] - b[2]) > 0.9 * l) len += l
      }
    })
    return len
  }, r)

/** Espera que las siluetas del cilindro sumen dos generatrices de largo `h` (±2 %). */
async function expectTwoGeneratrices(page: Page, r: number, h: number, what: string) {
  await expect(async () => {
    const len = await generatrices(page, r)
    expect(Math.abs(len - 2 * h), `${what}: ${len.toFixed(2)}`).toBeLessThanOrEqual(0.02 * 2 * h)
  }).toPass({ timeout: 15_000 })
}

async function openFile(page: Page, name: string, buffer: Buffer) {
  const chooser = page.waitForEvent('filechooser')
  await cmd(page, 'OPEN')
  await (await chooser).setFiles({ name, mimeType: 'application/octet-stream', buffer })
}

test('OPEN de un STEP: bloques con sus nombres y piezas exactas; una resta y EXPORT STEP la guardan exacta', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('command-input')).toBeVisible()
  await cmd(page, 'SOLIDIDLE', '0')
  await openFile(page, 'maquina.step', Buffer.from(step))
  await expect(out(page)).toContainText('Opened "maquina.step" from the device (3 exact solid(s), with 2 block(s) for its parts and assemblies).', { timeout: 60_000 })
  // Sin diálogo de conversión: el núcleo lee las piezas directo.
  await expect(page.getByTestId('solid-import-convert')).toHaveCount(0)
  expect(await st(page, `return [s.doc.entities.map((e) => e.props.name).sort(), s.doc.blocks.map((b) => b.name).sort()]`)).toEqual([
    ['Caja', 'Caja', 'Eje'],
    ['Caja', 'Eje'],
  ])
  // El color de la pieza va en la inserción o en su sólido.
  expect(
    await st<number>(
      page,
      `return s.doc.entities.filter((e) => e.color === '#ff0000').length + s.doc.blocks.flatMap((b) => b.entities).filter((e) => e.color === '#ff0000').length`,
    ),
  ).toBe(1)

  // La caja del origen, explotada, es una pieza suelta: se le resta un cilindro.
  await cmd(page, 'EXPLODE', '#1,1,30', '')
  expect(await st<number>(page, `return s.doc.entities.filter((e) => e.type === 'SOLID3D' && e.props.op === 'BREP').length`)).toBe(1)
  await cmd(page, 'CYLINDER', '#5,10,-1', '2', '40')
  await cmd(page, 'SUBTRACT', '#1,1,30', '', '#7,10,-0.5', '')
  await expect(out(page)).toContainText('Subtracted 1 from 1.')
  await cmd(page, 'MASSPROP', '#1,1,30', '')
  const volume = (6000 - Math.PI * 4 * 30).toFixed(4) // exacto: 5623.0089
  await expect(out(page)).toContainText(new RegExp(`Volume:\\s+${volume.replace('.', '\\.')}`), { timeout: 30_000 })

  // EXPORT STEP: las tres piezas, exactas, con sus nombres.
  const download = page.waitForEvent('download', { timeout: 60_000 })
  await cmd(page, 'EXPORT', 'STEP')
  const file = readFileSync((await (await download).path())!)
  await expect(out(page)).toContainText('<Exported "maquina.step">3 solid(s) written as exact STEP solids in an assembly of 3 part(s).')
  expect(file.toString('latin1')).toContain("PRODUCT('Caja'")

  await openFile(page, 'guardado.step', file)
  await expect(page.locator('.cmd-prompt')).toHaveText('Save changes to maquina.step? [Yes/No] <Yes>:')
  await cmd(page, 'N')
  await expect(out(page)).toContainText('Opened "guardado.step" from the device (3 exact solid(s), with 3 block(s) for its parts and assemblies).', { timeout: 60_000 })
  expect(await st(page, `return s.doc.blocks.map((b) => b.name).sort()`)).toEqual(['Caja', 'Eje', 'Solid 1'])
  await cmd(page, 'EXPLODE', '#1,1,30', '')
  await cmd(page, 'MASSPROP', '#1,1,30', '')
  await expect(out(page).locator('text=/Volume:/').last()).toContainText(volume, { timeout: 30_000 })

  // Guardado (como lo serializa SAVE) y vuelto a abrir: las piezas del STEP, sin lo que se dibujaba de la lectura, las
  // muestra el núcleo.
  const saved = await st<string>(page, 'return JSON.stringify(s.doc.toFileJSON())')
  expect(Object.values(JSON.parse(saved).breps).map((b: any) => b.fmt)).toEqual(['brep', 'brep', 'brep'])
  await openFile(page, 'maquina.cota', Buffer.from(saved))
  await expect(page.locator('.cmd-prompt')).toHaveText('Save changes to guardado.step? [Yes/No] <Yes>:')
  await cmd(page, 'N')
  await expect(out(page)).toContainText('Opened "maquina.cota" from the device.', { timeout: 30_000 })
  await expect(page.getByTestId('solid-import-convert')).toHaveCount(0)
  await cmd(page, 'MASSPROP', '#1,1,30', '')
  await expect(out(page).locator('text=/Volume:/').last()).toContainText(volume, { timeout: 30_000 })
})

test('IMPORT de un STEP: como objetos en la capa actual (con sus bloques) o todo en un bloque', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('command-input')).toBeVisible()
  await cmd(page, '-LAYER', 'M', 'Piezas', '')
  const pick = async () => {
    const chooser = page.waitForEvent('filechooser')
    await cmd(page, 'IMPORT')
    await (await chooser).setFiles({ name: 'maquina.step', mimeType: 'application/octet-stream', buffer: Buffer.from(step) })
    await expect(page.locator('.cmd-prompt')).toHaveText('Import "maquina.step" as [Objects/Block] <Objects>:', { timeout: 60_000 })
  }
  await pick()
  await cmd(page, '')
  await expect(out(page)).toContainText('Imported 3 exact solid(s), with 2 block(s) for its parts and assemblies from STEP.')
  expect(await st(page, `const l = s.doc.layers.find((x) => x.name === 'Piezas').id; return s.doc.entities.map((e) => [e.type, e.layer === l])`)).toEqual([
    ['INSERT', true],
    ['INSERT', true],
    ['INSERT', true],
  ])
  await pick()
  await cmd(page, 'B', 'MAQ')
  await expect(out(page)).toContainText('from STEP in block "MAQ", inserted at 0,0,0.')
  expect(await st(page, `return [s.doc.blocks.map((b) => b.name).sort(), s.doc.getBlock('MAQ').entities.length, s.doc.entities.length]`)).toEqual([
    ['Caja', 'Caja (2)', 'Eje', 'Eje (2)', 'MAQ'],
    3,
    4,
  ])
})

test('siluetas de un cilindro importado: de frente e iso, en todos los estilos (también SHADEMODE 2D), explotado y editado', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('command-input')).toBeVisible()
  await cmd(page, 'SOLIDIDLE', '0')
  await openFile(page, 'cil.step', Buffer.from(cil))
  await expect(out(page)).toContainText('Opened "cil.step" from the device (1 exact solid(s)', { timeout: 60_000 })
  for (const view of ['FRONT', 'SEISO']) {
    await cmd(page, '-VIEW', view)
    await cmd(page, 'ZOOM', 'E')
    for (const mode of ['Hidden', 'fLat+edges', 'Gouraud', '3Dwireframe', '2D']) {
      await cmd(page, 'SHADEMODE', mode)
      await expectTwoGeneratrices(page, 10, 40, `${view} ${mode}`)
    }
  }
  // De frente y a lo largo del eje no hay generatrices (la pared queda de canto).
  await cmd(page, '-VIEW', 'TOP')
  await expect.poll(() => generatrices(page, 10)).toBe(0)

  // Explotado: una pieza suelta (`BREP`), dibujada en lote como antes.
  await cmd(page, '-VIEW', 'FRONT')
  await cmd(page, 'SHADEMODE', 'Hidden')
  await cmd(page, 'UCS', 'W') // -VIEW FRONT activa la UCS Front: los puntos de abajo van en coordenadas del mundo
  await cmd(page, 'EXPLODE', '#0,0,20', '')
  expect(await st<number>(page, `return s.doc.entities.filter((e) => e.type === 'SOLID3D' && e.props.op === 'BREP').length`)).toBe(1)
  await expectTwoGeneratrices(page, 10, 40, 'explotado')

  // Editado: una resta en el centro de la tapa (lejos de las generatrices) la pasa al camino de los sólidos.
  await cmd(page, 'BOX', '#-3,-3,35', '#3,3,35', '10')
  await cmd(page, 'SUBTRACT', '#0,0,20', '', '#0,0,44', '')
  await expect(out(page)).toContainText('Subtracted 1 from 1.')
  await expectTwoGeneratrices(page, 10, 40, 'editado')
})
