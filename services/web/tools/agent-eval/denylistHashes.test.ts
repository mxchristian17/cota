import { describe, expect, it } from 'vitest'
import { hashTerm } from '../../src/agent/eval/denylist'
import { denylistCommand, hashesFor, parseList, renderModule, type DenylistIo } from './denylistHashes'

/** Lista de mentira (el archivo real es privado y no está en este repositorio). */
const LIST = ['# comment', '', 'Zorblax', '  Quux Draft 9  # trailing comment', '=Wombat', 'zorblax', '=  ', ''].join('\n')

function memIo(files: Record<string, string>): DenylistIo & { files: Record<string, string>; lines: string[] } {
  const lines: string[] = []
  return {
    files,
    lines,
    read: async (p) => {
      if (!(p in files)) throw new Error(`ENOENT ${p}`)
      return files[p]
    },
    write: async (p, t) => {
      files[p] = t
    },
    log: (l) => lines.push(l),
  }
}

describe('Generador de denylist.hashes.ts', () => {
  it('lee la lista: comentarios, vacías y «=» para mayúsculas exactas', () => {
    expect(parseList(LIST)).toEqual([
      { term: 'Zorblax', exactCase: false },
      { term: 'Quux Draft 9', exactCase: false },
      { term: 'Wombat', exactCase: true },
      { term: 'zorblax', exactCase: false },
    ])
  })

  it('hashes ordenados, sin repetir, y la cantidad de palabras del término más largo', () => {
    const h = hashesFor(parseList(LIST))
    expect(h.anyCase).toEqual([hashTerm('zorblax'), hashTerm('quux draft 9'), hashTerm('quuxdraft9')].sort())
    expect(h.exactCase).toEqual([hashTerm('Wombat')])
    expect(h.maxWords).toBe(3)
    expect(hashesFor([])).toEqual({ anyCase: [], exactCase: [], maxWords: 1 })
  })

  it('el módulo generado no lleva ningún término legible', () => {
    const text = renderModule(hashesFor(parseList(LIST)))
    expect(text).toContain('export const DENIED_HASHES: DenyHashes')
    expect(text).not.toMatch(/zorblax|quux|wombat/i)
    expect(renderModule({ anyCase: [], exactCase: [], maxWords: 1 })).toContain('anyCase: [],')
  })

  it('escribe, no reescribe si está al día y --check falla si no corresponde', async () => {
    const io = memIo({ 'list.txt': LIST })
    expect(await denylistCommand(['list.txt', '--check'], io, 'out.ts')).toBe(1)
    expect(await denylistCommand(['list.txt'], io, 'out.ts')).toBe(0)
    expect(io.files['out.ts']).toBe(renderModule(hashesFor(parseList(LIST))))
    expect(await denylistCommand(['list.txt'], io, 'out.ts')).toBe(0)
    expect(await denylistCommand(['list.txt', '--check'], io, 'out.ts')).toBe(0)
    expect(io.lines).toEqual([
      'denylist.hashes.ts is out of date: run the command without --check.',
      'Wrote denylist.hashes.ts: 4 terms.',
      'Already up to date denylist.hashes.ts: 4 terms.',
      'denylist.hashes.ts matches the 4 terms of the list.',
    ])
  })

  it('sin lista o con una lista vacía, no escribe', async () => {
    const io = memIo({ 'empty.txt': '# nothing\n' })
    expect(await denylistCommand([], io, 'out.ts')).toBe(2)
    expect(await denylistCommand(['empty.txt'], io, 'out.ts')).toBe(1)
    expect(io.files['out.ts']).toBeUndefined()
  })
})
