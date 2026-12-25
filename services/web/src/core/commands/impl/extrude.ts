import { profileArcs, profileOf } from '../../editing/extrude'
import { alongDirection, alongPath, axisOf, build, pathOf, regionItem, ringOf, solidFor, type Extrudable } from '../../editing/extrudeBuild'
import { vadd as add, vscale as mul, vsub as sub } from '../../geom/vec3'
import type { SolidProps } from '../../document/types'
import type { Vec3 } from '../../math'
import type { Command } from '../types'
import { askDistance, askNumber, fmt } from '../ask'
import { viewZ } from './primitives'
import { heightPreview, signedHeight } from '../height'

export const extrudeCommand: Command = {
  name: 'EXTRUDE',
  planar: true,
  aliases: ['EXT'],
  description: 'Extrude a closed 2D profile into a solid (a circle becomes a parametric cylinder)',
  async run(ctx) {
    const ids = await ctx.getSelection('Select objects to extrude: ')
    if (ids === null || ids.length === 0) return

    const items: Extrudable[] = []
    for (const id of ids) {
      const e = ctx.doc.getEntity(id)
      if (!e) continue
      if (e.type === 'CIRCLE') {
        items.push({ id, circle: { center: e.props.center, radius: e.props.radius, normal: e.props.normal } })
        continue
      }
      if (e.type === 'REGION') {
        const r = regionItem(id, e.props)
        if (r) items.push(r)
        continue
      }
      const p = profileOf(e)
      const arcs = profileArcs(e)
      if (p) items.push({ id, profile: p, ...(arcs.length ? { arcs } : {}) })
    }
    if (items.length === 0) {
      ctx.print('No closed profile selected (use RECTANGLE, closed PLINE, CIRCLE or REGION).')
      return
    }

    // Opciones del CAD clásico: Direction (dos puntos), Path (barrido por una curva) y Taper angle.
    const ring0 = ringOf(items[0])
    const c0 = mul(ring0.reduce(add, [0, 0, 0] as Vec3), 1 / ring0.length)
    const profileBase = { x: c0[0], y: c0[1], z: c0[2] }
    let taper = 0
    let made: SolidProps[] | null = null
    while (!made) {
      const r = await askDistance(ctx, 'EXTRUDE.height', `Specify height of extrusion or [Direction/Path/Taper angle]${taper ? ` (taper ${fmt(taper)}°)` : ''}`, {
        // La altura con el cursor se mide desde el perfil (no desde el origen del dibujo).
        base: profileBase,
        valid: (v) => v !== 0,
        keywords: ['Direction', 'Path', 'Taper'],
        // Con el cursor, la altura se toma sobre el eje de extrusión y con signo: el sólido crece hacia el lado
        // donde está el cursor (un número tecleado positivo crece hacia quien mira).
        measure: (p) => signedHeight(ctx, c0, axisOf(items[0], viewZ(ctx)), p),
        preview: heightPreview(ctx, c0, () => axisOf(items[0], viewZ(ctx)), (h) =>
          items.flatMap((it) => {
            // Con inclinación, los agujeros se abren mientras el contorno se cierra (las paredes acompañan a la región).
            const props = build(it, (x, hole) => solidFor(x, h, hole ? -taper : taper, viewZ(ctx)))
            return props ? [props] : []
          }),
        ),
      })
      if (r.kind === 'cancel') return
      if (r.kind === 'keyword' && r.keyword === 'Taper') {
        const a = await askNumber(ctx, `Specify angle of taper for extrusion <${fmt(taper)}>: `, {
          def: taper,
          check: (v) => (Math.abs(v) < 90 ? null : 'The taper angle must be between -90 and 90.'),
        })
        if (a === null) return
        if (a.kind === 'number') taper = a.value
        continue
      }
      if (r.kind === 'keyword' && r.keyword === 'Direction') {
        const p1 = await ctx.getPoint('Specify start point of direction: ')
        if (p1.kind !== 'point') return
        const from: Vec3 = [p1.point.x, p1.point.y, p1.point.z]
        const p2 = await ctx.getPoint('Specify end point of direction: ', {
          base: p1.point,
          preview: (c) => {
            const d = sub([c.x, c.y, c.z], from)
            return Math.hypot(...d) < 1e-9 ? [] : items.map((it) => ({ kind: 'solid' as const, props: build(it, (x) => alongDirection(ringOf(x), d))! }))
          },
        })
        if (p2.kind !== 'point') return
        const d: Vec3 = [p2.point.x - p1.point.x, p2.point.y - p1.point.y, p2.point.z - p1.point.z]
        if (Math.hypot(...d) < 1e-9) {
          ctx.print('The direction cannot have zero length.')
          continue
        }
        made = items.map((it) => build(it, (x) => alongDirection(ringOf(x), d))!)
        break
      }
      if (r.kind === 'keyword' && r.keyword === 'Path') {
        const sel = await ctx.getSelection('Select extrusion path: ')
        if (!sel?.length) return
        const path = sel.map((id) => ctx.doc.getEntity(id)).map((e) => (e && !items.some((it) => it.id === e.id) ? pathOf(e) : null)).find((x) => x)
        if (!path) {
          ctx.print('The path must be a line, polyline, arc or spline.')
          continue
        }
        const swept = items.map((it) => build(it, (x) => alongPath(ringOf(x), path.points, path.smooth)))
        if (swept.some((x) => !x)) {
          ctx.print('The path lies in the plane of the profile: it cannot be extruded along it.')
          continue
        }
        made = swept as SolidProps[]
        break
      }
      if (r.kind !== 'distance' || r.value === 0) {
        ctx.print('Invalid height.')
        continue
      }
      const out = items.map((it) => build(it, (x, hole) => solidFor(x, r.value, hole ? -taper : taper, viewZ(ctx))))
      if (out.some((x) => !x)) {
        ctx.print('The taper angle is too large for that height: the profile would vanish.')
        continue
      }
      made = out as SolidProps[]
    }
    items.forEach((it, i) => {
      ctx.doc.addEntity({ type: 'SOLID3D', layer: ctx.currentLayerId(), props: made![i] })
      ctx.doc.removeEntity(it.id) // el perfil se consume
    })
    ctx.app.clearSelection()
    ctx.print(`Extruded ${items.length} profile(s).`)
  },
}
