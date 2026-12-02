/**
 * Validación de los argumentos de una herramienta contra su JSON Schema, sin dependencias: cubre lo que usan las
 * herramientas del agente (`type`, `properties`, `required`, `items`, `minItems`, `maxItems`, `enum`). Devuelve la
 * lista de problemas en inglés, cortos y con la ruta del argumento, para que el modelo corrija la llamada.
 */
export interface Schema {
  type?: string
  properties?: Record<string, unknown>
  required?: string[]
  items?: unknown
  minItems?: number
  maxItems?: number
  enum?: unknown[]
}

const MAX_PROBLEMS = 5

function typeOf(v: unknown): string {
  if (v === null) return 'null'
  if (Array.isArray(v)) return 'array'
  return typeof v
}

function matchesType(v: unknown, type: string): boolean {
  switch (type) {
    case 'number':
      return typeof v === 'number' && Number.isFinite(v)
    case 'integer':
      return typeof v === 'number' && Number.isInteger(v)
    case 'object':
      return typeOf(v) === 'object'
    default:
      return typeOf(v) === type
  }
}

function check(v: unknown, s: Schema, path: string, out: string[]): void {
  if (out.length >= MAX_PROBLEMS) return
  if (s.type && !matchesType(v, s.type)) {
    if (typeof v === 'number' && s.type === 'number') return void out.push(`${path} must be a finite number`)
    out.push(`${path} must be ${s.type === 'array' || s.type === 'object' || s.type === 'integer' ? 'an' : 'a'} ${s.type}, got ${typeOf(v)}`)
    return
  }
  if (s.enum && !s.enum.includes(v)) out.push(`${path} must be one of ${s.enum.map((x) => JSON.stringify(x)).join(', ')}`)
  if (Array.isArray(v)) {
    if (s.minItems !== undefined && v.length < s.minItems) out.push(`${path} needs at least ${s.minItems} item(s), got ${v.length}`)
    if (s.maxItems !== undefined && v.length > s.maxItems) out.push(`${path} takes at most ${s.maxItems} item(s), got ${v.length}`)
    if (s.items) v.forEach((x, i) => check(x, s.items as Schema, `${path}[${i}]`, out))
    return
  }
  if (typeOf(v) !== 'object') return
  const obj = v as Record<string, unknown>
  for (const k of s.required ?? []) if (obj[k] === undefined) out.push(`${path === '' ? '' : `${path}.`}${k} is required`)
  for (const [k, sub] of Object.entries(s.properties ?? {})) if (obj[k] !== undefined) check(obj[k], sub as Schema, path === '' ? k : `${path}.${k}`, out)
}

/** Problemas de `args` según `schema` (vacío = válido). Las propiedades que el esquema no nombra se aceptan. */
export function validateArgs(schema: Schema, args: unknown): string[] {
  const out: string[] = []
  if (typeOf(args) !== 'object') return ['the arguments must be a JSON object']
  check(args, schema, '', out)
  return out.slice(0, MAX_PROBLEMS)
}
