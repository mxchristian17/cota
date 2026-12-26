import { pointMap } from '../../editing/block'
import { solidTopology, type Topology } from '../../editing/topology'
import type { InsertProps, PartRecipe } from '../../document/types'
import { unitToMm } from '../../layout/scale'
import { toVec3, type Pt, type Vec3 } from '../../math'
import { dropUnused } from '../../parts/change'
import { fitTo } from '../../parts/fit'
import { designation, ensurePart, FAMILIES, partBlock, partFamily } from '../../parts/library'
import { parsePart, searchParts } from '../../parts/search'
import { SeatFinder, type Seat } from '../../parts/seat'
import type { PreviewShape } from '../../preview'
import { ucsZ, WORLD_UCS } from '../../ucs'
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
  description: 'Place standard parts from the command line, e.g. -PARTS "ISO 4017 M8 x 40"; Match takes the size and length from the hole or shaft',
  async run(ctx) {
    const chosen = await askPart(ctx)
    if (!chosen) return
    last = chosen
    const mm = unitToMm(ctx.doc.units)
    const finder = new SeatFinder(ctx.doc)
    const outline = new Outline(mm)
    const up = ucsZ(ctx.app.getUcs?.() ?? WORLD_UCS)
    const placed: Array<{ id: string; name: string }> = []
    let match = false

    /** Dónde va en ese punto. Un clic mira por el rayo de la vista; una coordenada, si hay un agujero centrado ahí. */
    const seatAt = (p: Pt, pick?: PointPick | true): Seat => {
      const free: Seat = { kind: 'face', at: toVec3(p), n: up }
      if (!pick) return finder.atPoint(toVec3(p)) ?? free
      const ray = ctx.app.viewRay?.(p)
      return finder.onRay(ray?.origin ?? [p.x, p.y, 1e6], ray?.dir ?? [0, 0, -1], partFamily(chosen.family)!.fits === 'shaft') ?? free
    }
    const fitted = (seat: Seat): PartRecipe => (match ? fitTo(chosen, seat, mm) : chosen)

    ctx.print(`${designation(chosen)}: ${partFamily(chosen.family)!.name}.`)
    for (;;) {
      const r = await ctx.getPoint(`Specify insertion point or [Match (${match ? 'on' : 'off'})/Undo]: `, {
        base: null,
        keywords: ['Match', 'Undo'],
        preview: (c) => {
          const seat = seatAt(c, true)
          return outline.at(fitted(seat), seat)
        },
      })
      if (r.kind === 'keyword') {
        if (r.keyword === 'Match') {
          match = !match
          ctx.print(match ? 'Match on: the size and length follow the hole or shaft.' : 'Match off.')
          continue
        }
        const back = placed.pop()
        if (!back) ctx.print('Nothing to undo.')
        else {
          ctx.doc.removeEntity(back.id)
          dropUnused(ctx.doc, [back.name])
        }
        continue
      }
      if (r.kind !== 'point') break
      const seat = seatAt(r.point, r.pick)
      const recipe = fitted(seat)
      const name = designation(recipe)
      if (ctx.doc.editingBlock && blockContains(ctx.doc, name, ctx.doc.editingBlock)) {
        ctx.print(`A block cannot contain itself: "${name}".`)
        continue
      }
      try {
        ensurePart(ctx.doc, recipe)
      } catch (err) {
        ctx.print(`${err instanceof Error ? err.message : String(err)}: rename it (RENAME) to place this part.`)
        return
      }
      const e = ctx.doc.addEntity({ type: 'INSERT', layer: ctx.currentLayerId(), props: insertAt(name, seat) })
      placed.push({ id: e.id, name })
      last = recipe
      ctx.app.partUsed?.(recipe)
      const where = seat.d ? ` ${seat.kind === 'hole' ? 'in the' : 'on the'} ${seat.thread ?? `Ø${num(seat.d)}`} ${seat.kind}` : ''
      ctx.print(`${name} placed${where}.`)
    }
    if (placed.length > 1) ctx.print(`${placed.length} parts placed.`)
  },
}
