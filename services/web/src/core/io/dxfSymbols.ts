import type { Vec3 } from '../math'
import type { Pt2 } from '../text/strokeFont'
import type { DimensionEntity, DimensionProps } from '../document/types'
import { planeAxes, symbolParts } from '../dimension/dimGeometry'
import { isAnnoSymbol } from '../dimension/annoSymbols'
import { isCircle, type SymLayout } from '../dimension/symbolDraw'
import { COTA_APP, cotaXdata, dxfText, fromDxfText, type DxfDimWriter } from './dxfDim'
import { isWorldExtrusion, ocsAxes, toOcs } from './dxfOcs'

/**
 * Símbolos de fabricación en DXF: el DXF no tiene entidad para la rugosidad, la soldadura ni las aristas, y el
 * CAD clásico los arma con bloques. Se escriben como un `INSERT` de un bloque anónimo `*Un` con el dibujo en los ejes
 * del símbolo (LINE, ARC/CIRCLE, SOLID y TEXT en la capa 0 con color ByBlock): otro programa lo ve, lo elige entero y
 * lo mueve o gira. El `INSERT` lleva XDATA de la aplicación `COTA`:
 *
 * - `1000 SYMBOL`, `1000 SURFACE|WELD|EDGE`, `1000 <estilo de cota>` y un `1000` por cada parte del texto (lo separado
 *   por `|`), con los símbolos en los códigos del DXF (`%%p`, `\U+22A5`).
 * - `1011` el anclaje (`textPos`), el anclaje + el eje X del símbolo y los puntos de la directriz: puntos de mundo, que
 *   otro programa mueve y gira junto con el `INSERT`.
 *
 * Al leer, ese `INSERT` vuelve como la cota (su bloque anónimo no pasa al dibujo): no se duplica nada.
 */

type Codes = Array<[number, string]>

const p = (code: number, val: string | number): string => `${code}\n${val}\n`
const pt = (base: number, v: Vec3): string => p(base, v[0]) + p(base + 10, v[1]) + p(base + 20, v[2])
const pt2 = (base: number, [x, y]: Pt2): string => p(base, x) + p(base + 10, y) + p(base + 20, 0)
const deg = (a: number): number => ((((a * 180) / Math.PI) % 360) + 360) % 360
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
/** Largo máximo de una cadena de XDATA (255 en el formato). */
const XSTR = 250

const JUSTIFY: Record<'left' | 'center' | 'right', number> = { left: 0, center: 1, right: 2 }

/** Contenido del bloque del símbolo: capa 0 y color ByBlock (toma los del `INSERT`). */
export function symbolBlockBody(l: SymLayout): string {
  const head = p(8, '0') + p(62, 0)
  let out = ''
  for (const [a, b] of l.segs) out += p(0, 'LINE') + head + pt2(10, a) + pt2(11, b)
  for (const a of l.arcs) {
    out += p(0, isCircle(a) ? 'CIRCLE' : 'ARC') + head + pt2(10, a.c) + p(40, a.r)
    if (!isCircle(a)) out += p(50, deg(a.a0)) + p(51, deg(a.a1))
  }
  for (const f of l.fills) for (let i = 1; i + 1 < f.length; i++) out += p(0, 'SOLID') + head + pt2(10, f[0]) + pt2(11, f[i]) + pt2(12, f[i + 1]) + pt2(13, f[i + 1])
  for (const t of l.texts) {
    const j = JUSTIFY[t.align]
    out += p(0, 'TEXT') + head + pt2(10, t.at) + p(40, t.h) + p(1, dxfText(t.s)) + (j ? p(72, j) + pt2(11, t.at) : '')
  }
  return out
}

/** La cota `SURFACE`/`WELD`/`EDGE` como `INSERT` de su bloque, con XDATA de Cota; `null` si es de otro tipo. */
export function symbolDxf(w: DxfDimWriter, e: DimensionEntity, layer: string, common = ''): string | null {
  const pr = e.props
  if (!isAnnoSymbol(pr.dimType)) return null
  const g = symbolParts(pr)
  const block = w.anonBlock(symbolBlockBody(g.local))
  w.xdata = true
  const plan = isWorldExtrusion(g.n)
  const ax = ocsAxes(g.n)
  const rot = deg(Math.atan2(dot(g.u, ax.y), dot(g.u, ax.x)))
  let out = p(0, 'INSERT') + p(8, layer) + common + p(2, block) + pt(10, plan ? g.o : toOcs(g.o, g.n)) + p(50, rot)
  if (!plan) out += pt(210, g.n)
  out += p(1001, COTA_APP) + p(1000, 'SYMBOL') + p(1000, pr.dimType) + p(1000, w.styleOf(pr))
  for (const part of (pr.textOverride ?? '').split('|')) if (part.trim()) out += p(1000, dxfText(part.trim()).slice(0, XSTR))
  const x: Vec3 = [g.o[0] + g.u[0], g.o[1] + g.u[1], g.o[2] + g.u[2]]
  for (const q of [g.o, x, ...pr.points]) out += pt(1011, q)
  return out
}

/** Puntos `1011`/`1021`/`1031` de un XDATA. */
function xdataPoints(x: Codes): Vec3[] {
  const pts: Vec3[] = []
  for (const [k, v] of x) {
    if (k === 1011) pts.push([Number(v), 0, 0])
    else if (k === 1021 && pts.length) pts[pts.length - 1][1] = Number(v)
    else if (k === 1031 && pts.length) pts[pts.length - 1][2] = Number(v)
  }
  return pts
}

/** Un `INSERT` con el XDATA de un símbolo de Cota → la cota y el nombre de su estilo; `null` si no lo es. */
export function parseSymbolInsert(c: Codes): { props: Omit<DimensionProps, 'style'>; styleName: string } | null {
  const x = cotaXdata(c)
  if (!x) return null
  const strs = x.filter(([k]) => k === 1000).map(([, v]) => v.trim())
  const type = strs[1] ?? ''
  const pts = xdataPoints(x)
  if (strs[0] !== 'SYMBOL' || !isAnnoSymbol(type) || pts.length < 2) return null
  const at = (code: number, def: number): number => {
    const f = c.find(([k]) => k === code)
    return f ? Number(f[1]) : def
  }
  const n: Vec3 = [at(210, 0), at(220, 0), at(230, 1)]
  const plan = isWorldExtrusion(n)
  const [o, xpt] = pts
  const dir: Vec3 = [xpt[0] - o[0], xpt[1] - o[1], xpt[2] - o[2]]
  const [px, py] = planeAxes(plan ? [0, 0, 1] : n)
  const hdir = Math.hypot(...dir) > 1e-12 ? (Math.atan2(dot(dir, py), dot(dir, px)) * 180) / Math.PI : 0
  const props: Omit<DimensionProps, 'style'> = {
    dimType: type,
    points: pts.slice(2),
    textPos: o,
    textOverride: fromDxfText(strs.slice(3).join('|')),
    ...(plan ? {} : { normal: n }),
    ...(Math.abs(hdir) > 1e-9 ? { hdir } : {}),
  }
  return { props, styleName: strs[2] || 'Standard' }
}
