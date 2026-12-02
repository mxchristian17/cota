import { describe, expect, it } from 'vitest'
import { CASES } from './cases'
import { CASSETTES } from './cassettes'
import { CassetteReplay, type Cassette, type CassetteInteraction } from './replayProvider'
import { runEvalCase } from './harness'
import type { EvalCase } from './cases/types'
import { DocumentModel } from '../../core/document/DocumentModel'

/**
 * Evaluación del agente en modo replay: cada caso del set con su cassette, sin red, sin keys y sin video.
 * Corre en la suite normal (CI) y tiene que dar 100 %.
 */
describe('Eval del agente en replay: el set completo pasa', () => {
  for (const c of CASES) {
    it(c.id, async () => {
      const replay = new CassetteReplay(CASSETTES.get(c.id)!)
      const r = await runEvalCase(c, replay)
      expect({ status: r.status, detail: r.detail }).toEqual({ status: 'passed', detail: undefined })
      expect(r.calls).toBe(replay.cassette.interactions.length)
      expect(r.reply).not.toBe('')
    })
  }
})

/** Respuesta de Gemini con texto y llamadas a herramientas. */
function gemini(text: string, calls: Array<[string, Record<string, unknown>]> = [], sent: CassetteInteraction['sent'] = []): CassetteInteraction {
  const parts = [...(text ? [{ text }] : []), ...calls.map(([name, args], i) => ({ functionCall: { id: `c${i}`, name, args } }))]
  return { sent, body: { candidates: [{ content: { role: 'model', parts } }], usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 10 } } }
}

const cassette = (interactions: CassetteInteraction[]): Cassette => ({ version: 1, case: 'test', provider: 'gemini', model: 'synthetic', source: 'synthetic', recordedAt: '2026-12-01', interactions })

const circleCase = (over: Partial<EvalCase> = {}): EvalCase => ({
  id: 'test',
  category: 'draw2d',
  title: 'Circle',
  prompt: 'Draw a circle',
  checks: [{ kind: 'count', where: { type: 'CIRCLE', radius: 10 }, eq: 1 }],
  budget: 5,
  video: false,
  ...over,
})

const run = (c: EvalCase, interactions: CassetteInteraction[], loadExample?: (name: string) => ReturnType<DocumentModel['toJSON']> | null) =>
  runEvalCase(c, new CassetteReplay(cassette(interactions)), { loadExample })

describe('Harness de la eval', () => {
  it('cuenta llamadas, tokens y herramientas; la verificación de deshacer va siempre', async () => {
    const r = await run(circleCase(), [gemini('', [['run_commands', { script: 'CIRCLE 0,0 10' }], ['capture_view', {}]]), gemini('Done.', [], ['ok', 'ok'])])
    expect(r.status).toBe('passed')
    expect(r.calls).toBe(2)
    expect(r.tokens).toEqual({ input: 200, output: 20 })
    expect(r.tools.map((t) => t.name)).toEqual(['run_commands', 'capture_view'])
    expect(r.checks.at(-1)).toMatchObject({ check: { kind: 'undo' }, pass: true, detail: '1 undo step(s) for 1 batch(es)' })
  })

  it('verificaciones que fallan → failed con el detalle', async () => {
    const r = await run(circleCase(), [gemini('', [['run_commands', { script: 'CIRCLE 0,0 5' }]]), gemini('Done.', [], ['ok'])])
    expect(r.status).toBe('failed')
    expect(r.detail).toContain('count: 0 object(s) match')
  })

  it('si los resultados ya no son los grabados, el replay se corta como divergencia', async () => {
    const r = await run(circleCase(), [gemini('', [['run_commands', { script: 'CIRCLE 0,0 10' }]]), gemini('Done.', [], ['error'])])
    expect(r.status).toBe('diverged')
    expect(r.detail).toContain('call 2 carried tool results [ok], recorded [error]')
  })

  it('el tope de llamadas corta el turno: failed', async () => {
    const r = await run(circleCase({ budget: 1 }), [gemini('', [['run_commands', { script: 'CIRCLE 0,0 10' }]])])
    expect(r.status).toBe('failed')
    expect(r.detail).toBe('the agent was still working after 1 model calls')
  })

  it('la misma llamada fallando 3 veces corta el turno: failed (no error del proveedor)', async () => {
    const bad = (sent: CassetteInteraction['sent']) => gemini('', [['set_properties', { ids: ['x'], layer: 'NOPE' }]], sent)
    const r = await run(circleCase(), [bad([]), bad(['error']), bad(['error'])])
    expect(r.status).toBe('failed')
    expect(r.detail).toContain('repeated the same failing call 3 times')
  })

  it('una respuesta vacía al final no corta el caso: deciden las verificaciones', async () => {
    const r = await run(circleCase(), [gemini('', [['run_commands', { script: 'CIRCLE 0,0 10' }]]), gemini('')])
    expect(r.status).not.toBe('error')
  })

  it('un error del proveedor grabado → error', async () => {
    const r = await run(circleCase(), [{ status: 400, body: { error: { message: 'API key not valid' } } }])
    expect(r.status).toBe('error')
    expect(r.detail).toContain('API key not valid')
  })

  it('semilla: un script que falla o un ejemplo que no está → error, sin llamar al modelo', async () => {
    const bad = await run(circleCase({ seed: { script: 'CIRCLE 0,0 nope' } }), [gemini('Done.')])
    expect(bad).toMatchObject({ status: 'error', calls: 0 })
    expect(bad.detail).toContain('seed script stopped at input 3')
    const missing = await run(circleCase({ seed: { example: 'nothing.cota' } }), [gemini('Done.')], () => null)
    expect(missing.detail).toBe('seed example nothing.cota is not available')
  })

  it('semilla de examples/: se carga el .cota y el script va encima', async () => {
    const example = DocumentModel.createDefault()
    example.addEntity({ type: 'CIRCLE', layer: '0', props: { center: [0, 0, 0], radius: 10, normal: [0, 0, 1] } })
    const r = await run(
      circleCase({
        seed: { example: 'one.cota', script: 'LINE 0,0 5,5 ""' },
        checks: [
          { kind: 'seedKept' },
          { kind: 'count', where: { type: 'CIRCLE', created: false }, eq: 1 },
          { kind: 'count', where: { type: 'LINE', created: false }, eq: 1 },
        ],
      }),
      [gemini('Done.')],
      (name) => (name === 'one.cota' ? example.toJSON() : null),
    )
    expect(r.status).toBe('passed')
  })

  it('set_properties y undo del agente pasan por la misma pila de deshacer que la app', async () => {
    const r = await run(
      circleCase({
        seed: { script: '-LAYER N Holes ""\nCIRCLE 0,0 10' },
        checks: [{ kind: 'count', where: { layer: 'Holes' }, eq: 0 }, { kind: 'count', where: { type: 'CIRCLE' }, eq: 1 }],
      }),
      [
        gemini('', [['set_properties', { ids: ['e1'], layer: 'Holes', color: '#ff0000', lineweight: 0.5 }]]),
        gemini('', [['set_properties', { ids: ['e1'], color: 'BYLAYER', linetype: 'BYLAYER', lineweight: -1 }], ['set_properties', { ids: ['nope'] }]], ['ok']),
        gemini('', [['undo', { steps: 5 }]], ['ok', 'ok']),
        gemini('Done.', [], ['ok']),
      ],
    )
    expect(r.status).toBe('passed')
    expect(r.checks.at(-1)?.detail).toBe('0 undo step(s) for 0 batch(es)')
  })
})
