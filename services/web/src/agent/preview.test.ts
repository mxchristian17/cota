import { describe, expect, it } from 'vitest'
import { makeEngine } from '../test/engineHarness'
import { parseScript } from '../core/commands/script'
import { recall } from '../core/commands/memory'
import { sysvars } from '../core/commands/sysvars'
import { PREVIEW_LIMITS, PREVIEW_TIMEOUT_MS, drawingSize, previewBatch, previewBlocker, previewLine, type PreviewTx } from './preview'

type H = ReturnType<typeof makeEngine>

const run = (h: H, script: string) => h.engine.runScript(parseScript(script), { finish: 'cancel' })

/** La transacción sobre el motor de tests: la sesión del motor es lo que vive fuera del dibujo. */
function txOf(h: H, released: string[] = []): PreviewTx {
  return {
    doc: h.doc,
    run: (s) => h.engine.runScript(parseScript(s), { finish: 'cancel', quiet: true, timeoutMs: PREVIEW_TIMEOUT_MS }),
    hold: () => {
      const s = h.engine.saveSession()
      return () => {
        h.engine.restoreSession(s)
        released.push('session')
      }
    },
    busy: () => h.engine.isBusy(),
  }
}

async function seeded(): Promise<H> {
  const h = makeEngine()
  await run(h, 'CIRCLE\n0,0\n5\nLINE\n0,0\n10,0\n""\n')
  return h
}

describe('previewBatch', () => {
  it('captures what the batch would do and leaves the drawing exactly as it was (same objects)', async () => {
    const h = await seeded()
    const json = JSON.stringify(h.doc.toJSON())
    const objects = [...h.doc.entities]
    const rev = h.doc.revision
    const [circle, line] = objects
    const p = await previewBatch(txOf(h), 'RECTANGLE\n20,0\n30,10\nERASE\nC\n8,-1\n9,1\n""\nMOVE\nW\n-6,-6\n6,6\n""\n0,0\n5,0\n')
    expect(p.kind).toBe('ghost')
    if (p.kind !== 'ghost') return
    expect(p.created.map((e) => e.type)).toEqual(['RECTANGLE'])
    expect(p.changed.map((e) => e.id)).toEqual([circle.id])
    expect(p.deleted).toEqual([line.id])
    expect(p.result.ok).toBe(true)
    expect(JSON.stringify(h.doc.toJSON())).toBe(json)
    expect(h.doc.entities).toHaveLength(2)
    h.doc.entities.forEach((e, i) => expect(e).toBe(objects[i]))
    expect(h.doc.revision).toBeGreaterThan(rev) // la vista sabe que tiene que mirar de nuevo
    expect(previewLine(p)).toBe('Preview: 1 created, 1 changed, 1 deleted.')
    // Correr el lote después da los mismos ids que la vista previa.
    await run(h, 'RECTANGLE\n20,0\n30,10\n')
    expect(h.doc.entities.at(-1)!.id).toBe(p.created[0].id)
  })

  it('does not print to the command line and gives the session back (history, remembered values, variables)', async () => {
    const h = await seeded()
    const prints = h.prints.length
    const session = h.engine.saveSession()
    const rad = recall('CIRCLERAD')
    const fillet = sysvars.FILLETRAD
    const released: string[] = []
    const p = await previewBatch(txOf(h, released), 'CIRCLE\n50,50\n17\nFILLET\nR\n3.5\n')
    expect(p.kind).toBe('ghost')
    expect(h.prints).toHaveLength(prints)
    expect(released).toEqual(['session'])
    expect(recall('CIRCLERAD')).toBe(rad)
    expect(sysvars.FILLETRAD).toBe(fillet)
    expect(h.engine.commandHistory()).toEqual(session.history)
  })

  it('shows where the batch would stop', async () => {
    const h = await seeded()
    const json = JSON.stringify(h.doc.toJSON())
    const p = await previewBatch(txOf(h), 'LINE\n0,0\n5,5\n""\nCIRCLE\n0,0\nbanana\n')
    expect(p.kind).toBe('ghost')
    if (p.kind !== 'ghost') return
    expect(p.created).toHaveLength(1)
    expect(p.result.ok).toBe(false)
    expect(previewLine(p)).toMatch(/^Preview: 1 created; it would stop at input \d+: \S/)
    expect(JSON.stringify(h.doc.toJSON())).toBe(json)
  })

  it('compares meshes by their shared vertex lists, without writing them', async () => {
    const h = makeEngine()
    const vertices = Array.from({ length: 300 }, (_, i) => [i, i % 7, 0] as [number, number, number])
    const faces = Array.from({ length: 98 }, (_, i) => [i, i + 1, i + 2])
    const mesh = h.doc.addEntity({ type: 'MESH3D', layer: '0', props: { vertices, faces } } as never)
    const p = await previewBatch(txOf(h), 'LINE\n0,0\n1,1\n""\n')
    expect(p.kind === 'ghost' && p.changed).toEqual([])
    expect(h.doc.getEntity(mesh.id)).toBe(mesh)
  })

  it('gives the drawing back even if the batch throws', async () => {
    const h = await seeded()
    const json = JSON.stringify(h.doc.toJSON())
    const released: string[] = []
    const tx = { ...txOf(h, released), run: async () => Promise.reject(new Error('boom')) }
    const p = await previewBatch(tx, 'LINE\n0,0\n1,1\n""\n')
    expect(p).toEqual({ kind: 'text', reason: 'The preview failed (boom).' })
    expect(released).toEqual(['session'])
    expect(JSON.stringify(h.doc.toJSON())).toBe(json)
  })

  it('falls back to text with a command in progress, too many objects touched, or a blocked batch', async () => {
    const h = await seeded()
    h.engine.submitText('LINE')
    expect(await previewBatch(txOf(h), 'CIRCLE\n0,0\n1\n')).toEqual({ kind: 'text', reason: 'A command is in progress: no preview.' })
    h.engine.cancel()
    await new Promise((r) => setTimeout(r, 0))
    const many = await previewBatch(txOf(h), 'CIRCLE\n0,0\n1\nCIRCLE\n9,9\n1\n', { ...PREVIEW_LIMITS, ghosts: 1 })
    expect(many).toEqual({ kind: 'text', reason: 'The batch touches too many objects to preview (2).' })
    expect(h.doc.entities).toHaveLength(2)
    expect(await previewBatch(txOf(h), 'ZOOM\nE\n')).toEqual({ kind: 'text', reason: 'ZOOM acts outside the drawing or on the view: no preview.' })
  })
})

describe('previewBlocker', () => {
  it('lets ordinary drawing batches through', async () => {
    const h = await seeded()
    expect(previewBlocker('LINE\n0,0\n1,1\n""\n-LAYER\nM\nA\n""\n', h.doc)).toBeNull()
  })

  it('blocks commands that act outside the drawing, long batches and large drawings', async () => {
    const h = await seeded()
    expect(previewBlocker('_SAVE\n', h.doc)).toBe('SAVE acts outside the drawing or on the view: no preview.')
    expect(previewBlocker('-EXPORT\nx.dxf\n', h.doc)).toMatch(/^EXPORT /)
    expect(previewBlocker('LINE\n'.repeat(5), h.doc, { ...PREVIEW_LIMITS, inputs: 4 })).toBe('The batch is too long to preview (5 inputs).')
    expect(drawingSize(h.doc)).toBe(2)
    expect(previewBlocker('LINE\n', h.doc, { ...PREVIEW_LIMITS, objects: 1 })).toBe('The drawing is too large to preview (2 objects).')
  })

  it('resolves aliases with the registry (EXP, -PU and IM used to slip through)', async () => {
    const h = await seeded()
    const commands = h.engine.getCommands()
    expect(previewBlocker('EXP\nx.dxf\n', h.doc, PREVIEW_LIMITS, commands)).toMatch(/^EXPORT /)
    expect(previewBlocker('-PU\nA\n*\nN\n', h.doc, PREVIEW_LIMITS, commands)).toMatch(/^PURGE /)
    expect(previewBlocker('IM\n', h.doc, PREVIEW_LIMITS, commands)).toMatch(/^IMAGE /)
    expect(previewBlocker('LINE\n0,0\n1,1\n""\n', h.doc, PREVIEW_LIMITS, commands)).toBeNull()
  })

  it('says what a text-only preview is about', () => {
    expect(previewLine({ kind: 'text', reason: 'x' })).toBe('x')
    expect(previewLine({ kind: 'ghost', created: [], changed: [], deleted: [], result: { ok: true, ran: 1, transcript: [] } })).toBe('Preview: no change to the drawing.')
  })
})
