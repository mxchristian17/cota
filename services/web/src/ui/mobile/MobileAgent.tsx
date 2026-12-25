import { useEffect, useRef, useState } from 'react'
import { useAgentStore } from '../../agent/agentStore'
import { agentVisible } from '../../core/ui/phone'
import { useStore } from '../../store/store'
import { useRender } from '../../store/render'
import { PhoneAgent } from '../AgentPanel'

/** El agente entero en la vista de celular: a pantalla completa para escribir, y a media para ver el dibujo. */
export function MobileAgent() {
  const open = useStore((s) => agentVisible(s, true))
  // La vista de Render tapa el resto y tiene el suyo.
  const covered = useRender((s) => s.open)
  return open && !covered ? <Panel /> : null
}

/** Lo que deja libre el teclado: en iOS la página no se achica al abrirlo. */
function useFree(): { top: number; height: number } | null {
  const [free, setFree] = useState<{ top: number; height: number } | null>(null)
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const read = () => setFree({ top: vv.offsetTop, height: vv.height })
    read()
    for (const t of ['resize', 'scroll'] as const) vv.addEventListener(t, read)
    return () => {
      for (const t of ['resize', 'scroll'] as const) vv.removeEventListener(t, read)
    }
  }, [])
  return free
}

function Panel() {
  const [half, setHalf] = useState(false)
  const free = useFree()
  // Lo que se pregunta y lo que el agente muestra están en el dibujo: tiene que verse.
  const asking = useAgentStore((s) => !!s.pending)
  useEffect(() => {
    if (asking) setHalf(true)
  }, [asking])
  const selection = useStore((s) => s.selection)
  const before = useRef(selection)
  useEffect(() => {
    if (before.current !== selection && selection.length) setHalf(true)
    before.current = selection
  }, [selection])
  // Lo último (el permiso con sus botones, la respuesta) queda siempre a la vista: acá se desplaza el panel entero.
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const panel = box.current?.querySelector('.agent-panel')
    const feed = panel?.querySelector('.agent-feed')
    if (!panel || !feed) return
    const last = () => {
      const { feed: said, pending } = useAgentStore.getState()
      if ((said.length || pending) && !panel.querySelector('.agent-settings')) panel.scrollTop = panel.scrollHeight
    }
    const seen = new ResizeObserver(last)
    seen.observe(panel)
    seen.observe(feed)
    return () => seen.disconnect()
  }, [])
  return (
    <div
      ref={box}
      className={'m-agent' + (half ? ' half' : '')}
      style={half || !free ? undefined : free}
      onFocusCapture={(e) => e.target.matches('textarea, input') && setHalf(false)}
      data-testid="m-agent"
    >
      <PhoneAgent phone={{ half, setHalf }} />
    </div>
  )
}

/** Abre y cierra el agente; el punto avisa que está trabajando o que espera una respuesta. */
export function AgentButton({ className, children }: { className: string; children: React.ReactNode }) {
  const on = useStore((s) => agentVisible(s, true))
  const state = useAgentStore((s) => (s.pending ? 'asks' : s.running ? 'runs' : null))
  return (
    <button className={className + (on ? ' on' : '')} aria-label="Agent" aria-pressed={on} data-state={state ?? undefined} onClick={() => useStore.getState().setAgentPanel({ open: !on })} data-testid="m-agent-btn">
      {children}
    </button>
  )
}
