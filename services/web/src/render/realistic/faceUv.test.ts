import { beforeAll, describe, expect, it } from 'vitest'
import { paramOf } from '../../core/materials/material'
import { DocumentModel } from '../../core/document/DocumentModel'
import { buildScene } from './convert'
import { faceUv } from './faceUv'
import { wrapping } from './physical'
import { makeShape } from './shape'
import { simplifierReady } from './simplify'
import { surfacesOf, type Surface } from './surfaces'
import type { RawShape, Shape } from './types'

type V3 = [number, number, number]
type Grid = (i: number, j: number) => { p: V3; n: V3 }

/** Arma una pieza cara por cara. */
class Part {
  private p: number[] = []
  private n: number[] = []
  private f: number[] = []
  private id = 0
  constructor(private readonly place: (v: V3) => V3 = (v) => v) {}
  /** Una cara como grilla de `a`×`b` cuadrados. */
  grid(a: number, b: number, at: Grid): this {
    for (let i = 0; i < a; i++) for (let j = 0; j < b; j++) this.tris([at(i, j), at(i + 1, j), at(i + 1, j + 1)], [at(i, j), at(i + 1, j + 1), at(i, j + 1)])
    this.id++
    return this
  }
  private tris(...list: { p: V3; n: V3 }[][]): void {
    for (const t of list) {
      for (const { p, n } of t) {
        this.p.push(...this.place(p))
        this.n.push(...this.place(n))
      }
      this.f.push(this.id)
    }
  }
  /** Costado de revolución alrededor de Y: `line(t)` da radio y altura, y la normal en ese corte. */
  round(line: (t: number) => [number, number, number, number], steps = 1, from = 0, to = 2 * Math.PI, around = 72): this {
    return this.grid(around, steps, (i, j) => {
      const [r, h, nr, nh] = line(j / steps)
      const a = from + ((to - from) * i) / around
      return { p: [r * Math.cos(a), h, r * Math.sin(a)], n: [nr * Math.cos(a), nh, nr * Math.sin(a)] }
    })
  }
  cylinder(r: number, h0: number, h1: number, from?: number, to?: number): this {
    return this.round((t) => [r, h0 + (h1 - h0) * t, 1, 0], 1, from, to)
  }
  /** Tapa armada como la arma el dibujo: un abanico desde un punto del borde. */
  cap(r: number, h: number, up: 1 | -1, around = 72): this {
    const at = (i: number): V3 => [r * Math.cos((2 * Math.PI * i) / around), h, r * Math.sin((2 * Math.PI * i) / around)]
    const n: V3 = [0, up, 0]
    for (let i = 1; i + 1 < around; i++) this.tris([at(0), at(i), at(i + 1)].map((p) => ({ p, n })))
    this.id++
    return this
  }
  plane(o: V3, a: V3, b: V3, n: V3): this {
    return this.grid(1, 1, (i, j) => ({ p: [0, 1, 2].map((k) => o[k] + a[k] * i + b[k] * j) as V3, n }))
  }
  get raw(): RawShape {
    return { position: new Float32Array(this.p), normal: new Float32Array(this.n), face: new Uint32Array(this.f) }
  }
}

const mapped = (raw: RawShape, tile = 0) => faceUv({ ...raw, face: raw.face! }, surfacesOf(raw), tile)
/** Lo que se estira la textura en cada triángulo de una cara: área en la textura sobre área real. */
function stretch(g: ReturnType<typeof mapped>, face: number): number[] {
  const out: number[] = []
  for (let t = 0; t < g.face.length; t++) if (g.face[t] === face) {
    const q = [0, 1, 2].map((k) => [...g.position.subarray(9 * t + 3 * k, 9 * t + 3 * k + 3)])
    const [a, b] = [1, 2].map((k) => q[k].map((v, i) => v - q[0][i]))
    const real = Math.hypot(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])
    const w = (k: number) => [g.uv[6 * t + 2 * k] - g.uv[6 * t], g.uv[6 * t + 2 * k + 1] - g.uv[6 * t + 1]]
    const [c, d] = [w(1), w(2)]
    if (real > 1e-12) out.push(Math.abs(c[0] * d[1] - c[1] * d[0]) / real)
  }
  return out
}
const span = (g: ReturnType<typeof mapped>, face: number, k: 0 | 1): number => {
  const v = [...g.uv].filter((_, i) => i % 2 === k && g.face[Math.floor(i / 6)] === face)
  return Math.max(...v) - Math.min(...v)
}
const tilt = (p: V3): V3 => {
  const [c, s] = [Math.cos(0.7), Math.sin(0.7)]
  const q: V3 = [c * p[0] - s * p[1], s * p[0] + c * p[1], p[2]]
  return [q[0], c * q[1] - s * q[2], s * q[1] + c * q[2]]
}

beforeAll(() => simplifierReady)

describe('qué superficie es cada cara', () => {
  /** Eje de Ø40 y Ø24 con chaflán, empalme y puntas: lo del pedido. */
  const shaft = (place?: (v: V3) => V3) =>
    new Part(place)
      .cylinder(0.02, 0, 0.06)
      .round((t) => [0.02 - 0.002 * t, 0.06 + 0.002 * t, Math.SQRT1_2, Math.SQRT1_2])
      .round((t) => {
        const a = (Math.PI / 2) * t
        return [0.015 - 0.003 * Math.sin(a), 0.065 - 0.003 * Math.cos(a), Math.sin(a), Math.cos(a)]
      }, 6)
      .cylinder(0.012, 0.065, 0.1)
      .cap(0.02, 0, -1)
      .cap(0.012, 0.1, 1).raw
  const kinds = (s: Surface[]) => s.map((x) => (x.kind === 'round' ? x.profile.kind : x.kind))

  it('reconoce el eje, el chaflán, el empalme y las puntas, derecho o inclinado', () => {
    for (const place of [undefined, tilt]) expect(kinds(surfacesOf(shaft(place)))).toEqual(['line', 'line', 'arc', 'line', 'end', 'end'])
  })

  it('el eje se desenrolla en tamaño real: 60 mm de eje son 60 mm de textura', () => {
    for (const place of [undefined, tilt]) {
      const g = mapped(shaft(place))
      expect(span(g, 0, 0)).toBeCloseTo(0.06, 5)
      // La costura puede caer en el medio de una faceta, que entonces cuenta de los dos lados.
      expect(Math.abs(span(g, 0, 1) / (2 * Math.PI * 0.02) - 1)).toBeLessThan(0.015)
      for (const f of [0, 3, 4, 5]) for (const v of stretch(g, f)) expect(v).toBeCloseTo(1, 1)
      expect(span(g, 1, 0)).toBeCloseTo(0.002 * Math.SQRT2, 5)
      expect(span(g, 2, 0)).toBeCloseTo((Math.PI / 2) * 0.003, 4)
    }
  })

  it('la veta sigue de un escalón al otro sin saltar', () => {
    const g = mapped(shaft())
    const at = (face: number, h: number): number => {
      for (let v = 0; v < g.position.length / 3; v++) if (g.face[Math.floor(v / 3)] === face && Math.abs(g.position[3 * v + 1] - h) < 1e-6) return g.uv[2 * v]
      return NaN
    }
    expect(at(1, 0.06)).toBeCloseTo(at(0, 0.06), 5)
    expect(at(2, 0.062)).toBeCloseTo(0.062 - 0.05, 5)
  })

  it('una punta torneada lleva anillos y cierra en un número justo de vueltas', () => {
    const g = mapped(shaft(tilt), 0.02)
    const end = (surfacesOf(shaft(tilt))[4] as Extract<Surface, { kind: 'end' }>).turn
    let worst = 0
    for (let v = 0; v < g.position.length / 3; v++) if (g.face[Math.floor(v / 3)] === 4) {
      const d = [0, 1, 2].map((k) => g.position[3 * v + k] - end.at[k])
      const h = d[0] * end.axis[0] + d[1] * end.axis[1] + d[2] * end.axis[2]
      const rho = Math.hypot(...d.map((x, k) => x - h * end.axis[k]))
      worst = Math.max(worst, Math.abs(g.uv[2 * v + 1] - rho))
      // La dirección del cepillado gira con el anillo.
      if (rho > 1e-4) expect(d[0] * g.tangent[4 * v] + d[1] * g.tangent[4 * v + 1] + d[2] * g.tangent[4 * v + 2] - h * [0, 1, 2].reduce((s, k) => s + end.axis[k] * g.tangent[4 * v + k], 0)).toBeCloseTo(0, 5)
    }
    expect(worst).toBeLessThan(1e-7)
    const turns = span(g, 4, 0) / 0.02
    expect(turns).toBeCloseTo(Math.round(turns), 3)
    // Sin dirección, la tapa sigue siendo plana: una madera no lleva anillos.
    expect(mapped(shaft()).face).toHaveLength(shaft().face!.length)
  })

  it('cortar en sectores no agrega ni saca superficie', () => {
    const area = (p: Float32Array, face: Uint32Array) => {
      let s = 0
      for (let t = 0; t < face.length; t++) if (face[t] === 4) {
        const q = [0, 1, 2].map((k) => p.subarray(9 * t + 3 * k, 9 * t + 3 * k + 3))
        const [a, b] = [1, 2].map((k) => [...q[k]].map((v, i) => v - q[0][i]))
        s += Math.hypot(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]) / 2
      }
      return s
    }
    const [raw, g] = [shaft(), mapped(shaft(), 0.02)]
    expect(area(g.position, g.face) / area(raw.position, raw.face!)).toBeCloseTo(1, 4)
  })

  it('un cono que llega a la punta se desarrolla sin estirarse, y una esfera no queda plana', () => {
    const [c, s] = [Math.cos(Math.atan(0.5)), Math.sin(Math.atan(0.5))]
    const g = mapped(new Part().round((t) => [0.01 * (1 - t), 0.02 * t, c, s]).cap(0.01, 0, -1).raw)
    for (const v of stretch(g, 0)) expect(v).toBeCloseTo(1, 1)
    const ball = new Part().round((t) => [0.01 * Math.sin(Math.PI * t), -0.01 * Math.cos(Math.PI * t), Math.sin(Math.PI * t), -Math.cos(Math.PI * t)], 24).raw
    expect(kinds(surfacesOf(ball))).toEqual(['arc'])
    expect(span(mapped(ball), 0, 0)).toBeCloseTo(Math.PI * 0.01, 4)
  })

  it('un eje partido en dos mitades (como llega de un STEP) se textura como uno', () => {
    const g = mapped(new Part().cylinder(0.02, 0, 0.1, 0, Math.PI).cylinder(0.02, 0, 0.1, Math.PI, 2 * Math.PI).raw)
    const v = (face: number) => [...g.uv].filter((_, i) => i % 2 === 1 && g.face[Math.floor(i / 6)] === face)
    expect(Math.max(...v(0), ...v(1)) - Math.min(...v(0), ...v(1))).toBeCloseTo(2 * Math.PI * 0.02, 4)
  })

  it('una brida con agujeros no es una punta torneada si su contorno es cuadrado', () => {
    const square = new Part().plane([-0.05, 0, -0.05], [0, 0, 0.1], [0.1, 0, 0], [0, 1, 0]).cylinder(0.01, -0.02, 0).raw
    expect(surfacesOf(square)[0].kind).toBe('plane')
  })
})

describe('caras planas', () => {
  it('la textura corre a lo largo del lado más largo de cada cara, aunque esté girada', () => {
    const [c, s] = [Math.cos(0.5), Math.sin(0.5)]
    const raw = new Part().plane([0, 0, 0], [-0.1 * s, 0, 0.1 * c], [0.9 * c, 0, 0.9 * s], [0, 1, 0]).raw
    const g = mapped(raw)
    expect(span(g, 0, 0)).toBeCloseTo(0.9, 4)
    expect(span(g, 0, 1)).toBeCloseTo(0.1, 4)
  })

  it('en una esquina redondeada la veta sigue la del plano, sin corte', () => {
    // Tapa de 600 con una esquina de radio 20 entre dos cantos.
    const r = 0.02
    const raw = new Part()
      .plane([-0.3, 0, r], [0, 0.03, 0], [0.3, 0, 0], [0, 0, 1])
      .cylinder(r, 0, 0.03, Math.PI / 2, 0)
      .plane([r, 0, 0], [0, 0.03, 0], [0, 0, -0.2], [1, 0, 0]).raw
    const surfaces = surfacesOf(raw)
    expect(surfaces.map((x) => x.kind)).toEqual(['plane', 'blend', 'plane'])
    const g = mapped(raw)
    for (const v of stretch(g, 1)) expect(v).toBeCloseTo(1, 2)
    const seam = (face: number) => {
      const out: string[] = []
      for (let v = 0; v < g.position.length / 3; v++) if (g.face[Math.floor(v / 3)] === face && Math.abs(g.position[3 * v]) < 1e-6) out.push([g.position[3 * v + 1], g.uv[2 * v], g.uv[2 * v + 1]].map((x) => (Math.round(x * 1e4) + 0) / 1e4 + 0).join())
      return [...new Set(out)].sort()
    }
    expect(seam(1)).toEqual(seam(0))
  })
})

describe('en el dibujo', () => {
  const docWith = (props: object, material?: object) => {
    const d = new DocumentModel({ units: 'mm', layers: [{ id: '0', name: '0', color: '#ffffff', visible: true, frozen: false, locked: false }], entities: [{ id: 'a', type: 'SOLID3D', layer: '0', props }], blocks: [], constraints: [], parameters: [] } as never)
    if (material) {
      d.setMaterials([{ id: 'M', name: 'M', ...material }])
      d.entities[0].material = 'M'
    }
    return d
  }
  const spanOf = (s: Shape, k: 0 | 1) => {
    const v = [...s.uv].filter((_, i) => i % 2 === k)
    return Math.max(...v) - Math.min(...v)
  }

  it('una caja se ve igual que antes', () => {
    const box = docWith({ op: 'BOX', origin: [0, 0, 0], width: 600, depth: 400, height: 20 })
    const [now, before] = ['auto', 'box'].map((mapProjection) => {
      box.setMaterials([{ id: 'M', name: 'M', ...(mapProjection === 'box' && { mapProjection: 'box' as const }) }])
      box.entities[0].material = 'M'
      return buildScene(box).parts[0].shape
    })
    const rows = (s: Shape) => [...s.index].map((i) => [...s.position.subarray(3 * i, 3 * i + 3), ...s.uv.subarray(2 * i, 2 * i + 2)].map((v) => v.toFixed(5)).join())
    expect(rows(now)).toEqual(rows(before))
  })

  it('un cilindro del dibujo se desenrolla, y con un cepillado lleva anillos en las puntas', () => {
    const props = { op: 'CYLINDER', base: [0, 0, 0], axis: [0, 0, 1], radius: 20, height: 100 }
    const plain = buildScene(docWith(props)).parts[0].shape
    expect(spanOf(plain, 0)).toBeCloseTo(0.1, 4)
    expect(spanOf(plain, 1)).toBeCloseTo(2 * Math.PI * 0.02, 3)
    const brushed = { anisotropy: 0.5, mapWidth: 220 }
    expect(buildScene(docWith(props, brushed)).parts[0].shape.index.length).toBeGreaterThan(plain.index.length + 3 * 90)
    expect(wrapping({ id: 'M', name: 'M', ...brushed }).tile).toBeCloseTo(0.22, 9)
    expect(wrapping({ id: 'M', name: 'Oak', maps: { color: { proc: 'wood' } } })).toEqual({ projection: paramOf(undefined, 'mapProjection'), tile: 0 })
  })

  it('la cara de cada triángulo se conserva al simplificar y al redondear los filos', () => {
    const raw = new Part().cylinder(0.02, 0, 0.1).cap(0.02, 0, -1).cap(0.02, 0.1, 1).raw
    const s = makeShape(raw, { edge: 0.001, projection: 'auto', error: 1e-4 })
    // En la tapa V mide como mucho el diámetro; si se mezclara con el costado, llegaría al contorno entero.
    for (let i = 0; i < s.index.length; i++) {
      const v = s.index[i]
      if (Math.abs(s.normal[3 * v + 1]) > 0.99) expect(Math.abs(s.uv[2 * v + 1])).toBeLessThan(0.0201)
    }
  })
})
