import { pointMap } from '../../editing/block'
import { solidTopology, type Topology } from '../../editing/topology'
import type { InsertProps, PartRecipe, SolidProps } from '../../document/types'
import { unitToMm } from '../../layout/scale'
import { toVec3, type Pt, type Vec3 } from '../../math'
import { dropUnused } from '../../parts/change'
import { designation, ensurePart, FAMILIES, partBlock, partFamily } from '../../parts/library'
import { parsePart, searchParts } from '../../parts/search'
import { SeatFinder, type Seat } from '../../parts/seat'
import { fastenerSet, takesSet, type Placed } from '../../parts/stack'
import { fitTo } from '../../parts/fit'
import { drill, holeFor, holeKinds, type HoleKind, type HolePlan } from '../../parts/hole'
import type { PreviewShape } from '../../preview'
import { ucsZ, WORLD_UCS } from '../../ucs'
import { askKeyword } from '../ask'
import { blockContains } from './bedit'
import type { Command, CommandContext, PointPick } from '../types'

/** Piezas estándar: `PARTS` abre el panel y `-PARTS` las pone desde la línea de comandos. */

export const partsCommand: Command = {
  name: 'PARTS',
  aliases: ['PARTSLIB', 'HARDWARE'],
  description: 'Standard parts library: choose a bolt, nut or washer by its standard, size and length, and place it in holes and on shafts',
  async run(ctx) {
    if (!ctx.app.partsPanel) return ctx.print('The parts panel needs the drawing window (-PARTS places parts from the command line).')
    ctx.app.partsPanel()
  },
}

/** La última pieza que se usó: es la que ofrece el comando. */
let last: PartRecipe = { family: 'ISO4017', size: 'M8', length: 40 }
export const lastPart = (): PartRecipe => last

const num = (n: number): string => String(Number(n.toFixed(3)))
const isUp = (n: Vec3): boolean => n[2] > 1 - 1e-9

function insertAt(name: string, seat: Pick<Seat, 'at' | 'n'>): InsertProps {
  return { name, position: [...seat.at], scale: [1, 1, 1], rotation: 0, ...(isUp(seat.n) ? {} : { normal: [...seat.n] as Vec3 }) }
}

/** Los bordes de una pieza, para mostrarla mientras se la lleva con el cursor sin calcularla en cada lugar. */
class Outline {
  private readonly byName = new Map<string, Array<{ topo: Topology | null; lines: Vec3[][] }>>()
  constructor(private readonly mm: number) {}

  at(r: PartRecipe, seat: Seat): PreviewShape[] {
    const name = designation(r)
    let have = this.byName.get(name)
    // Mientras el núcleo termina la forma exacta, los bordes son los del boceto: se vuelven a pedir.
    if (!have) this.byName.set(name, (have = []))
    const place = pointMap(insertAt(name, seat))
    return partBlock(r, this.mm).entities.flatMap((e, i) => {
      if (e.type !== 'SOLID3D') return []
      const topo = solidTopology(e.props)
      if (have[i]?.topo !== topo) have[i] = { topo, lines: (topo?.edges ?? []).map((x) => (x.closed ? [...x.pts, x.pts[0]] : x.pts)) }
      return have[i].lines.map((l): PreviewShape => ({ kind: 'polyline', points: l.map((p) => place(p)).map(([x, y, z]): Pt => ({ x, y, z })) }))
    })
  }
}

async function askPart(ctx: CommandContext): Promise<PartRecipe | null> {
  for (;;) {
    const text = await ctx.getString(`Standard part or [?] <${designation(last)}>: `, { default: designation(last) })
    if (text === null) return null
    const t = text.trim()
    if (t === '?') {
      for (const f of FAMILIES) ctx.print(`  ${f.standard}  ${f.name}, ${f.sizes[0]} to ${f.sizes[f.sizes.length - 1]}`)
      continue
    }
    const r = t ? parsePart(t, last) : last
    if (r) return r
    const found = searchParts(t).families
    ctx.print(found.length ? `"${t}" matches ${found.map((f) => f.standard).join(', ')}: add the standard, e.g. "${found[0].standard} M8".` : `No standard part matches "${t}" (? lists them).`)
  }
}

export const partsPlaceCommand: Command = {
  name: '-PARTS',
  aliases: [],
  description: 'Place standard parts from the command line, e.g. -PARTS "ISO 4017 M8 x 40"; Match takes the size and length from the hole or shaft, Set adds the washers and the nut, and Hole makes the hole where there is none',
  async run(ctx) {
    const chosen = await askPart(ctx)
    if (!chosen) return
    last = chosen
    const mm = unitToMm(ctx.doc.units)
    const finder = new SeatFinder(ctx.doc)
    const outline = new Outline(mm)
    const up = ucsZ(ctx.app.getUcs?.() ?? WORLD_UCS)
    const placed: Array<{ parts: Array<{ id: string; name: string }>; cut?: { id: string; before: SolidProps } }> = []
    let match = false
    let set = false
    let hole: HoleKind = 'None'
    const kinds = holeKinds(chosen)

    /** Dónde va en ese punto. Un clic mira por el rayo de la vista; una coordenada, si hay un agujero centrado ahí. */
    const seatAt = (p: Pt, pick?: PointPick | true): Seat => {
      const free: Seat = { kind: 'face', at: toVec3(p), n: up }
      if (!pick) return finder.atPoint(toVec3(p)) ?? (hole === 'None' ? null : finder.faceAt(toVec3(p), up)) ?? free
      const ray = ctx.app.viewRay?.(p)
      return finder.onRay(ray?.origin ?? [p.x, p.y, 1e6], ray?.dir ?? [0, 0, -1], partFamily(chosen.family)!.fits === 'shaft') ?? free
    }
    /** Lo que va en ese lugar y, si hay que hacerlo, su agujero. */
    const fitted = (seat: Seat): { parts: Placed[]; plan: HolePlan | null } => {
      const plan = holeFor(chosen, seat, mm, hole, match)
      const [recipe, where] = plan ? [plan.recipe, plan.seat] : [chosen, seat]
      // En una rosca hecha para la pieza, el largo ya está elegido.
      const size = match && !plan?.thread
      return { plan, parts: set ? fastenerSet(recipe, where, mm, size) : [{ recipe: size ? fitTo(recipe, where, mm) : recipe, seat: where }] }
    }
    const keywords = ['Match', ...(takesSet(chosen) ? ['Set'] : []), ...(kinds.length > 1 ? ['Hole'] : []), 'Undo']
    const asks = (): string => keywords.map((k) => ({ Match: `Match (${match ? 'on' : 'off'})`, Set: `Set (${set ? 'on' : 'off'})`, Hole: `Hole (${hole.toLowerCase()})` })[k] ?? k).join('/')

    ctx.print(`${designation(chosen)}: ${partFamily(chosen.family)!.name}.`)
    for (;;) {
      const r = await ctx.getPoint(`Specify insertion point or [${asks()}]: `, {
        base: null,
        keywords,
        preview: (c) => fitted(seatAt(c, true)).parts.flatMap((p) => outline.at(p.recipe, p.seat)),
      })
      if (r.kind === 'keyword') {
        if (r.keyword === 'Match') {
          match = !match
          ctx.print(match ? 'Match on: the size and length follow the hole or shaft.' : 'Match off.')
          continue
        }
        if (r.keyword === 'Set') {
          set = !set
          ctx.print(set ? 'Set on: the screw brings its washers and, in a through hole, its nut.' : 'Set off.')
          continue
        }
        if (r.keyword === 'Hole') {
          const kind = await askKeyword(ctx, `Hole where there is none [${kinds.join('/')}] <${hole}>: `, kinds, hole)
          if (kind === null) break
          hole = kind as HoleKind
          continue
        }
        const back = placed.pop()
        if (!back) ctx.print('Nothing to undo.')
        else {
          for (const p of back.parts) ctx.doc.removeEntity(p.id)
          dropUnused(ctx.doc, back.parts.map((p) => p.name))
          const e = back.cut && ctx.doc.getEntity(back.cut.id)
          if (e?.type === 'SOLID3D') {
            e.props = back.cut!.before
            ctx.doc.touch()
          }
        }
        continue
      }
      if (r.kind !== 'point') break
      const seat = seatAt(r.point, r.pick)
      const { parts, plan } = fitted(seat)
      const names = parts.map((p) => designation(p.recipe))
      const own = names.find((n) => ctx.doc.editingBlock && blockContains(ctx.doc, n, ctx.doc.editingBlock))
      if (own) {
        ctx.print(`A block cannot contain itself: "${own}".`)
        continue
      }
      try {
        for (const p of parts) ensurePart(ctx.doc, p.recipe)
      } catch (err) {
        ctx.print(`${err instanceof Error ? err.message : String(err)}: rename it (RENAME) to place this part.`)
        return
      }
      const solid = plan && ctx.doc.getEntity(plan.solid)
      const cut = solid?.type === 'SOLID3D' ? { id: solid.id, before: solid.props } : undefined
      if (solid?.type === 'SOLID3D') {
        solid.props = drill(solid.props, plan!)
        ctx.doc.touch()
      }
      placed.push({ cut, parts: parts.map((p, i) => ({ id: ctx.doc.addEntity({ type: 'INSERT', layer: ctx.currentLayerId(), props: insertAt(names[i], p.seat) }).id, name: names[i] })) })
      last = parts[0].recipe
      ctx.app.partUsed?.(last)
      const s = plan?.seat ?? seat
      const where = s.d ? ` ${s.kind === 'shaft' ? 'on the' : plan ? 'in a new' : 'in the'} ${s.thread ?? `Ø${num(s.d)}`} ${s.kind}` : ''
      ctx.print(`${names.join(', ')} placed${where}.`)
      if (hole !== 'None' && !plan && seat.kind === 'face') ctx.print('No hole was made: click a face of a solid of the drawing (a block is opened with BEDIT).')
    }
    const total = placed.reduce((n, p) => n + p.parts.length, 0)
    if (total > 1) ctx.print(`${total} parts placed.`)
  },
}
