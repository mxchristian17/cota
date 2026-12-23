import type { PdfPage, PdfRaster } from './pdf'
import { rasterCanvas, tokenize, type Tok } from './pdfPreview'

/**
 * Una página del ploteo como SVG en milímetros: es lo que imprime el navegador, vectorial y con la medida real de
 * la hoja. Interpreta los mismos operadores que la vista previa (`pdfPreview.ts`).
 */
const PT_TO_MM = 25.4 / 72

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const hex = (a: number[]): string => '#' + a.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('')
const nameOf = (ops: Tok[]): string => ops.find((o): o is { name: string } => typeof o === 'object' && 'name' in o)?.name ?? ''

interface Pen {
  stroke: string
  fill: string
  width: number
  cap: string
  join: string
  dash: string
  alpha: number
  /** Texto invisible (`3 Tr`: el que se busca y se copia en el PDF, sobre las letras trazadas): no se imprime. */
  hidden: boolean
}

const CAPS = ['butt', 'round', 'square']
const JOINS = ['miter', 'round', 'bevel']

/** Los píxeles de una imagen del ploteo, como data URL. */
const dataUrl = (r: PdfRaster): string => rasterCanvas(r)?.toDataURL('image/png') ?? ''

export function pageSvg(page: PdfPage, toUrl: (r: PdfRaster) => string = dataUrl): string {
  let pen: Pen = { stroke: '#000000', fill: '#000000', width: 1, cap: 'butt', join: 'miter', dash: '', alpha: 1, hidden: false }
  /** Por cada `q`: el trazo que hay que devolver y los grupos (`cm`, recortes) que abrió. */
  const stack: Array<{ pen: Pen; groups: number }> = []
  let groups = 0
  let d = ''
  let clip = false
  let clips = 0
  let font = 'F1'
  let size = 1
  let tm = [1, 0, 0, 1, 0, 0]
  let ops: Tok[] = []
  let out = ''
  const open = (attrs: string) => {
    out += `<g ${attrs}>`
    groups++
  }
  const alpha = () => (pen.alpha < 1 ? ` opacity="${pen.alpha}"` : '')
  for (const t of tokenize(page.content)) {
    if (typeof t !== 'string') {
      ops.push(t)
      continue
    }
    const a = ops.filter((x): x is number => typeof x === 'number')
    switch (t) {
      case 'q':
        stack.push({ pen: { ...pen }, groups })
        groups = 0
        break
      case 'Q': {
        out += '</g>'.repeat(groups)
        const s = stack.pop()
        groups = s?.groups ?? 0
        if (s) pen = s.pen
        break
      }
      case 'cm':
        open(`transform="matrix(${a.join(' ')})"`)
        break
      case 'm':
        d += `M${a[0]} ${a[1]}`
        break
      case 'l':
        d += `L${a[0]} ${a[1]}`
        break
      case 'c':
        d += `C${a.join(' ')}`
        break
      case 're':
        d += `M${a[0]} ${a[1]}h${a[2]}v${a[3]}h${-a[2]}Z`
        break
      case 'h':
        d += 'Z'
        break
      case 'S': {
        const dash = pen.dash ? ` stroke-dasharray="${pen.dash}"` : ''
        // Ancho 0 en un PDF es la línea más fina del dispositivo; en un SVG no se vería.
        out += `<path d="${d}" fill="none" stroke="${pen.stroke}" stroke-width="${pen.width || 0.1}" stroke-linecap="${pen.cap}" stroke-linejoin="${pen.join}"${dash}${alpha()}/>`
        d = ''
        break
      }
      case 'f':
      case 'f*':
        out += `<path d="${d}" fill="${pen.fill}"${t === 'f*' ? ' fill-rule="evenodd"' : ''}${alpha()}/>`
        d = ''
        break
      case 'W':
        clip = true
        break
      case 'n':
        if (clip) {
          const id = `plot-clip-${clips++}`
          out += `<clipPath id="${id}"><path d="${d}"/></clipPath>`
          open(`clip-path="url(#${id})"`)
        }
        clip = false
        d = ''
        break
      case 'RG':
        pen.stroke = hex(a)
        break
      case 'rg':
        pen.fill = hex(a)
        break
      case 'G':
        pen.stroke = hex([a[0], a[0], a[0]])
        break
      case 'g':
        pen.fill = hex([a[0], a[0], a[0]])
        break
      case 'w':
        pen.width = a[0]
        break
      case 'J':
        pen.cap = CAPS[a[0]] ?? 'butt'
        break
      case 'j':
        pen.join = JOINS[a[0]] ?? 'miter'
        break
      case 'd': {
        const arr = ops.find((o): o is { arr: Tok[] } => typeof o === 'object' && 'arr' in o)
        pen.dash = arr ? arr.arr.filter((v) => typeof v === 'number').join(' ') : ''
        break
      }
      case 'gs': {
        const ga = /^Ga(\d+)$/.exec(nameOf(ops))
        if (ga) pen.alpha = Number(ga[1]) / 100
        break
      }
      case 'Do': {
        const r = page.images?.get(nameOf(ops))
        if (r) out += `<image href="${toUrl(r)}" width="1" height="1" preserveAspectRatio="none" transform="matrix(1 0 0 -1 0 1)"${alpha()}/>`
        break
      }
      case 'BT':
        tm = [1, 0, 0, 1, 0, 0]
        break
      case 'Tr':
        pen.hidden = a[0] === 3
        break
      case 'Tf':
        font = nameOf(ops) || 'F1'
        size = a[0] ?? 1
        break
      case 'Td':
        tm = [tm[0], tm[1], tm[2], tm[3], tm[4] + a[0] * tm[0] + a[1] * tm[2], tm[5] + a[0] * tm[1] + a[1] * tm[3]]
        break
      case 'Tm':
        tm = a
        break
      case 'Tj': {
        const s = ops.find((o): o is { str: string } => typeof o === 'object' && 'str' in o)
        if (!s || pen.hidden) break
        // Cuerpo de 100 escalado: con 1 px algunos navegadores redondean mal las letras.
        const k = size / 100
        const m = [tm[0] * k, tm[1] * k, -tm[2] * k, -tm[3] * k, tm[4], tm[5]]
        const style = `${font === 'F2' || font === 'F4' ? ' font-weight="bold"' : ''}${font === 'F3' || font === 'F4' ? ' font-style="italic"' : ''}`
        out += `<text transform="matrix(${m.join(' ')})" font-size="100" font-family="Helvetica, Arial, sans-serif" xml:space="preserve" fill="${pen.fill}"${style}${alpha()}>${esc(s.str)}</text>`
        break
      }
    }
    ops = []
  }
  while (stack.length) {
    out += '</g>'.repeat(groups)
    groups = stack.pop()!.groups
  }
  out += '</g>'.repeat(groups)
  const [w, h] = pageMm(page)
  // Origen abajo a la izquierda y hacia arriba, como el PDF.
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="0 0 ${page.w} ${page.h}"><g transform="matrix(1 0 0 -1 0 ${page.h})">${out}</g></svg>`
}

/** Medida de la hoja en mm (los tamaños en puntos de `PAGE_SIZES` vienen redondeados). */
export const pageMm = (page: Pick<PdfPage, 'w' | 'h'>): [number, number] => [Math.round(page.w * PT_TO_MM * 100) / 100, Math.round(page.h * PT_TO_MM * 100) / 100]
