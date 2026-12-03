import type { CommandGuard } from '../core/commands/CommandEngine'
import { parseScript } from '../core/commands/script'
import type { Command } from '../core/commands/types'

/**
 * Política de comandos sensibles del agente. `block`: el agente nunca los corre, ni con aprobación (el motor
 * los rechaza dentro del lote). `approve`: actúan fuera del dibujo (archivos, impresión, portapapeles) o lo vacían, así
 * que el panel siempre pide OK antes de correr el lote, también en *Auto*. Las claves son nombres de comando; los alias
 * se resuelven con el registro.
 */
export const SENSITIVE: Record<string, { level: 'block' | 'approve'; reason: string }> = {
  AGENT: { level: 'block', reason: 'it drives the agent itself' },
  COMPACT: { level: 'block', reason: 'it rewrites the agent conversation' },
  AGENTBOX: { level: 'block', reason: 'it is for the user; use set_context_boxes' },
  PROMPT: { level: 'block', reason: 'it starts another AI request' },
  TRACEBACK: { level: 'block', reason: 'it replays recorded sessions' },
  SCRIPT: { level: 'block', reason: 'it runs a script file, outside this policy' },
  LOGIN: { level: 'block', reason: 'it acts on the account' },
  CLOUD: { level: 'block', reason: 'it opens the cloud files' },
  OPENFOLDER: { level: 'block', reason: 'it opens a folder on this device' },
  OPTIONS: { level: 'block', reason: 'it changes the application settings' },
  NEW: { level: 'approve', reason: 'starts another drawing' },
  OPEN: { level: 'approve', reason: 'opens a file' },
  CLOSE: { level: 'approve', reason: 'closes the drawing' },
  SAVE: { level: 'approve', reason: 'writes a file' },
  EXPORT: { level: 'approve', reason: 'writes a file' },
  SOLIDEXPORT: { level: 'approve', reason: 'writes a file' },
  IMPORT: { level: 'approve', reason: 'reads a file' },
  PLOT: { level: 'approve', reason: 'prints or writes a file' },
  PUBLISH: { level: 'approve', reason: 'prints or writes files' },
  PURGE: { level: 'approve', reason: 'removes unused definitions for good' },
  TEMPLATE: { level: 'approve', reason: 'writes or loads a template' },
  IMAGE: { level: 'approve', reason: 'reads a file' },
  CUTCLIP: { level: 'approve', reason: 'uses the clipboard' },
  COPYCLIP: { level: 'approve', reason: 'uses the clipboard' },
  COPYBASE: { level: 'approve', reason: 'uses the clipboard' },
  PASTECLIP: { level: 'approve', reason: 'uses the clipboard' },
  PASTEORIG: { level: 'approve', reason: 'uses the clipboard' },
}

/** Una entrada del lote como nombre de comando: sin espacios, sin prefijos `-`, `_`, `.` o `'`, en mayúsculas. */
export const tokenName = (s: string): string => s.trim().replace(/^[-_.']+/, '').toUpperCase()

/** Nombre y alias (sin prefijos) → nombre del comando. */
export function commandIndex(commands: readonly Command[]): Map<string, string> {
  const index = new Map<string, string>()
  for (const c of commands) {
    for (const alias of c.aliases) index.set(tokenName(alias), c.name)
    index.set(tokenName(c.name), c.name)
  }
  return index
}

export interface ScriptPolicy {
  /** Comandos que el motor va a rechazar si el lote los llega a correr. */
  block: string[]
  /** Comandos que piden OK siempre. */
  approve: string[]
}

/**
 * Política de un lote, estática y por exceso: mira cada entrada (también las que serían valores o texto) resuelta por
 * nombre o alias. Así un alias o un prefijo no se escapan; a cambio, un texto que se llama como un comando sensible
 * también pide OK.
 */
export function scriptPolicy(script: string, commands: readonly Command[]): ScriptPolicy {
  const index = commandIndex(commands)
  const out: ScriptPolicy = { block: [], approve: [] }
  for (const input of parseScript(script)) {
    const token = tokenName(input)
    const name = index.get(token) ?? token
    const rule = SENSITIVE[name]
    if (rule && !out[rule.level].includes(name)) out[rule.level].push(name)
  }
  return out
}

/** Guarda del motor para los lotes del agente: rechaza los `block` con un mensaje que corta el lote. */
export const commandGuard = (): CommandGuard => (name) => {
  const rule = SENSITIVE[name]
  return rule?.level === 'block' ? `${name} is not allowed for the agent: ${rule.reason}.` : null
}

/** Línea de la tarjeta de aprobación para los comandos que siempre piden OK. */
export function sensitiveLine(approve: readonly string[]): string {
  const what = approve.map((name) => `${name} ${SENSITIVE[name]?.reason ?? 'acts outside the drawing'}`).join('; ')
  return `${what}. ${approve.length === 1 ? 'It always needs' : 'These commands always need'} your OK, also in Auto.`
}
