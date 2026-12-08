import { useState } from 'react'
import type { FeedItem, ThreadItem } from '../agent/agentStore'
import { AgentMarkdown } from './agentMarkdown'

const STATUS: Record<ThreadItem['status'], string> = { running: 'working…', done: 'done', stopped: 'stopped' }

/** Un paso dentro del hilo: herramienta, texto del sub-agente o advertencias de la geometría. */
function Step({ f }: { f: FeedItem }) {
  if (f.kind === 'tool') return <div className={`agent-tool${f.isError ? ' agent-err' : ''}`}>{`${f.name} · ${f.summary}`}</div>
  if (f.kind === 'assistant') return <AgentMarkdown text={f.text} />
  if (f.kind === 'check')
    return (
      <div className="agent-check">
        {f.lines.map((l) => (
          <div key={l}>{l}</div>
        ))}
      </div>
    )
  return null
}

/**
 * Hilo plegable de un sub-agente: cerrado muestra quién es, la tarea y cómo va; abierto, cada paso y lo
 * que devolvió al agente principal.
 */
export function AgentThread({ item }: { item: ThreadItem }) {
  const [open, setOpen] = useState(false)
  const tools = item.items.filter((f) => f.kind === 'tool').length
  return (
    <div className={`agent-thread agent-thread-${item.status}`} data-testid="agent-thread">
      <button className="agent-thread-head" aria-expanded={open} onClick={() => setOpen(!open)} data-testid="agent-thread-toggle">
        <span aria-hidden="true">{open ? '▾' : '▸'}</span>
        <span className="agent-thread-label">{item.label}</span>
        <span className="muted" data-testid="agent-thread-status">
          {`${STATUS[item.status]} · ${tools} ${tools === 1 ? 'step' : 'steps'}`}
        </span>
      </button>
      <div className="agent-thread-task muted" title={item.task}>
        {item.task}
      </div>
      {open && (
        <div className="agent-thread-body" data-testid="agent-thread-body">
          {item.items.map((f, i) => (
            <Step key={i} f={f} />
          ))}
          {item.result && <div className="muted">{item.result}</div>}
        </div>
      )}
    </div>
  )
}
