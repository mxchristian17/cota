/**
 * Puente entre los comandos (núcleo, sin UI) y el panel del agente: AGENT, COMPACT y PROMPT llaman acá y el panel,
 * al cargarse, registra quién atiende. Evita que el núcleo importe la interfaz.
 */
export type AgentAction = 'toggle' | 'compact' | 'prompt'
/** `text`: el pedido que PROMPT deja escrito en la caja del mensaje. */
type Handler = (a: AgentAction, text?: string) => boolean
let handler: Handler | null = null

export const agentBridge = {
  set(h: Handler | null): void {
    handler = h
  },
  /** false si no hay panel (p. ej. en los tests del motor). */
  call(a: AgentAction, text?: string): boolean {
    return handler ? handler(a, text) : false
  },
}
