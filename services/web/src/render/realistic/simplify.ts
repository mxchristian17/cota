import { MeshoptSimplifier, type Flags } from 'meshoptimizer/simplifier'
import type { RawShape } from './types'
import { weldRows } from './weld'

/** Una pieza chica no gana nada: ya son pocos triángulos. */
const MIN_TRIANGLES = 24
/** Cuánto puede apartarse la dirección de una cara, además de su lugar: los reflejos de lo curvo no se quiebran. */
const NORMAL_ERROR = 0.1

/** Hay que esperarlo una vez antes de simplificar. */
export const simplifierReady: Promise<void> = MeshoptSimplifier.ready

/** Intentos, cada uno con menos error, hasta que el contorno queda donde debe. */
const TRIES = 9
const STEP = 0.65
/** Lo que puede apartarse un contorno, en veces el error pedido (que es el promedio). */
const SLACK = 1.5

/**
 * Lo más que se aparta un lado de un triángulo de la curva que reemplaza: entre dos puntos separados `d` con normales que
 * cambian `Δn`, d·Δn/8. El simplificador da un error promedio, que en un contorno se queda corto.
 */
export function sag(index: Uint32Array, p: Float32Array, n: Float32Array): number {
  let worst = 0
  for (let i = 0; i < index.length; i += 3) for (let e = 0; e < 3; e++) {
    const a = 3 * index[i + e]
    const b = 3 * index[i + ((e + 1) % 3)]
    let d = 0
    for (let c = 0; c < 3; c++) d += (p[b + c] - p[a + c]) * (n[b + c] - n[a + c])
    worst = Math.max(worst, Math.abs(d) / 8)
  }
  return worst
}

/**
 * Saca los triángulos que no se notan: la superficie no se corre más que `error` (en metros), y las aristas vivas siguen
 * vivas. Recibe y devuelve triángulos sueltos.
 */
export function simplify(given: RawShape, error: number): RawShape {
  const { position, normal, face } = given
  const rows = position.length / 3
  if (!(error > 0) || rows / 3 < MIN_TRIANGLES || !MeshoptSimplifier.supported) return given
  const { ids, first, count } = weldRows(rows, face ? 7 : 6, (r, c) => (c < 3 ? position[3 * r + c] * 1e6 : c < 6 ? normal[3 * r + c - 3] * 1e4 : face![Math.floor(r / 3)]))
  const [p, n] = [new Float32Array(count * 3), new Float32Array(count * 3)]
  for (let i = 0; i < count; i++) for (let c = 0; c < 3; c++) {
    p[3 * i + c] = position[3 * first[i] + c]
    n[3 * i + c] = normal[3 * first[i] + c]
  }
  // El simplificador mide el error como fracción del tamaño de la pieza; la dirección cuenta en la misma cuenta.
  const scale = MeshoptSimplifier.getScale(p, 3) || 1
  const allowed = Math.max(SLACK * error, sag(ids, p, n) * 1.001)
  const attempt = (flags: Flags[]): Uint32Array => {
    for (let i = 0, e = error / scale; i < TRIES; i++, e *= STEP) {
      const w = e / NORMAL_ERROR
      const [kept] = MeshoptSimplifier.simplifyWithAttributes(ids, p, 3, n, 3, [w, w, w], null, 0, e, flags)
      if (kept.length && sag(kept, p, n) <= allowed) return kept
    }
    return ids
  }
  // Con caras angostas una al lado de la otra (un anillo, una rosca) hace falta poder correr también sus bordes.
  const [plain, free] = [attempt([]), attempt(['Permissive'])]
  const kept = free.length < plain.length ? free : plain
  if (kept.length >= ids.length) return given
  const out: RawShape = { position: new Float32Array(kept.length * 3), normal: new Float32Array(kept.length * 3) }
  for (let j = 0; j < kept.length; j++) for (let c = 0; c < 3; c++) {
    out.position[3 * j + c] = p[3 * kept[j] + c]
    out.normal[3 * j + c] = n[3 * kept[j] + c]
  }
  if (face) out.face = new Uint32Array(kept.length / 3).map((_, t) => {
    // Un triángulo que quedó entre dos caras es de la que tiene más vértices.
    const [a, b, c] = [0, 1, 2].map((k) => face[Math.floor(first[kept[3 * t + k]] / 3)])
    return b === c ? b : a
  })
  return out
}
