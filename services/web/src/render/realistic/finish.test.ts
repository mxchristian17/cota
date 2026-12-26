import { describe, expect, it } from 'vitest'
import { paramOf, readMaterial, setParam } from '../../core/materials/material'
import type { FinishKind, MaterialDef } from '../../core/materials/types'
import { DocumentModel } from '../../core/document/DocumentModel'
import { buildScene } from './convert'
import { finishMap, finishRelief } from './finish'
import { mapTransform, materialMaps, wrapping } from './physical'
import { normalMap } from './procedural'

const steel = (finish: FinishKind, more: Partial<MaterialDef> = {}): MaterialDef => ({ id: 'M', name: 'M', metalness: 1, finish, ...more })
const KINDS: FinishKind[] = ['turned', 'milled', 'ground', 'knurled']

describe('terminaciones de mecanizado', () => {
  it('cada una se repite sin que se note el corte', () => {
    for (const kind of KINDS) {
      const at = finishRelief(steel(kind))!
      for (let i = 0; i < 50; i++) {
        const v = i / 50 + 0.003
        expect(at(0, v)).toBeCloseTo(at(1, v), 5)
        expect(at(v, 0)).toBeCloseTo(at(v, 1), 5)
        expect(at(v, v)).toBeGreaterThanOrEqual(-0.1)
        expect(at(v, v)).toBeLessThanOrEqual(1.1)
      }
    }
  })

  it('el torneado es una hélice: en una vuelta avanza lo pedido y cae en el surco siguiente', () => {
    const m = steel('turned', { finishPitch: 0.25 })
    const at = finishRelief(m)!
    const map = finishMap(m)!
    const tall = 1 / map.at!.repeat[1]
    // Siguiendo el fondo del surco `k` durante una vuelta: siempre abajo, y al final, un avance más arriba.
    for (const k of [0, 5]) for (let i = 0; i <= 40; i++) {
      const height = 0.00025 * (k + i / 40)
      expect(at(i / 40, height / tall)).toBeLessThan(0.07)
      expect(at(i / 40, (height + 0.000125) / tall)).toBeGreaterThan(0.6)
    }
    // Una vuelta de la pieza es una repetición de la textura, sea cual sea su diámetro.
    expect(map.at!.repeat[0]).toBeCloseTo(1 / wrapping(m).tile, 9)
    expect(finishMap(steel('turned', { finishReverse: true }))!.at!.repeat[0]).toBeLessThan(0)
  })

  it('en un eje del dibujo la vuelta entera es una repetición, en el costado y en las puntas', () => {
    const d = new DocumentModel({ units: 'mm', layers: [{ id: '0', name: '0', color: '#ffffff', visible: true, frozen: false, locked: false }], entities: [{ id: 'a', type: 'SOLID3D', layer: '0', props: { op: 'CYLINDER', base: [0, 0, 0], axis: [0, 0, 1], radius: 15, height: 80 } }], blocks: [], constraints: [], parameters: [] } as never)
    d.setMaterials([steel('turned')])
    d.entities[0].material = 'M'
    const s = buildScene(d).parts[0].shape
    const { tile } = wrapping(steel('turned'))
    for (const end of [false, true]) {
      const u = [...s.index].filter((v) => Math.abs(s.normal[3 * v + 1]) > 0.9 === end).map((v) => s.uv[2 * v])
      expect((Math.max(...u) - Math.min(...u)) / tile).toBeCloseTo(1, 1)
      // El reflejo se estira siguiendo la marca: la tangente nunca apunta a lo largo del eje.
      for (const v of s.index) if (Math.abs(s.normal[3 * v + 1]) > 0.9 === end) expect(Math.abs(s.tangent[4 * v + 1])).toBeLessThan(0.01)
    }
  })

  it('un moleteado deja lisas las puntas y da un número justo de dientes', () => {
    const m = steel('knurled', { finishPitch: 1.2 })
    const at = finishRelief(m)!
    expect(at(0, 0)).toBe(0)
    expect(at(1 / 16, 0)).toBeCloseTo(1, 5)
    expect(at(1 / 16, 1 / 16)).toBeCloseTo(0, 5)
    expect(finishMap(m)!.at!.repeat[0]).toBeCloseTo((1000 * Math.cos(Math.PI / 6)) / (8 * 1.2), 6)
    expect(wrapping(m).lay).toBe('knurled')
    // Con ángulo cero son rayas derechas.
    const straight = finishRelief(steel('knurled', { finishAngle: 0 }))!
    expect(straight(0.03, 0.1)).toBeCloseTo(straight(0.03, 0.77), 9)
  })

  it('reemplaza al relieve del material, y sin profundidad no deja marcas', () => {
    const maps = materialMaps(steel('ground', { bump: 1, maps: { bump: { proc: 'plaster' } } }), new Map())
    expect(maps.normal!.key).toMatch(/^f:ground/)
    expect(finishMap(steel('ground', { finishDepth: 0 }))).toBeNull()
    expect(finishMap(steel('none'))).toBeNull()
    const px = finishMap(steel('milled'), 64)!.pixels()
    expect([px.width, px.height, px.data.length]).toEqual([64, 64, 4 * 64 * 64])
  })

  it('al girar una textura gira también su relieve', () => {
    const ramp = Float32Array.from({ length: 64 }, (_, i) => (i % 8 < 4 ? (i % 8) / 4 : 2 - (i % 8) / 4))
    const px = (a: number) => [...normalMap(ramp, 8, 8, 1, 8, 8, a).data.slice(4 * 9, 4 * 9 + 2)]
    const [x, y] = px(0)
    expect([x < 120, Math.abs(y - 127.5) < 1]).toEqual([true, true])
    const [p, q] = px(Math.PI / 2)
    expect([Math.abs(p - 127.5) < 1, Math.abs(q - x) < 1.1]).toEqual([true, true])
    expect(mapTransform(steel('none', { mapRotation: 90 })).rotation).toBeCloseTo(Math.PI / 2, 9)
  })
})

describe('medidas de cada terminación', () => {
  it('empiezan con valores de taller y no se arrastran de una a otra', () => {
    const m = steel('none')
    expect(setParam(m, 'finish', 'knurled')).toBe(true)
    expect([paramOf(m, 'finishPitch'), paramOf(m, 'finishAngle')]).toEqual([1, 30])
    setParam(m, 'finishPitch', 1.5)
    expect(m.finishPitch).toBe(1.5)
    setParam(m, 'finish', 'turned')
    expect([m.finishPitch, paramOf(m, 'finishPitch')]).toEqual([undefined, 0.2])
    expect(setParam(m, 'finish', 'otra')).toBe(false)
    setParam(m, 'finish', 'none')
    expect(m.finish).toBeUndefined()
  })

  it('se guardan y se leen con el material', () => {
    const m = readMaterial(JSON.parse(JSON.stringify(steel('milled', { finishTool: 80, finishPitch: 0.8 }))))!
    expect([m.finish, m.finishTool, m.finishPitch, paramOf(m, 'finishStep')]).toEqual(['milled', 80, 0.8, 35])
  })
})
