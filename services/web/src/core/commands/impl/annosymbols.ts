import { toVec3, type Pt, type Vec3 } from '../../math'
import type { DimensionProps } from '../../document/types'
import { hAxes } from '../../dimension/dimGeometry'
import { normalizeSymbolText, type AnnoSymbolType } from '../../dimension/annoSymbols'
import { formatSurface, laySymbolOf, SURFACE_PROCESSES, type SurfaceSymbol } from '../../dimension/surfaceSymbol'
import { applyWeldFlag, formatWeld, parseWeldSide, type WeldSide, type WeldSymbol } from '../../dimension/weldSymbol'
import { formatEdge, normalizeEdgeValue, parseEdge, validEdgeValue, type EdgeSymbol } from '../../dimension/edgeSymbol'
import { stripUnderscore } from '../CommandEngine'
import { askKeyword } from '../ask'
import { matchKeyword } from '../keywords'
import type { Command, CommandContext } from '../types'
import { addDim, baseProps, preview } from './dim'

/**
 * Símbolos de fabricación: estado superficial (`SURFTEXTURE`, ISO 21920-1), soldadura (`WELDSYMBOL`,
 * ISO 2553) y aristas (`EDGESYMBOL`, ISO 13715). Son cotas (`DIMENSION` `'SURFACE'`/`'WELD'`/`'EDGE'`) con el
 * contenido en `textOverride`: toman el estilo de cota actual y se mueven, giran, escalan y exportan como las demás.
 * Cada comando abre su diálogo; sin diálogo (scripts, agentes, tests) pide todo por la línea de comandos, como su
 * variante `-`. En el primer prompt de la línea de comandos también se puede teclear la especificación entera.
 */

/** Contenido inicial de cada diálogo. */
const DEFAULTS: Record<AnnoSymbolType, string> = { SURFACE: 'MRR|Ra 3,2', WELD: 'ARROW=a5 FILLET', EDGE: '-0,3' }

/** Especificación tecleada entera (`MRR|Ra 3,2`, `ARROW=a5 FILLET`). */
const isSpec = (s: string): boolean => /[|=]/.test(s)

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/** Texto libre opcional: `''` si se dejó vacío, `null` si se canceló. */
async function optional(ctx: CommandContext, prompt: string): Promise<string | null> {
  const s = await ctx.getString(prompt, { default: '' })
  return s === null ? null : s.trim()
}

// --- Estado superficial ------------------------------------------------------------------------------------------

/** Proceso: palabra del prompt (`Any/Required/Prohibited`) o abreviatura de la norma (`APA`, `MRR`, `NMR`). */
function processOf(s: string): SurfaceSymbol['process'] | null {
  const t = stripUnderscore(s).trim().toUpperCase()
  const byCode = SURFACE_PROCESSES.find((p) => p.id === t)
  if (byCode) return byCode.id
  const k = matchKeyword(t, SURFACE_PROCESSES.map((p) => p.key))
  return SURFACE_PROCESSES.find((p) => p.key === k)?.id ?? null
}

/** Renglones de requisito, hasta que se deja uno vacío. `null` = cancelado. */
async function askRequirements(ctx: CommandContext): Promise<string[] | null> {
  const lines: string[] = []
  for (let i = 0; i < 6; i++) {
    const t = await optional(ctx, i ? 'Enter next requirement <done>: ' : 'Enter surface texture requirement (e.g. Ra 3,2) <none>: ')
    if (t === null) return null
    if (!t) break
    lines.push(t)
  }
  return lines
}

async function askLay(ctx: CommandContext): Promise<SurfaceSymbol['lay'] | '' | null> {
  for (;;) {
    const t = await optional(ctx, 'Enter lay symbol (=, PERP, X, M, C, R, P) <none>: ')
    if (t === null) return null
    const lay = laySymbolOf(t)
    if (lay !== null) return lay
    ctx.print('Invalid lay symbol. Use =, PERP, X, M, C, R or P.')
  }
}

/** El símbolo de estado superficial por la línea de comandos (`-SURFTEXTURE`). `null` = cancelado. */
export async function askSurfaceText(ctx: CommandContext): Promise<string | null> {
  let process: SurfaceSymbol['process'] | null = null
  while (!process) {
    const s = await ctx.getString('Enter material removal [Any/Required/Prohibited] <Required>: ', { default: 'Required' })
    if (s === null) return null
    if (isSpec(s)) return normalizeSymbolText('SURFACE', s)
    process = processOf(s)
    if (!process) ctx.print('Invalid option keyword.')
  }
  const lines = await askRequirements(ctx)
  if (!lines) return null
  const method = await optional(ctx, 'Enter manufacturing method <none>: ')
  if (method === null) return null
  const lay = await askLay(ctx)
  if (lay === null) return null
  const allowance = await optional(ctx, 'Enter machining allowance <none>: ')
  if (allowance === null) return null
  const around = await askKeyword(ctx, 'All around the outline? [Yes/No] <No>: ', ['Yes', 'No'], 'No')
  if (around === null) return null
  return formatSurface({ process, lines, ...(method ? { method } : {}), ...(lay ? { lay } : {}), ...(allowance ? { allowance } : {}), ...(around === 'Yes' ? { allAround: true } : {}) })
}

/** Dirección horizontal (`hdir`) girada `deg` grados desde la de `base`. */
const turned = (base: ReturnType<typeof baseProps>, deg: number): Pick<DimensionProps, 'hdir'> => {
  const h = (base.hdir ?? 0) + deg
  return Math.abs(h % 360) < 1e-9 ? {} : { hdir: h }
}

/** Ángulo (grados) de `at` → `c` en los ejes de la cota nueva. */
function angleTo(base: ReturnType<typeof baseProps>, at: Vec3, c: Vec3): number {
  const [u, v] = hAxes(base.normal ?? [0, 0, 1], base.hdir)
  const d = sub(c, at)
  return Math.hypot(dot(d, u), dot(d, v)) < 1e-12 ? 0 : (Math.atan2(dot(d, v), dot(d, u)) * 180) / Math.PI
}

/** Punta de flecha y ubicación del símbolo (con vista previa); lo agrega. */
async function placeWithLeader(ctx: CommandContext, type: AnnoSymbolType, text: string, tipPrompt: string, atPrompt: string, tip?: Pt): Promise<void> {
  let from = tip
  if (!from) {
    const r = await ctx.getPoint(tipPrompt, { base: null })
    if (r.kind !== 'point') return
    from = r.point
  }
  const base = baseProps(ctx)
  const t = toVec3(from)
  const make = (c: Vec3): DimensionProps => ({ ...base, dimType: type, points: [t], textPos: c, textOverride: text })
  const at = await ctx.getPoint(atPrompt, { base: from, preview: (c) => preview(make(toVec3(c))) })
  if (at.kind === 'point') addDim(ctx, make(toVec3(at.point)))
}

/** Ubicación del símbolo de estado superficial: un punto y el giro, o con directriz. */
async function placeSurface(ctx: CommandContext, text: string): Promise<void> {
  const base = baseProps(ctx)
  const make = (at: Vec3, deg = 0): DimensionProps => ({ ...base, dimType: 'SURFACE', points: [], textPos: at, textOverride: text, ...turned(base, deg) })
  const r = await ctx.getPoint('Specify symbol location or [Leader]: ', { base: null, keywords: ['Leader'], preview: (c) => preview(make(toVec3(c))) })
  if (r.kind === 'cancel') return
  if (r.kind === 'keyword') return placeWithLeader(ctx, 'SURFACE', text, 'Specify arrow point: ', 'Specify symbol location: ')
  const at = toVec3(r.point)
  const a = await ctx.getAngle('Specify rotation angle <0>: ', { base: r.point, default: 0, preview: (c) => preview(make(at, angleTo(base, at, toVec3(c)))) })
  if (a.kind === 'angle') addDim(ctx, make(at, a.deg))
}

// --- Soldadura ---------------------------------------------------------------------------------------------------

/** Un lado (`a5 FILLET 100`): el lado, `null` si se dejó vacío, el texto entero si `whole`, `undefined` = cancelado. */
async function askWeldSide(ctx: CommandContext, prompt: string, whole: boolean): Promise<WeldSide | string | null | undefined> {
  for (;;) {
    const s = await ctx.getString(prompt, { default: '' })
    if (s === null) return undefined
    if (whole && isSpec(s)) return s
    const side = parseWeldSide(s)
    if (typeof side !== 'string') return side
    ctx.print(side)
  }
}

/** Opciones sueltas (`FIELD AROUND M`); `false` si alguna no se entiende. */
function weldFlags(w: WeldSymbol, s: string): boolean {
  for (const word of s.split(/[\s,]+/).filter(Boolean)) {
    if (!applyWeldFlag(w, word.toUpperCase())) {
      return false
    }
  }
  return true
}

/** El símbolo de soldadura por la línea de comandos (`-WELDSYMBOL`). `null` = cancelado o vacío. */
export async function askWeldText(ctx: CommandContext): Promise<string | null> {
  const arrow = await askWeldSide(ctx, 'Enter arrow side weld (size SYMBOL length, e.g. a5 FILLET 100) <none>: ', true)
  if (arrow === undefined) return null
  if (typeof arrow === 'string') return normalizeSymbolText('WELD', arrow) || null
  const other = await askWeldSide(ctx, 'Enter other side weld <none>: ', false)
  if (other === undefined || typeof other === 'string') return null
  if (!arrow && !other) {
    ctx.print('No weld given.')
    return null
  }
  const w: WeldSymbol = { ...(arrow ? { arrow } : {}), ...(other ? { other } : {}) }
  const tail = await optional(ctx, 'Enter tail (welding process, e.g. 111) <none>: ')
  if (tail === null) return null
  if (tail) w.tail = tail
  for (;;) {
    const s = await optional(ctx, 'Enter supplementary symbols (FIELD, AROUND, M, MR, DASHABOVE) <none>: ')
    if (s === null) return null
    if (weldFlags(w, s)) break
    ctx.print('Use FIELD, AROUND, M, MR or DASHABOVE.')
  }
  return formatWeld(w)
}

// --- Aristas -----------------------------------------------------------------------------------------------------

/** El símbolo de aristas por la línea de comandos (`-EDGESYMBOL`). `null` = cancelado. */
export async function askEdgeText(ctx: CommandContext): Promise<string | null> {
  let value = ''
  while (!value) {
    const s = await ctx.getString('Enter edge size (e.g. +0,3, -0,3, ±0,05; two values = limits): ')
    if (s === null || !s.trim()) return null
    if (isSpec(s) && validEdgeValue(parseEdge(s).value)) return normalizeSymbolText('EDGE', s)
    if (validEdgeValue(s)) value = normalizeEdgeValue(s)
    else ctx.print('Edge sizes start with +, - or ± (e.g. -0,3).')
  }
  const area = await askKeyword(ctx, 'Enter size position [A1/A2/A3] <A1>: ', ['A1', 'A2', 'A3'], 'A1')
  if (area === null) return null
  return formatEdge({ value, ...(area === 'A1' ? {} : { area: area.toLowerCase() as 'a2' | 'a3' }) })
}

/** Excepciones de la indicación general (`+0,3 -0,1`). `null` = cancelado. */
async function askExceptions(ctx: CommandContext): Promise<string[] | null> {
  for (;;) {
    const s = await optional(ctx, 'Enter exceptions (e.g. +0,3 -0,1) <none>: ')
    if (s === null) return null
    const list = normalizeEdgeValue(s).split(' ').filter(Boolean)
    if (list.every(validEdgeValue)) return list
    ctx.print('Each exception is one edge size with its sign (e.g. +0,3).')
  }
}

/** Indicación general (rótulo): sin directriz. */
async function placeNote(ctx: CommandContext, text: string): Promise<void> {
  const base = baseProps(ctx)
  const make = (c: Vec3): DimensionProps => ({ ...base, dimType: 'EDGE', points: [], textPos: c, textOverride: text })
  const at = await ctx.getPoint('Specify note location: ', { base: null, preview: (c) => preview(make(toVec3(c))) })
  if (at.kind === 'point') addDim(ctx, make(toVec3(at.point)))
}

/** Ubicación del símbolo de aristas: punto de la arista y del símbolo, o `General` (nota del rótulo). */
async function placeEdge(ctx: CommandContext, text: string): Promise<void> {
  const e: EdgeSymbol = parseEdge(text)
  if (e.general) return placeNote(ctx, text)
  const r = await ctx.getPoint('Specify point on the edge or [General]: ', { base: null, keywords: ['General'] })
  if (r.kind === 'cancel') return
  if (r.kind === 'point') return placeWithLeader(ctx, 'EDGE', text, '', 'Specify symbol location: ', r.point)
  const exceptions = await askExceptions(ctx)
  if (exceptions === null) return
  return placeNote(ctx, formatEdge({ ...e, area: undefined, general: true, exceptions }))
}

// --- Comandos ----------------------------------------------------------------------------------------------------

/** Contenido pedido por el diálogo; sin diálogo (scripts, agentes, tests), por la línea de comandos. */
async function askSymbol(ctx: CommandContext, type: AnnoSymbolType, cli: (ctx: CommandContext) => Promise<string | null>): Promise<string | null> {
  const fromDialog = await ctx.app.symbolDialog?.(type, DEFAULTS[type])
  if (fromDialog === null) return null
  return fromDialog ? normalizeSymbolText(type, fromDialog) || null : cli(ctx)
}

const placeWeld = (ctx: CommandContext, text: string): Promise<void> => placeWithLeader(ctx, 'WELD', text, 'Specify arrow point: ', 'Specify reference line start: ')

function commandPair(o: {
  type: AnnoSymbolType
  name: string
  aliases: string[]
  description: string
  cliDescription: string
  cli: (ctx: CommandContext) => Promise<string | null>
  place: (ctx: CommandContext, text: string) => Promise<void>
}): [Command, Command] {
  return [
    {
      name: o.name,
      aliases: o.aliases,
      description: o.description,
      async run(ctx) {
        const text = await askSymbol(ctx, o.type, o.cli)
        if (text) await o.place(ctx, text)
      },
    },
    {
      name: `-${o.name}`,
      aliases: [],
      description: o.cliDescription,
      async run(ctx) {
        const text = await o.cli(ctx)
        if (text) await o.place(ctx, text)
      },
    },
  ]
}

export const [surfTextureCommand, surfTextureCliCommand] = commandPair({
  type: 'SURFACE',
  name: 'SURFTEXTURE',
  aliases: ['ROUGHNESS'],
  description: 'Surface texture symbol (ISO 21920-1): material removal, roughness requirements, method, lay, allowance',
  cliDescription: 'Surface texture symbol from the command line; the first prompt also takes a whole spec like MRR|Ra 3,2|U Rz 12,5|LAY=M|METHOD=Ground|ALLOW=0,5|AROUND',
  cli: askSurfaceText,
  place: placeSurface,
})

export const [weldSymbolCommand, weldSymbolCliCommand] = commandPair({
  type: 'WELD',
  name: 'WELDSYMBOL',
  aliases: ['WELD'],
  description: 'Welding symbol (ISO 2553, system A): arrow line, reference and identification lines, weld symbols, sizes and tail',
  cliDescription: 'Welding symbol from the command line: sides as "size SYMBOL length" (a5 FILLET 100); the first prompt also takes a whole spec like ARROW=a5 FILLET|OTHER=a5 FILLET|TAIL=111|FIELD',
  cli: askWeldText,
  place: placeWeld,
})

export const [edgeSymbolCommand, edgeSymbolCliCommand] = commandPair({
  type: 'EDGE',
  name: 'EDGESYMBOL',
  aliases: ['EDGESYM'],
  description: 'Edge symbol (ISO 13715): burr or undercut size with its direction, or the general note for the title block',
  cliDescription: 'Edge symbol from the command line: size with its sign (+0,3, -0,3, ±0,05) and area; the first prompt also takes a whole spec like -0,3|A2 or GENERAL|-0,3|(+0,3)',
  cli: askEdgeText,
  place: placeEdge,
})
