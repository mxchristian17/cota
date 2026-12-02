import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { availableExamples, exampleFiles, EXAMPLES, type ExampleEntry } from './examples'

const list: ExampleEntry[] = [
  { file: 'a.cota', image: 'a.png', title: 'A', note: '' },
  { file: 'b.cota', image: 'b.png', title: 'B', note: '' },
]

describe('availableExamples', () => {
  it('ofrece sólo los ejemplos con dibujo e imagen', () => {
    const dir = mkdtempSync(join(tmpdir(), 'examples-'))
    writeFileSync(join(dir, 'a.cota'), '{}')
    writeFileSync(join(dir, 'a.png'), '')
    writeFileSync(join(dir, 'b.cota'), '{}')
    expect(availableExamples(dir, list).map((e) => e.file)).toEqual(['a.cota'])
  })

  it('sin la carpeta no ofrece ninguno', () => {
    expect(availableExamples(join(tmpdir(), 'no-existe-examples'), list)).toEqual([])
  })

  it('publica el dibujo y la imagen de cada ejemplo', () => {
    expect(exampleFiles(list)).toEqual(['a.cota', 'a.png', 'b.cota', 'b.png'])
  })

  it('los candidatos tienen título y nota', () => {
    for (const e of EXAMPLES) expect(e.title && e.note && e.file && e.image).toBeTruthy()
  })
})
