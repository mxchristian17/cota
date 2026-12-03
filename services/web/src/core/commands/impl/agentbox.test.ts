import { afterEach, describe, expect, it } from 'vitest'
import { makeEngine } from '../../../test/engineHarness'
import { parseScript } from '../script'
import { agentBridge, type AgentBoxes } from '../../agentBridge'

/** Puente de mentira: anota lo que pide AGENTBOX. */
function fakeBoxes() {
  const calls: unknown[] = []
  const boxes: AgentBoxes = {
    add: (a, b) => (calls.push(['add', a, b]), 'added'),
    around: (ids) => (calls.push(['around', ids]), 'around'),
    list: () => (calls.push(['list']), []),
    clear: () => (calls.push(['clear']), 'cleared'),
  }
  agentBridge.setBoxes(boxes)
  return calls
}

const run = async (script: string, pre: string[] = []) => {
  const h = makeEngine()
  await h.engine.runScript(parseScript('CIRCLE 0,0 5'), { finish: 'cancel' })
  if (pre.length) h.setSelection(pre)
  const r = await h.engine.runScript(parseScript(script), { finish: 'cancel' })
  return { h, r, text: r.transcript.join('\n') }
}

describe('AGENTBOX', () => {
  afterEach(() => agentBridge.setBoxes(null))

  it('sin el panel del agente lo dice', async () => {
    expect((await run('AGENTBOX')).text).toContain('The agent panel needs the drawing window.')
  })

  it('dos esquinas suman una ventana; List, Clear y Selected van al panel', async () => {
    const calls = fakeBoxes()
    expect((await run('AGENTBOX 0,0 10,5')).text).toContain('added')
    expect((await run('AGENTBOX L')).text).toContain('No agent context boxes: the agent sees the whole drawing.')
    expect((await run('AGENTBOX C')).text).toContain('cleared')
    expect((await run('AGENTBOX S L ""')).text).toContain('around')
    expect(calls).toEqual([['add', [0, 0, 0], [10, 5, 0]], ['list'], ['clear'], ['around', ['e1']]])
  })

  it('Enter toma lo seleccionado antes del comando', async () => {
    const calls = fakeBoxes()
    await run('AGENTBOX ""', ['e1'])
    expect(calls).toEqual([['around', ['e1']]])
  })
})
