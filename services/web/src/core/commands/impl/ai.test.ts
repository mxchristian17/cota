import { afterEach, describe, expect, it } from 'vitest'
import { makeEngine } from '../../../test/engineHarness'
import { parseScript } from '../script'
import { agentBridge, type AgentAction } from '../../agentBridge'

afterEach(() => agentBridge.set(null))

describe('PROMPT / AI', () => {
  it('abre el panel del agente con el pedido escrito', async () => {
    const calls: Array<[AgentAction, string | undefined]> = []
    agentBridge.set((a, text) => {
      calls.push([a, text])
      return true
    })
    const { engine } = makeEngine()
    await engine.runScript(parseScript('PROMPT " a plate with four holes " AI ""'), { finish: 'cancel' })
    expect(calls).toEqual([
      ['prompt', 'a plate with four holes'],
      ['prompt', ''],
    ])
  })

  it('sin panel (motor sin interfaz) lo avisa', async () => {
    const { engine } = makeEngine()
    const r = await engine.runScript(parseScript('PROMPT box'), { finish: 'cancel' })
    expect(r.transcript.join('\n')).toContain('The agent panel needs the drawing window.')
  })
})
