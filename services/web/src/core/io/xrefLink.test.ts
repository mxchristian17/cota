import { describe, expect, it } from 'vitest'
import { DocumentModel } from '../document/DocumentModel'
import type { Entity, EntityInput, InsertProps } from '../document/types'
import { LayerService } from '../layers/LayerService'
import { exportDxf, importDxf } from './dxf'
import { dwgToDxfText, dxfTextToDwg } from './dwg'
import { xrefsOf } from './xref'
import { applyXrefContent, bindXref, contentOfDrawing, contentOfImport, detachXref, unloadXref, xrefBlocks, xrefInsertCount } from './xrefLink'

/** Pieza fuente: una línea en «Ejes», un bloque propio «Perno» insertado y una caja sólida en la capa 0. */
function source(name = 'eje') {
  const d = DocumentModel.createDefault(name)
  const ejes = new LayerService(d).create('Ejes', { color: '#ff0000' })
  d.setBlock({ name: 'Perno', entities: [{ id: 'p1', type: 'CIRCLE', layer: ejes.id, props: { center: [0, 0, 0], radius: 2, normal: [0, 0, 1] } } as Entity] })
  d.addEntity({ type: 'LINE', layer: ejes.id, props: { start: [0, 0, 0], end: [50, 0, 0] } })
  d.addEntity({ type: 'INSERT', layer: '0', props: { name: 'Perno', position: [10, 0, 0], scale: [1, 1, 1], rotation: 0 } })
  d.addEntity({ type: 'SOLID3D', layer: '0', props: { op: 'BOX', origin: [0, 0, 0], width: 10, depth: 10, height: 10 } })
  return d
}

const layerName = (doc: DocumentModel, id: string) => doc.layers.find((l) => l.id === id)?.name

/** Dibujo con la referencia «eje» definida (vacía) y aplicada, insertada dos veces y una vez dentro del bloque «Grupo». */
function host() {
  const doc = DocumentModel.createDefault('planta')
  doc.setBlock({ name: 'eje', entities: [], xref: { path: '.\\piezas\\eje.cota', pathType: 'relative' } })
  applyXrefContent(doc, 'eje', contentOfDrawing(source().toFileJSON()))
  const ins = (x: number): EntityInput => ({ type: 'INSERT', layer: '0', props: { name: 'eje', position: [x, 0, 0], scale: [1, 1, 1], rotation: 0 } })
  doc.addEntity(ins(0))
  doc.addEntity(ins(100))
  doc.setBlock({ name: 'Grupo', entities: [{ id: doc.nextEntityId(), ...ins(0) } as Entity] })
  return doc
}

describe('piezas vinculadas: contenido de la fuente', () => {
  it('un .cota vinculado: capas NOMBRE|capa, bloques NOMBRE|bloque, sólidos y la capa 0 como la 0', () => {
    const doc = host()
    const b = doc.getBlock('eje')!
    expect(b.entities.map((e) => [e.type, layerName(doc, e.layer)])).toEqual([['LINE', 'eje|Ejes'], ['INSERT', '0'], ['SOLID3D', '0']])
    expect((b.entities[1].props as InsertProps).name).toBe('eje|Perno')
    expect(doc.getBlock('eje|Perno')!.entities.map((e) => layerName(doc, e.layer))).toEqual(['eje|Ejes'])
    expect(doc.layers.find((l) => l.name === 'eje|Ejes')?.color).toBe('#ff0000')
    // Ids nuevos, únicos en el dibujo.
    const ids = [...doc.modelEntities, ...doc.blocks.flatMap((x) => x.entities)].map((e) => e.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(xrefBlocks(doc).map((x) => x.name)).toEqual(['eje'])
    expect(xrefInsertCount(doc, 'eje')).toBe(3)
  })

  it('recargar: conserva los cambios del dibujo en sus capas (VISRETAIN) y borra los bloques que la fuente ya no tiene', () => {
    const doc = host()
    const ins = doc.modelEntities.filter((e) => e.type === 'INSERT').map((e) => e.id)
    doc.layers.find((l) => l.name === 'eje|Ejes')!.color = '#0000ff'
    const src = source()
    src.removeBlock('Perno')
    src.load({ ...src.toJSON(), entities: src.modelEntities.filter((e) => e.type !== 'INSERT') })
    expect(applyXrefContent(doc, 'eje', contentOfDrawing(src.toFileJSON()))).toBe(2)
    expect(doc.getBlock('eje|Perno')).toBeUndefined()
    expect(doc.layers.find((l) => l.name === 'eje|Ejes')?.color).toBe('#0000ff')
    // Las inserciones (y lo que apunta a ellas) no cambian.
    expect(doc.modelEntities.filter((e) => e.type === 'INSERT').map((e) => e.id)).toEqual(ins)
  })

  it('anidadas: una adjunta viene con la copia de la fuente, una superpuesta vacía; ninguna queda vinculada aparte', () => {
    const asm = source('asm')
    asm.setBlock({ name: 'Inner', entities: [{ id: 'i1', type: 'LINE', layer: '0', props: { start: [0, 0, 0], end: [1, 0, 0] } } as Entity], xref: { path: 'inner.cota' } })
    asm.setBlock({ name: 'Over', entities: [{ id: 'o1', type: 'LINE', layer: '0', props: { start: [0, 0, 0], end: [2, 0, 0] } } as Entity], xref: { path: 'over.cota', overlay: true } })
    for (const n of ['Inner', 'Over']) asm.addEntity({ type: 'INSERT', layer: '0', props: { name: n, position: [0, 0, 0], scale: [1, 1, 1], rotation: 0 } })
    const doc = DocumentModel.createDefault()
    doc.setBlock({ name: 'asm', entities: [], xref: { path: 'asm.cota' } })
    applyXrefContent(doc, 'asm', contentOfDrawing(asm.toFileJSON()))
    expect(doc.getBlock('asm|Inner')!.entities).toHaveLength(1)
    expect(doc.getBlock('asm|Over')!.entities).toHaveLength(0)
    expect(xrefBlocks(doc).map((b) => b.name)).toEqual(['asm'])
  })

  it('Unload vacía la referencia (sin copia) y la marca; Detach borra inserciones, definición, dependientes y sus capas', () => {
    const doc = host()
    expect(unloadXref(doc, 'eje')).toBe(true)
    expect(doc.getBlock('eje')).toMatchObject({ entities: [], xref: { unloaded: true } })
    expect(unloadXref(doc, 'eje')).toBe(false)
    const d2 = host()
    expect(detachXref(d2, 'eje')).toBe(3)
    expect(d2.getBlock('eje')).toBeUndefined()
    expect(d2.getBlock('eje|Perno')).toBeUndefined()
    expect(d2.layers.some((l) => l.name.startsWith('eje|'))).toBe(false)
    expect(d2.getBlock('Grupo')!.entities).toEqual([])
    expect(d2.modelEntities.filter((e) => e.type === 'INSERT')).toEqual([])
  })

  it('Bind: un bloque común con capas y bloques NOMBRE$0$…; Insert: con los nombres de la fuente, fusionados', () => {
    const doc = host()
    expect(bindXref(doc, 'eje')).toBe(true)
    expect(doc.getBlock('eje')!.xref).toBeUndefined()
    expect(doc.layers.map((l) => l.name)).toContain('eje$0$Ejes')
    expect(doc.getBlock('eje$0$Perno')).toBeDefined()
    expect((doc.getBlock('eje')!.entities[1].props as InsertProps).name).toBe('eje$0$Perno')
    expect(xrefInsertCount(doc, 'eje')).toBe(3)

    const d2 = host()
    const own = new LayerService(d2).create('Ejes', { color: '#00ff00' })
    expect(bindXref(d2, 'eje', { insert: true })).toBe(true)
    expect(d2.layers.filter((l) => l.name.toLowerCase().includes('ejes')).map((l) => l.name)).toEqual(['Ejes'])
    expect(d2.getBlock('eje')!.entities[0].layer).toBe(own.id)
    expect(d2.getBlock('Perno')).toBeDefined()
    expect((d2.getBlock('eje')!.entities[1].props as InsertProps).name).toBe('Perno')
  })
})

describe('piezas vinculadas en DXF/DWG', () => {
  /** Referencia a un DWG («base», con su capa y su bloque dependientes) y a un .cota («eje»). */
  function mixed() {
    const doc = host()
    const dxf = (pairs: Array<[number, string | number]>) => pairs.map(([c, v]) => `${c}\n${v}`).join('\n') + '\n'
    const base = importDxf(
      dxf([[0, 'SECTION'], [2, 'BLOCKS'], [0, 'BLOCK'], [8, '0'], [2, 'Tuerca'], [70, 0], [10, 0], [20, 0], [30, 0], [0, 'CIRCLE'], [8, 'Muros'], [10, 0], [20, 0], [30, 0], [40, 1], [0, 'ENDBLK'], [0, 'ENDSEC'],
        [0, 'SECTION'], [2, 'ENTITIES'], [0, 'LINE'], [8, 'Muros'], [10, 0], [20, 0], [30, 0], [11, 9], [21, 0], [31, 0], [0, 'INSERT'], [8, 'Muros'], [2, 'Tuerca'], [10, 5], [20, 0], [30, 0], [0, 'ENDSEC'], [0, 'EOF']]),
    )
    doc.setBlock({ name: 'base', entities: [], xref: { path: '..\\comun\\base.dwg', overlay: true } })
    applyXrefContent(doc, 'base', contentOfImport(base, 'dxf'))
    doc.addEntity({ type: 'INSERT', layer: '0', props: { name: 'base', position: [0, 50, 0], scale: [2, 2, 2], rotation: 0 } })
    return doc
  }

  it('una referencia a un DWG sale como referencia externa (70 = 4|8, ruta en el 1, vacía) y vuelve como referencia', () => {
    const doc = mixed()
    expect(doc.layers.map((l) => l.name)).toContain('base|Muros')
    const text = exportDxf(doc.modelEntities, doc.layers, undefined, undefined, { blocks: doc.blocks, units: 'mm' })
    expect(text).toMatch(/\n2\nbase\n70\n12\n10\n0\n20\n0\n30\n0\n3\nbase\n1\n\.\.\\comun\\base\.dwg\n/)
    expect(text).not.toContain('base|Muros')
    expect(text).not.toContain('base|Tuerca')
    const r = importDxf(text)
    expect(xrefsOf(r)).toEqual([{ name: 'base', path: '..\\comun\\base.dwg', overlay: true }])
    // La de un .cota (otros programas no lo leen) va como un bloque común con su contenido.
    expect(r.blocks!.find((b) => b.name === 'eje')).toMatchObject({ entities: expect.arrayContaining([expect.objectContaining({ type: 'LINE' })]) })
    expect(r.blocks!.find((b) => b.name === 'eje')!.xref).toBeUndefined()
    const inserts = r.entities.filter((e) => e.type === 'INSERT').map((e) => (e.props as InsertProps).name)
    expect(inserts.sort()).toEqual(['base', 'eje', 'eje'])
  })

  it('por DWG (acad-ts) la referencia conserva su ruta y su tipo', async () => {
    const doc = mixed()
    const text = exportDxf(doc.modelEntities, doc.layers, undefined, undefined, { blocks: doc.blocks, units: 'mm' })
    const r = importDxf(await dwgToDxfText(await dxfTextToDwg(text)))
    expect(xrefsOf(r)).toEqual([{ name: 'base', path: '..\\comun\\base.dwg', overlay: true }])
    const ins = r.entities.find((e) => e.type === 'INSERT' && (e.props as InsertProps).name === 'base')!
    expect((ins.props as InsertProps).position).toEqual([0, 50, 0])
    expect((ins.props as InsertProps).scale).toEqual([2, 2, 2])
  })
})
