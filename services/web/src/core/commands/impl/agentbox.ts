import type { Command } from '../types'
import type { PreviewShape } from '../../preview'
import { pt, type Pt } from '../../math'
import { agentBridge } from '../../agentBridge'

const NO_PANEL = 'The agent panel needs the drawing window.'

function boxPreview(a: Pt, b: Pt): PreviewShape[] {
  const c = [pt(a.x, a.y, a.z), pt(b.x, a.y, a.z), pt(b.x, b.y, a.z), pt(a.x, b.y, a.z)]
  return c.map((p, i) => ({ kind: 'line' as const, a: p, b: c[(i + 1) % 4] }))
}

/**
 * AGENTBOX: cajas de contexto del agente. Acotan lo que el agente ve del dibujo (no lo que hacen los
 * comandos): una ventana de dos esquinas o una caja alrededor de lo seleccionado se suman a las de la conversación
 * abierta; List las muestra y Clear las quita. Es sólo del usuario: el agente usa `set_context_boxes` (`policy.ts`).
 */
export const agentboxCommand: Command = {
  name: 'AGENTBOX',
  aliases: [],
  description: 'Limit what the modeling agent sees to boxes of the drawing (a window or the selected objects); it does not limit what commands do',
  async run(ctx) {
    const boxes = agentBridge.boxes()
    if (!boxes) return ctx.print(NO_PANEL)
    const r = await ctx.getPoint('Agent context box: first corner or [Selected/List/Clear] <Selected>: ', { keywords: ['Selected', 'List', 'Clear'], enterKeyword: 'Selected' })
    if (r.kind === 'cancel') return
    if (r.kind === 'point') {
      const a = r.point
      const b = await ctx.getPoint('Specify opposite corner: ', { base: a, corner: true, preview: (c) => boxPreview(a, c) })
      if (b.kind !== 'point') return
      return ctx.print(boxes.add([a.x, a.y, a.z], [b.point.x, b.point.y, b.point.z]))
    }
    if (r.keyword === 'List') {
      const lines = boxes.list()
      for (const line of lines.length ? lines : ['No agent context boxes: the agent sees the whole drawing.']) ctx.print(line)
      return
    }
    if (r.keyword === 'Clear') return ctx.print(boxes.clear())
    const pre = ctx.app.preselection?.() ?? []
    const ids = pre.length ? pre : await ctx.getSelection('Select objects: ')
    if (ids?.length) ctx.print(boxes.around(ids))
  },
}
