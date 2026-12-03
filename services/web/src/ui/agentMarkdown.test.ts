import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { AgentMarkdown, parseInline, parseMarkdown } from './agentMarkdown'

describe('agent markdown (minimal and safe)', () => {
  it('parses code, bold and italics in a line', () => {
    expect(parseInline('Use `LINE` and **then** *check* _it_')).toEqual([
      { t: 'text', v: 'Use ' },
      { t: 'code', v: 'LINE' },
      { t: 'text', v: ' and ' },
      { t: 'b', v: 'then' },
      { t: 'text', v: ' ' },
      { t: 'i', v: 'check' },
      { t: 'text', v: ' ' },
      { t: 'i', v: 'it' },
    ])
    expect(parseInline('2 * 3 * 4')).toEqual([{ t: 'text', v: '2 * 3 * 4' }])
  })

  it('splits paragraphs, lists and code blocks', () => {
    const blocks = parseMarkdown('Built:\n- a plate\n- 4 holes\n\n1. first\n2) second\n```\nLINE 0,0\n```\nLast line\nand more')
    expect(blocks.map((b) => b.t)).toEqual(['p', 'ul', 'ol', 'pre', 'p'])
    expect(blocks[3]).toEqual({ t: 'pre', v: 'LINE 0,0' })
    expect(blocks[4]).toMatchObject({ t: 'p', lines: [[{ v: 'Last line' }], [{ v: 'and more' }]] })
    expect(parseMarkdown('```\nunclosed')).toEqual([{ t: 'pre', v: 'unclosed' }])
  })

  it('never renders HTML from the model: tags and links stay text', () => {
    const html = renderToStaticMarkup(createElement(AgentMarkdown, { text: '<img src=x onerror=alert(1)> **ok** [link](javascript:alert(1))\n- `<b>`' }))
    expect(html).not.toContain('<img')
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;')
    expect(html).toContain('<strong>ok</strong>')
    expect(html).not.toContain('<a ')
    expect(html).toContain('<li><code>&lt;b&gt;</code></li>')
    expect(renderToStaticMarkup(createElement(AgentMarkdown, { text: 'a\nb' }))).toBe('<div class="agent-md"><p>a<br/>b</p></div>')
  })
})
