import type { Vec3 } from './math'

/**
 * Puente entre los comandos (núcleo, sin UI) y el panel del agente: AGENT, COMPACT, PROMPT y AGENTBOX llaman acá y el panel,
 * al cargarse, registra quién atiende. Evita que el núcleo importe la interfaz.
 */
export type AgentAction = 'toggle' | 'compact' | 'prompt'
/** `text`: el pedido que PROMPT deja escrito en la caja del mensaje. */
type Handler = (a: AgentAction, text?: string) => boolean
let handler: Handler | null = null

/**
 * Cajas de contexto del agente (AGENTBOX): las agrega, las lista y las quita sobre la conversación abierta.
 * Cada método devuelve el texto que el comando muestra.
 */
export interface AgentBoxes {
  /** Caja de dos esquinas opuestas (con el mismo z, abarca en z todo el dibujo). */
  add(a: Vec3, b: Vec3): string
  /** Caja alrededor de esos objetos. */
  around(ids: string[]): string
  list(): string[]
  clear(): string
}
let boxes: AgentBoxes | null = null

export const agentBridge = {
  set(h: Handler | null): void {
    handler = h
  },
  setBoxes(b: AgentBoxes | null): void {
    boxes = b
  },
  /** null si no hay panel (p. ej. en los tests del motor). */
  boxes(): AgentBoxes | null {
    return boxes
  },
  /** false si no hay panel (p. ej. en los tests del motor). */
  call(a: AgentAction, text?: string): boolean {
    return handler ? handler(a, text) : false
  },
}
