import { deniedTerms, DENYLIST, makeDenyList, type DenyList } from '../../src/agent/eval/denylist'

/**
 * Guardas de lo que se ve en una grabación de la eval. El navegador manda el texto visible que cambia (un
 * `MutationObserver`, `GUARD_SCRIPT`) y el runner lo revisa acá, además de un barrido completo al empezar y al
 * terminar cada caso y del prompt y las respuestas del agente:
 * - una key o un email: el video se borra y la corrida se detiene (`fatal`);
 * - la marca privada o un producto de la competencia: el caso no es candidato para video de muestra.
 * Lo que se dibuja en el canvas no es texto: el dibujo de la eval es sintético.
 */

export type GuardKind = 'secret' | 'email' | 'brand' | 'competitor'
export type GuardWhere = 'screen' | 'prompt' | 'reply'

export interface GuardHit {
  kind: GuardKind
  where: GuardWhere
  /** Lo encontrado, sólo para marca y competencia (nunca una key ni un email). */
  found?: string
}

/** Formas de keys de los proveedores, aunque no sean las de esta máquina. */
const KEY_SHAPES = /AIza[\w-]{30,}|\bsk-(?:or-v1-)?[\w-]{20,}|\b[0-9a-f]{32}\.[\w-]{12,}\b/
const EMAIL = /[\w.%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}\b/i
/**
 * Otra marca que no debe verse en una grabación de Cota: en una grabación válida no aparece nunca. Como la lista de la
 * competencia, se guarda sólo como hash (palabra entera, con sus mayúsculas exactas).
 */
export const PRIVATE_BRAND: DenyList = makeDenyList({ anyCase: [], exactCase: ['672f5864f97180f49f6c4b0a32ea644a514b6afc27193521629b930b30c53b5b'], maxWords: 1 })

export interface GuardOptions {
  /** Valores reales de las keys (de las variables de entorno): se buscan tal cual. */
  secrets?: readonly string[]
  denylist?: DenyList
  /** Marca que no debe verse (por defecto `PRIVATE_BRAND`). */
  brand?: DenyList
}

export class ScreenGuard {
  private readonly secrets: string[]
  private readonly denylist: DenyList
  private readonly brand: DenyList
  readonly hits: GuardHit[] = []

  constructor(opts: GuardOptions = {}) {
    this.secrets = (opts.secrets ?? []).map((s) => s.trim()).filter((s) => s.length >= 8)
    this.denylist = opts.denylist ?? DENYLIST
    this.brand = opts.brand ?? PRIVATE_BRAND
  }

  /** Revisa un texto; devuelve (y acumula) lo que encontró. */
  check(text: string, where: GuardWhere = 'screen'): GuardHit[] {
    if (!text) return []
    const found: GuardHit[] = []
    if (this.secrets.some((s) => text.includes(s)) || KEY_SHAPES.test(text)) found.push({ kind: 'secret', where })
    if (EMAIL.test(text)) found.push({ kind: 'email', where })
    for (const t of deniedTerms(text, this.brand)) found.push({ kind: 'brand', where, found: t })
    for (const t of deniedTerms(text, this.denylist)) found.push({ kind: 'competitor', where, found: t })
    for (const h of found) if (!this.hits.some((x) => x.kind === h.kind && x.where === h.where && x.found === h.found)) this.hits.push(h)
    return found
  }

  /** Olvida lo visto (lo de la preparación, antes de grabar, no cuenta). */
  reset(): void {
    this.hits.length = 0
  }

  /** Apareció una key o un email: el video no puede existir. */
  get fatal(): boolean {
    return this.hits.some((h) => h.kind === 'secret' || h.kind === 'email')
  }

  /** Nada que impida usar el video de muestra. */
  get clean(): boolean {
    return this.hits.length === 0
  }

  /** Resumen para el manifiesto (sin el texto de keys ni emails). */
  summary(): string[] {
    return this.hits.map((h) => `${h.kind}@${h.where}${h.found ? `: ${h.found}` : ''}`)
  }
}

/** Nombre de la función que el runner expone en la página (`exposeBinding`). */
export const GUARD_BINDING = '__cotaEvalGuard'
/** Barrido completo bajo demanda (lo llama el runner). */
export const GUARD_SCAN = '__cotaEvalScan'

/**
 * Se inyecta en cada página (`addInitScript`): manda al runner el texto visible que aparece o cambia y lo que se
 * escribe en los campos (salvo contraseñas). Sin dependencias: corre antes que la app.
 */
export const GUARD_SCRIPT = `(() => {
  const send = (t) => { if (typeof t === 'string' && t.trim() && typeof window.${GUARD_BINDING} === 'function') window.${GUARD_BINDING}(t.slice(0, 20000)) }
  const textOf = (n) => n.nodeType === 3 ? n.data : (n.innerText ?? n.textContent ?? '')
  const fields = () => [...document.querySelectorAll('input:not([type=password]), textarea')].map((e) => e.value).join('\\n')
  window.${GUARD_SCAN} = () => (document.body ? document.body.innerText : '') + '\\n' + fields()
  const start = () => {
    new MutationObserver((ms) => {
      for (const m of ms) {
        if (m.type === 'characterData') send(m.target.data)
        else m.addedNodes.forEach((n) => send(textOf(n)))
      }
    }).observe(document.documentElement, { subtree: true, childList: true, characterData: true })
    document.addEventListener('input', (e) => { const t = e.target; if (t && 'value' in t && t.type !== 'password') send(t.value) }, true)
  }
  if (document.documentElement) start(); else document.addEventListener('DOMContentLoaded', start)
})()`

/** Keys de la eval en esta máquina (los valores, para buscarlos en pantalla, cassettes y manifiestos). */
export function secretsFromEnv(env: NodeJS.ProcessEnv): string[] {
  return Object.entries(env)
    .filter(([k, v]) => k.startsWith('COTA_EVAL_KEY_') && !!v)
    .map(([, v]) => v!)
}

/** ¿El texto lleva alguna de las keys o algo con forma de key? (cassettes, manifiestos, logs). */
export function containsSecret(text: string, secrets: readonly string[]): boolean {
  return secrets.some((s) => s.length >= 8 && text.includes(s)) || KEY_SHAPES.test(text)
}
