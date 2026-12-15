import type { Entity } from '../core/document/types'

/**
 * Huellas de contenido para el redibujo por tramos. Los comandos cambian las entidades en el lugar, así que
 * la identidad no alcanza para saber qué cambió: se recorre el contenido (números por sus bits, textos, listas y
 * objetos con sus claves) y se mezcla en dos huellas de 32 bits independientes. En el navegador, con las entidades del
 * banco (cotas con su estilo completo), ~100 ms con 50 mil objetos, frente a ~330 ms de rehacer todos los lotes; por eso
 * sólo se toman las de los tramos comparables y las demás, en los ratos libres.
 */

const f64 = new Float64Array(1)
const u32 = new Uint32Array(f64.buffer)
let a = 0
let b = 0

function mix(x: number): void {
  a = Math.imul(a ^ x, 0x9e3779b1)
  a ^= a >>> 15
  b = Math.imul(b ^ x, 0x85ebca77)
  b ^= b >>> 13
}

/** Hash de un texto (FNV-1a de 32 bits, con su largo). */
function strHash(s: string): number {
  let h = 0x51 ^ s.length
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193)
  return h
}

/**
 * Hashes ya calculados de las claves de los objetos (son pocas y se repiten en cada entidad) y de los textos largos.
 * Con tope: al llenarse se vacía (no retiene textos de objetos borrados).
 */
const memo = new Map<string, number>()
const MEMO_MAX = 20_000
const LONG_TEXT = 256

function memoHash(s: string): number {
  let h = memo.get(s)
  if (h === undefined) {
    if (memo.size >= MEMO_MAX) memo.clear()
    h = strHash(s)
    memo.set(s, h)
  }
  return h
}

function walk(v: unknown): void {
  switch (typeof v) {
    case 'number':
      // Un entero (índices, colores, banderas) en una mezcla; los demás, por sus 64 bits.
      if ((v | 0) === v) mix(v ^ 0x2f6b1a3)
      else {
        f64[0] = v
        mix(u32[0])
        mix(u32[1])
      }
      return
    case 'string':
      mix(v.length > LONG_TEXT ? memoHash(v) : strHash(v))
      return
    case 'boolean':
      mix(v ? 0x7f1 : 0x7f2)
      return
    case 'undefined':
      mix(0x7f4)
      return
    case 'object':
      break
    default:
      mix(0xf00) // funciones u otros: no cambian el dibujo
      return
  }
  if (v === null) return mix(0x7f3)
  if (Array.isArray(v)) {
    mix(0xa11 ^ v.length)
    for (let i = 0; i < v.length; i++) walk(v[i])
    return
  }
  if (ArrayBuffer.isView(v) && !(v instanceof DataView)) {
    const arr = v as unknown as ArrayLike<number>
    mix(0xa12 ^ arr.length)
    for (let i = 0; i < arr.length; i++) walk(arr[i])
    return
  }
  if (v instanceof Map) {
    // Los patrones de los tipos de línea, por ejemplo: sus entradas no son claves del objeto.
    mix(0xa13 ^ v.size)
    for (const [k, x] of v) {
      walk(k)
      walk(x)
    }
    return
  }
  if (v instanceof Set) {
    mix(0xa14 ^ v.size)
    for (const x of v) walk(x)
    return
  }
  mix(0x0b1)
  const o = v as Record<string, unknown>
  for (const k in o) {
    mix(memoHash(k))
    walk(o[k])
  }
  mix(0x0b2)
}

/** Huella de un valor cualquiera (capas, tipos de línea, variables): dos números de 32 bits en un texto. */
export function printOf(v: unknown): string {
  a = 0x811c9dc5
  b = 0x2545f491
  walk(v)
  return `${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}`
}

/** Huella de un tramo armada de a partes (en los ratos libres): estado de los dos carriles y por dónde va. */
export interface PrintState {
  a: number
  b: number
  i: number
  to: number
}

/** Empieza la huella de `list[from..to)` (ver `printMore`). */
export function printStart(from: number, to: number): PrintState {
  return { a: 0x811c9dc5 ^ (to - from), b: 0x2545f491 ^ from, i: from, to }
}

/** Suma a la huella hasta `count` entidades más; true si llegó al final del tramo. */
export function printMore(list: Entity[], st: PrintState, count = Infinity): boolean {
  a = st.a
  b = st.b
  const end = Math.min(st.to, st.i + count)
  for (let i = st.i; i < end; i++) walk(list[i])
  st.a = a
  st.b = b
  st.i = end
  return end >= st.to
}

/** La huella terminada. */
export function printResult(st: PrintState): string {
  return `${(st.a >>> 0).toString(36)}.${(st.b >>> 0).toString(36)}`
}

/** Huella de las entidades `list[from..to)`: ids, orden y contenido completo de cada una. */
export function spanPrint(list: Entity[], from: number, to: number): string {
  const st = printStart(from, to)
  printMore(list, st)
  return printResult(st)
}
