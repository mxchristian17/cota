import { describe, expect, it } from 'vitest'
import '../render/csg'
import { makeEngine } from '../test/engineHarness'
import { parseScript } from '../core/commands/script'
import { approxTokens } from './context'
import { SYSTEM_PROMPT } from './systemPrompt'
import { AGENT_TOOLS, compact, runTool, type AgentHost } from './tools'

/**
 * Medición offline de tokens de un turno de edición de un sólido, antes (descripción por geometría: el JSON
 * de `describe_object` y reconstruir el sólido con `run_commands`) y después (`describe_object` por parámetros y
 * `set_params`). Los tokens se estiman como en la evaluación (`approxTokens`, 4 caracteres por token). La línea de base
 * en vivo (con modelos y keys) queda para la corrida local de la evaluación.
 */

interface Call {
  name: string
  /** Función: argumentos que dependen de lo que pasó antes (el id del sólido reconstruido). */
  args: Record<string, unknown> | (() => Record<string, unknown>)
}
/** Un paso = una respuesta del modelo con sus llamadas (en paralelo). La respuesta final de texto es igual en los dos. */
type Steps = Call[][]

interface Scenario {
  id: string
  seed: string
  /** Lo que pide el usuario. */
  prompt: string
  /** Llamadas propias del caso, antes (reconstruir) y después (`set_params`). */
  before: (id: string) => Steps
  after: (id: string) => Steps
}

/**
 * Flujo típico, con las reglas del system prompt: encontrar el objeto, leer la guía de los comandos que no usó en la
 * conversación y verificar las medidas antes de terminar. Antes, el sólido se reconstruía (FILLETEDGE y compañía, con
 * su guía) y el resultado de `run_commands` no trae medidas (`measure`); después, `set_params` no necesita guía y
 * devuelve el nodo con sus valores nuevos.
 */
function flow(sc: Scenario, baseline: boolean, id: string, last: () => string): Steps {
  const own = (baseline ? sc.before : sc.after)(id)
  const find: Call[] = [{ name: 'query_objects', args: {} }]
  if (!baseline) return [find, ...own]
  return [find, [...own[0], { name: 'read_doc', args: { id: 'solids-3d' } }], ...own.slice(1), [{ name: 'measure', args: () => ({ ids: [last()] }) }]]
}

const PLATE = ['BOX 0,0,0 100,60,0 20', 'CYLINDER 50,30,0 10 20', 'SUBTRACT 1,1,1 "" L ""', 'FILLETEDGE R 5 50,0,20 "" ""'].join('\n')
/** Placa con dos colisos (perfil con arcos teselados) extruida 10. */
const SLOTTED = 'PLINE 0,0 120,0 120,20 A 120,40 L 0,40 A 0,20 CL\nEXTRUDE L "" 10'

const SCENARIOS: Scenario[] = [
  {
    id: 'plate: hole Ø16, thickness 25',
    prompt: 'Make the hole in the plate 16 mm in diameter and the plate 25 mm thick, with the hole still going through. Keep the rounded edge.',
    seed: PLATE,
    before: (id) => [
      [{ name: 'describe_object', args: { ids: [id] } }],
      [
        { name: 'select', args: { ids: [id] } },
        { name: 'run_commands', args: { script: 'ERASE\nBOX 0,0,0 100,60,0 25\nCYLINDER 50,30,0 8 25\nSUBTRACT 1,1,1 "" L ""\nFILLETEDGE R 5 50,0,25 "" ""' } },
      ],
    ],
    after: (id) => [
      [{ name: 'describe_object', args: { ids: [id] } }],
      [
        { name: 'set_params', args: { id, path: '0.1.radius', value: 8 } },
        { name: 'set_params', args: { id, path: '0.0.height', value: 25 } },
        { name: 'set_params', args: { id, path: '0.1.height', value: 25 } },
      ],
    ],
  },
  {
    id: 'block: fillet R2 → R4',
    prompt: 'The rounded edge of the block is R2: make it R4.',
    seed: 'BOX 0,0,0 80,40,0 10\nFILLETEDGE R 2 40,0,10 "" ""',
    before: (id) => [
      [{ name: 'describe_object', args: { ids: [id] } }],
      [
        { name: 'select', args: { ids: [id] } },
        { name: 'run_commands', args: { script: 'ERASE\nBOX 0,0,0 80,40,0 10\nFILLETEDGE R 4 40,0,10 "" ""' } },
      ],
    ],
    after: (id) => [[{ name: 'describe_object', args: { ids: [id] } }], [{ name: 'set_params', args: { id, path: 'radius', value: 4 } }]],
  },
  {
    id: 'slotted extrusion: height 10 → 15',
    prompt: 'Make the slotted plate 15 mm thick.',
    seed: SLOTTED,
    before: (id) => [
      [{ name: 'describe_object', args: { ids: [id] } }],
      [
        { name: 'select', args: { ids: [id] } },
        { name: 'run_commands', args: { script: 'ERASE\nPLINE 0,0 120,0 120,20 A 120,40 L 0,40 A 0,20 CL\nEXTRUDE L "" 15' } },
      ],
    ],
    after: (id) => [[{ name: 'describe_object', args: { ids: [id] } }], [{ name: 'set_params', args: { id, path: 'height', value: 15 } }]],
  },
]

/** Tokens fijos de cada llamada al modelo: system prompt y catálogo de herramientas (la base, sin las de la edición por parámetros). */
const PARAM_TOOLS = new Set(['set_params', 'pick_edges'])
const fixed = (withParams: boolean): number => {
  const prompt = withParams ? SYSTEM_PROMPT : SYSTEM_PROMPT.split('\n').filter((l) => !/set_params|pick_edges|history, one node|its path \(|root, "0\.1|like run_commands\.|type at FILLETEDGE|erase and rebuild/.test(l)).join('\n')
  return approxTokens(prompt) + approxTokens(JSON.stringify(AGENT_TOOLS.filter((t) => withParams || !PARAM_TOOLS.has(t.name))))
}
/** La guía de sólidos como era antes de la edición por parámetros (sin pick_edges ni set_params). */
const OLD_GUIDE_FILLET = 'FILLETEDGE / CHAMFEREDGE round or bevel solid edges: they need edge picks, so prefer building rounded shapes from\nprofiles. SLICE cuts a solid with a plane.\n\n'
const baselineGuide = (text: string): string => text.replace(/FILLETEDGE \/ CHAMFEREDGE round[\s\S]*?(?=Points in 3D)/, OLD_GUIDE_FILLET)

interface Measure {
  /** Tokens de las herramientas: argumentos que escribe el modelo y resultados que lee. */
  io: number
  /** Estimado del turno: cada llamada al modelo manda de nuevo lo fijo, el pedido y todo lo anterior. */
  turn: number
}

async function measure(sc: Scenario, baseline: boolean): Promise<Measure> {
  const h = makeEngine()
  await h.engine.runScript(parseScript(sc.seed), { finish: 'cancel' })
  const id = h.doc.entities.at(-1)!.id
  const host: AgentHost = {
    doc: h.doc,
    runScript: (t, o) => h.engine.runScript(parseScript(t), { finish: 'cancel', guard: o?.guard }),
    select: (ids) => h.setSelection(ids),
    setProperties: () => 0,
    undo: () => {},
    commands: () => h.engine.getCommands(),
    ucsName: () => 'World',
  }
  const base = fixed(!baseline) + approxTokens(sc.prompt)
  let [history, turn] = [0, 0]
  for (const step of flow(sc, baseline, id, () => h.doc.entities.at(-1)!.id)) {
    turn += base + history
    for (const c of step) {
      const args = typeof c.args === 'function' ? c.args() : c.args
      const e = h.doc.getEntity(id)
      // La base describía los sólidos por su JSON (geometría) y leía la guía sin la parte paramétrica.
      let text = baseline && c.name === 'describe_object' && e ? compact(e) : (await runTool(host, c.name, args)).text
      if (baseline && c.name === 'read_doc') text = baselineGuide(text)
      expect(text).not.toMatch(/^(Invalid arguments|Unknown tool|set_params failed)/)
      const out = approxTokens(JSON.stringify(args))
      turn += out
      history += out + approxTokens(text)
    }
  }
  // La respuesta final: una llamada más con todo el historial (su texto es igual en los dos y no cuenta).
  turn += base + history
  return { io: history, turn }
}

const pct = (before: number, after: number): number => Math.round((1 - after / before) * 100)

describe('tokens de un turno de edición de un sólido', () => {
  it('por parámetros: ≥30 % menos tokens de herramientas en cada caso y menos tokens por turno (flujo típico)', async () => {
    const rows: string[] = []
    let [ioB, ioA, turnB, turnA] = [0, 0, 0, 0]
    for (const sc of SCENARIOS) {
      const b = await measure(sc, true)
      const a = await measure(sc, false)
      rows.push(`${sc.id}: tools ${b.io} → ${a.io} (−${pct(b.io, a.io)} %), turn ${b.turn} → ${a.turn} (−${pct(b.turn, a.turn)} %)`)
      expect(pct(b.io, a.io)).toBeGreaterThanOrEqual(30)
      // El turno lo domina lo fijo de cada llamada (system prompt y catálogo): offline se exige que baje; el ≥30 % por
      // turno se mide en vivo contra la línea de base de la evaluación.
      expect(pct(b.turn, a.turn)).toBeGreaterThanOrEqual(15)
      ;[ioB, ioA, turnB, turnA] = [ioB + b.io, ioA + a.io, turnB + b.turn, turnA + a.turn]
    }
    rows.push(`total: tools ${ioB} → ${ioA} (−${pct(ioB, ioA)} %), turn ${turnB} → ${turnA} (−${pct(turnB, turnA)} %)`)
    rows.push(`fixed per model call (system prompt + tools): ${fixed(false)} → ${fixed(true)}`)
    if (process.env.PARAM_TOKENS) console.log(rows.join('\n'))
    expect(pct(ioB, ioA)).toBeGreaterThanOrEqual(30)
    expect(pct(turnB, turnA)).toBeGreaterThanOrEqual(20)
  })
})
