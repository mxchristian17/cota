import { useAgentStore, type FeedItem } from '../agent/agentStore'
import { summaryLines, usageLine, usageTitle } from '../agent/turns'
import { useStore } from '../store/store'

/**
 * Tarjeta de un turno del agente: qué creó, cambió y borró por tipo, las advertencias que quedan,
 * llamadas al modelo, tokens y duración (entrada y salida por separado en el título), "Show" (resalta lo tocado)
 * y "Undo turn" (el turno entero, un paso; deshabilitado con el motivo si el dibujo cambió después).
 */
export function AgentTurnCard({ item, index }: { item: Extract<FeedItem, { kind: 'turn' }>; index: number }) {
  const running = useAgentStore((s) => s.running)
  const showTurn = useAgentStore((s) => s.showTurn)
  const undoTurn = useAgentStore((s) => s.undoTurn)
  useStore((s) => s.version) // el motivo para no deshacer cambia con el dibujo
  const { turn, undo, undone } = item
  const blocker = undo && !undone ? (running ? 'Wait until the agent finishes.' : useStore.getState().agentTurnUndoBlocker(undo)) : null
  return (
    <div className="agent-turn" data-testid="agent-turn">
      <div className="agent-turn-head">
        <span className="agent-turn-title">Turn</span>
        <span className="muted" title={usageTitle(turn)} data-testid="agent-turn-usage">
          {usageLine(turn)}
        </span>
      </div>
      {summaryLines(turn).map((l) => (
        <div key={l} data-testid="agent-turn-line">
          {l}
        </div>
      ))}
      {turn.warnings.length > 0 && (
        <div className="agent-check" data-testid="agent-check">
          <div className="agent-check-title">Still to review at the end of the turn</div>
          {turn.warnings.map((l) => (
            <div key={l}>{l}</div>
          ))}
        </div>
      )}
      {(turn.touched.length > 0 || undo) && (
        <div className="agent-row agent-turn-actions">
          {turn.touched.length > 0 && !undone && (
            <button className="btn btn-sm" onClick={() => showTurn(turn.touched)} data-testid="agent-turn-show">
              Show
            </button>
          )}
          {undo && !undone && (
            <button className="btn btn-sm" disabled={!!blocker} title={blocker ?? 'Undo everything this turn did, in one step.'} onClick={() => undoTurn(index)} data-testid="agent-turn-undo">
              Undo turn
            </button>
          )}
        </div>
      )}
      {blocker && (
        <div className="muted agent-turn-why" data-testid="agent-turn-why">
          {blocker}
        </div>
      )}
      {undone && (
        <div className="muted" data-testid="agent-turn-undone">
          Turn undone: the drawing is back to how it was before it.
        </div>
      )}
    </div>
  )
}
