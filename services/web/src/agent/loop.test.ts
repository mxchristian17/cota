import { afterEach, describe, expect, it, vi } from 'vitest'
import '../render/csg'
import { makeEngine } from '../test/engineHarness'
import { parseScript } from '../core/commands/script'
import { runAgentTurn, compactConversation, LOOP_FAILURES, type AgentEvent } from './loop'
import type { AgentHost } from './tools'

/** Proveedor simulado (API de Anthropic): devuelve las respuestas guionadas en orden y guarda lo que recibió. */
function fakeAnthropic(replies: unknown[]) {
  const seen: Array<Record<string, unknown>> = []
  vi.stubGlobal('fetch', async (_url: string, init: { body: string; headers: Record<string, string> }) => {
    seen.push({ ...JSON.parse(init.body), headers: init.headers })
    const body = (replies.shift() ?? { content: [{ type: 'text', text: 'done' }], usage: { input_tokens: 1, output_tokens: 1 } }) as { __status?: number }
    return new Response(JSON.stringify(body), { status: body.__status ?? 200 })
  })
  return seen
}

function host() {
  const h = makeEngine()
  const host: AgentHost = {
    doc: h.doc,
    runScript: (t, o) => h.engine.runScript(parseScript(t), { finish: 'cancel', guard: o?.guard }),
    select: (ids) => h.setSelection(ids),
    setProperties: () => 0,
    undo: () => {},
    commands: () => h.engine.getCommands(),
    ucsName: () => 'World',
  }
  return { h, host }
}

const cfg = { provider: 'anthropic' as const, model: 'test-model', apiKey: 'test-key' }
const toolUse = (script: string) => ({ content: [{ type: 'text', text: 'Drawing it.' }, { type: 'tool_use', id: 't1', name: 'run_commands', input: { script } }], usage: { input_tokens: 900, output_tokens: 40 } })

afterEach(() => vi.unstubAllGlobals())

describe('Ciclo del agente (navegador)', () => {
  it('el modelo pide run_commands, el navegador lo ejecuta y le devuelve el resultado; termina con texto', async () => {
    const seen = fakeAnthropic([toolUse('CIRCLE 0,0 10'), { content: [{ type: 'text', text: 'A circle of radius 10.' }], usage: { input_tokens: 1200, output_tokens: 10 } }])
    const { h, host: hh } = host()
    const r = await runAgentTurn([], 'draw a circle', { cfg, host: hh, mode: 'auto', approve: async () => true })
    expect(h.doc.entities.filter((e) => e.type === 'CIRCLE')).toHaveLength(1)
    expect(r.context).toBe(1210)
    expect(r.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'tool', 'assistant'])
    // Segunda llamada: lleva el resultado de la herramienta; la key va en la cabecera, nunca en la URL.
    const second = seen[1] as { messages: Array<{ content: Array<{ type: string; content: string }> }>; headers: Record<string, string> }
    expect(second.messages[2].content[0].type).toBe('tool_result')
    expect(second.messages[2].content[0].content).toContain('CIRCLE center 0,0,0 r 10')
    expect(second.headers['x-api-key']).toBe('test-key')
  })

  it('modo preguntar: un lote rechazado no corre y el modelo se entera', async () => {
    const seen = fakeAnthropic([toolUse('CIRCLE 0,0 10')])
    const { h, host: hh } = host()
    await runAgentTurn([], 'draw', { cfg, host: hh, mode: 'ask', approve: async () => false })
    expect(h.doc.entities).toHaveLength(0)
    expect(JSON.stringify(seen[1].messages)).toContain('The user rejected this script')
  })

  it('en Auto, un lote con un comando sensible pide OK igual; uno bloqueado corta sin correr', async () => {
    const asked: string[] = []
    const seen = fakeAnthropic([toolUse('CIRCLE 0,0 10\n_EXP\nx.dxf'), toolUse('CIRCLE 0,0 5\nAGENT'), toolUse('CIRCLE 0,0 7')])
    const { h, host: hh } = host()
    await runAgentTurn([], 'draw', { cfg, host: hh, mode: 'auto', approve: async (s) => (asked.push(s), false) })
    expect(asked).toEqual(['CIRCLE 0,0 10\n_EXP\nx.dxf'])
    expect(JSON.stringify(seen[1].messages)).toContain('The user rejected this script')
    expect(JSON.stringify(seen[2].messages)).toContain('AGENT is not allowed for the agent')
    // El círculo del lote bloqueado corrió antes del corte; el del tercer lote corrió sin preguntar.
    expect(h.doc.entities.map((e) => (e.props as { radius?: number }).radius)).toEqual([5, 7])
  })

  it('set_params pasa por la aprobación como run_commands: en Ask pregunta su SOLIDPARAM; en Auto, no', async () => {
    const call = (id: string, value: number) => ({ content: [{ type: 'tool_use', id: 't1', name: 'set_params', input: { id, path: 'height', value } }], usage: { input_tokens: 900, output_tokens: 20 } })
    const { h, host: hh } = host()
    const e = h.add('SOLID3D', { op: 'BOX', origin: [0, 0, 0], width: 10, depth: 10, height: 10 })
    const asked: string[] = []
    const seen = fakeAnthropic([call(e.id, 20)])
    await runAgentTurn([], 'taller', { cfg, host: hh, mode: 'ask', approve: async (s) => (asked.push(s), false) })
    expect(asked).toEqual([`SOLIDPARAM ${e.id} height 20`])
    expect(JSON.stringify(seen[1].messages)).toContain('The user rejected this script')
    expect((h.doc.getEntity(e.id)!.props as { height: number }).height).toBe(10)
    fakeAnthropic([call(e.id, 30)])
    const r = await runAgentTurn([], 'taller', { cfg, host: hh, mode: 'auto', approve: async (s) => (asked.push(s), false) })
    expect((h.doc.getEntity(e.id)!.props as { height: number }).height).toBe(30)
    expect(r.touched).toEqual([e.id])
    // En Ask, un id que no existe no pregunta: el error vuelve solo.
    const bad = fakeAnthropic([call('nope', 30)])
    await runAgentTurn([], 'taller', { cfg, host: hh, mode: 'ask', approve: async (s) => (asked.push(s), true) })
    expect(asked).toHaveLength(1)
    expect(JSON.stringify(bad[1].messages)).toContain('nope: not found.')
  })

  it('si el proveedor corta a mitad de turno, lo hecho queda en la conversación para seguir', async () => {
    fakeAnthropic([toolUse('CIRCLE 0,0 10'), { __status: 400, error: { message: 'quota exceeded' } }])
    const { h, host: hh } = host()
    const r = await runAgentTurn([], 'draw', { cfg, host: hh, mode: 'auto', approve: async () => true })
    expect(r.error?.message).toContain('quota exceeded')
    expect(r.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'tool'])
    expect(h.doc.entities).toHaveLength(1)
  })

  it('advertencias de geometría: por lote como evento y, al cerrar el turno, las de todo lo tocado que sigue', async () => {
    const twice = { content: [{ type: 'tool_use', id: 't1', name: 'run_commands', input: { script: 'CIRCLE 0,0 10' } }, { type: 'tool_use', id: 't2', name: 'run_commands', input: { script: 'CIRCLE 0,0 10' } }], usage: { input_tokens: 9, output_tokens: 9 } }
    const seen = fakeAnthropic([twice])
    const { host: hh } = host()
    const events: AgentEvent[] = []
    const r = await runAgentTurn([], 'draw', { cfg, host: hh, mode: 'auto', approve: async () => true, onEvent: (e) => events.push(e) })
    const checks = events.filter((e) => e.kind === 'check')
    expect(checks.map((e) => e.scope)).toEqual(['batch', 'turn'])
    expect(r.touched).toEqual(['e1', 'e2'])
    expect(r.warnings).toMatchObject([{ id: 'e1', rule: 'duplicate' }])
    // Al modelo le llega el texto con las advertencias, sin los datos que usa sólo el panel.
    const sent = JSON.stringify(seen[1].messages)
    expect(sent).toContain('is an exact duplicate of e1')
    expect(sent).not.toContain('"touched"')
  })

  it('un turno sin cambios no chequea nada; detenido, igual cierra con el chequeo', async () => {
    fakeAnthropic([{ content: [{ type: 'text', text: 'Nothing to do.' }], usage: { input_tokens: 1, output_tokens: 1 } }])
    const { host: hh } = host()
    expect(await runAgentTurn([], 'hi', { cfg, host: hh, mode: 'auto', approve: async () => true })).toMatchObject({ touched: [], warnings: [] })
    const ctrl = new AbortController()
    ctrl.abort()
    expect(await runAgentTurn([], 'hi', { cfg, host: hh, mode: 'auto', approve: async () => true, signal: ctrl.signal })).toMatchObject({ touched: [], warnings: [] })
  })

  it('una herramienta que revienta vuelve como error de texto', async () => {
    fakeAnthropic([toolUse('CIRCLE 0,0 10')])
    const { host: hh } = host()
    const r = await runAgentTurn([], 'draw', { cfg, host: { ...hh, runScript: () => Promise.reject(new Error('boom')) }, mode: 'auto', approve: async () => true })
    expect(JSON.stringify(r.messages[2])).toContain('Tool error: boom')
  })

  it('clases de error: 401 → auth (sin reintentos), detenido → aborted', async () => {
    fakeAnthropic([{ __status: 401, error: { message: 'invalid x-api-key' } }])
    const { host: hh } = host()
    const r = await runAgentTurn([], 'draw', { cfg, host: hh, mode: 'auto', approve: async () => true })
    expect(r.error?.cls).toBe('auth')
    expect(r.error?.action).toContain('settings')
    const ctrl = new AbortController()
    ctrl.abort()
    expect((await runAgentTurn([], 'hi', { cfg, host: hh, mode: 'auto', approve: async () => true, signal: ctrl.signal })).error?.cls).toBe('aborted')
  })

  it('respuesta vacía: no se guarda y queda como empty (Continue reintenta)', async () => {
    fakeAnthropic([{ content: [], usage: { input_tokens: 5, output_tokens: 0 } }])
    const { host: hh } = host()
    const r = await runAgentTurn([], 'draw', { cfg, host: hh, mode: 'auto', approve: async () => true })
    expect(r.error?.cls).toBe('empty')
    expect(r.messages.map((m) => m.role)).toEqual(['user'])
  })

  it('argumentos inválidos: el modelo recibe el problema (bad_args) y corrige', async () => {
    const seen = fakeAnthropic([{ content: [{ type: 'tool_use', id: 'b1', name: 'run_commands', input: { text: 'CIRCLE 0,0 5' } }], usage: { input_tokens: 9, output_tokens: 1 } }, toolUse('CIRCLE 0,0 5')])
    const { h, host: hh } = host()
    const r = await runAgentTurn([], 'draw', { cfg, host: hh, mode: 'auto', approve: async () => true })
    expect(JSON.stringify((seen[1] as { messages: unknown[] }).messages[2])).toContain('Invalid arguments for run_commands: script is required')
    expect(r.error).toBeUndefined()
    expect(h.doc.entities).toHaveLength(1)
  })

  it(`bucle: la misma llamada fallando ${LOOP_FAILURES} veces corta el turno (los argumentos en otro orden cuentan igual)`, async () => {
    const bad = (input: Record<string, unknown>) => ({ content: [{ type: 'tool_use', id: `l${Math.random()}`, name: 'set_properties', input }], usage: { input_tokens: 9, output_tokens: 1 } })
    const seen = fakeAnthropic([bad({ ids: ['x'], layer: 'NOPE' }), bad({ layer: 'NOPE', ids: ['x'] }), bad({ ids: ['x'], layer: 'NOPE' }), toolUse('CIRCLE 0,0 5')])
    const { host: hh } = host()
    const r = await runAgentTurn([], 'move it', { cfg, host: hh, mode: 'auto', approve: async () => true })
    expect(r.error?.cls).toBe('loop')
    expect(r.error?.message).toContain('set_properties')
    expect(seen).toHaveLength(3)
    expect(r.messages.at(-1)?.role).toBe('tool')
  })

  it('un rechazo del usuario no cuenta como falla repetida', async () => {
    fakeAnthropic([toolUse('CIRCLE 0,0 5'), toolUse('CIRCLE 0,0 5'), toolUse('CIRCLE 0,0 5'), { content: [{ type: 'text', text: 'What should I change?' }], usage: { input_tokens: 9, output_tokens: 1 } }])
    const { host: hh } = host()
    const r = await runAgentTurn([], 'draw', { cfg, host: hh, mode: 'ask', approve: async () => false })
    expect(r.error).toBeUndefined()
  })

  it('tope de pasos: pausa (max_steps) y Continue retoma sin un mensaje nuevo', async () => {
    fakeAnthropic([toolUse('CIRCLE 0,0 5'), toolUse('CIRCLE 20,0 5'), { content: [{ type: 'text', text: 'Two circles.' }], usage: { input_tokens: 9, output_tokens: 1 } }])
    const { h, host: hh } = host()
    const r = await runAgentTurn([], 'draw two', { cfg, host: hh, mode: 'auto', approve: async () => true, maxSteps: 2 })
    expect(r.error?.cls).toBe('max_steps')
    expect(r.error?.message).toBe('Paused after 2 steps.')
    expect(r.error?.remedy).toBe('continue')
    const again = await runAgentTurn(r.messages, null, { cfg, host: hh, mode: 'auto', approve: async () => true })
    expect(again.error).toBeUndefined()
    expect(again.messages.filter((m) => m.role === 'user')).toHaveLength(1)
    expect(again.messages.at(-1)).toMatchObject({ role: 'assistant', text: 'Two circles.' })
    expect(h.doc.entities).toHaveLength(2)
  })

  it('COMPACT reemplaza la conversación por un resumen', async () => {
    fakeAnthropic([{ content: [{ type: 'text', text: 'User wants a plate; circle c1 at 0,0 r 10.' }], usage: { input_tokens: 10, output_tokens: 5 } }])
    const out = await compactConversation([{ role: 'user', text: 'draw' }, { role: 'assistant', text: 'ok', toolCalls: [] }], cfg)
    expect(out[0]).toMatchObject({ role: 'user' })
    expect((out[0] as { text: string }).text).toContain('circle c1')
  })
})
