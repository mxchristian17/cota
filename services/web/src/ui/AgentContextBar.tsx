import { addContextBox, useAgentStore } from '../agent/agentStore'
import { boxAround, boxText, makeBoxes } from '../agent/context'
import { useStore } from '../store/store'

/**
 * Cajas de contexto de la conversación: una ficha por caja (con su ✕), «Limit to selection» (una caja
 * alrededor de lo seleccionado, en lugar de las que hubiera) y «Clear». Sin cajas, el agente ve todo el dibujo.
 */
export function AgentContextBar() {
  const boxes = useAgentStore((s) => s.boxes)
  const setBoxes = useAgentStore((s) => s.setBoxes)
  const selection = useStore((s) => s.selection)
  const remove = (id: string) => {
    const rest = makeBoxes(boxes.filter((b) => b.id !== id))
    setBoxes(typeof rest === 'string' ? [] : rest)
  }
  return (
    <div className="agent-boxes" data-testid="agent-boxes">
      <span className="agent-boxes-label">{boxes.length ? 'Agent sees' : 'Agent sees the whole drawing'}</span>
      {boxes.map((b) => (
        <span key={b.id} className="agent-chip" title={boxText(b)} data-testid="agent-box-chip">
          {b.id}
          {b.name ? ` ${b.name}` : ''}
          <button className="agent-chip-x" aria-label={`Remove box ${b.id}`} onClick={() => remove(b.id)} data-testid="agent-box-remove">
            ×
          </button>
        </span>
      ))}
      <button
        className="btn btn-sm"
        disabled={!selection.length}
        title="Only what touches a box around the selected objects is shown to the agent (AGENTBOX adds more boxes)"
        onClick={() => addContextBox(boxAround(useStore.getState().doc, selection), true)}
        data-testid="agent-limit-selection"
      >
        Limit to selection
      </button>
      {boxes.length > 0 && (
        <button className="btn btn-sm" onClick={() => setBoxes([])} data-testid="agent-boxes-clear">
          Clear
        </button>
      )}
    </div>
  )
}
