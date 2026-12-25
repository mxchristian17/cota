import { describe, expect, it } from 'vitest'
import { hiddenTextOps, PAGE_SIZES, textTm, type PdfPage } from './pdf'
import { pageMm, pageSvg } from './pdfSvg'

const page = (content: string, extra: Partial<PdfPage> = {}): PdfPage => ({ ...PAGE_SIZES.A4, content, ...extra })
/** El dibujo de la hoja, sin su `<svg>` ni el grupo que da vuelta la y. */
const body = (p: PdfPage): string => /^<svg [^>]*><g [^>]*>(.*)<\/g><\/svg>$/s.exec(pageSvg(p, () => 'data:x'))![1]

describe('página del ploteo como SVG para imprimir', () => {
  it('mide lo que la hoja, en mm, con los puntos del PDF como unidad', () => {
    expect(Object.entries(PAGE_SIZES).slice(0, 5).map(([k, p]) => [k, ...pageMm(p).map((v) => Math.round(v * 10) / 10)])).toEqual([
      ['A4', 297, 210],
      ['A3', 420, 297],
      ['A2', 594, 420],
      ['A1', 841, 594],
      ['A0', 1189, 841],
    ])
    expect(pageSvg(page(''))).toMatch(/^<svg [^>]*width="297mm" height="210mm" viewBox="0 0 841\.89 595\.28">/)
  })

  it('trazos y rellenos con su color, ancho, puntas y tipo de línea', () => {
    expect(body(page('1 0 0 RG 0.7 w 1 J 1 j [3 2] 0 d 10 20 m 30 40 l S'))).toBe(
      '<path d="M10 20L30 40" fill="none" stroke="#ff0000" stroke-width="0.7" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="3 2"/>',
    )
    expect(body(page('0 0 1 rg 0 0 10 5 re f*'))).toBe('<path d="M0 0h10v5h-10Z" fill="#0000ff" fill-rule="evenodd"/>')
    expect(body(page('0 w 0 0 m 1 0 l S'))).toContain('stroke-width="0.1"') // la más fina, no invisible
  })

  it('q/Q devuelven el trazo y cierran los recortes, transformaciones y transparencias que abrieron', () => {
    const out = body(page('q 1 0 0 RG /Ga50 gs 0 0 5 5 re W n 2 0 0 2 0 0 cm 0 0 m 1 1 l S Q 0 0 m 1 1 l S'))
    expect(out).toMatch(/^<clipPath id="(.+)"><path d="M0 0h5v5h-5Z"\/><\/clipPath><g clip-path="url\(#\1\)"><g transform="matrix\(2 0 0 2 0 0\)"><path [^>]*opacity="0.5"\/><\/g><\/g><path [^>]*stroke="#000000"/)
    expect(out).toMatch(/linejoin="miter"\/>$/) // el último, opaco
    // Un contenido cortado también cierra todo.
    const open = body(page('q 0 0 5 5 re W n q 2 0 0 2 0 0 cm'))
    expect(open.match(/<g /g)).toHaveLength(open.match(/<\/g>/g)!.length)
  })

  it('rayas, comillas tipográficas, puntos suspensivos y € salen como en el dibujo, no como un recuadro', () => {
    const text = 'Cota — Ejemplos – “a” ‘b’ … • 5 €™'
    expect(body(page(textTm(text, [10, 20], [5, 0], [0, 5], '/F1')))).toContain(`>${text}</text>`)
  })

  it('textos con acentos y signos escapados, en su lugar; el texto invisible del PDF no se imprime', () => {
    expect(body(page(textTm('Ø20 <á> & (b)', [10, 20], [5, 0], [0, 5], '/F2')))).toBe(
      '<text transform="matrix(0.05 0 0 -0.05 10 20)" font-size="100" font-family="Helvetica, Arial, sans-serif" xml:space="preserve" fill="#000000" font-weight="bold">Ø20 &lt;á&gt; &amp; (b)</text>',
    )
    const hidden = hiddenTextOps('COTA', [[[0, 0, 0], [10, 5, 0]]], [5, 2.5, 0], [1, 0, 0], [0, 1, 0], (q) => [q[0], q[1]])
    expect(hidden).toContain('Tj')
    expect(body(page(hidden))).toBe('')
    expect(body(page(hidden + textTm('x', [0, 0], [1, 0], [0, 1])))).toContain('>x</text>') // sólo dentro de su q…Q
  })

  it('las imágenes van en su cuadrado, con la primera fila arriba', () => {
    const images = new Map([['Im0', { w: 1, h: 1, rgb: new Uint8Array(3) }]])
    expect(body(page('q 20 0 0 10 5 5 cm /Im0 Do Q /Im9 Do', { images }))).toBe(
      '<g transform="matrix(20 0 0 10 5 5)"><image href="data:x" width="1" height="1" preserveAspectRatio="none" transform="matrix(1 0 0 -1 0 1)"/></g>',
    )
  })
})
