import { insertMatrix } from '../assembly/joints'
import { blockSolids, invertAffine } from '../assembly/jointRefs'
import { visibleEntities } from '../commands/selectionSets'
import type { DocumentModel } from '../document/DocumentModel'
import type { Entity, SolidProps, SolidThread } from '../document/types'
import { mayHitSolid } from '../editing/brepLeaf'
import { rayFaces, solidTopology, type Topology } from '../editing/topology'
import { affineDet, affineDir, affinePoint, composeAffine, IDENTITY_AFFINE, type Affine } from '../geom/affine'
import { vadd, vcross, vdist, vdot, vlen, vnorm, vscale, vsub } from '../geom/vec3'
import type { Vec3 } from '../math'
import { cylinderOfFace, exactCylinder, solidThreads, threadOnFace } from '../thread/geometry'

/** Dónde se apoya una pieza estándar: el agujero, la espiga o la cara que hay bajo el cursor. En unidades del dibujo. */
export interface Seat {
  kind: 'hole' | 'shaft' | 'face'
  /** Punto de apoyo y hacia dónde sale la pieza. */
  at: Vec3
  n: Vec3
  /** Diámetro del agujero o de la espiga. */
  d?: number
  /** Diámetro del alojamiento en cuyo fondo se apoya. */
  recess?: number
  /** Rosca que ya tiene, p. ej. `M8`. */
  thread?: string
  /** De una cara: el sólido suelto del dibujo del que es. */
  solid?: string
  /** Lo que hay debajo de un agujero: espesor hasta la salida o el fondo, y dónde empieza la rosca, si la hay. De una cara, el espesor de la pared. */
  depth?: number
  blind?: boolean
  tapped?: number
}

/** Una cara cilíndrica de una pieza del dibujo, en el mundo. */
interface Cylinder {
  body: Body
  a: Vec3
  b: Vec3
  r: number
  shaft: boolean
  thread?: SolidThread
}

/** Lo que hace falta saber de las caras de un sólido para no mirarlas todas en cada movimiento del cursor. */
interface Faces {
  topo: Topology
  /** Caras curvas con la esfera que las encierra; el cilindro se ajusta la primera vez que hace falta. */
  curved: Array<{ face: number; c: Vec3; r: number; cyl?: Omit<Cylinder, 'body'> | null }>
  c: Vec3
  r: number
}

interface Body {
  /** Id, si es un sólido suelto del dibujo y no parte de un bloque. */
  id?: string
  props: SolidProps
  m: Affine
  inv: Affine
  scale: number
}

/** Lo primero que toca un rayo. */
interface Front {
  t: number
  point: Vec3
  n: Vec3
  body: Body
}

const known = new WeakMap<Topology, Faces>()

const sphere = (pts: Vec3[]): { c: Vec3; r: number } => {
  const lo: Vec3 = [Infinity, Infinity, Infinity]
  const hi: Vec3 = [-Infinity, -Infinity, -Infinity]
  for (const p of pts)
    for (let i = 0; i < 3; i++) {
      if (p[i] < lo[i]) lo[i] = p[i]
      if (p[i] > hi[i]) hi[i] = p[i]
    }
  return { c: vscale(vadd(lo, hi), 0.5), r: vdist(lo, hi) / 2 }
}

function facesOf(props: SolidProps): Faces | null {
  const topo = solidTopology(props)
  if (!topo) return null
  const have = known.get(topo)
  if (have) return have
  const tris: number[][] = Array.from({ length: topo.faceCount }, () => [])
  topo.triFace.forEach((f, t) => tris[f].push(t))
  const curved = tris.flatMap((list, face) => {
    if (list.length < 4 || list.every((t) => vdot(topo.normals[t], topo.normals[list[0]]) > 0.9999)) return []
    return [{ face, ...sphere(list.flatMap((t) => topo.tris[t].map((k) => topo.verts[k]))) }]
  })
  const out = { topo, curved, ...sphere(topo.verts) }
  known.set(topo, out)
  return out
}

/** Distancia de un punto a una recta. */
const offAxis = (p: Vec3, o: Vec3, d: Vec3): number => {
  const rel = vsub(p, o)
  return vlen(vsub(rel, vscale(d, vdot(rel, d))))
}

/** Los sólidos a la vista, también los de las inserciones. */
function bodies(doc: DocumentModel): Body[] {
  const out: Body[] = []
  const add = (props: SolidProps, m: Affine, id?: string): void => {
    const inv = invertAffine(m)
    if (inv) out.push({ id, props, m, inv, scale: Math.cbrt(Math.abs(affineDet(m))) })
  }
  const blocks = new Map<string, ReturnType<typeof blockSolids>>()
  for (const e of visibleEntities(doc) as Entity[]) {
    if (e.type === 'SOLID3D') add(e.props, IDENTITY_AFFINE, e.id)
    else if (e.type === 'INSERT' && !e.props.view) {
      let solids = blocks.get(e.props.name)
      if (!solids) blocks.set(e.props.name, (solids = blockSolids(doc.blocks, e.props.name)))
      const m = insertMatrix(e.props)
      for (const s of solids) add(s.props, composeAffine(m, s.m))
    }
  }
  return out
}

/** Busca apoyos en un dibujo. Se arma una vez por colocación: los sólidos se vuelven a juntar sólo si el dibujo cambió. */
export class SeatFinder {
  private rev = -1
  private list: Body[] = []
  constructor(private readonly doc: DocumentModel) {}

  private all(): Body[] {
    if (this.rev !== this.doc.revision) {
      this.list = bodies(this.doc)
      this.rev = this.doc.revision
    }
    return this.list
  }

  /** Cilindros cerca de una recta (un rayo de la vista o el eje de otra cara). */
  private cylinders(o: Vec3, d: Vec3, near = 1): Cylinder[] {
    const out: Cylinder[] = []
    for (const body of this.all()) {
      const ol = affinePoint(body.inv, o)
      const dl = vnorm(affineDir(body.inv, d))
      if (!mayHitSolid(body.props, ol, dl)) continue
      const f = facesOf(body.props)
      if (!f || offAxis(f.c, ol, dl) > f.r * near) continue
      for (const c of f.curved) {
        if (offAxis(c.c, ol, dl) > c.r * near) continue
        if (c.cyl === undefined) {
          const raw = cylinderOfFace(f.topo, c.face)
          const e = raw && exactCylinder(body.props, raw)
          c.cyl = e && { a: e.a, b: e.b, r: e.radius, shaft: e.shaft, thread: solidThreads(body.props).find((t) => threadOnFace(t, e)) }
        }
        if (c.cyl) out.push({ ...c.cyl, body, a: affinePoint(body.m, c.cyl.a), b: affinePoint(body.m, c.cyl.b), r: c.cyl.r * body.scale })
      }
    }
    return out
  }

  /** La primera superficie que toca un rayo. */
  private front(o: Vec3, d: Vec3, from = this.all()): Front | null {
    let best: Front | null = null
    for (const b of from) {
      const ol = affinePoint(b.inv, o)
      const dl = affineDir(b.inv, d)
      if (!mayHitSolid(b.props, ol, dl)) continue
      const f = facesOf(b.props)
      if (!f || offAxis(f.c, ol, vnorm(dl)) > f.r) continue
      const h = rayFaces(f.topo, ol, dl)[0]
      if (h && (!best || h.t < best.t)) best = { t: h.t, body: b, point: affinePoint(b.m, h.point), n: vnorm(affineDir(b.m, h.normal)) }
    }
    return best
  }

  /** Alto, a lo largo de `n` desde `c`, de la cara plana donde apoya lo que entra en un agujero: con chaflán, o avellanado para una cabeza fresada, queda por encima del borde del cilindro. */
  private rim(cyl: Cylinder, end: Vec3, n: Vec3): number {
    const f = facesOf(cyl.body.props)!
    const [e, k] = [affinePoint(cyl.body.inv, end), vnorm(affineDir(cyl.body.inv, n))]
    const r = cyl.r / cyl.body.scale
    let best = Infinity
    for (let t = 0; t < f.topo.tris.length; t++) {
      if (vdot(f.topo.normals[t], k) < 0.9999) continue
      const v = f.topo.tris[t].map((i) => f.topo.verts[i])
      const h = vdot(vsub(v[0], e), k)
      if (h > -1e-4 * r && h < Math.min(best, 1.4 * r) && v.some((p) => offAxis(p, e, k) < 2.2 * r)) best = h
    }
    return best === Infinity ? 0 : Math.max(0, best) * cyl.body.scale
  }

  /** Apoyo del agujero `c` del lado al que apunta `n`. */
  private holeSeat(c: Cylinder, n: Vec3): Seat {
    const end = vdot(vsub(c.b, c.a), n) > 0 ? c.b : c.a
    return { kind: 'hole', at: vadd(end, vscale(n, this.rim(c, end, n))), n, d: 2 * c.r, ...(c.thread ? { thread: c.thread.info.designation } : {}) }
  }

  /** Con alojamiento para la cabeza, la pieza va en el agujero del fondo: el que empieza donde termina el ancho y deja lugar para una cabeza. */
  private bottom(c: Cylinder, n: Vec3): Cylinder {
    const low = vdot(vsub(c.b, c.a), n) > 0 ? c.a : c.b
    const next = this.coaxial(low, n, c.r).find((x) => !x.shaft && x.body === c.body && c.r >= 1.4 * x.r && Math.abs(Math.max(vdot(vsub(x.a, low), n), vdot(vsub(x.b, low), n))) < 0.1 * c.r)
    return next ? this.bottom(next, n) : c
  }

  private coaxial(o: Vec3, d: Vec3, r: number): Cylinder[] {
    return this.cylinders(o, d).filter((c) => Math.abs(vdot(vnorm(vsub(c.b, c.a)), d)) > 0.9999 && offAxis(c.a, o, d) < 0.03 * r)
  }

  /** Completa un agujero con lo que tiene debajo: espesor, si es ciego y dónde empieza la rosca. */
  private deep(seat: Seat): Seat {
    const [o, d, r] = [seat.at, vscale(seat.n, -1), seat.d! / 2]
    const spans = this.coaxial(o, d, r)
      .filter((c) => !c.shaft)
      .map((c) => ({ c, from: Math.min(vdot(vsub(c.a, o), d), vdot(vsub(c.b, o), d)), to: Math.max(vdot(vsub(c.a, o), d), vdot(vsub(c.b, o), d)) }))
      .sort((a, b) => a.from - b.from)
    let depth = 0
    let tapped: number | undefined
    const used = new Set<Body>()
    for (const { c, from, to } of spans) {
      if (to <= 1e-6 * r || from > depth + r) continue
      depth = Math.max(depth, to)
      used.add(c.body)
      if (c.thread && tapped === undefined) tapped = Math.max(0, from)
    }
    // El rayo va apenas corrido del centro: justo en el eje pasa por la punta de todos los triángulos del fondo.
    const side = vnorm(vcross(d, Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]))
    const floor = this.front(vadd(o, vscale(side, 0.05 * r)), d, [...used])
    const out: Seat = { ...seat, depth: floor ? Math.max(depth, floor.t) : depth, blind: !!floor }
    return tapped === undefined ? out : { ...out, tapped }
  }

  /** Lo que hay bajo un rayo. `onShaft`: la pieza se enhebra en una espiga (una tuerca, una arandela). */
  onRay(o: Vec3, dir: Vec3, onShaft: boolean): Seat | null {
    const d = vnorm(dir)
    const front = this.front(o, d)
    const near = this.cylinders(o, d, 1.6)
    let best: { c: Cylinder; n: Vec3; t: number } | null = null
    for (const c of near) {
      if (c.shaft) continue
      const ax = vnorm(vsub(c.b, c.a))
      const slope = vdot(ax, d)
      if (Math.abs(slope) < 0.05) continue
      const n = slope > 0 ? vscale(ax, -1) : ax
      const seat = this.holeSeat(c, n)
      const t = vdot(vsub(seat.at, o), ax) / slope
      if (vdist(vadd(o, vscale(d, t)), seat.at) > 1.5 * c.r) continue
      if (front && t > front.t + 0.02 * c.r) continue
      if (!best || t < best.t) best = { c, n, t }
    }
    const shaft = onShaft && front ? this.onShaft(front, near, d) : null
    // Un agujero en una brida: lo que se señala es el agujero, no el canto de la brida.
    if (shaft && !(best && 2 * best.c.r < 0.97 * shaft.d!)) return shaft
    if (best) {
      const low = this.bottom(best.c, best.n)
      const seat = this.deep(this.holeSeat(low, best.n))
      return low === best.c ? seat : { ...seat, recess: 2 * best.c.r }
    }
    return front && this.face(front, d)
  }

  private face(front: Front, d: Vec3): Seat {
    const n = vdot(front.n, d) > 0 ? vscale(front.n, -1) : front.n
    const { id, props } = front.body
    const f = id === undefined ? null : facesOf(props)
    if (!f) return { kind: 'face', at: front.point, n }
    // Hasta la primera cara por la que se sale; el rayo parte de adentro.
    const down = vscale(n, -1)
    const wall = rayFaces(f.topo, vadd(front.point, vscale(down, 1e-5 * f.r)), down).find((h) => vdot(h.normal, down) > 1e-6)
    return { kind: 'face', at: front.point, n, solid: id, ...(wall ? { depth: vdist(front.point, wall.point) } : {}) }
  }

  /** La cara que pasa por un punto tecleado: primero la que mira hacia `up`. */
  faceAt(p: Vec3, up: Vec3): Seat | null {
    for (const n of [up, ...([[0, 0, 1], [1, 0, 0], [0, 1, 0]] as Vec3[]).flatMap((a) => [a, vscale(a, -1)])]) {
      const d = vscale(n, -1)
      for (const b of this.all()) {
        const gap = 1e-3 * b.scale * (facesOf(b.props)?.r ?? 0)
        const hit = gap > 0 ? this.front(vadd(p, vscale(n, gap)), d, [b]) : null
        if (hit && vdist(hit.point, p) < 1e-3 * gap && vdot(hit.n, n) > 0.9999) return this.face(hit, d)
      }
    }
    return null
  }

  /** La espiga que se señala, la más fina si hay varias (un tornillo en una brida redonda): la pieza va contra lo primero que encuentra desde la punta; si no hay nada, donde está el cursor. */
  private onShaft(front: Front, near: Cylinder[], d: Vec3): Seat | null {
    for (const c of near.filter((x) => x.shaft).sort((a, b) => a.r - b.r)) {
      const ax = vnorm(vsub(c.b, c.a))
      const len = vdist(c.a, c.b)
      // Un disco no es una espiga: su cara es una cara más.
      if (len < 0.5 * c.r) continue
      const h = vdot(vsub(front.point, c.a), ax)
      if (h < -c.r || h > len + c.r || offAxis(front.point, c.a, ax) > 1.05 * c.r) continue
      const slope = vdot(ax, d)
      const up = Math.abs(slope) > 0.2 ? slope < 0 : h > len / 2
      const n = up ? ax : vscale(ax, -1)
      const tip = up ? c.b : c.a
      const seats = this.coaxial(c.a, ax, c.r)
        .filter((x) => !x.shaft && x.r > 0.97 * c.r)
        .map((x) => this.holeSeat(x, n).at)
        .filter((at) => vdot(vsub(tip, at), n) > 0)
        .sort((p, q) => vdot(vsub(q, p), n))
      const at = seats[0] ?? vadd(c.a, vscale(ax, Math.min(len, Math.max(0, h))))
      return { kind: 'shaft', at, n, d: 2 * c.r, ...(c.thread ? { thread: c.thread.info.designation } : {}) }
    }
    return null
  }

  /** El agujero cuyo centro de apoyo es ese punto (una coordenada tecleada). */
  atPoint(p: Vec3): Seat | null {
    for (const d of [[0, 0, 1], [1, 0, 0], [0, 1, 0]] as Vec3[])
      for (const c of this.cylinders(p, d)) {
        if (c.shaft) continue
        const ax = vnorm(vsub(c.b, c.a))
        for (const n of [ax, vscale(ax, -1)]) {
          const seat = this.holeSeat(c, n)
          if (vdist(seat.at, p) < 1e-3 * c.r) return this.deep(seat)
        }
      }
    return null
  }
}
