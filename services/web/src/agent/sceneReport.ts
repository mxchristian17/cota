import type { DocumentModel } from '../core/document/DocumentModel'
import type { Entity } from '../core/document/types'
import type { Vec3 } from '../core/math'
import { expandEntities } from '../core/editing/block'
import { box3, n } from './describe'
import type { Schema } from './validate'

/** Lo que comparten las herramientas de render, materiales y animación del agente. */

/** Lo hecho y lo que no se pudo de una llamada: lo válido se aplica igual. */
export class Report {
  readonly done: string[] = []
  readonly bad: string[] = []
  ok(line: string): void {
    this.done.push(line)
  }
  no(line: string): void {
    this.bad.push(line)
  }
  /** `changed`: si algo llegó al dibujo. */
  result(changed: boolean): { text: string; isError?: boolean } {
    const head = changed ? this.done : [...this.done, 'Nothing changed in the drawing.']
    return this.bad.length ? { text: [...head, 'Not done:', ...this.bad.map((b) => `- ${b}`)].join('\n'), isError: true } : { text: head.join('\n') }
  }
}

/** Claves que el esquema no nombra: mal escritas, se perderían sin aviso. */
export function unknownKeys(schema: Schema, args: unknown, path = ''): string[] {
  if (Array.isArray(args)) return schema.items ? args.flatMap((x, i) => unknownKeys(schema.items as Schema, x, `${path}[${i}]`)) : []
  if (!args || typeof args !== 'object' || !schema.properties) return []
  const known = schema.properties
  return Object.entries(args).flatMap(([k, v]) => {
    const at = path ? `${path}.${k}` : k
    return Object.hasOwn(known, k) ? unknownKeys(known[k] as Schema, v, at) : [`${at} is not known here (use ${Object.keys(known).join(', ')})`]
  })
}

/** Lo que ocupan unos objetos, con sus bloques abiertos. */
export function boxOf(doc: DocumentModel, ents: Entity[]): { min: Vec3; max: Vec3 } | null {
  const min: Vec3 = [Infinity, Infinity, Infinity]
  const max: Vec3 = [-Infinity, -Infinity, -Infinity]
  for (const e of expandEntities(ents, doc.blocks)) {
    const [lo, hi] = box3(e)
    for (let k = 0; k < 3; k++) {
      if (Number.isFinite(lo[k])) min[k] = Math.min(min[k], lo[k])
      if (Number.isFinite(hi[k])) max[k] = Math.max(max[k], hi[k])
    }
  }
  return min.every(Number.isFinite) && max.every(Number.isFinite) ? { min, max } : null
}

const flat = (v: unknown): string => (typeof v === 'number' ? n(v) : typeof v === 'string' ? v : Array.isArray(v) && v.every((x) => typeof x !== 'object') ? v.join(',') : v && typeof v === 'object' ? Object.entries(v).map(([k, x]) => `${k} ${flat(x)}`).join(' ') : String(v))

/** Los argumentos de una llamada, para que una persona los lea antes de aprobarla: un renglón por cosa que cambia. */
export function outline(args: Record<string, unknown>): string {
  const lines: string[] = []
  for (const [key, v] of Object.entries(args)) {
    const each = Array.isArray(v) && v.some((x) => x && typeof x === 'object') ? v : [v]
    for (const x of each) lines.push(`${key}: ${flat(x)}`)
  }
  return lines.map((l) => (l.length > 400 ? `${l.slice(0, 400)}…` : l)).join('\n')
}
