import type { Vec3 } from '../math'
import type { Entity, PolylineProps, RegionProps, SolidProps } from '../document/types'
import { tessellateArc } from '../geom/arc'
import { polylinePoints } from '../geom/polyline'
import { regionParts } from '../region/region'
import { profileArcs, profileNormal, profileOf } from './extrude'

/**
 * Sólidos de un perfil: extrusión recta, inclinada, en una dirección o a lo largo de un recorrido. Los arma `EXTRUDE` y los rehace la edición del boceto (`solidSketch`).
 */

/** Teselación de las primitivas curvas (render suave). */
const SEGMENTS = 48

/**
 * Perfil extruible: un círculo se vuelve CYLINDER paramétrico (conserva su centro). Una región lleva cada contorno con
 * sus agujeros (`profile` es el de su primer contorno, para la base y el eje).
 */
export type Extrudable = {
  id: string
  profile?: Vec3[]
  arcs?: Array<[number, number]>
  circle?: { center: Vec3; radius: number; normal: Vec3 }
  region?: Array<{ outer: Extrudable; holes: Extrudable[] }>
}

/** Perfil de una polilínea cerrada (un lazo de una región). */
export function loopItem(id: string, p: PolylineProps): Extrudable | null {
  const e: Entity = { id, type: 'POLYLINE', layer: '', props: p }
  const profile = profileOf(e)
  const arcs = profileArcs(e)
  return profile ? { id, profile, ...(arcs.length ? { arcs } : {}) } : null
}

/** La región como perfiles: cada contorno con sus agujeros. */
export function regionItem(id: string, r: RegionProps): Extrudable | null {
  const parts = regionParts(r).map((g) => ({ outer: loopItem(id, g.outer), holes: g.holes.map((h) => loopItem(id, h)) }))
  if (!parts.length || parts.some((g) => !g.outer || g.holes.some((h) => !h))) return null
  const region = parts as Array<{ outer: Extrudable; holes: Extrudable[] }>
  return { id, profile: region[0].outer.profile, region }
}

/** Sólido de un perfil con `f`; el de una región es cada contorno menos sus agujeros (y la unión de los contornos), marcado como una sola operación. */
export function build(it: Extrudable, f: (x: Extrudable, hole: boolean) => SolidProps | null): SolidProps | null {
  if (!it.region) return f(it, false)
  const parts: SolidProps[] = []
  for (const { outer, holes } of it.region) {
    const o = f(outer, false)
    const hs = holes.map((h) => f(h, true))
    if (!o || hs.some((h) => !h)) return null
    parts.push(hs.length ? { op: 'SUBTRACT', operands: [o, ...(hs as SolidProps[])], from: 'EXTRUDE' } : o)
  }
  return parts.length === 1 ? parts[0] : { op: 'UNION', operands: parts, from: 'EXTRUDE' }
}

/** Orienta `axis` para que la extrusión positiva vaya hacia el lado de la vista actual (intuitivo). */
export function orientAxis(axis: Vec3, towards: Vec3): Vec3 {
  const d = axis[0] * towards[0] + axis[1] * towards[1] + axis[2] * towards[2]
  return d < 0 ? [-axis[0], -axis[1], -axis[2]] : axis
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const mul = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k]
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a: Vec3): Vec3 => mul(a, 1 / (Math.hypot(...a) || 1))

/** Eje de extrusión del perfil, orientado hacia la vista (`towards`). */
export function axisOf(it: Extrudable, towards: Vec3): Vec3 {
  return unit(orientAxis(it.circle ? it.circle.normal : profileNormal(it.profile as Vec3[]), towards))
}

/** Sólido extruido `h` (con o sin ángulo de inclinación); null si la inclinación hace desaparecer el perfil. */
export function solidFor(it: Extrudable, h: number, taper: number, view: Vec3): SolidProps | null {
  if (taper) return tapered(it, h, taper, view)
  // Un círculo extruido = cilindro paramétrico (centro conservado, render liso, sin facetado en snaps).
  return it.circle
    ? { op: 'CYLINDER', base: it.circle.center, radius: it.circle.radius, height: h, segments: SEGMENTS, axis: orientAxis(it.circle.normal, view) }
    : { op: 'EXTRUDE', profile: it.profile as Vec3[], height: h, axis: orientAxis(profileNormal(it.profile as Vec3[]), view), ...(it.arcs ? { arcs: it.arcs } : {}) }
}

/** Contorno del perfil como polígono (un círculo, muestreado). */
export function ringOf(it: Extrudable): Vec3[] {
  if (it.profile) return it.profile
  const c = it.circle!
  return tessellateArc({ center: c.center, radius: c.radius, startAngle: 0, endAngle: 0, normal: c.normal }, SEGMENTS).slice(0, -1)
}

/** Direction: prisma oblicuo; el perfil conserva su plano y se traslada `d`. */
export function alongDirection(ring: Vec3[], d: Vec3): SolidProps {
  return { op: 'LOFT', sections: [ring, ring.map((p) => add(p, d))] }
}

/** Curva de una entidad que sirve de recorrido (la spline, por sus puntos de control, se suaviza al barrer). */
export function pathOf(e: Entity): { points: Vec3[]; smooth: boolean } | null {
  if (e.type === 'LINE') return { points: [e.props.start, e.props.end], smooth: false }
  if (e.type === 'POLYLINE') return { points: polylinePoints(e.props), smooth: false }
  if (e.type === 'ARC') return { points: tessellateArc(e.props), smooth: false }
  if (e.type === 'SPLINE' && e.props.controlPoints.length >= 2) return { points: e.props.controlPoints, smooth: true }
  return null
}

/**
 * Path, como el CAD clásico: el recorrido arranca en su extremo más cercano al perfil, se lleva al centroide del
 * perfil y el perfil se barre por él. El perfil se toma en el plano perpendicular al primer tramo; si el recorrido
 * está en el plano del perfil no hay sólido (null).
 */
export function alongPath(ring: Vec3[], path: Vec3[], smooth: boolean): SolidProps | null {
  const c = mul(ring.reduce(add, [0, 0, 0] as Vec3), 1 / ring.length)
  const near = (p: Vec3) => Math.hypot(...sub(p, c))
  const p = near(path[path.length - 1]) < near(path[0]) ? [...path].reverse() : path
  const moved = p.map((q) => add(sub(q, p[0]), c))
  const t = unit(sub(moved.find((q) => Math.hypot(...sub(q, moved[0])) > 1e-9) ?? moved[1], moved[0]))
  const n = unit(profileNormal(ring))
  if (Math.abs(dot(n, t)) < 0.1) return null
  const r = unit(cross(Math.abs(t[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0], t))
  const y = cross(t, r)
  const profile = ring.map((q): [number, number] => [dot(sub(q, c), r), dot(sub(q, c), y)])
  return { op: 'SWEEP', profile, path: moved, ref: r, ...(smooth ? { smooth: true } : {}) }
}

/**
 * Taper angle: la sección se achica (ángulo positivo) o se agranda a lo largo de la altura. Un círculo da un tronco
 * de cono; un polígono, un loft con sus lados desplazados a la misma distancia (no escalado).
 */
function tapered(it: Extrudable, h: number, deg: number, view: Vec3): SolidProps | null {
  const off = Math.abs(h) * Math.tan((deg * Math.PI) / 180)
  if (it.circle) {
    const top = it.circle.radius - off
    if (top < 0) return null
    return { op: 'CONE', base: it.circle.center, radius: it.circle.radius, radiusTop: top, height: h, segments: SEGMENTS, axis: orientAxis(it.circle.normal, view) }
  }
  const ring = it.profile as Vec3[]
  const n = profileNormal(ring)
  const axis = orientAxis(n, view)
  const inner = insetPolygon(ring, n, off)
  if (!inner) return null
  return { op: 'LOFT', sections: [ring, inner.map((p) => add(p, mul(axis, h)))] }
}

/** Polígono con todos sus lados desplazados `d` hacia adentro (inglete en los vértices); null si se invierte. */
export function insetPolygon(ring: Vec3[], n: Vec3, d: number): Vec3[] | null {
  const m = ring.length
  const inward = ring.map((p, i) => unit(cross(n, unit(sub(ring[(i + 1) % m], p)))))
  const out = ring.map((p, i) => {
    const a = inward[(i - 1 + m) % m]
    const b = inward[i]
    const k = 1 + dot(a, b)
    return k < 1e-6 ? add(p, mul(a, d)) : add(p, mul(add(a, b), d / k))
  })
  // Si algún lado cambió de sentido, el perfil colapsó.
  for (let i = 0; i < m; i++) {
    if (dot(sub(out[(i + 1) % m], out[i]), sub(ring[(i + 1) % m], ring[i])) <= 0) return null
  }
  return out
}
