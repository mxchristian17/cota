import { afterEach, describe, expect, it, vi } from 'vitest'
import '../render/csg'
import { makeEngine } from '../test/engineHarness'
import { parseScript } from '../core/commands/script'
import type { DocumentData } from '../core/document/types'
import { runAgentTurn, type AgentEvent, type TurnOptions } from './loop'
import { createSubagents, MAX_SUBAGENTS, SUBAGENT_TOOLS, type SubagentSetup } from './subagents'
import { createScheduler } from './scheduler'
import { AGENT_TOOLS, type AgentHost } from './tools'

type Block = Record<string, unknown>
const TASK = 'Task from the main agent:\n'
const usage = (input = 100, output = 10) => ({ input_tokens: input, output_tokens: output })
const answer = (blocks: Block[], u = usage()) => ({ content: blocks, usage: u })
const text = (t: string, u = usage()) => answer([{ type: 'text', text: t }], u)
const call = (id: string, name: string, input: Record<string, unknown>): Block => ({ type: 'tool_use', id, name, input })
const draw = (id: string, script: string) => call(id, 'run_commands', { script })
const delegate = (id: string, input: Record<string, unknown>) => call(id, 'delegate', input)

interface Seen {
  thread: string
  model: string
  tools: string[]
  messages: Array<{ role: string; content: unknown }>
}

/**
 * Proveedor simulado (API de Anthropic) por hilo: el del agente principal (`main`) y el de cada sub-agente (su tarea).
 * Cada llamada tarda un poco, para que se vea el paralelo; registra cuántas había en vuelo a la vez.
 */
function fakeThreads(script: Record<string, unknown[]>) {
  const seen: Seen[] = []
  const flight = { now: 0, most: 0 }
  vi.stubGlobal('fetch', async (_url: string, init: { body: string; signal?: AbortSignal }) => {
    const body = JSON.parse(init.body) as { model: string; tools?: Array<{ name: string }>; messages: Seen['messages'] }
    const first = String(body.messages[0]?.content ?? '')
    const thread = first.startsWith(TASK) ? first.slice(TASK.length) : 'main'
    seen.push({ thread, model: body.model, tools: (body.tools ?? []).map((t) => t.name), messages: body.messages })
    flight.most = Math.max(flight.most, ++flight.now)
    await new Promise((r) => setTimeout(r, 5))
    flight.now--
    const next = script[thread]?.shift() ?? text(`${thread}: done.`)
    return new Response(JSON.stringify(next), { status: 200 })
  })
  return { seen, flight }
}

/** AgentHost sobre el motor de los tests, con una pila de deshacer de un paso por lote, como la app. */
function host() {
  const h = makeEngine()
  const stack: DocumentData[] = []
  const lots = { now: 0, most: 0, scripts: [] as string[] }
  const host: AgentHost = {
    doc: h.doc,
    async runScript(t, o) {
      lots.most = Math.max(lots.most, ++lots.now)
      lots.scripts.push(t)
      const [before, rev] = [h.doc.toJSON(), h.doc.revision]
      try {
        // Un lote que tarda: si dos se cruzaran, se vería.
        await new Promise((r) => setTimeout(r, 3))
        return await h.engine.runScript(parseScript(t), { finish: 'cancel', guard: o?.guard })
      } finally {
        if (h.doc.revision !== rev) stack.push(before)
        lots.now--
      }
    },
    select: (ids) => h.setSelection(ids),
    setProperties: () => 0,
    undo: (k) => {
      for (let i = 0; i < k && stack.length; i++) h.doc.load(stack.pop()!)
    },
    commands: () => h.engine.getCommands(),
    ucsName: () => 'World',
  }
  return { h, host, stack, lots }
}

const cfg = { provider: 'anthropic' as const, model: 'main-model', apiKey: 'test-key' }
const profiles: SubagentSetup = {
  profiles: ['fast'],
  resolve: (p) => (p === undefined ? { cfg, label: 'main-model' } : p === 'fast' ? { cfg: { ...cfg, model: 'fast-model' }, label: 'fast (fast-model)' } : { error: `No profile ${p}.` }),
}

function turnOptions(hh: AgentHost, extra: Partial<TurnOptions> = {}, setup: Partial<SubagentSetup> = {}) {
  const events: AgentEvent[] = []
  const o: TurnOptions = {
    cfg,
    host: hh,
    mode: 'auto',
    approve: async () => true,
    onEvent: (e) => events.push(e),
    subagents: createSubagents({ ...profiles, ...setup }),
    scheduler: createScheduler(),
    ...extra,
  }
  return { o, events }
}

/** Resultados de herramientas que recibió el agente principal en su última llamada. */
function lastResults(seen: Seen[]): Array<{ tool_use_id: string; content: string; is_error: boolean }> {
  const main = seen.filter((s) => s.thread === 'main').at(-1)!
  return main.messages.at(-1)!.content as Array<{ tool_use_id: string; content: string; is_error: boolean }>
}

afterEach(() => vi.unstubAllGlobals())

describe('sub-agentes', () => {
  it('hasta 3 en paralelo: las llamadas al modelo se cruzan, los lotes corren de a uno y vuelven resumen e ids', async () => {
    const tasks = ['plate A at 0,0', 'plate B at 200,0', 'plate C at 400,0']
    const { seen, flight } = fakeThreads({
      main: [answer(tasks.map((t, i) => delegate(`d${i}`, { task: t, ...(i === 1 ? { profile: 'fast' } : {}) }))), text('Three plates.')],
      [tasks[0]]: [answer([draw('a', 'RECTANGLE 0,0 @100,60')]), text('Plate A built.')],
      [tasks[1]]: [answer([draw('b', 'RECTANGLE 200,0 @100,60')]), text('Plate B built.')],
      [tasks[2]]: [answer([draw('c', 'RECTANGLE 400,0 @100,60')]), text('Plate C built.')],
    })
    const { h, host: hh, lots } = host()
    const { o, events } = turnOptions(hh)
    const r = await runAgentTurn([], 'three plates', o)
    expect(r.error).toBeUndefined()
    expect(h.doc.entities.filter((e) => e.type === 'RECTANGLE')).toHaveLength(3)
    expect(flight.most).toBe(3)
    expect(lots.most).toBe(1)
    // Cada sub-agente con su modelo: el perfil `fast` usa el suyo.
    expect(seen.filter((s) => s.thread === tasks[1]).map((s) => s.model)).toEqual(['fast-model', 'fast-model'])
    expect(seen.filter((s) => s.thread === tasks[0]).map((s) => s.model)).toEqual(['main-model', 'main-model'])
    // Los resultados vuelven en el orden de las llamadas, con el resumen y los ids; cuentan en el turno.
    const results = lastResults(seen)
    expect(results.map((x) => x.tool_use_id)).toEqual(['d0', 'd1', 'd2'])
    expect(results[1].content).toMatch(/^Sub-agent \d · fast \(fast-model\) finished \(2 model call\(s\), 220 tokens\)\.\nPlate B built\.\nCreated or changed \(1\): /)
    expect(r.touched).toHaveLength(3)
    expect(new Set(r.touched)).toEqual(new Set(h.doc.entities.map((e) => e.id)))
    // El panel recibe un hilo por sub-agente: inicio, eventos y fin.
    const starts = events.flatMap((e) => (e.kind === 'sub' && e.event.kind === 'start' ? [e.n] : []))
    expect(starts.sort()).toEqual([1, 2, 3])
    expect(events.filter((e) => e.kind === 'sub' && e.event.kind === 'end' && e.event.ok)).toHaveLength(3)
  })

  it(`más de ${MAX_SUBAGENTS} a la vez: el cuarto no arranca y el modelo se entera`, async () => {
    const { seen } = fakeThreads({ main: [answer(['a', 'b', 'c', 'd'].map((t) => delegate(t, { task: t }))), text('ok')] })
    const { host: hh } = host()
    const { o } = turnOptions(hh)
    await runAgentTurn([], 'four', o)
    expect(new Set(seen.filter((s) => s.thread !== 'main').map((s) => s.thread))).toEqual(new Set(['a', 'b', 'c']))
    const results = lastResults(seen)
    expect(results[3]).toMatchObject({ tool_use_id: 'd', is_error: true })
    expect(results[3].content).toContain('At most 3 sub-agents run at a time')
  })

  it('profundidad 1: un sub-agente no tiene delegate ni undo, y si igual delega recibe un error', async () => {
    const { seen } = fakeThreads({
      main: [answer([delegate('d', { task: 'nested' })]), text('ok')],
      nested: [answer([delegate('x', { task: 'deeper' })]), text('I could not delegate.')],
    })
    const { host: hh } = host()
    const { o } = turnOptions(hh)
    await runAgentTurn([], 'nest', o)
    expect(seen.some((s) => s.thread === 'deeper')).toBe(false)
    const sub = seen.filter((s) => s.thread === 'nested')
    expect(sub[0].tools).toEqual([...SUBAGENT_TOOLS])
    expect(sub[0].tools).not.toContain('delegate')
    expect(sub[0].tools).not.toContain('undo')
    expect(JSON.stringify(sub[1].messages.at(-1))).toContain('sub-agents cannot delegate')
    // El principal sí la tiene (y sólo cuando se le dan sub-agentes).
    expect(seen.find((s) => s.thread === 'main')!.tools).toEqual([...AGENT_TOOLS.map((t) => t.name), 'delegate'])
  })

  it('sin sub-agentes el catálogo es el de siempre (sin delegate) y una llamada a delegate es un error', async () => {
    const { seen } = fakeThreads({ main: [answer([delegate('d', { task: 'x' })]), text('ok')] })
    const { host: hh } = host()
    await runAgentTurn([], 'plain', { cfg, host: hh, mode: 'auto', approve: async () => true })
    expect(seen[0].tools).toEqual(AGENT_TOOLS.map((t) => t.name))
    expect(seen.some((s) => s.thread === 'x')).toBe(false)
    expect(JSON.stringify(seen[1].messages.at(-1))).toContain('sub-agents cannot delegate')
  })

  it('tools limita las herramientas del sub-agente; boxes le da sus cajas sin tocar las del principal', async () => {
    const { seen } = fakeThreads({
      main: [answer([delegate('d', { task: 'look', tools: ['get_drawing', 'query_objects'], boxes: [{ min: [0, 0, 0], max: [10, 10, 0] }] })]), text('ok')],
      look: [answer([call('g', 'get_drawing', {}), draw('r', 'LINE 0,0 1,1 ""')]), text('Looked.')],
    })
    const { h, host: hh } = host()
    const { o } = turnOptions(hh)
    await runAgentTurn([], 'look', o)
    const sub = seen.filter((s) => s.thread === 'look')
    expect(sub[0].tools).toEqual(['get_drawing', 'query_objects'])
    const results = JSON.stringify(sub[1].messages.at(-1))
    expect(results).toContain('B1')
    expect(results).toContain('The tool run_commands is not available to you.')
    expect(h.doc.entities).toHaveLength(0)
  })

  it('perfiles: uno desconocido no pasa el esquema; uno sin modelo devuelve por qué', async () => {
    const { seen } = fakeThreads({ main: [answer([delegate('a', { task: 'a', profile: 'nope' }), delegate('b', { task: 'b', profile: 'fast' })]), text('ok')] })
    const { host: hh } = host()
    const { o } = turnOptions(hh, {}, { resolve: (p) => (p === 'fast' ? { error: 'No key for Anthropic in this browser.' } : { cfg, label: 'x' }) })
    await runAgentTurn([], 'profiles', o)
    const [a, b] = lastResults(seen)
    expect(a.content).toContain('Invalid arguments for delegate')
    expect(b).toMatchObject({ content: 'No key for Anthropic in this browser.', is_error: true })
    expect(seen.filter((s) => s.thread !== 'main')).toHaveLength(0)
  })

  it('tope de pasos: el sub-agente se corta, su resultado lo dice y el principal sigue', async () => {
    const busy = Array.from({ length: 5 }, (_, i) => answer([call(`q${i}`, 'get_drawing', {})]))
    const { seen } = fakeThreads({ main: [answer([delegate('d', { task: 'busy' })]), text('ok')], busy })
    const { host: hh } = host()
    const { o } = turnOptions(hh, {}, { maxSteps: 2 })
    const r = await runAgentTurn([], 'busy', o)
    expect(seen.filter((s) => s.thread === 'busy')).toHaveLength(2)
    expect(lastResults(seen)[0]).toMatchObject({ is_error: true })
    expect(lastResults(seen)[0].content).toMatch(/^Sub-agent 1 · main-model stopped: .*2 .*\(2 model call\(s\)/)
    expect(r.error).toBeUndefined()
  })

  it('tope de tokens: el sub-agente se corta antes de correr lo que pidió en la llamada que lo pasó', async () => {
    const { seen } = fakeThreads({
      main: [answer([delegate('d', { task: 'big' })]), text('ok')],
      big: [answer([call('g', 'get_drawing', {})], usage(600, 50)), answer([draw('r', 'CIRCLE 0,0 5')], usage(900, 50)), text('never')],
    })
    const { h, host: hh } = host()
    const { o } = turnOptions(hh, {}, { maxTokens: 1000 })
    await runAgentTurn([], 'big', o)
    expect(seen.filter((s) => s.thread === 'big')).toHaveLength(2)
    expect(h.doc.entities).toHaveLength(0)
    expect(lastResults(seen)[0].content).toMatch(/^Sub-agent 1 · main-model stopped at its cap of 1,000 tokens \(2 model call\(s\), 1,600 tokens\)/)
  })

  it('Ask: las aprobaciones de varios sub-agentes van en cola, de a una y con quién las pide', async () => {
    fakeThreads({
      main: [answer([delegate('a', { task: 'left' }), delegate('b', { task: 'right' })]), text('ok')],
      left: [answer([draw('l', 'CIRCLE 0,0 5')]), text('Left.')],
      right: [answer([draw('r', 'CIRCLE 50,0 5')]), text('Right.')],
    })
    const { h, host: hh } = host()
    const asked: string[] = []
    const open = { now: 0, most: 0 }
    const approve = async (script: string, from?: string) => {
      open.most = Math.max(open.most, ++open.now)
      asked.push(`${from} ${script}`)
      await new Promise((r) => setTimeout(r, 10))
      open.now--
      return !script.includes('50,0')
    }
    const { o } = turnOptions(hh, { mode: 'ask', approve })
    await runAgentTurn([], 'two circles', o)
    expect(open.most).toBe(1)
    expect(asked.sort()).toEqual([expect.stringMatching(/^Sub-agent \d · main-model CIRCLE 0,0 5$/), expect.stringMatching(/^Sub-agent \d · main-model CIRCLE 50,0 5$/)])
    // El rechazado no corrió; el aprobado, sí.
    expect(h.doc.entities.map((e) => e.type)).toEqual(['CIRCLE'])
  })

  it('Stop se propaga: los sub-agentes no corren nada más y el turno queda detenido', async () => {
    fakeThreads({
      main: [answer([delegate('a', { task: 'one' }), delegate('b', { task: 'two' })]), text('never')],
      one: [answer([draw('x', 'CIRCLE 0,0 5')]), answer([draw('y', 'CIRCLE 0,0 6')])],
      two: [answer([draw('z', 'CIRCLE 50,0 5')]), answer([draw('w', 'CIRCLE 50,0 6')])],
    })
    const { h, host: hh } = host()
    const ctrl = new AbortController()
    let asks = 0
    // El usuario aprieta Stop mientras se le pregunta por el primer lote (como `stop()` del panel: corta y rechaza).
    const approve = async () => {
      asks++
      ctrl.abort()
      return false
    }
    const { o, events } = turnOptions(hh, { mode: 'ask', approve, signal: ctrl.signal })
    const r = await runAgentTurn([], 'stop me', o)
    expect(asks).toBe(1)
    expect(h.doc.entities).toHaveLength(0)
    expect(r.error?.cls).toBe('aborted')
    const ends = events.flatMap((e) => (e.kind === 'sub' && e.event.kind === 'end' ? [e.event] : []))
    expect(ends.map((e) => e.ok)).toEqual([false, false])
    expect(ends.every((e) => e.text.includes('Stopped by the user'))).toBe(true)
  })

  it('«Undo turn» revierte todo: lo del principal y lo de cada sub-agente queda en el mismo turno', async () => {
    fakeThreads({
      main: [answer([draw('m', 'RECTANGLE 0,0 @300,100'), delegate('a', { task: 'hole A' }), delegate('b', { task: 'hole B' })]), text('Done.')],
      'hole A': [answer([draw('a', 'CIRCLE 50,50 5')]), text('A.')],
      'hole B': [answer([draw('b', 'CIRCLE 250,50 5')]), text('B.')],
    })
    const { h, host: hh, stack } = host()
    await h.engine.runScript(parseScript('LINE 0,-10 300,-10 ""'), { finish: 'cancel' })
    const before = JSON.stringify(h.doc.toJSON())
    const mark = stack.length
    const { o } = turnOptions(hh)
    const r = await runAgentTurn([], 'plate with holes', o)
    expect(h.doc.entities.map((e) => e.type).sort()).toEqual(['CIRCLE', 'CIRCLE', 'LINE', 'RECTANGLE'])
    expect(stack.length - mark).toBe(3)
    expect(r.touched).toHaveLength(3)
    // Deshacer el turno (como `undoAgentTurn`: todo lo apilado desde que empezó) deja el dibujo como estaba.
    hh.undo(stack.length - mark)
    expect(JSON.stringify(h.doc.toJSON())).toBe(before)
  })
})
