import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { normalizeTerm, termHashes, type DenyHashes } from '../../src/agent/eval/denylist'

/**
 * Genera `src/agent/eval/denylist.hashes.ts` (SHA-256 de los términos normalizados) a partir de una lista legible que
 * no está en este repositorio. Formato de la lista:
 * - un término por línea; `#` empieza un comentario; las líneas vacías no cuentan;
 * - un `=` al principio: el término sólo cuenta con sus mayúsculas exactas (en minúscula es una palabra común);
 * - espacios, guiones y guiones bajos entre palabras son equivalentes.
 *
 * Uso: `npm run agent:eval:denylist -- <lista.txt> [--check]`. Con `--check` no escribe: falla si el archivo
 * generado no corresponde a la lista.
 */

export interface ListEntry {
  term: string
  exactCase: boolean
}

export const HASHES_FILE = fileURLToPath(new URL('../../src/agent/eval/denylist.hashes.ts', import.meta.url))

export function parseList(text: string): ListEntry[] {
  const out: ListEntry[] = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim()
    if (!line) continue
    const exactCase = line.startsWith('=')
    const term = (exactCase ? line.slice(1) : line).trim()
    if (normalizeTerm(term)) out.push({ term, exactCase })
  }
  return out
}

/** Hashes ordenados y sin repetir, y la cantidad de palabras del término más largo. */
export function hashesFor(entries: readonly ListEntry[]): DenyHashes {
  const sorted = (xs: string[]) => [...new Set(xs)].sort()
  return {
    anyCase: sorted(entries.filter((e) => !e.exactCase).flatMap((e) => termHashes(e.term))),
    exactCase: sorted(entries.filter((e) => e.exactCase).flatMap((e) => termHashes(e.term, true))),
    maxWords: Math.max(1, ...entries.map((e) => normalizeTerm(e.term).split(' ').length)),
  }
}

const list = (xs: readonly string[]): string => (xs.length ? `[\n${xs.map((x) => `    '${x}',`).join('\n')}\n  ]` : '[]')

export function renderModule(h: DenyHashes): string {
  return [
    `import type { DenyHashes } from './denylist'`,
    '',
    '/**',
    ' * GENERADO por `npm run agent:eval:denylist -- <lista.txt>` (tools/agent-eval/denylistHashes.ts): no editar a mano.',
    ' * SHA-256 de los términos normalizados de la lista de productos de la competencia (ver `denylist.ts`).',
    ' */',
    'export const DENIED_HASHES: DenyHashes = {',
    `  anyCase: ${list(h.anyCase)},`,
    `  exactCase: ${list(h.exactCase)},`,
    `  maxWords: ${h.maxWords},`,
    '}',
    '',
  ].join('\n')
}

export interface DenylistIo {
  read: (path: string) => Promise<string>
  write: (path: string, text: string) => Promise<void>
  log: (line: string) => void
}

const fsIo: DenylistIo = { read: (p) => readFile(p, 'utf8'), write: (p, t) => writeFile(p, t), log: (l) => console.log(l) }

/** `denylist <lista.txt> [--check]`: 0 si quedó (o ya estaba) al día. */
export async function denylistCommand(args: readonly string[], io: DenylistIo = fsIo, out = HASHES_FILE): Promise<number> {
  const path = args.find((a) => !a.startsWith('--'))
  if (!path) {
    io.log('Usage: npm run agent:eval:denylist -- <list.txt> [--check]')
    return 2
  }
  const entries = parseList(await io.read(path))
  if (!entries.length) {
    io.log(`No terms in ${path}.`)
    return 1
  }
  const text = renderModule(hashesFor(entries))
  const current = await io.read(out).catch(() => '')
  if (args.includes('--check')) {
    io.log(current === text ? `denylist.hashes.ts matches the ${entries.length} terms of the list.` : 'denylist.hashes.ts is out of date: run the command without --check.')
    return current === text ? 0 : 1
  }
  if (current !== text) await io.write(out, text)
  io.log(`${current === text ? 'Already up to date' : 'Wrote'} denylist.hashes.ts: ${entries.length} terms.`)
  return 0
}
