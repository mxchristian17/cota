import { describe, expect, it, vi } from 'vitest'

vi.mock('../core/io/idb', () => ({ idbGet: vi.fn(async () => null), idbSet: vi.fn(async () => undefined), idbDelete: vi.fn(async () => undefined) }))
// Un store del editor mínimo (zustand de verdad, para las suscripciones): el dibujo, la selección y el panel.
vi.mock('../store/store', async () => {
  const { create } = await import('zustand')
  return {
    useStore: create(() => ({
      email: null,
      doc: { revision: 0, entities: [], getEntity: () => undefined },
      selection: [] as string[],
      engine: { getCommands: () => [] },
      agentOverlay: null,
      setAgentPanel: vi.fn(),
      previewScript: vi.fn(async () => ({ kind: 'text', reason: 'no preview in this test' })),
    })),
  }
})
vi.mock('../ui/appWindow', () => ({ isPhone: () => false, mobileActive: () => false }))
vi.mock('../core/ui/phone', () => ({ agentVisible: () => false }))

const { useStore } = await import('../store/store')
const { useAgentStore, scriptingDeps, SCRIPT_BUSY_PENDING, SCRIPT_BUSY_TURN, SCRIPT_FROM } = await import('./agentStore')
const { holdViewports } = await import('../render/agentOverlay')
type Ev = import('./scriptingApi').ScriptEvent

const editor = () => useStore.getState() as unknown as { doc: { revision: number }; selection: string[]; setAgentPanel: ReturnType<typeof vi.fn> }
const bump = () => useStore.setState({ doc: { ...editor().doc, revision: editor().doc.revision + 1 } } as never)

describe('window.cota en la app: lo que usa del agente', () => {
  it('el dibujo abierto sin las cajas de contexto de la conversación, y el modo del agente', () => {
    const deps = scriptingDeps()
    const host = deps.host()
    expect(host.doc).toBe(useStore.getState().doc)
    expect(host.context).toBeUndefined()
    useAgentStore.getState().setSettings({ mode: 'auto' })
    expect(deps.mode()).toBe('auto')
    useAgentStore.getState().setSettings({ mode: 'ask' })
    expect(deps.mode()).toBe('ask')
  })

  it('no corre con un turno del agente en curso ni con una aprobación pendiente', () => {
    const deps = scriptingDeps()
    expect(deps.busy()).toBeNull()
    useAgentStore.setState({ running: true })
    expect(deps.busy()).toBe(SCRIPT_BUSY_TURN)
    useAgentStore.setState({ running: false, pending: { script: 'CIRCLE 0,0 1', resolve: () => {}, preview: null, line: null, sensitive: [] } })
    expect(deps.busy()).toBe(SCRIPT_BUSY_PENDING)
    useAgentStore.setState({ pending: null })
  })

  it('pide el OK en la tarjeta del panel (lo abre si no se ve) diciendo que lo pide un script de la página', async () => {
    const deps = scriptingDeps()
    const answer = deps.approve('CIRCLE 0,0 5')
    expect(editor().setAgentPanel).toHaveBeenCalledWith({ open: true })
    expect(useAgentStore.getState().pending).toMatchObject({ script: 'CIRCLE 0,0 5', from: SCRIPT_FROM })
    useAgentStore.getState().answer(true)
    await expect(answer).resolves.toBe(true)
    const no = deps.approve('CIRCLE 0,0 6')
    useAgentStore.getState().answer(false)
    await expect(no).resolves.toBe(false)
  })

  it('avisa los cambios del dibujo y de la selección, pero no los de la vista previa de Ask', () => {
    const seen: Ev[] = []
    const stop = scriptingDeps().watch!((e) => seen.push(e))
    bump()
    useStore.setState({ selection: ['a', 'b'] } as never)
    useStore.setState({ selection: ['a', 'b'] } as never) // la misma selección: no es un cambio
    // La vista previa corre sobre una copia: cambia y vuelve, sin avisar.
    holdViewports(true)
    bump()
    useStore.setState({ selection: ['tmp'] } as never)
    useStore.setState({ selection: ['a', 'b'] } as never)
    holdViewports(false)
    bump()
    expect(seen).toEqual([
      { type: 'change', revision: 1 },
      { type: 'selection', ids: ['a', 'b'] },
    ])
    bump()
    expect(seen.at(-1)).toEqual({ type: 'change', revision: 4 })
    stop()
    bump()
    expect(seen).toHaveLength(3)
  })
})
