import { describe, expect, it } from 'vitest'
import { DocumentModel } from '../document/DocumentModel'
import type { SolidProps } from '../document/types'
import { billOfMaterials, bomCsv } from '../assembly/structure'
import { makeClip, pasteClip } from '../editing/clipData'
import { expandEntities } from '../editing/block'
import { solidThreads } from '../thread/geometry'
import { solidGeometry } from '../../render/csg'
import { designation, ensurePart, FAMILIES, partBlock, partOf } from './library'
import { HEX, METRIC, SOCKET, WASHER } from './tables'

const solid = (family: string, size: string, length?: number): SolidProps => {
  const [e] = partBlock({ family, size, length }).entities
  if (e.type !== 'SOLID3D') throw new Error('not a solid')
  return e.props
}
/** Límites y volumen de la malla de un sólido. */
function measured(p: SolidProps): { min: number[]; max: number[]; volume: number } {
  const g = solidGeometry(p)
  const flat = g.getIndex() ? g.toNonIndexed() : g
  const v = flat.getAttribute('position').array
  const [min, max] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]]
  for (let i = 0; i < v.length; i++) {
    min[i % 3] = Math.min(min[i % 3], v[i])
    max[i % 3] = Math.max(max[i % 3], v[i])
  }
  let volume = 0
  for (let i = 0; i < v.length; i += 9) volume += (v[i] * (v[i + 4] * v[i + 8] - v[i + 5] * v[i + 7]) - v[i + 1] * (v[i + 3] * v[i + 8] - v[i + 5] * v[i + 6]) + v[i + 2] * (v[i + 3] * v[i + 7] - v[i + 4] * v[i + 6])) / 6
  return { min, max, volume }
}

describe('Medidas de las piezas estándar', () => {
  it('las tablas crecen con el diámetro: una cifra mal copiada salta', () => {
    const columns = [
      ...(['s', 'k', 'm'] as const).map((c) => METRIC.map((d) => HEX[d][c])),
      ...(['dk', 't'] as const).map((c) => METRIC.map((d) => SOCKET[d][c])),
      ...(['d1', 'd2'] as const).map((c) => METRIC.map((d) => WASHER[d][c])),
    ]
    for (const col of columns) for (let i = 1; i < col.length; i++) expect(col[i]).toBeGreaterThan(col[i - 1])
    for (const d of METRIC) {
      expect(HEX[d].s).toBeLessThan(WASHER[d].d2)
      expect(SOCKET[d].t).toBeLessThan(d)
      expect(SOCKET[d].s).toBeLessThan(d)
    }
  })
  it('la designación lleva norma, medida y largo', () => {
    expect(designation({ family: 'ISO4017', size: 'M8', length: 40 })).toBe('ISO 4017 - M8 x 40')
    expect(designation({ family: 'ISO4032', size: 'M8' })).toBe('ISO 4032 - M8')
    expect(() => designation({ family: 'ISO4032', size: 'M7' })).toThrow('Unknown standard part')
  })
  it('todas las medidas de todas las familias se arman, con el largo más corto y el más largo', () => {
    for (const f of FAMILIES) for (const size of f.sizes) {
      const all = f.lengths?.(size)
      if (all) expect(all.length).toBeGreaterThan(2)
      for (const length of all ? [all[0], all[all.length - 1]] : [undefined]) {
        const p = solid(f.id, size, length)
        expect(JSON.stringify(p)).not.toContain('null')
        for (const t of solidThreads(p)) expect(t.b[2] - t.a[2]).toBeGreaterThan(t.info.pitch)
      }
    }
  })
})

describe('Geometría', () => {
  it('bulón M8 x 40: entrecaras 13, cabeza 5,3 y caña 8, con el asiento en Z 0', () => {
    const m = measured(solid('ISO4017', 'M8', 40))
    expect(m.max[1] - m.min[1]).toBeCloseTo(13, 1)
    expect(m.max[2]).toBeCloseTo(5.3, 3)
    expect(m.min[2]).toBeCloseTo(-40, 3)
    const shank = Math.PI * 16 * 40
    const head = 0.866 * 169 * 5.3
    expect(m.volume).toBeGreaterThan(0.94 * (shank + head))
    expect(m.volume).toBeLessThan(shank + head)
  })
  it('un bulón con parte lisa lleva la rosca de la norma, y uno roscado entero llega casi a la cabeza', () => {
    const [half] = solidThreads(solid('ISO4014', 'M8', 80))
    expect(half.b[2]).toBeCloseTo(-80 + 22, 6)
    const [full] = solidThreads(solid('ISO4017', 'M8', 40))
    expect(full.b[2]).toBeCloseTo(-2.5, 6)
    expect(full.info).toMatchObject({ designation: 'M8', pitch: 1.25, internal: false })
  })
  it('Allen M8 x 25: cabeza de 13 por 8 con el hueco de 6 por 4', () => {
    const m = measured(solid('ISO4762', 'M8', 25))
    expect(m.max[2]).toBeCloseTo(8, 3)
    expect(m.max[0]).toBeCloseTo(6.5, 1)
    const full = Math.PI * (6.5 ** 2 * 8 + 16 * 25)
    expect(full - m.volume).toBeGreaterThan(0.866 * 36 * 4)
    expect(full - m.volume).toBeLessThan(0.866 * 36 * 4 + 45)
  })
  it('la tuerca y la arandela van agujereadas', () => {
    const nut = measured(solid('ISO4032', 'M8'))
    expect(nut.max[2]).toBeCloseTo(6.8, 3)
    expect(nut.volume).toBeLessThan(0.866 * 169 * 6.8 - Math.PI * 3.3 ** 2 * 6.8)
    expect(solidThreads(solid('ISO4032', 'M8'))[0].info.internal).toBe(true)
    expect(measured(solid('ISO7089', 'M8')).volume).toBeCloseTo(Math.PI * (64 - 4.2 ** 2) * 1.6, -1)
  })
})

describe('La pieza en el dibujo', () => {
  it('es un bloque con su receta: se inserta, se cuenta y se copia a otro dibujo', () => {
    const doc = DocumentModel.createDefault()
    const name = ensurePart(doc, { family: 'ISO4032', size: 'M10' })
    expect(name).toBe('ISO 4032 - M10')
    expect(ensurePart(doc, { family: 'ISO4032', size: 'M10' })).toBe(name)
    expect(doc.blocks).toHaveLength(1)
    for (const x of [0, 30]) doc.addEntity({ type: 'INSERT', layer: '0', props: { name, position: [x, 0, 0], scale: [1, 1, 1], rotation: 0 } })
    const bom = billOfMaterials([...doc.modelEntities], doc.blocks)
    expect(bom).toMatchObject([{ name, qty: 2, part: { standard: 'ISO 4032', size: 'M10', description: 'Hexagon nut' } }])
    const plain = { item: 2, name: 'Tapa', kind: 'part' as const, qty: 1, solids: 1 }
    const bolt = { ...plain, item: 3, name: 'ISO 4017 - M8 x 40', part: { standard: 'ISO 4017', size: 'M8', length: 40, description: 'Hexagon head screw, fully threaded' } }
    expect(bomCsv([...bom, plain, bolt]).trim().split('\n')).toEqual([
      'Item,Name,Type,Quantity,Solids per unit,Standard,Size,Length (mm),Description',
      '1,ISO 4032 - M10,part,2,1,ISO 4032,M10,,Hexagon nut',
      '2,Tapa,part,1,1,,,,',
      '3,ISO 4017 - M8 x 40,part,1,1,ISO 4017,M8,40,"Hexagon head screw, fully threaded"',
    ])
    expect(expandEntities([...doc.modelEntities], doc.blocks)).toHaveLength(2)

    const other = DocumentModel.createDefault()
    pasteClip(other, makeClip(doc, [...doc.modelEntities], { x: 0, y: 0, z: 0 }), { x: 0, y: 0, z: 0 })
    expect(partOf(other.getBlock(name))).toEqual({ family: 'ISO4032', size: 'M10' })
  })
  it('en un dibujo en pulgadas mide lo mismo', () => {
    const doc = DocumentModel.createDefault()
    doc.setUnits('in')
    const def = doc.getBlock(ensurePart(doc, { family: 'ISO7089', size: 'M10' }))!
    const e = def.entities[0]
    expect(e.type === 'SOLID3D' && measured(e.props).max[0] * 25.4).toBeCloseTo(10, 3)
  })
  it('una receta que esta versión no conoce no molesta, y un bloque propio con ese nombre no se pisa', () => {
    const doc = DocumentModel.createDefault()
    doc.setBlock({ name: 'x', entities: [], part: { family: 'ISO99999', size: 'M8' } })
    expect(partOf(doc.getBlock('x'))).toBeNull()
    doc.setBlock({ name: 'ISO 4032 - M8', entities: [] })
    expect(() => ensurePart(doc, { family: 'ISO4032', size: 'M8' })).toThrow('already has a block')
  })
})
