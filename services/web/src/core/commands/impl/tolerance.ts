import { toVec3, type Pt, type Vec3 } from '../../math'
import type { DimensionProps } from '../../document/types'
import { dimScaleFactor, hAxes } from '../../dimension/dimGeometry'
import { emptyGdtRow, formatGdt, gdtLayout, nextDatumLetter, parseGdt, parseGdtRowSpec, validDatumLetter, type GdtFrame, type GdtRow } from '../../dimension/gdt'
import { askKeyword } from '../ask'
import { recall, remember } from '../memory'
import type { Command, CommandContext } from '../types'
import { addDim, baseProps, preview } from './dim'

/**
 * Tolerancias geométricas: marco de control (`TOLERANCE`, ISO 1101) y símbolo de identificación de
 * referencia (`DATUM`, ISO 5459). Ambos son cotas (`DIMENSION` con `dimType` `'TOLERANCE'` / `'DATUM'`): toman el
 * estilo de cota actual y se mueven, giran, escalan y exportan como las demás.
 */

const toPt = (v: Vec3): Pt => ({ x: v[0], y: v[1], z: v[2] })
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const scl = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s]
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/** Texto DXF crudo (`{\Fgdt;j}%%v0.1%%vA`) tecleado en vez de las casillas. */
const RAW_GDT = /\{\\Fgdt;|%%v/i

/** Lee un renglón; Enter vacío = `null` (sin renglón) si `optional`, cancelar si no. */
async function askRow(ctx: CommandContext, prompt: string, optional: boolean): Promise<GdtRow | string | null | undefined> {
  for (;;) {
    const s = await ctx.getString(prompt, optional ? { default: '' } : undefined)
    if (s === null) return undefined
    if (!s.trim()) return optional ? null : undefined
    if (RAW_GDT.test(s)) return s
    const row = parseGdtRowSpec(s)
    if (typeof row !== 'string') return row
    ctx.print(row)
  }
}

/**
 * El texto del cuadro por la línea de comandos (`-TOLERANCE`, o `TOLERANCE` sin diálogo). `null` = cancelado o vacío.
 * El texto DXF crudo se guarda tal cual lo escribió el usuario.
 */
export async function askGdtText(ctx: CommandContext): Promise<string | null> {
  const first = await askRow(ctx, 'Enter first row (symbol|tolerance|…|datums, e.g. POS|D0.1(M)|A|B): ', false)
  if (!first) return null
  // El texto del CAD clásico trae el cuadro entero (renglones, zona proyectada e identificador).
  if (typeof first === 'string') return first.trim() || null
  const frame: GdtFrame = { rows: [first] }
  const second = await askRow(ctx, 'Enter second row <none>: ', true)
  if (second === undefined) return null
  if (typeof second === 'string') ctx.print('Raw tolerance text only goes in the first row; second row ignored.')
  else if (second) frame.rows.push(second)
  const height = await ctx.getString('Enter projected tolerance zone height <none>: ', { default: '' })
  if (height === null) return null
  if (height.trim()) {
    // La altura de la zona proyectada va siempre con su símbolo Ⓟ (`10`, `10P` o sólo `P`).
    const m = /^(.*?)\s*[PⓅ]?$/i.exec(height.trim())!
    if (m[1]) frame.height = m[1]
    frame.projected = true
  }
  for (;;) {
    const id = await ctx.getString('Enter datum identifier <none>: ', { default: '' })
    if (id === null) return null
    if (!id.trim()) break
    if (validDatumLetter(id)) {
      frame.datumId = id.trim().toUpperCase()
      break
    }
    ctx.print('Datum identifiers are one or two capital letters.')
  }
  return formatGdt(frame) || null
}

/**
 * El texto del cuadro que pide `TOLERANCE`: el diálogo si la interfaz lo ofrece; si no (scripts, agentes, tests), la
 * línea de comandos. `null` = cancelado o vacío.
 */
export async function askToleranceText(ctx: CommandContext): Promise<string | null> {
  const fromDialog = await ctx.app.toleranceDialog?.({ rows: [emptyGdtRow()] })
  if (fromDialog === null) return null
  return fromDialog ? formatGdt(fromDialog) || null : askGdtText(ctx)
}

/** Ancho del primer renglón del cuadro con el estilo de `p`. */
function frameWidth(p: Pick<DimensionProps, 'style'>, text: string): number {
  return gdtLayout(parseGdt(text), p.style.DIMTXT * dimScaleFactor(p.style)).width
}

/**
 * Marco al final de una directriz (`LEADER`/`QLEADER` con `Tolerance`): si el último tramo va hacia la izquierda, el
 * cuadro queda a la izquierda del último punto (se une por su lado derecho), como el CAD clásico.
 */
export function frameOnLeader(base: ReturnType<typeof baseProps>, pts: Vec3[], text: string): DimensionProps {
  const last = pts[pts.length - 1]
  const [u] = hAxes(base.normal ?? [0, 0, 1], base.hdir)
  const leftward = pts.length >= 2 && dot(sub(last, pts[pts.length - 2]), u) < -1e-9
  const textPos = leftward ? sub(last, scl(u, frameWidth(base, text))) : last
  return { ...base, dimType: 'TOLERANCE', points: pts, textPos, textOverride: text }
}

/** Pide la ubicación del cuadro (con vista previa) y lo agrega. */
async function placeFrame(ctx: CommandContext, text: string): Promise<void> {
  const base = baseProps(ctx)
  const at = await ctx.getPoint('Enter tolerance location: ', {
    base: null,
    preview: (c) => preview({ ...base, dimType: 'TOLERANCE', points: [], textPos: toVec3(c), textOverride: text }),
  })
  if (at.kind !== 'point') return
  addDim(ctx, { ...base, dimType: 'TOLERANCE', points: [], textPos: toVec3(at.point), textOverride: text })
}

export const toleranceCommand: Command = {
  name: 'TOLERANCE',
  aliases: ['TOL'],
  description: 'Geometric tolerance feature control frame (ISO 1101)',
  async run(ctx) {
    const text = await askToleranceText(ctx)
    if (text) await placeFrame(ctx, text)
  },
}

export const toleranceCliCommand: Command = {
  name: '-TOLERANCE',
  aliases: [],
  description: 'Geometric tolerance frame from the command line: rows typed as POS|D0.1(M)|A|B',
  async run(ctx) {
    const text = await askGdtText(ctx)
    if (text) await placeFrame(ctx, text)
  },
}

/** Letras de referencia ya usadas en el dibujo (símbolos de referencia e identificadores de los marcos). */
function usedDatumLetters(ctx: CommandContext): string[] {
  const out: string[] = []
  for (const e of ctx.doc.entities) {
    if (e.type !== 'DIMENSION') continue
    if (e.props.dimType === 'DATUM' && e.props.textOverride) out.push(e.props.textOverride)
    else if (e.props.dimType === 'TOLERANCE') {
      const id = parseGdt(e.props.textOverride ?? '').datumId
      if (id) out.push(id)
    }
  }
  return out
}

const TRIANGLES = ['Filled', 'Open'] as const

export const datumCommand: Command = {
  name: 'DATUM',
  aliases: ['DATUMSYMBOL'],
  description: 'Datum feature symbol: letter in a frame joined to a datum triangle (ISO 5459)',
  async run(ctx) {
    const next = nextDatumLetter(usedDatumLetters(ctx))
    let letter = ''
    for (;;) {
      const s = await ctx.getString(`Enter datum letter <${next}>: `, { default: next })
      if (s === null) return
      if (validDatumLetter(s)) {
        letter = s.trim().toUpperCase()
        break
      }
      ctx.print('Datum letters are one or two capital letters.')
    }
    let feature: Vec3 | null = null
    while (!feature) {
      const r = await ctx.getPoint('Specify point on the datum feature or [Triangle]: ', { keywords: ['Triangle'] })
      if (r.kind === 'cancel') return
      if (r.kind === 'point') {
        feature = toVec3(r.point)
        break
      }
      const cur = TRIANGLES[recall('DATUM.open') ? 1 : 0]
      const k = await askKeyword(ctx, `Enter triangle type [Filled/Open] <${cur}>: `, [...TRIANGLES], cur)
      if (k === null) return
      remember('DATUM.open', k === 'Open' ? 1 : 0)
    }
    const open = !!recall('DATUM.open')
    const base = baseProps(ctx)
    const make = (c: Vec3): DimensionProps => ({ ...base, dimType: 'DATUM', points: [feature], textPos: c, textOverride: letter, ...(open ? { datumOpen: true } : {}) })
    const at = await ctx.getPoint('Specify datum frame location: ', { base: toPt(feature), preview: (c) => preview(make(toVec3(c))) })
    if (at.kind !== 'point') return
    addDim(ctx, make(toVec3(at.point)))
  },
}
