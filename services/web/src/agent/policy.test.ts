import { describe, expect, it } from 'vitest'
import { makeEngine } from '../test/engineHarness'
import { parseScript } from '../core/commands/script'
import { SENSITIVE, commandGuard, commandIndex, scriptPolicy, sensitiveLine, tokenName } from './policy'

const commands = () => makeEngine().engine.getCommands()

describe('SENSITIVE', () => {
  it('names registered commands (CLOSE is reserved: it does not exist yet)', () => {
    const names = new Set(commands().map((c) => c.name))
    expect(Object.keys(SENSITIVE).filter((n) => n !== 'CLOSE' && !names.has(n))).toEqual([])
  })
})

describe('scriptPolicy', () => {
  it('resolves aliases and prefixes, once per command', () => {
    const p = scriptPolicy('-PU\nA\n*\nN\n_.qsave\nEXP\nx.dxf\nIM\nSCR\nAI\nOP\n', commands())
    expect(p.approve).toEqual(['PURGE', 'SAVE', 'EXPORT', 'IMAGE'])
    expect(p.block).toEqual(['SCRIPT', 'PROMPT', 'OPTIONS'])
    expect(commandIndex(commands()).get('SAVEAS')).toBe('SAVE')
  })

  it('leaves ordinary drawing batches alone', () => {
    expect(scriptPolicy('LINE\n0,0\n10,0\n""\nCIRCLE 5,5 2\n-LAYER\nM\nA\n""\n', commands())).toEqual({ block: [], approve: [] })
  })

  it('works without the registry for the canonical names', () => {
    expect(scriptPolicy('SAVE\nAGENT\n', [])).toEqual({ block: ['AGENT'], approve: ['SAVE'] })
  })
})

describe('commandGuard', () => {
  it('rejects only the blocked commands, with a message that stops the batch', () => {
    const guard = commandGuard()
    expect(guard('AGENT')).toMatch(/not allowed/)
    expect(guard('SAVE')).toBeNull()
    expect(guard('LINE')).toBeNull()
  })

  it('stops a batch in the engine, also by alias, and leaves the engine without a guard afterwards', async () => {
    const h = makeEngine()
    const r = await h.engine.runScript(parseScript('CIRCLE 0,0 5\nSCR\n'), { finish: 'cancel', guard: commandGuard() })
    expect(r.ok).toBe(false)
    expect(r.failedAt).toBe(3)
    expect(r.error).toMatch(/SCRIPT is not allowed for the agent/)
    expect(h.doc.entities).toHaveLength(1)
    const next = await h.engine.runScript(parseScript('OPTIONS\n'), { finish: 'cancel', timeoutMs: 200 })
    expect(next.error ?? '').not.toMatch(/not allowed/)
  })
})

describe('helpers', () => {
  it('normalizes tokens and writes the approval line', () => {
    expect(tokenName(" _.-'save ")).toBe('SAVE')
    expect(sensitiveLine(['SAVE'])).toBe('SAVE writes a file. It always needs your OK, also in Auto.')
    expect(sensitiveLine(['SAVE', 'PURGE'])).toMatch(/; PURGE removes .*\. These commands always need your OK, also in Auto\.$/)
  })
})
