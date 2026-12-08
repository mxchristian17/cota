import type { BlockDef, Entity, JointDef, JointRef, SolidProps } from '../document/types'
import type { DocumentModel } from '../document/DocumentModel'
import type { Vec3 } from '../math'
import { affineDet, affineDir, affineOf, affinePoint, composeAffine, IDENTITY_AFFINE, type Affine } from '../geom/affine'
import { vcross, vdist, vdot, vlen, vnorm, vsub } from '../geom/vec3'
import { pointMap } from '../editing/block'
import { distanceToFace, nearestEdge, planarFaceNormal, rayEdge, rayFaces, solidTopology, type Topology } from '../editing/topology'
import { cylinderOfFace, exactCylinder } from '../thread/geometry'

/**
 * Referencias de las uniones sobre los sólidos de un componente: la cara, arista o vértice bajo un clic (rayo
 * de la vista) o en un punto tecleado, como marco en coordenadas del bloque del componente. También vuelve a buscar
 * una referencia guardada por su punto `at` cuando la pieza cambió.
 */

/** Un sólido de un bloque (o de sus anidados) y su matriz sólido → bloque. */
interface BlockSolid {
  props: SolidProps
  m: Affine
}

const MAX_DEPTH = 8

/** Sólidos de un bloque con sus anidados (las vistas de dibujo no cuentan). */
export function blockSolids(blocks: BlockDef[], name: string, m: Affine = IDENTITY_AFFINE, depth = 0): BlockSolid[] {
  const def = blocks.find((b) => b.name === name)
  if (!def || depth > MAX_DEPTH) return []
  const out: BlockSolid[] = []
  for (const e of def.entities) {
    if (e.type === 'SOLID3D') out.push({ props: e.props, m })
    else if (e.type === 'INSERT' && !e.props.view) out.push(...blockSolids(blocks, e.props.name, composeAffine(m, affineOf(pointMap(e.props))), depth + 1))
  }
  return out
}

/** Inversa de una matriz afín (null si es singular). */
export function invertAffine(m: Affine): Affine | null {
  const det = affineDet(m)
  if (Math.abs(det) < 1e-300) return null
  const [a, b, c, , d, e, f, , g, h, i] = m
  const inv = [e * i - f * h, c * h - b * i, b * f - c * e, f * g - d * i, a * i - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d].map((v) => v / det)
  const t = [m[3], m[7], m[11]]
  const row = (r: number) => -(inv[r * 3] * t[0] + inv[r * 3 + 1] * t[1] + inv[r * 3 + 2] * t[2])
  return [inv[0], inv[1], inv[2], row(0), inv[3], inv[4], inv[5], row(1), inv[6], inv[7], inv[8], row(2)]
}

const scaleOf = (m: Affine): number => Math.cbrt(Math.abs(affineDet(m))) || 1

/** Lleva una referencia de las coordenadas de un sólido a las del bloque del componente (`m`, una semejanza). */
function toBlock(ref: JointRef, m: Affine): JointRef {
  return {
    kind: ref.kind,
    o: affinePoint(m, ref.o),
    z: vnorm(affineDir(m, ref.z)),
    at: affinePoint(m, ref.at),
  }
}

/** Círculo por tres puntos (centro y normal); null si están alineados. */
function circleOf(a: Vec3, b: Vec3, c: Vec3): { center: Vec3; axis: Vec3 } | null {
  const u = vsub(b, a)
  const w = vsub(c, a)
  const n = vcross(u, w)
  const nn = vdot(n, n)
  if (nn < 1e-18 * vdot(u, u) * vdot(w, w)) return null
  const k1 = vdot(u, u)
  const k2 = vdot(w, w)
  const wn = vcross(w, n)
  const rel = vcross(n, u).map((v, i) => (wn[i] * k1 + v * k2) / (2 * nn)) as Vec3
  return {
    center: [a[0] + rel[0], a[1] + rel[1], a[2] + rel[2]],
    axis: vnorm(n),
  }
}

/** Referencia de una arista en `p`: un vértice si está en un extremo, un eje si es recta, un círculo si es circular. */
function edgeRef(topo: Topology, edge: number, p: Vec3, tol: number): JointRef | null {
  const e = topo.edges[edge]
  const first = e.pts[0]
  const last = e.pts[e.pts.length - 1]
  if (!e.closed) {
    for (const v of [first, last]) if (vdist(v, p) <= tol) return { kind: 'point', o: v, z: [0, 0, 1], at: v }
  }
  if (e.kind === 'line') {
    const near = vdist(p, first) <= vdist(p, last) ? first : last
    return { kind: 'axis', o: near, z: vnorm(vsub(last, first)), at: p }
  }
  if (e.kind !== 'circle' || e.pts.length < 3) return null
  const n = e.pts.length
  const c = circleOf(e.pts[0], e.pts[Math.floor(n / 3)], e.pts[Math.floor((2 * n) / 3)])
  if (!c) return null
  // La normal, la de la cara plana vecina (hacia afuera): el borde de un agujero mira hacia afuera de la pieza.
  const flat = e.faces.map((f) => planarFaceNormal(topo, f)).find((nf) => nf && Math.abs(vdot(nf, c.axis)) > 0.99)
  return { kind: 'circle', o: c.center, z: flat ?? c.axis, at: p }
}

/** Referencia de una cara en `p`: plano, eje (cara cilíndrica, con origen en su extremo más cercano) o punto. */
function faceRef(props: SolidProps, topo: Topology, face: number, p: Vec3): JointRef {
  const cyl = cylinderOfFace(topo, face)
  if (cyl) {
    const x = exactCylinder(props, cyl)
    const [near, far] = vdist(p, x.a) <= vdist(p, x.b) ? [x.a, x.b] : [x.b, x.a]
    return { kind: 'axis', o: near, z: vnorm(vsub(near, far)), at: p }
  }
  const n = planarFaceNormal(topo, face)
  return n ? { kind: 'plane', o: p, z: n, at: p } : { kind: 'point', o: p, z: [0, 0, 1], at: p }
}

/** Distancia de un punto a una cara cilíndrica (a su superficie exacta, dentro de su tramo); Infinity si no lo es. */
function cylinderDistance(props: SolidProps, topo: Topology, face: number, p: Vec3): number {
  const c = cylinderOfFace(topo, face)
  if (!c) return Infinity
  const x = exactCylinder(props, c)
  const axis = vsub(x.b, x.a)
  const L = vlen(axis)
  if (L < 1e-12) return Infinity
  const t = vdot(vsub(p, x.a), axis) / (L * L)
  if (t < -1e-6 || t > 1 + 1e-6) return Infinity
  const foot = axis.map((v, i) => x.a[i] + v * t) as Vec3
  return Math.abs(vdist(p, foot) - x.radius)
}

export interface RefHit {
  ref: JointRef
  /** Parámetro del rayo (en un punto tecleado, la distancia a la superficie). */
  t: number
}

/** Cara o arista de los sólidos de un bloque bajo un rayo (en coordenadas del bloque); `tol`: tolerancia de las aristas. */
export function refOnRay(blocks: BlockDef[], name: string, o: Vec3, d: Vec3, tol: number): RefHit | null {
  let face: { hit: RefHit; solid: BlockSolid } | null = null
  let edge: RefHit | null = null
  for (const s of blockSolids(blocks, name)) {
    const inv = invertAffine(s.m)
    const topo = inv && solidTopology(s.props)
    if (!inv || !topo) continue
    const ol = affinePoint(inv, o)
    const dl = affineDir(inv, d)
    const tl = tol / scaleOf(s.m)
    const f = rayFaces(topo, ol, dl)[0]
    if (f && (!face || f.t < face.hit.t))
      face = {
        hit: {
          ref: toBlock(faceRef(s.props, topo, f.face, f.point), s.m),
          t: f.t,
        },
        solid: s,
      }
    const e = rayEdge(topo, ol, dl, tl)
    const r = e && edgeRef(topo, e.edge, e.point, tl)
    if (e && r && (!edge || e.t < edge.t)) edge = { ref: toBlock(r, s.m), t: e.t }
  }
  // Una arista gana si está a la vista (no detrás de la cara más cercana).
  if (edge && (!face || edge.t <= face.hit.t + tol * 4)) return edge
  return face?.hit ?? null
}

/** Cara, arista o vértice de los sólidos de un bloque sobre el que está un punto (en coordenadas del bloque). */
export function refAtPoint(blocks: BlockDef[], name: string, p: Vec3, tol = 1e-6): RefHit | null {
  let best: RefHit | null = null
  for (const s of blockSolids(blocks, name)) {
    const inv = invertAffine(s.m)
    const topo = inv && solidTopology(s.props)
    if (!inv || !topo) continue
    const q = affinePoint(inv, p)
    const tl = (tol * Math.max(1, topo.diag)) / scaleOf(s.m)
    const e = nearestEdge(topo, q, tl)
    const r = e && edgeRef(topo, e.edge, e.point, tl)
    if (e && r) return { ref: toBlock({ ...r, at: q }, s.m), t: e.dist }
    for (let f = 0; f < topo.faceCount; f++) {
      const cyl = cylinderDistance(s.props, topo, f, q)
      const flat = planarFaceNormal(topo, f) ? distanceToFace(topo, f, q) : Infinity
      const dist = Math.min(cyl, flat)
      const ok = cyl <= Math.max(1e-4 * topo.diag, tl) || flat <= tl
      if (ok && (!best || dist < best.t)) best = { ref: toBlock(faceRef(s.props, topo, f, q), s.m), t: dist }
    }
  }
  return best
}

/**
 * Vuelve a buscar una referencia guardada en la pieza actual por su punto `at` (la pieza cambió: otro alto, otro
 * radio). Devuelve la nueva si encuentra algo del mismo tipo ahí; null si ya no hay nada (se sigue con el marco guardado).
 */
export function refreshRef(blocks: BlockDef[], name: string, ref: JointRef): JointRef | null {
  const hit = refAtPoint(blocks, name, ref.at)
  if (!hit || hit.ref.kind !== ref.kind) return null
  return { ...hit.ref, at: ref.at }
}

/** ¿Es una inserción que puede ser componente de una unión? */
export const isJointComponent = (e: Entity | undefined, blocks: BlockDef[]): e is Entity & { type: 'INSERT' } =>
  !!e && e.type === 'INSERT' && !e.props.view && blockSolids(blocks, e.props.name).length > 0

/**
 * `JOINT ▸ Update` (y el botón del diálogo): vuelve a buscar las referencias de todas las uniones en las piezas actuales y
 * las guarda; `lost` cuenta las que ya no se encontraron (siguen con su marco guardado).
 */
export function refreshJointRefs(doc: DocumentModel): { joints: JointDef[]; lost: number } {
  let lost = 0
  const blockOf = (id: string): string => {
    const e = doc.getEntity(id)
    return e?.type === 'INSERT' ? e.props.name : ''
  }
  const joints = doc.joints.map((j) => {
    const [a, b] = [j.a, j.b].map((end) => {
      const ref = refreshRef(doc.blocks, blockOf(end.id), end.ref)
      if (!ref) lost++
      return ref ? { ...end, ref } : end
    })
    return { ...j, a, b }
  })
  doc.setJoints(joints)
  return { joints, lost }
}
