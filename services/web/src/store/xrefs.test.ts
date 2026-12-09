import { describe, expect, it } from 'vitest'
import { DocumentModel } from '../core/document/DocumentModel'
import type { Entity, InsertProps, JointDef } from '../core/document/types'
import { LayerService } from '../core/layers/LayerService'
import { MemDir, MemFile } from '../core/io/memfs'
import { importDxf } from '../core/io/dxf'
import { contentOfDrawing, contentOfImport } from '../core/io/xrefLink'
import { makeEngine } from '../test/engineHarness'
import type { AppHooks } from '../core/commands/types'
import { insertMatrix, measureNewJoint, solveAssembly } from '../core/assembly/joints'
import { affinePoint } from '../core/geom/affine'
import { createXrefController, POLL_MS, type DeviceFile, type XrefNotice } from './xrefs'

/** Pieza `.cota`: una caja de `w` de ancho en la capa «Acero» (y una línea, para contar objetos). */
function part(w = 60, h = 5): string {
  const d = DocumentModel.createDefault('palanca')
  const acero = new LayerService(d).create('Acero', { color: '#808080' })
  d.addEntity({ type: 'SOLID3D', layer: acero.id, props: { op: 'BOX', origin: [0, -5, 0], width: w, depth: 10, height: h } })
  d.addEntity({ type: 'LINE', layer: '0', props: { start: [0, 0, 0], end: [w, 0, 0] } })
  return d.toFileText()
}

/** Cambia una fuente como lo haría otro programa: contenido nuevo y fecha posterior. */
function touch(f: MemFile, contents: string) {
  f.contents = contents
  f.lastModified += 1000
}

/**
 * Motor de comandos con el controlador de referencias sobre una carpeta de trabajo en memoria. El dibujo está en `obra`;
 * la pieza, en `obra/piezas/palanca.cota`.
 */
function setup(opts: { folder?: string; doc?: DocumentModel; dir?: MemDir } = {}) {
  const dir = opts.dir ?? new MemDir('trabajo')
  const src = opts.dir ? null : dir.seed('obra/piezas/palanca.cota', part())
  const hooks: Partial<AppHooks> = { workspaceName: () => 'trabajo' }
  const h = makeEngine(hooks)
  if (opts.doc) h.doc.load(opts.doc.toJSON())
  const notices: Array<XrefNotice | null> = []
  const timers: Array<{ cb: () => void; ms: number; on: boolean }> = []
  let reads = 0
  let device: DeviceFile | null = null
  const ctl = createXrefController({
    doc: h.doc,
    print: (l) => h.prints.push(l),
    workspace: () => dir,
    drawingFolder: () => opts.folder ?? 'obra',
    drawingPath: () => `${opts.folder ?? 'obra'}/planta.cota`,
    read: async (f) => {
      reads++
      const lower = f.name.toLowerCase()
      return lower.endsWith('.dxf') ? contentOfImport(importDxf(await f.text()), 'dxf') : contentOfDrawing(JSON.parse(await f.text()))
    },
    unitFactor: (u) => (u === 'cm' ? 10 : 1),
    pickDevice: async () => device,
    changed: () => {},
    notice: (n) => notices.push(n),
    setInterval: (cb, ms) => {
      timers.push({ cb, ms, on: true })
      return timers.length - 1
    },
    clearInterval: (id) => {
      timers[id as number].on = false
    },
    visible: () => true,
  })
  hooks.xrefs = ctl.hooks
  return {
    ...h,
    dir,
    src,
    ctl,
    notices,
    timers,
    reads: () => reads,
    setDevice: (f: DeviceFile | null) => (device = f),
    last: () => h.prints[h.prints.length - 1],
  }
}

const insertsOf = (doc: DocumentModel, name: string) => doc.modelEntities.filter((e): e is Entity & { type: 'INSERT' } => e.type === 'INSERT' && e.props.name === name)

describe('XATTACH y -XATTACH', () => {
  it('-XATTACH de un .cota de la carpeta de trabajo: define la referencia con su contenido, la inserta y guarda la ruta relativa', async () => {
    const h = setup()
    await h.run('-XATTACH', '.\\piezas\\palanca.cota', '', '', '10,20', '2', '90')
    const def = h.doc.getBlock('palanca')!
    expect(def.xref).toMatchObject({ path: '.\\piezas\\palanca.cota', pathType: 'relative', file: 'palanca.cota' })
    expect(def.xref!.stamp?.modified).toBe(h.src!.lastModified)
    expect(def.entities.map((e) => e.type)).toEqual(['SOLID3D', 'LINE'])
    expect(h.doc.layers.map((l) => l.name)).toContain('palanca|Acero')
    const [ins] = insertsOf(h.doc, 'palanca')
    expect(ins.props.position).toEqual([10, 20, 0])
    expect(ins.props.scale).toEqual([2, 2, 2])
    expect(ins.props.rotation).toBeCloseTo(Math.PI / 2)
    expect(h.prints.some((l) => l.includes('Attached "palanca.cota" as palanca (Attachment, path ".\\piezas\\palanca.cota")'))).toBe(true)
    expect(h.ctl.rows()).toEqual([{ name: 'palanca', status: 'loaded', overlay: false, path: '.\\piezas\\palanca.cota', pathType: 'relative', found: 'obra/piezas/palanca.cota', instances: 1 }])
    // Vigilada: un temporizador lento (no por cuadro).
    expect(h.timers.filter((t) => t.on).map((t) => t.ms)).toEqual([POLL_MS])
  })

  it('tipos de ruta: completa desde la raíz, sin ruta, superpuesta; la misma fuente otra vez reusa la definición', async () => {
    const h = setup()
    await h.run('-XATTACH', 'piezas/palanca.cota', 'Overlay', 'Full', '0,0', '', '')
    expect(h.doc.getBlock('palanca')!.xref).toMatchObject({ path: '\\obra\\piezas\\palanca.cota', pathType: 'full', overlay: true })
    await h.run('-XATTACH', '\\obra\\piezas\\palanca.cota', '', 'None', '50,0', '', '')
    expect(h.last()).not.toContain('Attached')
    expect(h.prints.some((l) => l.includes('already attached as palanca'))).toBe(true)
    expect(insertsOf(h.doc, 'palanca')).toHaveLength(2)
    expect(h.doc.blocks.filter((b) => b.xref)).toHaveLength(1)
    // Sin ruta: sólo el nombre (se busca junto al dibujo).
    h.dir.seed('obra/otra.cota', part(30))
    await h.run('-XATTACH', 'otra.cota', '', 'None', '0,0', '', '')
    expect(h.doc.getBlock('otra')!.xref).toMatchObject({ path: 'otra.cota', pathType: 'none' })
  })

  it('un archivo del equipo sólo puede ir sin ruta; las unidades distintas proponen su escala; cancelar el punto no deja la referencia', async () => {
    const h = setup()
    const d = DocumentModel.createDefault('tapa')
    d.setUnits('cm')
    d.addEntity({ type: 'LINE', layer: '0', props: { start: [0, 0, 0], end: [1, 0, 0] } })
    const text = d.toFileText()
    h.setDevice({ name: 'tapa.cota', lastModified: 1, text: async () => text })
    await h.run('-XATTACH', '~', '', '5,5', '', '')
    expect(h.doc.getBlock('tapa')!.xref).toMatchObject({ path: 'tapa.cota', pathType: 'none' })
    expect(insertsOf(h.doc, 'tapa')[0].props.scale).toEqual([10, 10, 10])
    expect(h.ctl.rows()[0].found).toBe('tapa.cota (this device)')
    // El dibujo abierto no se vincula consigo mismo.
    h.dir.seed('obra/planta.cota', part())
    await h.run('-XATTACH', 'planta.cota', '', '')
    expect(h.last()).toBe('A drawing cannot reference itself.')
    // Esc en el punto: la definición recién creada se quita.
    await h.run('-XATTACH', 'piezas/palanca.cota', '', '')
    h.engine.cancel()
    await h.run()
    expect(h.doc.getBlock('palanca')).toBeUndefined()
    expect(h.doc.layers.some((l) => l.name.startsWith('palanca|'))).toBe(false)
  })

  it('un archivo que no está: lo dice; XATTACH sin diálogo va por la línea de comandos', async () => {
    const h = setup()
    await h.run('-XATTACH', 'piezas/nada.cota')
    expect(h.last()).toContain('"piezas/nada.cota" was not found')
    await h.run('XATTACH', 'piezas/palanca.cota', '', '', '0,0', '', '')
    expect(insertsOf(h.doc, 'palanca')).toHaveLength(1)
  })
})

describe('guardar, abrir y recargar', () => {
  it('el .cota lleva el vínculo y la copia; al abrir, una fuente igual no se lee, una cambiada se recarga y una que falta deja la copia', async () => {
    const a = setup()
    await a.run('-XATTACH', 'piezas/palanca.cota', '', '', '0,0', '', '')
    const saved = a.doc.toFileText()
    // Abrir con la fuente igual: no se lee.
    const doc = DocumentModel.createDefault()
    doc.adopt(JSON.parse(saved))
    const b = setup({ doc, dir: a.dir })
    await b.ctl.resolveOnOpen('obra')
    expect(b.reads()).toBe(0)
    expect(b.ctl.rows()[0].status).toBe('loaded')
    expect(b.prints).toContain('External references: 1 loaded.')
    // Cambiada mientras estaba cerrado: se recarga al abrir.
    touch(a.src!, part(80))
    const c = setup({ doc, dir: a.dir })
    await c.ctl.resolveOnOpen('obra')
    expect(c.reads()).toBe(1)
    const box = c.doc.getBlock('palanca')!.entities.find((e) => e.type === 'SOLID3D')!
    expect((box.props as { width: number }).width).toBe(80)
    expect(c.prints.some((l) => l.includes('1 updated from their files'))).toBe(true)
    // Sin la fuente: queda la copia guardada y un aviso no bloqueante.
    ;((a.dir.entries.get('obra') as MemDir).entries.get('piezas') as MemDir).entries.delete('palanca.cota')
    const e = setup({ doc, dir: a.dir })
    await e.ctl.resolveOnOpen('obra')
    expect(e.doc.getBlock('palanca')!.entities).toHaveLength(2)
    expect(e.ctl.rows()[0].status).toBe('missing')
    expect(e.notices.at(-1)).toEqual({ kind: 'missing', names: ['palanca'] })
    expect(e.timers.filter((t) => t.on)).toEqual([])
    // -XREF Reload sin la fuente: lo dice y deja la copia.
    await e.run('-XREF', 'Reload', 'palanca')
    expect(e.last()).toContain('not found (the copy saved in the drawing stays)')
    // Abierto del equipo (sin carpeta): no se busca nada.
    const f = setup({ doc })
    await f.ctl.resolveOnOpen(null)
    expect(f.reads()).toBe(0)
    expect(f.ctl.rows()[0].status).toBe('missing')
  })

  it('al abrir se busca desde la carpeta del dibujo abierto; un DWG/DXF (quiet) usa lo ya leído y no vuelve a buscar ni avisar', async () => {
    const a = setup()
    await a.run('-XATTACH', 'piezas/palanca.cota', '', '', '0,0', '', '')
    const doc = DocumentModel.createDefault()
    doc.adopt(JSON.parse(a.doc.toFileText()))
    // El controlador todavía cree estar en otra carpeta: manda la que se abre.
    const b = setup({ doc, dir: a.dir, folder: 'otra' })
    await b.ctl.resolveOnOpen('obra')
    expect(b.ctl.rows()[0]).toMatchObject({ status: 'loaded', found: 'obra/piezas/palanca.cota' })
    // quiet: lo que no vino en `known` queda "no encontrado", sin leer, sin resumen y sin aviso.
    const c = setup({ doc, dir: a.dir })
    await c.ctl.resolveOnOpen('obra', new Map(), { quiet: true })
    expect(c.reads()).toBe(0)
    expect(c.ctl.rows()[0].status).toBe('missing')
    expect(c.prints.filter((l) => l.startsWith('External references'))).toEqual([])
    expect(c.notices.filter(Boolean)).toEqual([])
  })

  it('aviso de cambios: el sondeo ve la fecha nueva, marca Needs reloading y avisa; Reload la trae; sin referencias no hay temporizador', async () => {
    const h = setup()
    expect(h.timers).toEqual([])
    await h.ctl.resolveOnOpen('obra')
    expect(h.timers).toEqual([])
    await h.run('-XATTACH', 'piezas/palanca.cota', '', '', '0,0', '', '')
    expect(await h.ctl.poll()).toBe(0)
    touch(h.src!, part(90))
    expect(await h.ctl.poll()).toBe(1)
    expect(h.ctl.rows()[0].status).toBe('changed')
    expect(h.notices.at(-1)).toEqual({ kind: 'changed', names: ['palanca'] })
    // Ya avisada: no se vigila hasta recargarla.
    expect(h.timers.filter((t) => t.on)).toEqual([])
    await h.run('-XREF', 'R', 'pal*')
    expect(h.ctl.rows()[0].status).toBe('loaded')
    expect((h.doc.getBlock('palanca')!.entities[0].props as { width: number }).width).toBe(90)
    expect(h.doc.getBlock('palanca')!.xref!.stamp?.modified).toBe(h.src!.lastModified)
    expect(h.timers.filter((t) => t.on)).toHaveLength(1)
    // El temporizador sólo mira con la pestaña visible (lo decide el host) y llama al sondeo.
    touch(h.src!, part(95))
    h.timers.find((t) => t.on)!.cb()
    await new Promise((r) => setTimeout(r, 0))
    expect(h.ctl.rows()[0].status).toBe('changed')
  })

  it('-XREF: Unload vacía, Reload vuelve, Path cambia la ruta, Bind y Detach; ? lista', async () => {
    const h = setup()
    await h.run('-XATTACH', 'piezas/palanca.cota', '', '', '0,0', '', '')
    await h.run('-XREF', 'U', 'palanca')
    expect(h.ctl.rows()[0].status).toBe('unloaded')
    expect(h.doc.getBlock('palanca')!.entities).toEqual([])
    await h.run('-XREF', 'R', 'palanca')
    expect(h.ctl.rows()[0].status).toBe('loaded')
    expect(h.doc.getBlock('palanca')!.entities).toHaveLength(2)
    expect(h.doc.getBlock('palanca')!.xref!.unloaded).toBeUndefined()
    // Path: otra ubicación de la fuente.
    h.dir.seed('comun/palanca2.cota', part(40))
    await h.run('-XREF', 'P', 'palanca', '\\comun\\palanca2.cota')
    expect(h.doc.getBlock('palanca')!.xref).toMatchObject({ path: '\\comun\\palanca2.cota', pathType: 'full', file: 'palanca2.cota' })
    expect((h.doc.getBlock('palanca')!.entities[0].props as { width: number }).width).toBe(40)
    await h.run('-XREF', '?', '')
    expect(h.prints.some((l) => /^palanca\s+Loaded\s+Attach\s+1\s+\\comun\\palanca2\.cota/.test(l))).toBe(true)
    await h.run('-XREF', 'B', 'palanca')
    expect(h.doc.getBlock('palanca')!.xref).toBeUndefined()
    expect(h.doc.layers.map((l) => l.name)).toContain('palanca$0$Acero')
    expect(h.ctl.rows()).toEqual([])
    expect(h.timers.filter((t) => t.on)).toEqual([])
    await h.run('-XATTACH', 'piezas/palanca.cota', '', '', '0,0', '', '')
    expect(h.prints.some((l) => l.includes('A block named "palanca" already exists'))).toBe(false)
    const name = h.ctl.rows()[0].name
    expect(name).toBe('palanca (2)')
    await h.run('-XREF', 'D', name)
    expect(h.doc.getBlock(name)).toBeUndefined()
    expect(insertsOf(h.doc, name)).toEqual([])
  })

  it('una unión con una pieza vinculada sobrevive a la recarga (mismo INSERT) y se vuelve a resolver', async () => {
    const h = setup()
    h.doc.setBlock({ name: 'Base', entities: [{ id: 'b1', type: 'SOLID3D', layer: '0', props: { op: 'BOX', origin: [0, 0, 0], width: 40, depth: 40, height: 10 } } as Entity] })
    const base = h.doc.addEntity({ type: 'INSERT', layer: '0', props: { name: 'Base', position: [0, 0, 0], scale: [1, 1, 1], rotation: 0 } }).id
    await h.run('-XATTACH', 'piezas/palanca.cota', '', '', '20,20,10', '', '')
    const lever = insertsOf(h.doc, 'palanca')[0].id
    const j: JointDef = measureNewJoint(h.doc, {
      id: 'J1',
      name: 'Revolute1',
      type: 'revolute',
      a: { id: lever, ref: { kind: 'plane', o: [1, 0, 0], z: [0, 0, -1], at: [1, 0, 0] } },
      b: { id: base, ref: { kind: 'plane', o: [20, 20, 10], z: [0, 0, 1], at: [20, 20, 10] } },
    })
    h.doc.setJoints([{ ...j, angle: (j.angle ?? 0) + Math.PI / 2 }])
    h.doc.setGrounded([base])
    // La pieza cambia en su archivo (más larga) y se recarga.
    touch(h.src!, part(80))
    await h.run('-XREF', 'R', 'palanca')
    expect(h.prints.some((l) => l.startsWith('1 joint(s) updated'))).toBe(true)
    expect(h.doc.joints.map((x) => x.id)).toEqual(['J1'])
    expect(insertsOf(h.doc, 'palanca')[0].id).toBe(lever)
    expect([...solveAssembly(h.doc).status.values()].map((s) => s.state)).toEqual(['ok'])
    // El giro de 90° quedó aplicado alrededor del eje de la unión (el punto (1, 0, 0) de la pieza, sobre (20, 20, 10)):
    // la punta (80, 0, 0) de la pieza nueva queda 79 más allá sobre +Y.
    const tip = affinePoint(insertMatrix(insertsOf(h.doc, 'palanca')[0].props as InsertProps), [80, 0, 0])
    expect(tip[0]).toBeCloseTo(20, 6)
    expect(tip[1]).toBeCloseTo(99, 6)
    expect(tip[2]).toBeCloseTo(10, 6)
  })
})
