import { describe, expect, it } from 'vitest'
import { autodim, type Geo2D } from './autodim'
import { makeEngine } from '../../test/engineHarness'
import type { DimensionProps } from '../document/types'

const rect = (x0: number, y0: number, x1: number, y1: number): Geo2D[] => [
  { kind: 'line', a: [x0, y0], b: [x1, y0] },
  { kind: 'line', a: [x1, y0], b: [x1, y1] },
  { kind: 'line', a: [x1, y1], b: [x0, y1] },
  { kind: 'line', a: [x0, y1], b: [x0, y0] },
]
const opts = { type: 'baseline' as const, features: 'all' as const, axes: { x: true, y: true }, offset: 7.5, step: 7, tol: 1e-6 }

describe('AUTODIM', () => {
  it('placa con dos agujeros iguales y un radio: totales, posiciones en paralelo, 2× ⌀ y R', () => {
    const geo: Geo2D[] = [
      ...rect(0, 0, 60, 30),
      { kind: 'circle', c: [15, 15], r: 4 },
      { kind: 'circle', c: [45, 15], r: 4 },
      { kind: 'arc', c: [55, 25], r: 5, a0: 0, a1: Math.PI / 2 }, // empalme de la esquina
    ]
    const reqs = autodim(geo, opts)
    const lin = reqs.filter((r) => r.kind === 'linear')
    const xs = lin.filter((r) => r.kind === 'linear' && r.axis === 'x').map((r) => (r.kind === 'linear' ? r.p2[0] : 0))
    const ys = lin.filter((r) => r.kind === 'linear' && r.axis === 'y').map((r) => (r.kind === 'linear' ? r.p2[1] : 0))
    expect(xs).toEqual([15, 45, 60]) // centros y total, desde x = 0
    expect(ys).toEqual([15, 30])
    for (const r of lin) if (r.kind === 'linear') expect(r.axis === 'x' ? r.p1[0] : r.p1[1]).toBe(0) // todas desde el datum
    // La total queda en la fila más alejada.
    const total = lin.find((r) => r.kind === 'linear' && r.axis === 'x' && r.p2[0] === 60)!
    expect(total.at[1]).toBeCloseTo(-7.5 - 2 * 7, 9)
    const dia = reqs.filter((r) => r.kind === 'diameter')
    expect(dia).toHaveLength(1)
    expect(dia[0].kind === 'diameter' && dia[0].count).toBe(2)
    expect(reqs.filter((r) => r.kind === 'radius')).toHaveLength(1)
  })

  it('círculos concéntricos (un cono visto de punta): cada diámetro sale con su ángulo y los textos no se pisan', () => {
    const geo: Geo2D[] = [
      { kind: 'circle', c: [0, 0], r: 7 },
      { kind: 'circle', c: [0, 0], r: 12.5 },
      { kind: 'circle', c: [40, 0], r: 3 }, // un agujero aparte, con su centro propio
    ]
    const dia = autodim(geo, opts).flatMap((r) => (r.kind === 'diameter' ? [r] : []))
    expect(dia).toHaveLength(3)
    const deg = (r: number) => {
      const d = dia.find((x) => Math.abs(Math.hypot(x.on[0] - x.c[0], x.on[1] - x.c[1]) - r) < 1e-9)!
      return Math.round((Math.atan2(d.at[1] - d.c[1], d.at[0] - d.c[0]) * 180) / Math.PI)
    }
    // Los dos concéntricos, arriba a la derecha (donde no van las cotas lineales), separados 30°.
    expect(deg(12.5)).toBe(60)
    expect(deg(7)).toBe(30)
    expect(deg(3)).toBe(45) // el que no es concéntrico sigue a 45°
  })

  it('arcos concéntricos (un anillo hecho con OFFSET): el radio mayor por la mitad del arco, el menor corrido', () => {
    // Esquinas de un marco redondeado: afuera R10 y adentro R5, con el mismo centro en cada esquina.
    const corner = (cx: number, cy: number, a0: number): Geo2D[] => [
      { kind: 'arc', c: [cx, cy], r: 10, a0, a1: a0 + Math.PI / 2 },
      { kind: 'arc', c: [cx, cy], r: 5, a0, a1: a0 + Math.PI / 2 },
    ]
    const geo: Geo2D[] = [...corner(60, 60, 0), ...corner(10, 60, Math.PI / 2), ...corner(10, 10, Math.PI), ...corner(60, 10, -Math.PI / 2)]
    const rad = autodim(geo, opts).flatMap((r) => (r.kind === 'radius' ? [r] : []))
    expect(rad).toHaveLength(2)
    const of = (r: number) => rad.find((x) => Math.abs(Math.hypot(x.on[0] - x.c[0], x.on[1] - x.c[1]) - r) < 1e-9)!
    const deg = (d: { c: number[]; at: number[] }) => Math.round((Math.atan2(d.at[1] - d.c[1], d.at[0] - d.c[0]) * 180) / Math.PI * 10) / 10
    expect(of(10).count).toBe(4)
    expect(of(5).count).toBe(4)
    expect(of(10).c).toEqual([60, 60]) // la esquina de arriba a la derecha
    expect(deg(of(10))).toBe(45)
    expect(deg(of(5))).toBe(67.5) // dentro del arco (0°..90°), un cuarto corrido: ya no comparte la línea del mayor
  })

  it('un agujero con el centro de una esquina redondeada: su diámetro no va por la línea del radio', () => {
    const geo: Geo2D[] = [
      { kind: 'line', a: [0, 0], b: [40, 0] },
      { kind: 'line', a: [50, 10], b: [50, 30] },
      { kind: 'arc', c: [40, 10], r: 10, a0: -Math.PI / 2, a1: 0 }, // esquina de abajo a la derecha
      { kind: 'circle', c: [40, 10], r: 3 },
    ]
    const reqs = autodim(geo, opts)
    const ang = (k: 'radius' | 'diameter') => {
      const d = reqs.find((r) => r.kind === k)!
      if (d.kind !== k) throw new Error(k)
      return Math.round((Math.atan2(d.at[1] - d.c[1], d.at[0] - d.c[0]) * 180) / Math.PI * 10) / 10
    }
    expect(ang('radius')).toBe(-45)
    expect(ang('diameter')).toBe(-22.5)
  })

  it('en cadena y sólo totales; una proyectada no repite el eje que comparte con su madre', () => {
    const geo: Geo2D[] = [...rect(0, 0, 50, 20), { kind: 'line', a: [20, 0], b: [20, 20] }]
    const chain = autodim(geo, { ...opts, type: 'chain' }).filter((r) => r.kind === 'linear' && r.axis === 'x')
    expect(chain.map((r) => (r.kind === 'linear' ? [r.p1[0], r.p2[0]] : []))).toEqual([[0, 20], [20, 50], [0, 50]])
    const overall = autodim(geo, { ...opts, features: 'overall' })
    expect(overall).toHaveLength(2)
    expect(autodim(geo, { ...opts, axes: { x: false, y: true } }).every((r) => r.kind !== 'linear' || r.axis === 'y')).toBe(true)
  })

  it('el comando acota la geometría elegida en el modelo', async () => {
    const h = makeEngine()
    await h.run('RECTANGLE', '0,0', '#60,30')
    await h.run('CIRCLE', '15,15', '4')
    h.setSelection(h.doc.entities.map((e) => e.id))
    await h.run('AUTODIM', '', '')
    const dims = h.ofType('DIMENSION').map((e) => e.props as DimensionProps)
    expect(dims.filter((d) => d.dimType === 'LINEAR')).toHaveLength(4) // X: 15, 60 · Y: 15, 30
    expect(dims.filter((d) => d.dimType === 'DIAMETER')).toHaveLength(1)
  })
})
