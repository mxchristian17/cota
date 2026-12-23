/** Arma un WebM con cuadros ya comprimidos: cada uno dura exactamente 1/fps, tarde lo que tarde en calcularse. */
export interface VideoChunk {
  data: Uint8Array
  key: boolean
}
export interface WebmInfo {
  /** `V_VP9` o `V_VP8`. */
  codec: string
  width: number
  height: number
  fps: number
}

type Bytes = Uint8Array | Bytes[]
const flat = (b: Bytes, out: Uint8Array[] = []): Uint8Array[] => {
  if (b instanceof Uint8Array) out.push(b)
  else for (const x of b) flat(x, out)
  return out
}
const sizeOf = (b: Bytes): number => flat(b).reduce((n, x) => n + x.length, 0)
const hex = (s: string): Uint8Array => Uint8Array.from(s.match(/../g)!, (x) => parseInt(x, 16))
/** Un elemento EBML: identificador, largo (8 bytes) y contenido. */
const el = (id: string, ...body: Bytes[]): Bytes => {
  const size = new Uint8Array(8)
  new DataView(size.buffer).setBigUint64(0, BigInt(sizeOf(body)) | (1n << 56n))
  return [hex(id), size, body]
}
const uint = (v: number, width = 8): Uint8Array => {
  const out = new Uint8Array(8)
  new DataView(out.buffer).setBigUint64(0, BigInt(Math.round(v)))
  return out.slice(8 - width)
}
const float = (v: number): Uint8Array => {
  const out = new Uint8Array(8)
  new DataView(out.buffer).setFloat64(0, v)
  return out
}
const text = (s: string): Uint8Array => new TextEncoder().encode(s)

/** Las partes del archivo, en orden. El primer cuadro tiene que ser clave. */
export function writeWebm(chunks: VideoChunk[], info: WebmInfo): Uint8Array[] {
  const at = (i: number): number => Math.round((i * 1000) / info.fps)
  // Un grupo por cuadro clave: por ahí se puede saltar a cualquier parte.
  const groups: Array<{ from: number; blocks: Bytes[] }> = []
  chunks.forEach((c, i) => {
    if (c.key || !groups.length) groups.push({ from: i, blocks: [] })
    const g = groups[groups.length - 1]
    const head = new Uint8Array([0x81, 0, 0, c.key ? 0x80 : 0])
    new DataView(head.buffer).setInt16(1, at(i) - at(g.from))
    g.blocks.push(el('a3', head, c.data))
  })
  const clusters = groups.map((g) => el('1f43b675', el('e7', uint(at(g.from))), ...g.blocks))
  const meta = el('1549a966', el('2ad7b1', uint(1e6, 4)), el('4489', float(at(chunks.length))), el('4d80', text('Cota')), el('5741', text('Cota')))
  const video = el('e0', el('b0', uint(info.width, 2)), el('ba', uint(info.height, 2)))
  const track = el('ae', el('d7', uint(1, 1)), el('73c5', uint(1, 1)), el('83', uint(1, 1)), el('9c', uint(0, 1)), el('86', text(info.codec)), el('23e383', uint(1e9 / info.fps, 4)), video)
  const tracks = el('1654ae6b', track)
  // El índice va antes que los cuadros; su largo no depende de las posiciones que guarda.
  const cues = (start: number): Bytes => {
    let pos = start
    return el('1c53bb6b', ...groups.map((g, i) => {
      const cue = el('bb', el('b3', uint(at(g.from))), el('b7', el('f7', uint(1, 1)), el('f1', uint(pos))))
      pos += sizeOf(clusters[i])
      return cue
    }))
  }
  const before = sizeOf([meta, tracks])
  const head = el('1a45dfa3', el('4286', uint(1, 1)), el('42f7', uint(1, 1)), el('42f2', uint(4, 1)), el('42f3', uint(8, 1)), el('4282', text('webm')), el('4287', uint(4, 1)), el('4285', uint(2, 1)))
  return flat([head, el('18538067', meta, tracks, cues(before + sizeOf(cues(0))), ...clusters)])
}
