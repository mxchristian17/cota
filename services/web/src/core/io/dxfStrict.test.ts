import { describe, expect, it } from 'vitest'
import type { DimensionProps, Entity } from '../document/types'
import { dxfHandleIssues } from '../../test/dxfHandles'
import { dxfStructureIssues } from '../../test/dxfStructure'
import { EVERY_BLOCKS, EVERY_ENTITIES, EVERY_LAYERS, EVERY_LAYOUTS, EVERY_OPTIONS, EVERY_STYLES } from '../../test/everyEntity'
import { exportDxf, importDxf } from './dxf'

/** DXF que un programa estricto acepta: estructura completa, y al reabrirlo en Cota el dibujo es el mismo. */
const dxf = exportDxf(EVERY_ENTITIES, EVERY_LAYERS, 'l1', EVERY_STYLES, EVERY_OPTIONS)
const back = importDxf(dxf)
const entities = back.entities as unknown as Entity[]
const count = (list: Array<{ type: string }>) => list.reduce<Record<string, number>>((o, e) => ({ ...o, [e.type]: (o[e.type] ?? 0) + 1 }), {})

describe('DXF estricto', () => {
  it('estructura y handles sin problemas, con cada entidad, en modo plano y vacío', () => {
    const flat = exportDxf(EVERY_ENTITIES, EVERY_LAYERS, 'l1', EVERY_STYLES, { units: 'in' })
    for (const text of [dxf, flat, exportDxf([], [])]) {
      expect(dxfStructureIssues(text)).toEqual([])
      expect(dxfHandleIssues(text)).toEqual([])
    }
  })

  it('es ASCII: los acentos van con su código, y vuelven en capas, bloques, atributos, textos, hojas e imágenes', () => {
    // eslint-disable-next-line no-control-regex
    expect(dxf).toMatch(/^[\x00-\x7f]*$/)
    expect(back.layers.map((l) => l.name)).toEqual(expect.arrayContaining(['0', 'Línea de eje ñ', 'A_B_ corte_', 'A_B_ corte__1']))
    expect(back.currentLayer).toBe('Línea de eje ñ')
    expect(back.blocks!.map((b) => b.name)).toEqual(['Señal 1_2', 'simple'])
    expect(back.layouts!.map((l) => l.name)).toEqual(['Lámina ñ', 'Hoja 2'])
    const sign = entities.find((e) => e.type === 'INSERT' && e.props.name === 'Señal 1_2') as Extract<Entity, { type: 'INSERT' }>
    expect(sign.props.attributes).toEqual([{ tag: 'CÓDIGO', value: 'Ñ-7' }, { tag: 'NOTA', value: 'y' }])
    expect(entities.some((e) => e.type === 'TEXT' && e.props.text === 'Renglón 1\nRenglón {2} \\ fin')).toBe(true)
    expect(entities.some((e) => e.type === 'IMAGE' && e.props.file.endsWith('señal.png'))).toBe(true)
    expect(back.dimStyles.map((s) => s.name)).toEqual(expect.arrayContaining(['ISO-25', 'Arq. ñ', 'PUNTOS']))
  })

  it('un segundo viaje no cambia nada', () => {
    expect(back.unsupported).toEqual([])
    const layers = back.layers.map((l, i) => ({ ...l, id: `n${i}` }))
    const id = new Map(layers.map((l) => [l.name, l.id]))
    let k = 0
    const own = (list: Array<{ type: string; props: unknown; layerName: string }>) => list.map((e) => ({ ...e, id: `x${k++}`, layer: id.get(e.layerName)! }) as unknown as Entity)
    const again = importDxf(
      exportDxf(own(back.entities as never), layers, id.get(back.currentLayer!), back.dimStyles, {
        units: 'mm',
        linetypes: back.linetypes,
        blocks: back.blocks!.map((b) => ({ ...b, entities: own(b.entities as never) })),
      }),
    )
    expect(count(again.entities)).toEqual(count(back.entities))
    expect(again.blocks!.map((b) => b.name)).toEqual(back.blocks!.map((b) => b.name))
  })

  it('las flechas por bloque vuelven con su tipo y no agregan bloques al dibujo', () => {
    const styles = new Map(back.dimStyles.map((s) => [s.name, s.vars]))
    expect(styles.get('PUNTOS')).toMatchObject({ DIMBLK1: '_DOT', DIMBLK2: '_OPEN30', DIMLDRBLK: '_DOTSMALL' })
    expect(styles.get('ISO-25')).toMatchObject({ DIMBLK1: '', DIMBLK2: '' })
    expect(back.blocks!.filter((b) => /^_/.test(b.name))).toEqual([])
    const dims = back.entities.filter((e) => e.type === 'DIMENSION').map((e) => (e.props as DimensionProps).dimType)
    expect(dims).toEqual(expect.arrayContaining(['LINEAR', 'ALIGNED', 'ANGULAR', 'RADIUS', 'DIAMETER', 'ORDINATE', 'TOLERANCE', 'DATUM', 'SURFACE', 'WELD', 'EDGE']))
  })

  it('MTEXT largo: tramos de hasta 250 caracteres que vuelven enteros', () => {
    const text = 'Descripción técnica ñandú '.repeat(40).trim()
    const e = { id: 'm', type: 'TEXT', layer: 'l0', props: { position: [0, 0, 0], text, height: 2, rotation: 0, justify: 'left', normal: [0, 0, 1], kind: 'mtext' } } as Entity
    const out = exportDxf([e], EVERY_LAYERS)
    expect(Math.max(...out.split('\n').map((l) => l.length))).toBeLessThanOrEqual(250)
    expect((importDxf(out).entities[0].props as { text: string }).text).toBe(text)
  })

  it('unidades del dibujo, y el encuadre de un archivo propio no se toma de su vista de relleno', () => {
    expect(dxf).toContain('\n9\n$INSUNITS\n70\n4\n')
    expect(exportDxf([], [], undefined, undefined, { units: 'in' })).toContain('\n9\n$INSUNITS\n70\n1\n')
    expect(EVERY_BLOCKS.length + EVERY_LAYOUTS.length).toBe(4)
  })
})
