import type { DimensionEntity } from '../../document/types'
import { applyDimSymbol, type DimSymbolKind } from '../../dimension/symbols'
import { askKeyword } from '../ask'
import type { Command } from '../types'

/**
 * DIMSYMBOL: agrega a las cotas elegidas un símbolo normalizado (ISO 129-1 / IRAM 4513) o la clase de
 * tolerancia ISO 286, en su texto manual con `<>`. Un paso de deshacer.
 */
const KEYWORDS = ['Diameter', 'Spherical', 'sQuare', 'Reference', 'Count', 'CHamfer', 'DEpth', 'CBore', 'CSink', 'Fit', 'None']
const KIND: Record<string, DimSymbolKind> = {
  Diameter: 'diameter',
  Spherical: 'spherical',
  sQuare: 'square',
  Reference: 'reference',
  Count: 'count',
  CHamfer: 'chamfer',
  DEpth: 'depth',
  CBore: 'counterbore',
  CSink: 'countersink',
  Fit: 'fit',
  None: 'none',
}

const ARG_PROMPT: Partial<Record<DimSymbolKind, [string, string]>> = {
  count: ['Enter number of features <2>: ', '2'],
  depth: ['Enter depth: ', ''],
  fit: ['Enter ISO 286 tolerance class (H7, g6, H7/g6): ', ''],
}

export const dimSymbolCommand: Command = {
  name: 'DIMSYMBOL',
  aliases: ['DIMSYM'],
  description:
    'Standard dimension symbols (ISO 129-1 / IRAM 4513): diameter, spherical (SR/S⌀), square □, reference (), count 4×, chamfer × 45°, depth ↧, counterbore ⌴, countersink ⌵, ISO 286 class (H7, g6) [Diameter/Spherical/sQuare/Reference/Count/CHamfer/DEpth/CBore/CSink/Fit/None]',
  async run(ctx) {
    const ids = await ctx.getSelection('Select dimensions: ')
    const dims = (ids ?? []).map((id) => ctx.doc.getEntity(id)).filter((e): e is DimensionEntity => e?.type === 'DIMENSION' && e.props.dimType !== 'LEADER' && e.props.dimType !== 'MLEADER')
    if (!dims.length) return ctx.print('No dimensions selected.')
    const kw = await askKeyword(ctx, `Enter symbol [${KEYWORDS.join('/')}] <Diameter>: `, KEYWORDS, 'Diameter')
    if (!kw) return
    const kind = KIND[kw]
    let arg: string | undefined
    const ask = ARG_PROMPT[kind]
    if (ask) {
      const s = await ctx.getString(ask[0], ask[1] ? { default: ask[1] } : undefined)
      if (s === null) return
      arg = s
    }
    let texts: (string | null)[]
    try {
      texts = dims.map((d) => applyDimSymbol(d.props.textOverride, kind, d.props.dimType, arg))
    } catch (err) {
      return ctx.print(err instanceof Error ? err.message : String(err))
    }
    dims.forEach((d, i) => (d.props.textOverride = texts[i]))
    ctx.doc.touch()
    ctx.print(`${dims.length} dimension(s) updated.`)
  },
}
