/**
 * Dónde guarda el panel del agente sus ajustes y keys en el navegador. Los usa también el runner de la eval
 * (`tools/agent-eval/`) para preparar un perfil temporal con la key y la decisión de guardarla ya tomadas.
 */
export const AGENT_STORAGE = {
  /** localStorage: proveedor, modelo, base URL y modo (JSON). */
  settings: 'cota.agent.settings',
  /** localStorage: si la key se recuerda (`"remember"`) o vive sólo en memoria (`"session"`). */
  keyDecision: 'cota.agent.keyDecision',
  /** localStorage: el aviso de privacidad del panel ya se leyó (`true`). */
  privacy: 'cota.agent.privacy',
  /** IndexedDB (`core/io/idb.ts`): keys recordadas por proveedor. */
  keys: 'agent.keys',
  /** IndexedDB: conversaciones del modo navegador. */
  conversations: 'agent.conversations',
} as const
