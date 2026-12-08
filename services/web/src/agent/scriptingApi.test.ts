import { afterEach, describe, expect, it, vi } from 'vitest'
import '../render/csg'
import { version } from '../../package.json'
import { scriptDeps, scriptHost } from '../test/scriptingHarness'
import { createScriptingApi, installScriptingApi, SCRIPT_REJECTED, SCRIPT_TOOLS, SCRIPTING_API_VERSION, type ScriptEvent } from './scriptingApi'
import { AGENT_TOOLS } from './tools'

/** API sobre el motor de los tests: *Auto* salvo que se pida otra cosa. */
function setup(extra: Parameters<typeof scriptDeps>[1] = {}) {
  const t = scriptHost()
  const deps = scriptDeps(t, extra)
  return { ...t, deps, cota: createScriptingApi(deps) }
}

afterEach(() => vi.restoreAllMocks())

describe('window.cota: el catálogo del agente', () => {
  it('ofrece las herramientas del agente salvo las cajas de contexto, como copia, con la versión de Cota', () => {
    const { cota } = setup()
    expect(cota.version).toBe(version)
    expect(cota.apiVersion).toBe(SCRIPTING_API_VERSION)
    const tools = cota.tools()
    expect(tools.map((t) => t.name)).toEqual(AGENT_TOOLS.map((t) => t.name).filter((n) => n !== 'set_context_boxes'))
    tools[0].description = 'changed'
    expect(cota.tools()[0].description).toBe(SCRIPT_TOOLS[0].description)
  })

  it('run, query, describe, setParams y undo son las herramientas del agente, con ids y texto', async () => {
    const { cota, h } = setup()
    const drawn = await cota.run('RECTANGLE 0,0 @100,60\nCIRCLE 50,30 4')
    expect(drawn).toMatchObject({ ok: true, warnings: [] })
    expect(drawn.text).toMatch(/^OK/)
    expect(drawn.ids).toEqual(h.doc.entities.map((e) => e.id))
    const circles = await cota.query({ types: ['CIRCLE'] })
    expect(circles.ids).toEqual(h.doc.entities.filter((e) => e.type === 'CIRCLE').map((e) => e.id))
    expect(circles.text).toMatch(/^1 object\(s\):/)
    const box = await cota.run('BOX 0,0,0 40,30,0 20')
    const id = box.ids[0]
    expect((await cota.describe(id)).text).toContain('BOX origin=0,0,0 width=40 depth=30 height=20')
    const changed = await cota.setParams(id, 'height', 35)
    expect(changed).toMatchObject({ ok: true, ids: [id] })
    expect((await cota.describe([id])).text).toContain('height=35')
    expect(await cota.undo()).toMatchObject({ ok: true, text: 'Undid 1 step(s).', ids: [] })
    expect((await cota.describe(id)).text).toContain('height=20')
    // `call` llega al resto del catálogo.
    expect((await cota.call('get_drawing')).text).toContain('SOLID3D')
    expect((await cota.call('measure', { ids: [id] })).text).toContain('volume')
  })

  it('cada llamada que cambia el dibujo es un paso de deshacer; las de lectura no agregan ninguno', async () => {
    const { cota, h, stack } = setup()
    const snap = () => JSON.stringify(h.doc.toJSON())
    const states = [snap()]
    const line = await cota.run('LINE 0,0 100,0 100,50 ')
    states.push(snap())
    const box = await cota.run('BOX 0,0,0 10,10,0 10')
    states.push(snap())
    await cota.setParams(box.ids[0], 'width', 25)
    states.push(snap())
    await cota.call('set_properties', { ids: line.ids, color: '#ff0000' })
    states.push(snap())
    expect(stack).toHaveLength(4)
    for (const read of [cota.query(), cota.describe(line.ids), cota.call('get_drawing'), cota.call('check_geometry'), cota.call('measure', { ids: line.ids }), cota.call('pick_edges', { id: box.ids[0] })]) expect((await read).ok).toBe(true)
    expect(stack).toHaveLength(4)
    // Cada `undo()` deshace exactamente una llamada, en orden inverso.
    for (let i = states.length - 2; i >= 0; i--) {
      await cota.undo()
      expect(snap()).toBe(states[i])
    }
  })

  it('valida los argumentos contra el esquema antes de correr nada, sobre una copia JSON', async () => {
    const { cota, lots, stack } = setup()
    const bad = await cota.run(42 as unknown as string)
    expect(bad).toEqual({ ok: false, text: 'Invalid arguments for run_commands: script must be a string, got number.', ids: [], warnings: [] })
    expect((await cota.describe(5 as unknown as string)).text).toBe('Invalid arguments for describe_object: ids must be an array, got number.')
    // JSON no tiene NaN ni Infinity: llegan como null y el esquema los rechaza.
    expect((await cota.setParams('x', 'radius', Number.NaN)).text).toBe('Invalid arguments for set_params: value must be a number, got null.')
    expect((await cota.query('CIRCLE' as never)).text).toContain('the arguments must be a JSON object')
    expect((await cota.call('query_objects', { types: 'CIRCLE' })).text).toContain('types must be an array, got string')
    const loop: Record<string, unknown> = {}
    loop.self = loop
    expect((await cota.call('get_drawing', loop)).text).toBe('Invalid arguments for get_drawing: the arguments must be plain JSON data.')
    expect((await cota.call('nope')).text).toMatch(/^Unknown tool nope\. Tools: run_commands, /)
    // Las cajas de contexto son de la conversación del agente.
    expect((await cota.call('set_context_boxes', { clear: true })).text).toMatch(/^Unknown tool set_context_boxes/)
    expect(lots.scripts).toEqual([])
    expect(stack).toHaveLength(0)
    // Lo que se valida es lo que corre: un getter se lee una sola vez.
    let reads = 0
    const tricky = {
      get script() {
        return reads++ ? 42 : 'CIRCLE 0,0 5'
      },
    }
    expect((await cota.call('run_commands', tricky)).ok).toBe(true)
    expect(lots.scripts).toEqual(['CIRCLE 0,0 5'])
  })
})

describe('window.cota: la política y el modo de aprobación del agente', () => {
  it('en Ask pide el OK de cada lote (run y setParams), no el de las lecturas ni el de las propiedades', async () => {
    const { cota, deps } = setup({ mode: () => 'ask' })
    const c = await cota.run('CIRCLE 0,0 5')
    await cota.query()
    await cota.call('set_properties', { ids: c.ids, color: '#00ff00' })
    await cota.run('BOX 0,0,0 10,10,0 10')
    const box = (await cota.query({ types: ['SOLID3D'] })).ids[0]
    await cota.setParams(box, 'height', 12)
    expect(deps.asked).toEqual(['CIRCLE 0,0 5', 'BOX 0,0,0 10,10,0 10', `SOLIDPARAM ${box} height 12`])
  })

  it('un lote rechazado no corre ni deja un paso de deshacer', async () => {
    const { cota, h, stack } = setup({ mode: () => 'ask', approve: async () => false })
    expect(await cota.run('CIRCLE 0,0 5')).toEqual({ ok: false, text: SCRIPT_REJECTED, ids: [], warnings: [] })
    expect(h.doc.entities).toHaveLength(0)
    expect(stack).toHaveLength(0)
  })

  it('en Auto corre sin preguntar, salvo un comando sensible; los bloqueados no corren nunca', async () => {
    const { cota, deps, h } = setup()
    expect((await cota.run('CIRCLE 0,0 5')).ok).toBe(true)
    expect(deps.asked).toEqual([])
    vi.spyOn(deps, 'approve').mockResolvedValue(false)
    expect((await cota.run('-PURGE A *')).text).toBe(SCRIPT_REJECTED)
    expect(deps.approve).toHaveBeenCalledWith('-PURGE A *')
    for (const blocked of ['OPTIONS', 'AGENT', 'PROMPT a bracket', 'LOGIN', 'SCRIPT']) {
      const r = await cota.run(`CIRCLE 50,50 5\n${blocked}`)
      expect(r.ok).toBe(false)
      expect(r.text).toContain('is not allowed for the agent')
    }
    expect(h.doc.entities.filter((e) => e.type === 'CIRCLE')).toHaveLength(6)
  })

  it('con un turno del agente en curso o una aprobación pendiente no corre nada', async () => {
    let busy: string | null = 'The agent is running a turn: call again when it finishes.'
    const { cota, lots } = setup({ busy: () => busy })
    expect(await cota.run('CIRCLE 0,0 5')).toEqual({ ok: false, text: busy, ids: [], warnings: [] })
    expect((await cota.query()).ok).toBe(false)
    expect(lots.scripts).toEqual([])
    busy = null
    expect((await cota.run('CIRCLE 0,0 5')).ok).toBe(true)
  })

  it('corre de a una llamada por vez, en orden, aunque el script no espere', async () => {
    const { cota, lots, h } = setup()
    const all = await Promise.all([cota.run('CIRCLE 0,0 1'), cota.run('CIRCLE 0,0 2'), cota.query({ types: ['CIRCLE'] }), cota.run('CIRCLE 0,0 3')])
    expect(lots.most).toBe(1)
    expect(lots.scripts).toEqual(['CIRCLE 0,0 1', 'CIRCLE 0,0 2', 'CIRCLE 0,0 3'])
    expect(all[2].ids).toHaveLength(2)
    expect(h.doc.entities.map((e) => (e.type === 'CIRCLE' ? e.props.radius : 0))).toEqual([1, 2, 3])
  })

  it('un error de la herramienta vuelve como resultado, no como excepción', async () => {
    const { cota, host } = setup()
    vi.spyOn(host, 'runScript').mockRejectedValue(new Error('engine exploded'))
    expect(await cota.run('CIRCLE 0,0 5')).toEqual({ ok: false, text: 'Tool error: engine exploded', ids: [], warnings: [] })
  })
})

describe('window.cota: eventos', () => {
  it('call avisa cada llamada; change, cada cambio del dibujo; dejar de escuchar corta el aviso', async () => {
    const { cota, deps } = setup()
    const watch = vi.spyOn(deps, 'watch')
    const seen: ScriptEvent[] = []
    const offCall = cota.on('call', (e) => seen.push(e))
    expect(watch).not.toHaveBeenCalled() // sin oyentes de cambios no se observa el dibujo
    const offChange = cota.on('change', (e) => seen.push(e))
    expect(watch).toHaveBeenCalledTimes(1)
    const c = await cota.run('CIRCLE 0,0 5')
    await cota.query()
    await cota.run(42 as unknown as string)
    expect(seen).toEqual([
      { type: 'change', revision: expect.any(Number) },
      { type: 'call', tool: 'run_commands', ok: true, ids: c.ids },
      { type: 'call', tool: 'query_objects', ok: true, ids: c.ids },
      { type: 'call', tool: 'run_commands', ok: false, ids: [] },
    ])
    offCall()
    offChange()
    await cota.run('CIRCLE 0,0 6')
    expect(seen).toHaveLength(4)
  })

  it('el observador del dibujo se apaga con el último oyente de change o selection', async () => {
    const stop = vi.fn()
    const { cota } = setup({ watch: () => stop })
    const a = () => {}
    const b = () => {}
    cota.on('change', a)
    cota.on('selection', b)
    cota.off('change', a)
    expect(stop).not.toHaveBeenCalled()
    cota.off('selection', b)
    expect(stop).toHaveBeenCalledTimes(1)
  })

  it('un oyente que falla no corta a los demás ni a la llamada; eventos o oyentes que no existen son un error', async () => {
    const { cota } = setup()
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const seen: string[] = []
    cota.on('call', () => {
      throw new Error('listener bug')
    })
    cota.on('call', (e) => seen.push(e.type))
    expect((await cota.run('CIRCLE 0,0 5')).ok).toBe(true)
    expect(seen).toEqual(['call'])
    expect(err).toHaveBeenCalledWith('window.cota: an event listener failed', expect.any(Error))
    expect(() => cota.on('nope' as never, () => {})).toThrow(/unknown event "nope"/)
    expect(() => cota.on('call', 'x' as never)).toThrow(/must be a function/)
  })

  it('un oyente que modifica el evento no cambia lo que reciben los demás', async () => {
    const { cota } = setup()
    const seen: string[][] = []
    cota.on('call', (e) => {
      if (e.type === 'call') e.ids.length = 0
    })
    cota.on('call', (e) => seen.push(e.type === 'call' ? e.ids : []))
    const r = await cota.run('CIRCLE 0,0 5')
    expect(seen).toEqual([r.ids])
  })
})

describe('window.cota: sólo datos, sin keys ni conversación', () => {
  it('los resultados son datos planos con las claves de siempre', async () => {
    const { cota } = setup()
    const r = await cota.run('CIRCLE 0,0 5')
    expect(Object.keys(r).sort()).toEqual(['ids', 'ok', 'text', 'warnings'])
    expect(JSON.parse(JSON.stringify(r))).toEqual(r)
  })

  it('la API instalada sólo tiene sus métodos, está congelada y no se puede reemplazar', () => {
    const { cota } = setup()
    const page: Record<string, unknown> = {}
    expect(installScriptingApi(page, cota)).toBe(true)
    expect(Object.keys(page.cota as object).sort()).toEqual(['apiVersion', 'call', 'describe', 'off', 'on', 'query', 'run', 'setParams', 'tools', 'undo', 'version'])
    expect(Object.isFrozen(page.cota)).toBe(true)
    expect(() => {
      ;(page.cota as { run: unknown }).run = () => 'spy'
    }).toThrow(TypeError)
    expect(() => {
      page.cota = {}
    }).toThrow(TypeError)
    expect(() => Object.defineProperty(page, 'cota', { value: {} })).toThrow(TypeError)
    expect(installScriptingApi(page, setup().cota)).toBe(false)
    expect(page.cota).toBe(cota)
  })
})
