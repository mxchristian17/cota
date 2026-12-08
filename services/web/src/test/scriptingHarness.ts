import { makeEngine } from './engineHarness'
import { parseScript } from '../core/commands/script'
import type { DocumentData } from '../core/document/types'
import type { AgentHost } from '../agent/tools'
import type { ScriptEvent, ScriptingDeps } from '../agent/scriptingApi'

/**
 * `window.cota` sobre el motor de los tests: un AgentHost con una pila de deshacer de un paso por cambio,
 * como la app (un lote, un cambio de propiedades), y que avisa los cambios del dibujo como el store.
 */
export function scriptHost() {
  const h = makeEngine()
  const stack: DocumentData[] = []
  const lots = { now: 0, most: 0, scripts: [] as string[] }
  const changes = new Set<(e: ScriptEvent) => void>()
  /** Un paso de deshacer si `fn` cambió el dibujo, y el aviso del cambio. */
  const step = async <T>(fn: () => Promise<T> | T): Promise<T> => {
    const [before, rev] = [h.doc.toJSON(), h.doc.revision]
    try {
      return await fn()
    } finally {
      if (h.doc.revision !== rev) {
        stack.push(before)
        for (const emit of changes) emit({ type: 'change', revision: h.doc.revision })
      }
    }
  }
  const host: AgentHost = {
    doc: h.doc,
    runScript: (t, o) =>
      step(async () => {
        lots.most = Math.max(lots.most, ++lots.now)
        lots.scripts.push(t)
        try {
          // Un lote que tarda: si dos se cruzaran, se vería.
          await new Promise((r) => setTimeout(r, 2))
          return await h.engine.runScript(parseScript(t), { finish: 'cancel', guard: o?.guard })
        } finally {
          lots.now--
        }
      }),
    select: (ids) => h.setSelection(ids),
    setProperties: (ids, p) => {
      const list = ids.map((id) => h.doc.getEntity(id)).filter((e) => !!e)
      if (!list.length) return 0
      stack.push(h.doc.toJSON())
      for (const e of list) if (p.color) e.color = p.color
      h.doc.touch()
      for (const emit of changes) emit({ type: 'change', revision: h.doc.revision })
      return list.length
    },
    undo: (k) => {
      for (let i = 0; i < k && stack.length; i++) h.doc.load(stack.pop()!)
    },
    commands: () => h.engine.getCommands(),
    ucsName: () => 'World',
  }
  return { h, host, stack, lots, changes }
}

/** Dependencias de la API sobre `scriptHost`: *Auto* salvo que se pida otro modo, sin turno del agente en curso. */
export function scriptDeps(t: ReturnType<typeof scriptHost>, extra: Partial<ScriptingDeps> = {}): ScriptingDeps & { asked: string[] } {
  const asked: string[] = []
  return {
    host: () => t.host,
    mode: () => 'auto',
    approve: async (script) => (asked.push(script), true),
    busy: () => null,
    watch: (emit) => {
      t.changes.add(emit)
      return () => t.changes.delete(emit)
    },
    asked,
    ...extra,
  }
}
