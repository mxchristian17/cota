import { unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { writeWebm } from '../io/webm'
import { duration, filmSize, pngSink } from './film'

const all = (parts: Uint8Array[]): Uint8Array => Uint8Array.from(parts.flatMap((p) => [...p]))

/** Lee los elementos EBML de un tramo: identificador, dónde empieza su contenido y cuánto mide. */
function read(b: Uint8Array, from: number, to: number): Array<{ id: string; at: number; start: number; end: number }> {
  const out = []
  for (let p = from; p < to; ) {
    const n = Math.clz32(b[p]) - 23
    const id = [...b.slice(p, p + n)].map((x) => x.toString(16).padStart(2, '0')).join('')
    const size = Number(new DataView(b.buffer, p + n, 8).getBigUint64(0) & ((1n << 56n) - 1n))
    out.push({ id, at: p, start: p + n + 8, end: p + n + 8 + size })
    p += n + 8 + size
  }
  return out
}
const num = (b: Uint8Array): number => [...b].reduce((v, x) => v * 256 + x, 0)

describe('WebM', () => {
  const chunks = Array.from({ length: 6 }, (_, i) => ({ data: new Uint8Array(10 + i).fill(i), key: i % 3 === 0 }))
  const file = all(writeWebm(chunks, { codec: 'V_VP9', width: 320, height: 200, fps: 4 }))
  const [head, segment] = read(file, 0, file.length)
  const parts = read(file, segment.start, segment.end)
  it('tiene las partes que pide el formato, y nada de más', () => {
    expect([head.id, segment.id, segment.end]).toEqual(['1a45dfa3', '18538067', file.length])
    expect(parts.map((p) => p.id)).toEqual(['1549a966', '1654ae6b', '1c53bb6b', '1f43b675', '1f43b675'])
  })
  it('cada cuadro dura lo mismo, tarde lo que tarde en hacerse', () => {
    const times = parts.filter((p) => p.id === '1f43b675').flatMap((c) => {
      const [time, ...blocks] = read(file, c.start, c.end)
      return blocks.map((x) => num(file.slice(time.start, time.end)) + new DataView(file.buffer).getInt16(x.start + 1))
    })
    expect(times).toEqual([0, 250, 500, 750, 1000, 1250])
    const info = read(file, parts[0].start, parts[0].end).find((p) => p.id === '4489')!
    expect(new DataView(file.buffer).getFloat64(info.start)).toBe(1500)
  })
  it('el índice apunta a cada grupo', () => {
    const cues = read(file, parts[2].start, parts[2].end).map((c) => {
      const [, pos] = read(file, c.start, c.end)
      return num(file.slice(...(([, at]) => [at.start, at.end] as const)(read(file, pos.start, pos.end))))
    })
    expect(cues).toEqual(parts.slice(3).map((p) => p.at - segment.start))
  })
})

describe('salida de la animación', () => {
  it('los cuadros sueltos van numerados, también si se corta antes', async () => {
    const sink = pngSink('mesa')
    const canvas = (n: number) => ({ toBlob: (cb: (b: Blob) => void) => cb(new Blob([new Uint8Array([n])])) }) as unknown as HTMLCanvasElement
    await sink.add(canvas(7))
    await sink.add(canvas(8))
    const files = unzipSync(new Uint8Array(await (await sink.finish()).arrayBuffer()))
    expect(Object.keys(files)).toEqual(['mesa-0001.png', 'mesa-0002.png'])
    expect([...files['mesa-0002.png']]).toEqual([8])
  })
  it('el tamaño sigue la forma de la imagen, con lados pares', () => {
    expect(filmSize(1920, 1280, 1280)).toEqual({ width: 1280, height: 854 })
    expect(filmSize(1000, 1600, 961)).toEqual({ width: 600, height: 962 })
  })
  it('las duraciones se leen de un vistazo', () => {
    expect([0.2, 42, 60, 200, 781, 4080, 7200].map(duration)).toEqual(['1 s', '42 s', '1 min', '3 min 20 s', '13 min', '1 h 8 min', '2 h'])
  })
})
