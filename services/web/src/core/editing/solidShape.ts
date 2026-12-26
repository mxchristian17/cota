import type { Vec3 } from '../math'
import type { LoftProps, SolidProps } from '../document/types'
import { vadd, vcross, vdist, vdot, vnorm, vscale, vsub } from '../geom/vec3'
import { profileNormal } from './extrude'
import { insetPolygon } from './extrudeBuild'

/**
 * Qué forma tiene lo que un sólido guarda como puntos: si un perfil es un rectángulo o un círculo, y si un loft es una extrusión inclinada u oblicua. Se deduce de la geometría,
 * así los dibujos ya hechos también tienen sus medidas y ninguna transformación las desactualiza.
 */

const centroid = (r: Vec3[]): Vec3 => vscale(r.reduce(vadd, [0, 0, 0] as Vec3), 1 / r.length)
const sizeOf = (r: Vec3[]): number => Math.max(1e-9, ...r.map((v) => vdist(v, r[0])))

export type RingShape = { kind: 'rect'; width: number; depth: number } | { kind: 'circle'; center: Vec3; radius: number }

/** Un rectángulo (cuatro puntos en ángulo recto) o un círculo teselado; null si es otra cosa. */
export function ringShape(ring: Vec3[]): RingShape | null {
  const tol = 1e-6 * sizeOf(ring)
  if (ring.length === 4) {
    const [a, b, c, d] = ring
    const [u, v] = [vsub(b, a), vsub(d, a)]
    const [w, h] = [Math.hypot(...u), Math.hypot(...v)]
    if (w < tol || h < tol || Math.abs(vdot(u, v)) > 1e-6 * w * h || vdist(vadd(b, v), c) > tol) return null
    return { kind: 'rect', width: w, depth: h }
  }
  // Con menos lados es un polígono que alguien dibujó, no un círculo teselado.
  if (ring.length < 24) return null
  const center = centroid(ring)
  const radius = vdist(ring[0], center)
  const step = vdist(ring[0], ring[1])
  if (radius < tol) return null
  const round = ring.every((p, i) => Math.abs(vdist(p, center) - radius) < tol && Math.abs(vdist(p, ring[(i + 1) % ring.length]) - step) < tol)
  return round ? { kind: 'circle', center, radius } : null
}

/** El rectángulo con otro largo en uno de sus lados (0 = el del primer tramo, 1 = el otro); el primer vértice queda. */
export function resizeRect(ring: Vec3[], side: 0 | 1, size: number): Vec3[] {
  const [a, b, , d] = ring
  const u = side === 0 ? vscale(vnorm(vsub(b, a)), size) : vsub(b, a)
  const v = side === 1 ? vscale(vnorm(vsub(d, a)), size) : vsub(d, a)
  return [a, vadd(a, u), vadd(vadd(a, u), v), vadd(a, v)]
}

/** El contorno agrandado alrededor de `c`. */
export const scaleRing = (ring: Vec3[], c: Vec3, k: number): Vec3[] => ring.map((p) => vadd(c, vscale(vsub(p, c), k)))

/** Sección de una extrusión inclinada `deg` grados a la altura `h` sobre `axis`; null si el perfil desaparece antes. */
export function taperedTop(ring: Vec3[], axis: Vec3, h: number, deg: number): Vec3[] | null {
  const inner = insetPolygon(ring, profileNormal(ring), Math.abs(h) * Math.tan((deg * Math.PI) / 180))
  return inner && inner.map((p) => vadd(p, vscale(axis, h)))
}

export type LoftShape = { kind: 'direction'; d: Vec3 } | { kind: 'taper'; axis: Vec3; height: number; deg: number }

/** Un loft de dos secciones que es una extrusión: en una dirección (sin cambiar el perfil) o inclinada. */
export function loftShape(p: LoftProps): LoftShape | null {
  if (p.sections.length !== 2 || p.closed) return null
  const [a, b] = p.sections
  if (a.length !== b.length || a.length < 3) return null
  const tol = 1e-5 * Math.max(sizeOf(a), sizeOf(b))
  const d = vsub(b[0], a[0])
  if (a.every((v, i) => vdist(vadd(v, d), b[i]) < tol)) return { kind: 'direction', d }
  const n = profileNormal(a)
  const h = vdot(d, n)
  if (Math.abs(h) < tol) return null
  // Cuánto entró el primer lado, medido en el plano de la base.
  const flat = vsub(b[0], vscale(n, h))
  const inward = vnorm(vcross(n, vsub(a[1], a[0])))
  const off = vdot(vsub(flat, a[0]), inward)
  const top = insetPolygon(a, n, off)
  if (!top || top.some((v, i) => vdist(vadd(v, vscale(n, h)), b[i]) > tol)) return null
  const axis = h < 0 ? vscale(n, -1) : n
  return { kind: 'taper', axis, height: Math.abs(h), deg: (Math.atan2(off, Math.abs(h)) * 180) / Math.PI }
}

/** Tramos del contorno que son arcos teselados: cuatro o más lados seguidos iguales que giran lo mismo, y poco (un polígono dibujado a mano gira más). */
export function findArcs(ring: Vec3[]): Array<[number, number]> {
  const n = ring.length
  if (n < 5) return []
  const tol = 1e-5 * sizeOf(ring)
  const side = ring.map((p, i) => vsub(ring[(i + 1) % n], p))
  const len = side.map((v) => Math.hypot(...v))
  const nm = profileNormal(ring)
  const turn = side.map((v, i) => {
    const w = side[(i + 1) % n]
    return Math.atan2(vdot(vcross(v, w), nm), vdot(v, w))
  })
  // ¿El lado i sigue en el i + 1 con el mismo arco?
  const on = side.map((_, i) => Math.abs(len[i] - len[(i + 1) % n]) < tol && Math.abs(turn[i]) > 1e-4 && Math.abs(turn[i]) < 0.2)
  const out: Array<[number, number]> = []
  for (let i = 0; i < n; ) {
    let j = i
    while (j < n - 1 && on[j] && Math.abs(turn[j] - turn[i]) < 1e-4) j++
    if (j - i >= 3) {
      out.push([i, j + 1])
      i = j + 1
    } else i++
  }
  return out
}

/** `next` con las roscas, las caras pintadas y el mapeo del nodo cuyo lugar toma. */
export function takeMarks(next: SolidProps, from: SolidProps): SolidProps {
  const threads = next.threads ?? from.threads
  // Primero lo pintado más arriba en el historial: es lo que se ve.
  const looks = from.looks && next.looks ? [...next.looks, ...from.looks] : (from.looks ?? next.looks)
  const mapping = from.mapping ?? next.mapping
  return threads === next.threads && looks === next.looks && mapping === next.mapping ? next : { ...next, ...(threads ? { threads } : {}), ...(looks ? { looks } : {}), ...(mapping ? { mapping } : {}) }
}

/** Pasa el nodo `p` (en su lugar) a ser `next`, con su nombre y sus marcas del historial. */
export function become(p: SolidProps, next: SolidProps): void {
  const { name, suppressed, rolledBack, threads, looks, mapping } = p
  for (const k of Object.keys(p)) delete (p as never as Record<string, unknown>)[k]
  Object.assign(p, next, name ? { name } : {}, suppressed ? { suppressed } : {}, rolledBack ? { rolledBack } : {}, threads ? { threads } : {}, looks ? { looks } : {}, mapping ? { mapping } : {})
}
