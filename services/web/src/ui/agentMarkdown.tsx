import { Fragment, type ReactNode } from 'react'

/**
 * Formato mínimo y seguro para el texto del agente: párrafos, listas, bloques de código, `código`,
 * **negrita** e *itálica*. Arma elementos de React a partir del texto (nunca HTML del modelo): lo que no es formato se
 * muestra tal cual, también las etiquetas y los enlaces.
 */
export type MdInline = { t: 'text' | 'code' | 'b' | 'i'; v: string }
export type MdBlock = { t: 'p'; lines: MdInline[][] } | { t: 'ul' | 'ol'; items: MdInline[][] } | { t: 'pre'; v: string }

const INLINE = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\*[^*\s][^*\n]*\*)|(_[^_\s][^_\n]*_)/g

/** Lo de una línea: código, negrita e itálica (sin anidar). */
export function parseInline(s: string): MdInline[] {
  const out: MdInline[] = []
  let last = 0
  for (const m of s.matchAll(INLINE)) {
    const at = m.index ?? 0
    if (at > last) out.push({ t: 'text', v: s.slice(last, at) })
    const tok = m[0]
    if (m[1]) out.push({ t: 'code', v: tok.slice(1, -1) })
    else if (m[2]) out.push({ t: 'b', v: tok.slice(2, -2) })
    else out.push({ t: 'i', v: tok.slice(1, -1) })
    last = at + tok.length
  }
  if (last < s.length) out.push({ t: 'text', v: s.slice(last) })
  return out
}

const BULLET = /^\s*[-*•]\s+(.*)$/
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/

/** Bloques del texto: código entre ```, listas con viñeta o número y párrafos (separados por una línea vacía). */
export function parseMarkdown(text: string): MdBlock[] {
  const blocks: MdBlock[] = []
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (/^\s*```/.test(line)) {
      const body: string[] = []
      i++
      while (i < lines.length && !/^\s*```/.test(lines[i])) body.push(lines[i++])
      i++ // el cierre (o el final del texto)
      blocks.push({ t: 'pre', v: body.join('\n') })
      continue
    }
    const kind = BULLET.test(line) ? 'ul' : NUMBERED.test(line) ? 'ol' : null
    if (kind) {
      const re = kind === 'ul' ? BULLET : NUMBERED
      const items: MdInline[][] = []
      while (i < lines.length && re.test(lines[i])) items.push(parseInline(re.exec(lines[i++])![1]))
      blocks.push({ t: kind, items })
      continue
    }
    if (!line.trim()) {
      i++
      continue
    }
    const para: MdInline[][] = []
    while (i < lines.length && lines[i].trim() && !/^\s*```/.test(lines[i]) && !BULLET.test(lines[i]) && !NUMBERED.test(lines[i])) para.push(parseInline(lines[i++]))
    blocks.push({ t: 'p', lines: para })
  }
  return blocks
}

const inline = (parts: MdInline[]): ReactNode =>
  parts.map((p, k) => (p.t === 'code' ? <code key={k}>{p.v}</code> : p.t === 'b' ? <strong key={k}>{p.v}</strong> : p.t === 'i' ? <em key={k}>{p.v}</em> : <Fragment key={k}>{p.v}</Fragment>))

/** El texto del agente con su formato. */
export function AgentMarkdown({ text }: { text: string }) {
  return (
    <div className="agent-md">
      {parseMarkdown(text).map((b, k) => {
        if (b.t === 'pre') return <pre key={k}>{b.v}</pre>
        if (b.t === 'p')
          return (
            <p key={k}>
              {b.lines.map((l, j) => (
                <Fragment key={j}>
                  {j > 0 && <br />}
                  {inline(l)}
                </Fragment>
              ))}
            </p>
          )
        const List = b.t
        return (
          <List key={k}>
            {b.items.map((it, j) => (
              <li key={j}>{inline(it)}</li>
            ))}
          </List>
        )
      })}
    </div>
  )
}
