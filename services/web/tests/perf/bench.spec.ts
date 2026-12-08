import { test, type Page, type CDPSession } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname } from 'node:path'
import { OcctKernel } from 'occt-wasm'

/**
 * Banco de pruebas de rendimiento con modelos grandes generados. Opt-in: no está en `tests/e2e` y corre con
 * `npx playwright test -c playwright.perf.config.ts` (ver CONTRIBUTING.md). Mide, por modelo:
 *
 * - apertura (`open_ms`: del archivo elegido al primer cuadro con todo dibujado) y memoria (`heap_mb`, tras un GC);
 * - tiempo de cuadro en pan, zoom y órbita (`*_lat_p50/p95`: de la entrada del mouse al cuadro dibujado);
 * - selección por clic y por ventana (`pick_ms`, `window_ms`);
 * - MOVE y COPY de 10 mil objetos, UNDO y guardado (`toFileText`, o `toFileJSON` + `JSON.stringify` en versiones previas).
 *
 * `PERF_MODELS=2d-50k,csg-300` elige modelos; `PERF_OUT` el JSON de resultados (se agrega una corrida con `PERF_LABEL`);
 * `PERF_PROFILE=1` guarda además las funciones más pesadas (perfilador de CPU de Chrome) de cada medición, y con
 * `PERF_FOCUS=<regex>` el total de las funciones cuyo nombre coincide (aunque no estén entre las más pesadas).
 */

type Metrics = Record<string, number | string>
const OUT = process.env.PERF_OUT ?? 'test-results/perf/results.json'
const LABEL = process.env.PERF_LABEL ?? 'run'
const ONLY = process.env.PERF_MODELS?.split(',').map((s) => s.trim())
const PROFILE = process.env.PERF_PROFILE === '1'
const FOCUS = process.env.PERF_FOCUS ? new RegExp(process.env.PERF_FOCUS) : null
const LAT_MAX = Number(process.env.PERF_LAT_MAX ?? 180_000)
/** `PERF_SKIP=nav,select`: saltea la navegación o la selección (para perfilar sólo la edición). */
const SKIP = new Set(process.env.PERF_SKIP?.split(',').map((x) => x.trim()) ?? [])

interface ModelSpec {
  name: string
  kind: '2d' | 'blocks' | 'csg' | 'brep' | 'dxf' | 'dwg'
  n: number
  /** Objetos a mover/copiar. */
  edit: number
  three?: boolean
}

/** `PERF_SCALE=0.05`: los mismos modelos, más chicos (para probar el banco rápido). */
const SCALE = Number(process.env.PERF_SCALE ?? 1)

const FULL: ModelSpec[] = [
  { name: '2d-50k', kind: '2d', n: 50_000, edit: 10_000 },
  { name: '2d-200k', kind: '2d', n: 200_000, edit: 10_000 },
  { name: '2d-500k', kind: '2d', n: 500_000, edit: 10_000 },
  { name: 'blocks-5k', kind: 'blocks', n: 5_000, edit: 2_000 },
  { name: 'csg-300', kind: 'csg', n: 300, edit: 100, three: true },
  { name: 'brep-100', kind: 'brep', n: 25, edit: 10, three: true },
  { name: 'dxf-200k', kind: 'dxf', n: 200_000, edit: 10_000 },
  { name: 'dwg-50k', kind: 'dwg', n: 50_000, edit: 10_000 },
]
const MODELS = FULL.map((m) => ({ ...m, n: Math.max(1, Math.round(m.n * SCALE)), edit: Math.max(1, Math.round(m.edit * SCALE)) }))

/** Funciones auxiliares que se instalan en la página (contadores alrededor del cuadro del viewport). */
const INSTALL = `
const s = () => window.__cotaStore.getState()
const vp = () => s().activeViewport
const B = (window.__bench = { inputAt: null, lat: [], ticks: [], rebuildEnd: 0, selAt: 0, selLat: null })
const frame = () => new Promise((r) => requestAnimationFrame(() => r()))
B.frame = frame
B.wrap = () => {
  const v = vp()
  if (v.__benchWrapped) return
  v.__benchWrapped = true
  const orig = v.tick
  v.tick = () => {
    const cam = v.lastCamKey
    const seq = v.rebuildSeq
    const t0 = performance.now()
    orig()
    const t1 = performance.now()
    if (v.rebuildSeq !== seq) B.rebuildEnd = t1
    if (v.lastCamKey !== cam) {
      B.ticks.push(t1 - t0)
      if (B.inputAt !== null) {
        B.lat.push(t1 - B.inputAt)
        B.inputAt = null
      }
    }
    if (B.selAt && v.lastSelectionKey !== B.selKey) {
      B.selLat = t1 - B.selAt
      B.selAt = 0
    }
  }
}
for (const ev of ['pointermove', 'wheel']) window.addEventListener(ev, () => { if (B.inputAt === null) B.inputAt = performance.now() }, { capture: true })
window.addEventListener('pointerdown', () => { if (B.armSel) { B.selAt = performance.now(); B.selKey = vp().lastSelectionKey; B.armSel = false } }, { capture: true })
/**
 * Espera a que lo dibujado alcance al documento, el núcleo de sólidos no tenga pedidos en primer plano y no haya
 * reconstrucciones por \`quiet\` ms. Devuelve el fin de la última.
 */
B.settle = async (quiet = 400, max = 600000) => {
  const start = performance.now()
  let seen = -1, since = performance.now()
  for (;;) {
    await frame()
    const v = vp()
    const ok = Math.floor(v.lastRevision) === s().doc.revision && !s().engine.busy && !B.kernel?.foregroundBusy?.()
    if (v.rebuildSeq !== seen) { seen = v.rebuildSeq; since = performance.now() }
    if (ok && performance.now() - since >= quiet) return B.rebuildEnd
    if (performance.now() - start > max) throw new Error('settle timeout')
  }
}
/** Tras una respuesta: hasta que el comando termina o vuelve a pedir algo (lo que hace al recibirla es sincrónico). */
B.waitPrompt = async () => {
  await new Promise((r) => setTimeout(r, 0))
  for (let i = 0; i < 600000 && s().engine.busy && !s().engine.pendingKind(); i++) await new Promise((r) => setTimeout(r, 1))
}
/** Corre un comando con sus respuestas como desde la línea de comandos y espera a que termine y se dibuje. */
B.command = async (...steps) => {
  const t0 = performance.now()
  for (const x of steps) {
    s().submitCommand(x)
    await B.waitPrompt()
  }
  for (let i = 0; i < 100000 && s().engine.busy; i++) await new Promise((r) => setTimeout(r, 1))
  const end = await B.settle(300)
  return Math.max(end, 0) - t0
}
`

const pct = (xs: number[], p: number): number => {
  if (!xs.length) return NaN
  const a = [...xs].sort((x, y) => x - y)
  return a[Math.min(a.length - 1, Math.floor((p / 100) * a.length))]
}
const r1 = (x: number) => Math.round(x * 10) / 10

/** Perfil de CPU: las funciones con más tiempo propio y total (ms), agrupadas por nombre y archivo. */
async function profiled<T>(cdp: CDPSession | null, label: string, sink: Record<string, unknown>, fn: () => Promise<T>): Promise<T> {
  if (!cdp) return fn()
  await cdp.send('Profiler.setSamplingInterval', { interval: 250 })
  await cdp.send('Profiler.start')
  const out = await fn()
  const { profile } = await cdp.send('Profiler.stop')
  const byId = new Map(profile.nodes.map((n) => [n.id, n]))
  const dt = new Map<number, number>()
  const samples = profile.samples ?? []
  const deltas = profile.timeDeltas ?? []
  for (let i = 0; i < samples.length; i++) dt.set(samples[i], (dt.get(samples[i]) ?? 0) + (deltas[i + 1] ?? 0) / 1000)
  const key = (n: (typeof profile.nodes)[number]) => {
    const f = n.callFrame
    const file = f.url.replace(/^.*\/(src|node_modules)\//, '$1/').replace(/\?.*$/, '')
    return `${f.functionName || '(anon)'} ${file}:${f.lineNumber + 1}`
  }
  const self = new Map<string, number>()
  const total = new Map<string, number>()
  const memo = new Map<number, number>()
  const tot = (id: number): number => {
    const m = memo.get(id)
    if (m !== undefined) return m
    const n = byId.get(id)!
    const v = (dt.get(id) ?? 0) + (n.children ?? []).reduce((a, c) => a + tot(c), 0)
    memo.set(id, v)
    return v
  }
  const parentOf = new Map<number, number>()
  for (const n of profile.nodes) for (const c of n.children ?? []) parentOf.set(c, n.id)
  for (const n of profile.nodes) {
    const k = key(n)
    self.set(k, (self.get(k) ?? 0) + (dt.get(n.id) ?? 0))
    // Total sin contar dos veces la recursión: sólo el nodo más alto de cada función en su rama.
    let nested = false
    for (let p = parentOf.get(n.id); p !== undefined && !nested; p = parentOf.get(p)) nested = key(byId.get(p)!) === k
    if (!nested) total.set(k, (total.get(k) ?? 0) + tot(n.id))
  }
  const top = (m: Map<string, number>) =>
    [...m]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 15)
      .map(([k, v]) => `${r1(v)} ${k}`)
  sink[label] = { self: top(self), total: top(total), ...(FOCUS && { focus: [...total].filter(([k]) => FOCUS.test(k)).map(([k, v]) => `${r1(v)} ${k}`) }) }
  return out
}

let bikeStep = ''
async function bike(): Promise<string> {
  if (bikeStep) return bikeStep
  type V3 = [number, number, number]
  const TUBES: Array<{
    name: string
    a: V3
    b: V3
    od: number
    wall: number
    ga: number
    gb: number
  }> = [
    {
      name: 'Tubo superior',
      a: [-147.688, 0, 498.586],
      b: [393.771, 0, 536.311],
      od: 31.8,
      wall: 0.7,
      ga: 40,
      gb: 45,
    },
    {
      name: 'Tubo inferior',
      a: [0, 0, 0],
      b: [420.669, 0, 448.331],
      od: 34.9,
      wall: 0.8,
      ga: 45,
      gb: 45,
    },
    {
      name: 'Tubo de asiento',
      a: [0, 0, 0],
      b: [-159.049, 0, 536.939],
      od: 28.6,
      wall: 0.7,
      ga: 45,
      gb: 0,
    },
    {
      name: 'Tubo de dirección',
      a: [428.856, 0, 421.554],
      b: [385, 0, 565],
      od: 36,
      wall: 1.1,
      ga: 0,
      gb: 0,
    },
  ]
  const k = await OcctKernel.init()
  const doc = k.createXCAFDocument()
  const root = doc.addShape(k.makeCompound([]), { name: 'Cuadro' })
  for (const t of TUBES) {
    const d = [t.b[0] - t.a[0], t.b[2] - t.a[2]]
    const full = Math.hypot(d[0], d[1])
    const [ux, uz] = [d[0] / full, d[1] / full]
    const R = t.od / 2
    const L = full - t.ga - t.gb
    let s = k.cut(k.makeCylinder(R, L), k.translate(k.makeCylinder(R - t.wall, L + 2), 0, 0, -1))
    for (const z of [0.3 * L, 0.45 * L]) {
      const hole = k.rotate(k.makeCylinder(2.5, 2 * R + 10), { point: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 1, z: 0 } }, Math.PI / 2)
      s = k.cut(s, k.translate(hole, -(R + 5), 0, z))
    }
    s = k.transform(s, [uz, 0, ux, t.a[0] + ux * t.ga, 0, 1, 0, 0, -ux, 0, uz, t.a[2] + uz * t.ga])
    doc.addChild(root, s, { name: t.name })
  }
  bikeStep = doc.exportSTEP()
  doc.close()
  return bikeStep
}

async function fresh(page: Page): Promise<void> {
  await page.goto('/')
  await page.getByTestId('command-input').waitFor()
  await page.evaluate(INSTALL)
  await page.evaluate(async () => {
    const B = (window as any).__bench
    B.wrap()
    // El mismo módulo que usa la app (misma URL): el settle espera también a los sólidos exactos.
    B.kernel = await import('/src/render/occtKernel.ts' as string).catch(() => null)
  })
}

/** Abre `text` como archivo `name` por el camino real (OPEN desde el dispositivo) y mide hasta el cuadro dibujado. */
async function openFile(page: Page, name: string, quiet: number): Promise<number> {
  return page.evaluate(
    async ({ name, quiet }) => {
      const B = (window as any).__bench
      const s = (window as any).__cotaStore.getState()
      const body = B.fileBody
      const file = new File([body], name)
      B.fileBody = null
      const t0 = performance.now()
      await s.openDeviceFile(file)
      const end = await B.settle(quiet)
      return Math.max(end, performance.now() - quiet) - t0
    },
    { name, quiet },
  )
}

async function gc(cdp: CDPSession): Promise<number> {
  await cdp.send('HeapProfiler.collectGarbage')
  return cdp
    .send('Runtime.evaluate', {
      expression: 'performance.memory.usedJSHeapSize',
      returnByValue: true,
    })
    .then((r) => Math.round(r.result.value / 1048576))
}

/** Arma el archivo del modelo en la página (`__bench.fileBody`) y devuelve su nombre. */
async function build(page: Page, m: ModelSpec): Promise<{ file: string; mb: number; export_ms?: number }> {
  if (m.kind === 'brep') {
    // Un STEP con el cuadro de bicicleta: se abre, y su dibujo (con los modelos exactos) se repite en un .cota.
    const step = await bike()
    await page.evaluate((t) => ((window as any).__bench.fileBody = t), step)
    await openFile(page, 'cuadro.step', 1500)
    const json = await page.evaluate(() => JSON.stringify((window as any).__cotaStore.getState().doc.toFileJSON()))
    await fresh(page)
    return page.evaluate(
      async ({ json, n }) => {
        const gen = await import('/tests/perf/gen.ts' as string)
        const data = JSON.parse(json)
        data.entities = gen.replicate(data.entities, n, 900, 1_000_000)
        const text = JSON.stringify(data)
        ;(window as any).__bench.fileBody = text
        return { file: 'bicis.cota', mb: Math.round(text.length / 1048576) }
      },
      { json, n: m.n },
    )
  }
  return page.evaluate(async (m) => {
    const gen = await import('/tests/perf/gen.ts' as string)
    const s = (window as any).__cotaStore.getState()
    const base = s.doc.toJSON()
    const dim = {
      id: 'd',
      type: 'DIMENSION',
      layer: '0',
      props: {
        ...s.doc.newDimStyleProps(),
        dimType: 'LINEAR',
        points: [
          [0, 0, 0],
          [10, 0, 0],
        ],
        textPos: [5, -5, 0],
        rotation: 0,
      },
    }
    const data = m.kind === 'blocks' ? gen.modelBlocks(base, m.n, dim) : m.kind === 'csg' ? gen.modelCsg(base, m.n) : gen.model2d(base, m.n, dim)
    const B = (window as any).__bench
    if (m.kind === 'dxf' || m.kind === 'dwg') {
      const { DocumentModel } = await import('/src/core/document/DocumentModel.ts' as string)
      const { exportDxf } = await import('/src/core/io/dxf.ts' as string)
      const tmp = new DocumentModel(data)
      const t0 = performance.now()
      const dxf = exportDxf(tmp.entities, tmp.layers, '0', tmp.dimStyles, {
        linetypes: tmp.linetypes,
        vars: data.vars,
      })
      if (m.kind === 'dxf') {
        B.fileBody = dxf
        return {
          file: 'grande.dxf',
          mb: Math.round(dxf.length / 1048576),
          export_ms: performance.now() - t0,
        }
      }
      const { dxfTextToDwg } = await import('/src/core/io/dwg.ts' as string)
      const buf = await dxfTextToDwg(dxf)
      B.fileBody = buf
      return {
        file: 'grande.dwg',
        mb: Math.round(buf.byteLength / 1048576),
        export_ms: performance.now() - t0,
      }
    }
    const text = JSON.stringify(data)
    B.fileBody = text
    return { file: 'grande.cota', mb: Math.round(text.length / 1048576) }
  }, m)
}

/** Latencias de entrada → cuadro durante un arrastre o la rueda. */
async function navigate(page: Page, how: 'pan' | 'zoom' | 'orbit'): Promise<Metrics> {
  const box = await page.evaluate(() => {
    const r = (window as any).__cotaStore.getState().activeViewport.renderer.domElement.getBoundingClientRect()
    return { x: r.x, y: r.y, w: r.width, h: r.height }
  })
  const cx = box.x + box.w / 2
  const cy = box.y + box.h / 2
  await page.mouse.move(cx, cy)
  await page.evaluate(() => {
    const B = (window as any).__bench
    B.lat = []
    B.ticks = []
    B.inputAt = null
  })
  const steps = 30
  const t0 = Date.now()
  const nextFrame = () => page.evaluate(() => (window as any).__bench.frame())
  if (how === 'zoom') {
    for (let i = 0; i < steps; i++) {
      await page.mouse.wheel(0, i < steps / 2 ? -100 : 100)
      await nextFrame()
    }
  } else {
    if (how === 'orbit') await page.keyboard.down('Shift')
    await page.mouse.down({ button: 'middle' })
    for (let i = 0; i < steps; i++) {
      await page.mouse.move(cx + 6 * (i + 1), cy + (how === 'orbit' ? 2 * (i + 1) : 3 * (i + 1)))
      await nextFrame()
    }
    await page.mouse.up({ button: 'middle' })
    if (how === 'orbit') await page.keyboard.up('Shift')
  }
  const wall = Date.now() - t0
  const r = await page.evaluate(() => {
    const B = (window as any).__bench
    return { lat: B.lat as number[], ticks: B.ticks as number[] }
  })
  await page.evaluate(() => (window as any).__bench.settle(200))
  return {
    [`${how}_lat_p50`]: r1(pct(r.lat, 50)),
    [`${how}_lat_p95`]: r1(pct(r.lat, 95)),
    [`${how}_tick_p50`]: r1(pct(r.ticks, 50)),
    [`${how}_frames`]: r.ticks.length,
    [`${how}_step_ms`]: r1(wall / steps),
  }
}

/** Clic sobre un objeto (el de `id`) y ventana sobre el centro de la vista: del clic al cuadro con lo elegido. */
async function selection(page: Page, prof: CDPSession | null, profiles: Record<string, unknown>, three: boolean): Promise<Metrics> {
  const at = await page.evaluate(() => {
    const s = (window as any).__cotaStore.getState()
    const v = s.activeViewport
    const r = v.renderer.domElement.getBoundingClientRect()
    // Un punto sobre un objeto cerca del centro de la vista: el medio de una línea, la base de una inserción o la esquina
    // de la primera caja de un sólido.
    const leaf = (p: any): any => (p.operands ? leaf(p.operands[0]) : p.solid ? leaf(p.solid) : p)
    const anchor = (e: any): number[] | null =>
      e.type === 'LINE'
        ? e.props.start.map((c: number, i: number) => (c + e.props.end[i]) / 2)
        : e.type === 'INSERT'
          ? e.props.position
          : e.type === 'SOLID3D'
            ? (leaf(e.props).origin ?? null)
            : null
    let best: any = null
    let bd = Infinity
    for (const e of s.doc.entities) {
      const p = anchor(e)
      const q = p && v.project({ x: p[0], y: p[1], z: p[2] ?? 0 })
      if (!q) continue
      const d = Math.hypot(q[0] - r.width / 2, q[1] - r.height / 2)
      if (d < bd) [bd, best] = [d, { x: r.x + q[0], y: r.y + q[1], id: e.id }]
    }
    // Que el clic caiga sobre algo que el viewport elige (en 3D la base de una inserción puede quedar en el aire): si
    // no, se prueba en espiral alrededor del centro.
    const hit = (px: number, py: number) => !!v.pickAt(px, py)
    if (!best || !hit(best.x, best.y)) {
      best = null
      for (let k = 0; k < 200 && !best; k++) {
        const a = k * 0.7
        const rr = 3 * Math.sqrt(k) * 4
        const px = r.x + r.width / 2 + rr * Math.cos(a)
        const py = r.y + r.height / 2 + rr * Math.sin(a)
        if (hit(px, py)) best = { x: px, y: py }
      }
    }
    return { best, r: { x: r.x, y: r.y, w: r.width, h: r.height } }
  })
  const out: Metrics = {}
  const arm = () => page.evaluate(() => Object.assign((window as any).__bench, { armSel: true, selLat: null }))
  // Más de LAT_MAX ms cuenta como "no terminó" (NaN): se sigue con lo demás cuando la página se libera.
  const lat = () =>
    page
      .waitForFunction(() => (window as any).__bench.selLat, null, {
        timeout: LAT_MAX,
        polling: 250,
      })
      .then((h) => h.jsonValue() as Promise<number>)
      .catch(() => NaN)
  if (at.best) {
    await page.mouse.move(at.best.x, at.best.y)
    await page.evaluate(() => (window as any).__bench.settle(200))
    await arm()
    out.pick_ms = r1(await profiled(prof, 'pick', profiles, async () => (await page.mouse.click(at.best.x, at.best.y), lat())))
    out.pick_n = await page.evaluate(() => (window as any).__cotaStore.getState().selection.length)
    await page.keyboard.press('Escape')
    await page.evaluate(() => (window as any).__bench.settle(200))
  }
  // Ventana (de izquierda a derecha) desde el margen izquierdo, vacío tras ZOOM E (el dibujo es más alto que ancho en
  // proporción a la vista), hasta el centro: encierra una franja del dibujo.
  const { x, y, w, h } = at.r
  // En 3D, captura (de derecha a izquierda) sobre el centro de la vista: las piezas rara vez quedan enteras adentro.
  const [a, b] = three ? [[x + w * 0.75, y + h * 0.75], [x + w * 0.25, y + h * 0.25]] : [[x + 8, y + h * 0.4], [x + w * 0.5, y + h * 0.6]]
  await page.mouse.click(a[0], a[1])
  await page.mouse.move(b[0], b[1], { steps: 4 })
  await arm()
  out.window_ms = r1(await profiled(prof, 'window', profiles, async () => (await page.mouse.click(b[0], b[1]), lat())))
  out.window_n = await page.evaluate(() => (window as any).__cotaStore.getState().selection.length)
  await page.keyboard.press('Escape')
  await page.evaluate(() => (window as any).__bench.settle(200))
  return out
}

test.describe.configure({ mode: 'serial' })

for (const m of MODELS) {
  test(`perf ${m.name}`, async ({ page }) => {
    test.skip(!!ONLY && !ONLY.includes(m.name), 'no pedido en PERF_MODELS')
    test.setTimeout(45 * 60_000)
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Profiler.enable')
    const prof = PROFILE ? cdp : null
    const profiles: Record<string, unknown> = {}
    const res: Metrics = { model: m.name }
    page.on('dialog', (d) => d.accept())
    page.on('pageerror', (e) => console.log('pageerror', e.message))
    const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), m.name, ...a)
    try {
      await fresh(page)
      const t0 = Date.now()
      const built = await build(page, m)
      res.gen_ms = Date.now() - t0
      res.file_mb = built.mb
      log('generado', res.gen_ms, 'ms', built.mb, 'MB')
      if (built.export_ms !== undefined) res.export_ms = Math.round(built.export_ms)
      res.open_ms = Math.round(await profiled(prof, 'open', profiles, () => openFile(page, built.file, m.three ? 1500 : 400)))
      res.entities = await page.evaluate(() => (window as any).__cotaStore.getState().doc.entities.length)
      res.heap_mb = await gc(cdp)
      log('abierto', res.open_ms, 'ms', res.entities, 'objetos', res.heap_mb, 'MB')
      await page.evaluate(async (three) => {
        const B = (window as any).__bench
        if (three) await B.command('-VIEW', 'SWISO')
        await B.command('ZOOM', 'E')
      }, !!m.three)
      if (!SKIP.has('nav')) for (const how of ['pan', 'zoom', 'orbit'] as const) Object.assign(res, await profiled(prof, how, profiles, () => navigate(page, how)))
      log('navegación', JSON.stringify(res))
      await page.evaluate(() => (window as any).__bench.command('ZOOM', 'E'))
      if (!SKIP.has('select')) Object.assign(res, await selection(page, prof, profiles, !!m.three))
      // MOVE / COPY de `edit` objetos (los primeros del dibujo), UNDO del COPY y guardado.
      const ids = await page.evaluate(
        (k) =>
          (window as any).__cotaStore
            .getState()
            .doc.entities.slice(0, k)
            .map((e: any) => e.id),
        m.edit,
      )
      res.edit_n = ids.length
      log('selección', res.pick_ms, res.window_ms)
      const run = (label: string, steps: string[], pre: boolean) =>
        profiled(prof, label, profiles, () =>
          page.evaluate(
            async ({ steps, ids, pre }) => {
              const s = (window as any).__cotaStore.getState()
              if (pre) {
                s.applyQselect(ids, false)
                await (window as any).__bench.settle(200)
              }
              return (window as any).__bench.command(...steps)
            },
            { steps, ids, pre },
          ),
        )
      // Estado limpio antes de editar (una selección que tardó puede dejar algo pendiente) y control de que COPY agregó
      // los objetos y UNDO los sacó (si no, el tiempo no es el de esas operaciones).
      const count = () =>
        page.evaluate(async () => {
          const s = (window as any).__cotaStore.getState()
          if (s.engine.busy) s.cancel()
          await (window as any).__bench.settle(200)
          return s.doc.entities.length as number
        })
      await page.keyboard.press('Escape')
      await count()
      res.move_ms = Math.round(await run('move', ['MOVE', '0,0', '@10,0'], true))
      const n0 = await count()
      res.copy_ms = Math.round(await run('copy', ['COPY', '0,0', '@0,10', ''], true))
      const n1 = await count()
      res.undo_ms = Math.round(await run('undo', ['UNDO'], false))
      const n2 = await count()
      res.copy_ok = n1 - n0 === ids.length ? 1 : 0
      res.undo_ok = n2 === n0 ? 1 : 0
      res.heap_after_mb = await gc(cdp)
      res.save_ms = Math.round(
        await profiled(prof, 'save', profiles, () =>
          page.evaluate(() => {
            const t0 = performance.now()
            // Lo que hace SAVE en cada versión (`toFileText` si existe).
            const doc = (window as any).__cotaStore.getState().doc
            const text = doc.toFileText ? doc.toFileText() : JSON.stringify(doc.toFileJSON())
            return performance.now() - t0 + text.length * 0
          }),
        ),
      )
    } catch (err) {
      res.error = String((err as Error).message ?? err).slice(0, 300)
      log('error', res.error)
    }
    const all: Record<string, unknown> = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : {}
    const runs = (all[LABEL] ??= {}) as Record<string, unknown>
    runs[m.name] = PROFILE ? { ...res, profiles } : res
    mkdirSync(dirname(OUT), { recursive: true })
    writeFileSync(OUT, JSON.stringify(all, null, 1))
    console.log(JSON.stringify(res))
  })
}
