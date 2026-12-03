import { beforeEach, describe, expect, it, vi } from 'vitest'

/** Escrituras de IndexedDB retenidas hasta que el test las suelta, para ver el orden. */
const writes: { key: string; value: unknown; done: () => void }[] = []
vi.mock('../core/io/idb', () => ({
  idbGet: vi.fn(async () => null),
  idbSet: vi.fn((key: string, value: unknown) => new Promise<void>((done) => writes.push({ key, value, done }))),
  idbDelete: vi.fn(async () => undefined),
}))

// Sin el editor ni el navegador: el borrado sólo depende de IndexedDB y del modo (navegador, sin cuenta).
vi.mock('../store/store', () => ({ useStore: { getState: () => ({ email: null }), subscribe: () => () => undefined } }))
vi.mock('../ui/appWindow', () => ({ isPhone: () => false }))

const { useAgentStore } = await import('./agentStore')

const conv = (id: string, title = id) => ({ id, title, updatedAt: 1, messages: [], context: 0 })
const ids = (list: unknown) => (list as { id: string }[]).map((c) => c.id)

describe('deleting an agent conversation in the browser', () => {
  beforeEach(() => {
    writes.length = 0
    useAgentStore.setState({ conversations: [conv('a'), conv('b')], currentId: 'a', running: false })
  })

  it('saves the deletion before taking it off the list, so a reload right after does not bring it back', async () => {
    const pending = useAgentStore.getState().deleteChat('a')
    await vi.waitFor(() => expect(writes).toHaveLength(1))
    expect(ids(writes[0].value)).toEqual(['b'])
    expect(ids(useAgentStore.getState().conversations)).toEqual(['a', 'b'])
    writes[0].done()
    await pending
    expect(ids(useAgentStore.getState().conversations)).toEqual(['b'])
    expect(useAgentStore.getState().currentId).toBeNull()
  })

  it('a save while the deletion is pending never writes the deleted conversation again', async () => {
    const pending = useAgentStore.getState().deleteChat('a')
    await vi.waitFor(() => expect(writes).toHaveLength(1))
    useAgentStore.getState().renameChat('b', 'Base plate')
    expect(writes).toHaveLength(2)
    expect(ids(writes[1].value)).toEqual(['b'])
    writes.forEach((w) => w.done())
    await pending
    expect(useAgentStore.getState().conversations).toEqual([conv('b', 'Base plate')])
  })
})
