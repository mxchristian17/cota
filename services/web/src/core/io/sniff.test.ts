import { describe, expect, it } from 'vitest'
import { DocumentModel } from '../document/DocumentModel'
import { exportDxf } from './dxf'
import { DRAWING_EXT } from './paths'
import { readCad } from './cadRead'
import { fileHead, readAs, sniffContent } from './sniff'

const bytes = (s: string) => new TextEncoder().encode(s)
const drawing = JSON.stringify(DocumentModel.createDefault().toJSON())

describe('contenido de un archivo', () => {
  it('reconoce el dibujo, el DXF de texto y binario, el DWG y el STEP', () => {
    expect(sniffContent(bytes(drawing))).toBe('drawing')
    expect(sniffContent(bytes('\uFEFF' + drawing))).toBe('drawing')
    expect(sniffContent(bytes(JSON.stringify(JSON.parse(drawing), null, 2)))).toBe('drawing')
    expect(sniffContent(bytes(exportDxf([], [])))).toBe('dxf')
    expect(sniffContent(bytes('999\r\ncomentario\r\n  0\r\nSECTION\r\n  2\r\nHEADER\r\n'))).toBe('dxf')
    expect(sniffContent(bytes('AutoCAD Binary DXF\r\n\x1a\0'))).toBe('dxf')
    expect(sniffContent(bytes('AC1032\0\0'))).toBe('dwg')
    expect(sniffContent(bytes('ISO-10303-21;\nHEADER;'))).toBe('step')
  })
  it('otro texto, otro JSON o un archivo vacío no se reconocen', () => {
    for (const s of ['', 'hola', '{"name":"tema"}', '0\nhola\n']) expect(sniffContent(bytes(s))).toBe('unknown')
  })
  it('lee por contenido y avisa sólo si la extensión engaña', () => {
    expect(readAs('plano.dxf', bytes(drawing))).toMatchObject({ ext: DRAWING_EXT, note: expect.stringContaining('SAVE and a name ending in .dxf') })
    expect(readAs('plano.txt', bytes(drawing)).ext).toBe(DRAWING_EXT)
    expect(readAs(`plano${DRAWING_EXT}`, bytes(drawing))).toEqual({ ext: DRAWING_EXT })
    expect(readAs('plano.bak', bytes(drawing))).toEqual({ ext: '.bak' })
    expect(readAs('plano.dxf', bytes('AC1015'))).toMatchObject({ ext: '.dwg', note: expect.any(String) })
    expect(readAs('PLANO.DXF', bytes('hola'))).toEqual({ ext: '.dxf' })
  })
  it('fileHead lee el comienzo de un File y de un archivo que sólo da texto', async () => {
    expect(sniffContent(await fileHead(new File([drawing], 'x')))).toBe('drawing')
    expect(sniffContent(await fileHead({ text: async () => drawing }))).toBe('drawing')
  })
  it('un .dxf sin estructura DXF es un error, no un dibujo vacío; uno válido y vacío abre', () => {
    const read = (s: string) => readCad('dxf', bytes(s).buffer as ArrayBuffer)
    expect(() => read('hola')).toThrow('not a DXF')
    expect(() => read(drawing)).toThrow('not a DXF')
    expect(read(exportDxf([], [])).entities).toHaveLength(0)
  })
})
