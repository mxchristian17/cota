import { readFileSync } from 'node:fs'
import { test, expect, type Page } from '@playwright/test'

/**
 * Animaciones: una bisagra (JOINT) animada de su ángulo a +90° en el panel ANIMATE; ir a la mitad la
 * deja a 45°, Stop la vuelve sin pasos de deshacer, Keep frame deja el cuadro como un paso de deshacer.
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

/** Punta de la palanca (su punto (60,0,0)) en el mundo. */
const tip = (page: Page, id: string) =>
  st<number[]>(
    page,
    `const p = s.doc.getEntity(${JSON.stringify(id)}).props; return [p.position[0] + 60 * Math.cos(p.rotation), p.position[1] + 60 * Math.sin(p.rotation), p.position[2]].map((v) => Math.round(v * 1e4) / 1e4)`,
  )

/** Punta girada `deg` grados alrededor del eje de la bisagra (30,30), a 50 de él. */
const turned = (deg: number) => [30 + 50 * Math.cos((deg * Math.PI) / 180), 30 + 50 * Math.sin((deg * Math.PI) / 180), 10].map((v) => Math.round(v * 1e4) / 1e4)

async function hinge(page: Page): Promise<string> {
  await page.goto('/')
  await expect(page.getByTestId('command-input')).toBeVisible()
  const lever = await st<string>(
    page,
    `const solid = (id, props) => ({ id, type: 'SOLID3D', layer: '0', props })
     s.doc.setBlock({ name: 'Base', entities: [solid('b1', { op: 'BOX', origin: [0, 0, 0], width: 40, depth: 40, height: 10 })] })
     s.doc.setBlock({ name: 'Lever', entities: [solid('l1', { op: 'BOX', origin: [0, -5, 0], width: 60, depth: 10, height: 5 })] })
     s.doc.addEntity({ type: 'INSERT', layer: '0', props: { name: 'Base', position: [0, 0, 0], scale: [1, 1, 1], rotation: 0 } })
     const l = s.doc.addEntity({ type: 'INSERT', layer: '0', props: { name: 'Lever', position: [100, 0, 0], scale: [1, 1, 1], rotation: 0 } })
     s.doc.touch()
     return l.id`,
  )
  await cmd(page, 'ZOOM', 'E')
  await cmd(page, 'JOINT', 'Revolute', '110,0,0', '30,30,10')
  await expect(page.locator('.cmd-output')).toContainText('1 component(s) moved.')
  expect(await tip(page, lever)).toEqual(turned(0))
  return lever
}

/** Crea en el panel una animación de 2 s con la pista del ángulo de la bisagra (lineal). */
async function animateHinge(page: Page) {
  await cmd(page, 'ANIMATE')
  const panel = page.getByTestId('animation-panel')
  await expect(panel).toBeVisible()
  await panel.getByTestId('anim-new').click()
  await expect(panel.getByTestId('anim-select')).toHaveValue('A1')
  await panel.getByTestId('anim-duration').fill('2')
  await panel.getByTestId('anim-duration').press('Enter')
  await expect(panel.getByTestId('anim-add-kind')).toHaveValue('joint:J1:angle')
  await panel.getByTestId('anim-add-track').click()
  await expect(panel.getByTestId('anim-track')).toHaveCount(1)
  await panel.getByTestId('anim-track-easing').selectOption('linear')
  return panel
}

test('ANIMATE: bisagra animada; ir a un tiempo, Stop la vuelve y Keep frame es un paso de deshacer', async ({ page }) => {
  const lever = await hinge(page)
  const panel = await animateHinge(page)
  const keys = await panel.getByTestId('anim-track-keys').inputValue()
  expect(keys).toMatch(/^0:-?[\d.]+, 2:-?[\d.]+$/)
  const undoBefore = await st<number>(page, 'return s.doc.revision')

  await panel.getByTestId('anim-time-value').fill('1')
  await panel.getByTestId('anim-time-value').press('Enter')
  await expect.poll(() => tip(page, lever)).toEqual(turned(45))
  await expect(panel.getByTestId('anim-stop')).toBeEnabled()
  expect(await st<boolean>(page, 'return s.anim.previewing')).toBe(true)

  await panel.getByTestId('anim-stop').click()
  await expect.poll(() => tip(page, lever)).toEqual(turned(0))
  expect(await st<boolean>(page, 'return s.anim.previewing')).toBe(false)
  expect(await st<number>(page, 'return s.doc.revision')).toBeGreaterThan(undoBefore)

  // Reproducir hasta el final (2 s) y dejar el cuadro.
  await panel.getByTestId('anim-play').click()
  await expect(panel.getByTestId('anim-play')).toHaveText('Play', { timeout: 10_000 })
  await expect.poll(() => tip(page, lever)).toEqual(turned(90))
  await panel.getByTestId('anim-keep').click()
  await expect(page.locator('.cmd-output')).toContainText('the frame at 2 s is now the drawing')
  expect(await st<boolean>(page, 'return s.anim.previewing')).toBe(false)
  expect(await tip(page, lever)).toEqual(turned(90))

  // Deshacer el cuadro dejado vuelve la bisagra; cada cambio de la animación (suavizado, pista) es otro paso.
  await panel.getByRole('button', { name: 'Close' }).click()
  await cmd(page, 'U')
  await expect.poll(() => tip(page, lever)).toEqual(turned(0))
  expect(await st<string>(page, 'return s.doc.animations[0].tracks[0].easing')).toBe('linear')
  await cmd(page, 'U')
  await expect.poll(() => st<string>(page, 'return s.doc.animations[0].tracks[0].easing')).toBe('smooth')
  await cmd(page, 'U')
  await expect.poll(() => st<number>(page, 'return s.doc.animations[0].tracks.length')).toBe(0)
})

test('-ANIMATE Time muestra un instante sin paso de deshacer; un comando que cambia el dibujo termina la vista previa', async ({ page }) => {
  const lever = await hinge(page)
  await cmd(page, '-ANIMATE', 'New', 'Open', '2', '10')
  const a0 = await st<number>(page, 'return s.doc.joints[0].angle * 180 / Math.PI')
  await cmd(page, '-ANIMATE', 'Track', '', 'Joint', '', 'Angle', String(a0), String(a0 + 90), 'Linear', 'None')
  await cmd(page, '-ANIMATE', 'Time', '', '1')
  await expect(page.getByTestId('animation-panel')).toBeVisible()
  await expect.poll(() => tip(page, lever)).toEqual(turned(45))
  await cmd(page, 'LINE', '0,-20', '10,-20', '')
  await expect.poll(() => tip(page, lever)).toEqual(turned(0))
  await cmd(page, 'U')
  await expect.poll(() => st<number>(page, "return s.doc.entities.filter((e) => e.type === 'LINE').length")).toBe(0)
  expect(await tip(page, lever)).toEqual(turned(0))
  expect(await st<number>(page, 'return s.doc.animations[0].tracks.length')).toBe(1)
})

/** Recorre un GIF: tamaño, bucle y, por cuadro, retardo, colores de su tabla y largo de sus datos comprimidos. */
function walkGif(bytes: Buffer) {
  const u16 = (a: number) => bytes[a] | (bytes[a + 1] << 8)
  const head = bytes.subarray(0, 6).toString('latin1')
  const frames: { delay: number; colors: number; data: number[] }[] = []
  let p = 13
  if (bytes[10] & 0x80) p += 3 << ((bytes[10] & 7) + 1)
  let delay = -1
  let loop = -1
  const skip = (): number[] => {
    const data: number[] = []
    for (let n = bytes[p++]; n; n = bytes[p++]) {
      data.push(...bytes.subarray(p, p + n))
      p += n
    }
    return data
  }
  for (;;) {
    const tag = bytes[p++]
    if (tag === 0x3b || tag === undefined) break
    if (tag === 0x21) {
      const label = bytes[p++]
      if (label === 0xf9) delay = u16(p + 2)
      if (label === 0xff && bytes.subarray(p + 1, p + 12).toString('latin1') === 'NETSCAPE2.0') loop = u16(p + 14)
      p += bytes[p] + 1
      skip()
      continue
    }
    const packed = bytes[p + 8]
    p += 9
    const colors = packed & 0x80 ? 1 << ((packed & 7) + 1) : 0
    p += 3 * colors + 1
    frames.push({ delay, colors, data: skip() })
  }
  return { head, width: u16(6), height: u16(8), loop, frames, end: bytes[bytes.length - 1] }
}

test('ANIMATE: exportar la bisagra como GIF (640×480, cuadro por cuadro) no deja pasos de deshacer', async ({ page }) => {
  test.setTimeout(120_000)
  const lever = await hinge(page)
  const panel = await animateHinge(page)
  await panel.getByTestId('anim-fps').fill('5')
  await panel.getByTestId('anim-fps').press('Enter')
  await expect(panel.getByText('11 frames at 5 fps')).toBeVisible()
  await panel.getByTestId('anim-export-size').selectOption('640x480')
  const download = page.waitForEvent('download', { timeout: 90_000 })
  await panel.getByTestId('anim-export').click()
  const d = await download
  expect(d.suggestedFilename()).toBe('drawing1-Animation1.gif')
  const gif = walkGif(readFileSync((await d.path())!))
  expect(gif).toMatchObject({ head: 'GIF89a', width: 640, height: 480, loop: 0, end: 0x3b })
  expect(gif.frames).toHaveLength(11)
  expect(gif.frames.every((f) => f.delay === 20)).toBe(true) // 1/5 s
  expect(gif.frames[0].colors).toBeGreaterThan(2) // fondo, caras y aristas
  expect(gif.frames[0].data).not.toEqual(gif.frames[10].data) // la palanca se movió
  await expect(panel.getByTestId('anim-message')).toHaveText('Animation Animation1: exported "drawing1-Animation1.gif" (11 frames, 640×480).')
  await expect(panel.getByTestId('anim-export')).toBeEnabled()
  // Todo volvió y el video no dejó un paso de deshacer: U deshace el último cambio de la animación (los fps).
  expect(await tip(page, lever)).toEqual(turned(0))
  expect(await st<boolean>(page, 'return s.anim.previewing')).toBe(false)
  await panel.getByRole('button', { name: 'Close' }).click()
  await cmd(page, 'U')
  await expect.poll(() => st<number>(page, 'return s.doc.animations[0].fps')).toBe(24)
  expect(await tip(page, lever)).toEqual(turned(0))
})

test('-ANIMATE eXport: WebM si el navegador lo graba (si no, avisa y ofrece GIF)', async ({ page }) => {
  test.setTimeout(120_000)
  const lever = await hinge(page)
  await cmd(page, '-ANIMATE', 'New', 'Open', '1', '10')
  const a0 = await st<number>(page, 'return s.doc.joints[0].angle * 180 / Math.PI')
  await cmd(page, '-ANIMATE', 'Track', '', 'Joint', '', 'Angle', String(a0), String(a0 + 90), 'Linear', 'None')
  const webm = await page.evaluate(() => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('video/webm'))
  if (!webm) {
    await cmd(page, '-ANIMATE', 'eXport', '', 'Webm', '')
    await expect(page.getByTestId('anim-message')).toHaveText('This browser cannot record WebM video: export it as GIF instead.')
    return
  }
  const download = page.waitForEvent('download', { timeout: 90_000 })
  await cmd(page, '-ANIMATE', 'eXport', '', 'Webm', '320x240')
  await expect(page.locator('.cmd-output')).toContainText('Exporting Open as WEBM (11 frames, 320×240)')
  const d = await download
  expect(d.suggestedFilename()).toBe('drawing1-Open.webm')
  const bytes = readFileSync((await d.path())!)
  expect([...bytes.subarray(0, 4)]).toEqual([0x1a, 0x45, 0xdf, 0xa3]) // cabecera EBML (Matroska/WebM)
  expect(bytes.includes(Buffer.from('webm', 'latin1'))).toBe(true)
  expect(bytes.length).toBeGreaterThan(1000)
  // Si algún cuadro tardó más de 1/fps en dibujarse, el aviso lo agrega al final.
  await expect(page.getByTestId('anim-message')).toContainText('Animation Open: exported "drawing1-Open.webm" (11 frames, 320×240).')
  expect(await tip(page, lever)).toEqual(turned(0))
})
