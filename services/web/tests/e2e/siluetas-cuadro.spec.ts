import { readFileSync } from 'node:fs'
import { test, expect, type Page } from '@playwright/test'
import { OcctKernel } from 'occt-wasm'

/**
 * Regresión del cuadro de bicicleta de ejemplo: sus cuatro tubos principales, con los ejes, diámetros y
 * espesores de `cuadro-ruta-56-geometria.json` (el ejemplo de cota), huecos y con agujeros de portacaramañola sobre sus
 * generatrices, en un STEP armado acá (una pieza por tubo, como el ejemplo). Sin ingletes, cada tubo se corta antes de
 * las uniones (`ga`, `gb`) para que ninguno atraviese a otro. En 3D cada tubo muestra sus dos siluetas y en el VIEWBASE
 * frontal sus dos generatrices quedan visibles en ≥0,84 de su largo.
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

type V3 = [number, number, number]
const TUBES: Array<{ name: string; a: V3; b: V3; od: number; wall: number; ga: number; gb: number }> = [
  { name: 'Tubo superior', a: [-147.688, 0, 498.586], b: [393.771, 0, 536.311], od: 31.8, wall: 0.7, ga: 40, gb: 45 },
  { name: 'Tubo inferior', a: [0, 0, 0], b: [420.669, 0, 448.331], od: 34.9, wall: 0.8, ga: 45, gb: 45 },
  { name: 'Tubo de asiento', a: [0, 0, 0], b: [-159.049, 0, 536.939], od: 28.6, wall: 0.7, ga: 45, gb: 0 },
  { name: 'Tubo de dirección', a: [428.856, 0, 421.554], b: [385, 0, 565], od: 36, wall: 1.1, ga: 0, gb: 0 },
]
/** Cada tubo modelado: desde `a + ga` sobre su eje, de largo `L` (el del cuadro menos los cortes). */
const geom = TUBES.map((t) => {
  const d = [t.b[0] - t.a[0], t.b[2] - t.a[2]]
  const full = Math.hypot(d[0], d[1])
  const ax = [d[0] / full, d[1] / full] as [number, number]
  const a: V3 = [t.a[0] + ax[0] * t.ga, 0, t.a[2] + ax[1] * t.ga]
  return { ...t, a, L: full - t.ga - t.gb, R: t.od / 2, ax }
})

let step = ''
test.beforeAll(async () => {
  const k = await OcctKernel.init()
  const doc = k.createXCAFDocument()
  const root = doc.addShape(k.makeCompound([]), { name: 'Cuadro' })
  for (const t of geom) {
    // En el sistema del tubo (eje Z desde 0): el tubo hueco y dos agujeros Ø5 a lo largo de X, que cruzan las dos
    // generatrices que se ven de frente.
    let s = k.cut(k.makeCylinder(t.R, t.L), k.translate(k.makeCylinder(t.R - t.wall, t.L + 2), 0, 0, -1))
    for (const z of [0.3 * t.L, 0.45 * t.L]) {
      const hole = k.rotate(k.makeCylinder(2.5, 2 * t.R + 10), { point: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 1, z: 0 } }, Math.PI / 2)
      s = k.cut(s, k.translate(hole, -(t.R + 5), 0, z))
    }
    // Al cuadro: Z del tubo → su eje en el plano XZ (giro alrededor de Y) y su punta en `a`.
    const [ux, uz] = t.ax
    s = k.transform(s, [uz, 0, ux, t.a[0], 0, 1, 0, t.a[1], -ux, 0, uz, t.a[2]])
    doc.addChild(root, s, { name: t.name })
  }
  step = doc.exportSTEP()
  doc.close()
})

type Tube = { name: string; a: V3; L: number; R: number; ax: [number, number] }
/** Largo de líneas paralelas al eje de cada tubo a ±R (±0,3 mm) dentro de su tramo, por lado y sobre L. */
function bands(items: Array<{ a: number[]; b: number[] }>, tubes: Tube[] = geom) {
  return tubes.map((t) => {
    const side = { '+': 0, '-': 0 }
    for (const i of items) {
      const dx = i.b[0] - i.a[0],
        dy = i.b[1] - i.a[1]
      const l = Math.hypot(dx, dy)
      if (l < 1e-6 || Math.abs(dx * t.ax[0] + dy * t.ax[1]) / l < Math.cos(Math.PI / 180)) continue
      const m = [(i.a[0] + i.b[0]) / 2 - t.a[0], (i.a[1] + i.b[1]) / 2 - t.a[2]]
      const along = m[0] * t.ax[0] + m[1] * t.ax[1]
      const perp = -m[0] * t.ax[1] + m[1] * t.ax[0]
      if (along < 0 || along > t.L || Math.abs(Math.abs(perp) - t.R) > 0.3) continue
      side[perp > 0 ? '+' : '-'] += l
    }
    return { name: t.name, L: t.L, plus: side['+'] / t.L, minus: side['-'] / t.L }
  })
}

/** Segmentos de las siluetas 3D del viewport activo, proyectados al plano XZ (vista frontal). */
const silhouettesXZ = (page: Page) =>
  page.evaluate(() => {
    const g = (window as any).__cotaStore.getState().activeViewport.silhouetteGroup
    g.updateMatrixWorld(true)
    const out: Array<{ a: number[]; b: number[] }> = []
    g.traverse((o: any) => {
      if (!o.isLineSegments) return
      const p = o.geometry.getAttribute('position')
      const e = o.matrixWorld.elements
      const w = (i: number) => {
        const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)]
        return [e[0] * x + e[4] * y + e[8] * z + e[12], e[2] * x + e[6] * y + e[10] * z + e[14]]
      }
      for (let i = 0; i + 1 < p.count; i += 2) out.push({ a: w(i), b: w(i + 1) })
    })
    return out
  })

/** Líneas visibles del bloque de la vista base (en el modelo: X, Z), sin las de la capa de ocultas. */
const viewLines = (page: Page) =>
  st<Array<{ a: number[]; b: number[] }>>(
    page,
    `const ins = s.doc.layouts.flatMap((l) => l.entities).find((e) => e.type === 'INSERT' && e.props.view)
     const v = ins.props.view
     const b = s.doc.blocks.find((x) => x.name === ins.props.name)
     const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2]
     const o = [dot(v.anchor, v.basis.right), dot(v.anchor, v.basis.up)]
     const hidden = new Set(s.doc.layers.filter((l) => /hid/i.test(l.name)).map((l) => l.id))
     return b.entities.filter((e) => e.type === 'LINE' && !hidden.has(e.layer)).map((e) => ({ a: [e.props.start[0] + o[0], e.props.start[1] + o[1]], b: [e.props.end[0] + o[0], e.props.end[1] + o[1]] }))`,
  )

test('cuadro sintético: cada tubo con sus dos siluetas en 3D y sus generatrices visibles en el VIEWBASE frontal', async ({ page }) => {
  test.setTimeout(180_000)
  await page.goto('/')
  await expect(page.getByTestId('command-input')).toBeVisible()
  await cmd(page, 'SOLIDIDLE', '0')
  const chooser = page.waitForEvent('filechooser')
  await cmd(page, 'OPEN')
  await (await chooser).setFiles({ name: 'cuadro.step', mimeType: 'application/octet-stream', buffer: Buffer.from(step) })
  await expect(page.locator('.cmd-output')).toContainText('Opened "cuadro.step" from the device (4 exact solid(s)', { timeout: 60_000 })

  // 3D, de frente y en estilo oculto: las siluetas de cada tubo cubren su largo de los dos lados (salvo los agujeros).
  await cmd(page, '-VIEW', 'FRONT')
  await cmd(page, 'ZOOM', 'E')
  await cmd(page, 'SHADEMODE', 'Hidden')
  await expect(async () => {
    for (const r of bands(await silhouettesXZ(page))) {
      // Los dos agujeros Ø5 cortan 10 mm de cada generatriz.
      const min = 1 - 10 / r.L - 0.02
      expect(r.plus, `${r.name} (+) en 3D`).toBeGreaterThanOrEqual(min)
      expect(r.minus, `${r.name} (−) en 3D`).toBeGreaterThanOrEqual(min)
    }
  }).toPass({ timeout: 20_000 })

  // VIEWBASE frontal: las dos generatrices de cada tubo visibles en ≥0,84 de su largo.
  await cmd(page, 'VIEWBASE', '')
  await expect.poll(() => st<string>(page, 'return s.prompt'), { timeout: 60_000 }).toContain('layout name')
  await cmd(page, '', '#150,150', '')
  await expect(page.locator('.cmd-output')).toContainText('Base view created', { timeout: 60_000 })
  for (const r of bands(await viewLines(page))) {
    expect(r.plus, `${r.name} (+) en la vista`).toBeGreaterThanOrEqual(0.84)
    expect(r.minus, `${r.name} (−) en la vista`).toBeGreaterThanOrEqual(0.84)
  }
})

/** El ejemplo de `examples/`: 22 piezas, con los tubos unidos por sus ingletes, los portacaramañolas y la abrazadera. */
const EXAMPLE = readFileSync(new URL('../../../../examples/cuadro-ruta-56.step', import.meta.url))
/** Los cuatro tubos principales del ejemplo, de punta a punta de su eje (sin cortes). */
const fullTubes = geom.map((g, i) => ({ ...g, a: TUBES[i].a, L: Math.hypot(TUBES[i].b[0] - TUBES[i].a[0], TUBES[i].b[2] - TUBES[i].a[2]) }))

test('cuadro de examples/: los cuatro tubos principales con sus dos siluetas en 3D', async ({ page }) => {
  test.setTimeout(180_000)
  await page.goto('/')
  await expect(page.getByTestId('command-input')).toBeVisible()
  await cmd(page, 'SOLIDIDLE', '0')
  const chooser = page.waitForEvent('filechooser')
  await cmd(page, 'OPEN')
  await (await chooser).setFiles({ name: 'cuadro-ruta-56.step', mimeType: 'application/octet-stream', buffer: EXAMPLE })
  await expect(page.locator('.cmd-output')).toContainText('Opened "cuadro-ruta-56.step" from the device', { timeout: 90_000 })
  await cmd(page, '-VIEW', 'FRONT')
  await cmd(page, 'ZOOM', 'E')
  await cmd(page, 'SHADEMODE', 'Hidden')
  // Sin las siluetas de las piezas importadas daba 0 en los cuatro; con ellas, 0,91–1,0 de L por lado (los extremos
  // de cada tubo entran en el tubo con que se une).
  await expect(async () => {
    for (const r of bands(await silhouettesXZ(page), fullTubes)) {
      expect(r.plus, `${r.name} (+) en 3D`).toBeGreaterThanOrEqual(0.85)
      expect(r.minus, `${r.name} (−) en 3D`).toBeGreaterThanOrEqual(0.85)
    }
  }).toPass({ timeout: 30_000 })
})
