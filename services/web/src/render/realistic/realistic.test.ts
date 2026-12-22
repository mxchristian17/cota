import { describe, expect, it } from 'vitest'
import { DocumentModel } from '../../core/document/DocumentModel'
import { RENDER_DEFAULTS, readSetup } from '../../core/render/setup'
import type { MaterialDef } from '../../core/materials/types'
import { buildScene, layerMaterial, toDrawing, toRender } from './convert'
import { daySky, environmentKey, makeEnvironment, sunDirection } from './environment'
import { mapTransform, materialMaps, physicalValues } from './physical'
import { heightOf, normalMap, pattern } from './procedural'
import type { RenderPart, Shape } from './types'
import { revolutionAxis } from './uv'

const box = (id: string, origin: [number, number, number], width: number, depth: number, height: number, extra: object = {}) =>
  ({ id, type: 'SOLID3D', layer: '0', props: { op: 'BOX', origin, width, depth, height }, ...extra }) as never
const docWith = (...ents: never[]): DocumentModel => {
  const layers = [{ id: '0', name: '0', color: '#ffffff', visible: true, frozen: false, locked: false }]
  return new DocumentModel({ units: 'mm', layers, entities: ents, blocks: [], constraints: [], parameters: [] } as never)
}

/** Una pieza como triángulos sueltos y en su lugar de la escena. */
function soup(p: RenderPart): Shape {
  const take = (a: Float32Array, k: number): Float32Array => Float32Array.from([...p.shape.index].flatMap((i) => [...a.subarray(i * k, i * k + k)]))
  const position = take(p.shape.position, 3).map((v, i) => v + p.offset[i % 3])
  return { position, normal: take(p.shape.normal, 3), uv: take(p.shape.uv, 2), tangent: take(p.shape.tangent, 4), index: p.shape.index }
}

describe('conversión del dibujo', () => {
  it('pasa a metros, con Y hacia arriba, centrado y apoyado en el piso', () => {
    const s = buildScene(docWith(box('a', [1000, 2000, 500], 600, 400, 200)))
    expect(s.parts).toHaveLength(1)
    const r = (v: number[]) => v.map((n) => Math.round(n * 1e4) / 1e4 + 0)
    expect(r(s.bounds.min)).toEqual([-0.3, 0, -0.2])
    expect(r(s.bounds.max)).toEqual([0.3, 0.2, 0.2])
    expect(r(toRender(s, [1300, 2200, 500]))).toEqual([0, 0, 0])
    expect(toDrawing(s, toRender(s, [1234, 1980, 610])).map(Math.round)).toEqual([1234, 1980, 610])
  })

  it('las normales miran hacia afuera y las tangentes son perpendiculares', () => {
    const p = soup(buildScene(docWith(box('a', [0, 0, 0], 600, 400, 200))).parts[0])
    for (let v = 0; v < p.position.length / 3; v++) {
      const n = p.normal.subarray(3 * v, 3 * v + 3)
      const out = n[0] * p.position[3 * v] + n[1] * (p.position[3 * v + 1] - 0.1) + n[2] * p.position[3 * v + 2]
      expect(out).toBeGreaterThan(0)
      const t = p.tangent.subarray(4 * v, 4 * v + 3)
      expect(Math.hypot(...t)).toBeCloseTo(1, 4)
      expect(n[0] * t[0] + n[1] * t[1] + n[2] * t[2]).toBeCloseTo(0, 4)
    }
  })

  it('la textura mide lo real y la veta corre a lo largo de la pieza', () => {
    const p = soup(buildScene(docWith(box('a', [0, 0, 0], 100, 1800, 30))).parts[0])
    let max = 0
    for (let i = 0; i < p.uv.length; i += 2) max = Math.max(max, p.uv[i])
    expect(max).toBeCloseTo(1.8, 3)
  })

  it('usa el material propio, el de la capa o el color, y no dibuja capas apagadas', () => {
    const d = docWith(box('a', [0, 0, 0], 1, 1, 1), box('b', [2, 0, 0], 1, 1, 1), box('c', [4, 0, 0], 1, 1, 1, { color: '#ff0000' }))
    d.setMaterials([{ id: 'MT1', name: 'Oak' }])
    d.entities[0].material = 'MT1'
    expect(buildScene(d).parts.map((p) => p.material)).toEqual(['MT1', 'layer:#ffffff', 'layer:#ff0000'])
    d.layers[0].visible = false
    expect(buildScene(d).parts).toHaveLength(0)
  })

  it('el blanco del dibujo no quema la imagen', () => {
    expect(layerMaterial('#ffffff').color).not.toBe('#ffffff')
    expect(layerMaterial('#3366cc').color).toBe('#3366cc')
  })
})

describe('aristas redondeadas a la vista', () => {
  const area = (p: Float32Array): number => {
    let s = 0
    for (let o = 0; o < p.length; o += 9) {
      const e = [0, 1, 2].map((k) => p[o + 3 + k] - p[o + k])
      const f = [0, 1, 2].map((k) => p[o + 6 + k] - p[o + k])
      s += Math.hypot(e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]) / 2
    }
    return s
  }
  it('no cambia la forma, y en la arista la normal queda entre las dos caras', () => {
    const d = docWith(box('a', [0, 0, 0], 600, 400, 200))
    const [hard, soft] = [soup(buildScene(d).parts[0]), soup(buildScene(d, 1).parts[0])]
    expect(area(soft.position)).toBeCloseTo(area(hard.position), 6)
    expect(soft.position.length).toBeGreaterThan(hard.position.length)
    let edge = 0
    let flat = 0
    for (let i = 0; i < soft.position.length; i += 3) {
      const [x, y, z] = soft.position.subarray(i, i + 3)
      const n = [...soft.normal.subarray(i, i + 3)].map(Math.abs)
      expect(Math.hypot(...n)).toBeCloseTo(1, 4)
      const atX = Math.abs(Math.abs(x) - 0.3) < 1e-6
      const atY = y < 1e-6 || Math.abs(y - 0.2) < 1e-6
      const inZ = Math.abs(z) < 0.2 - 0.00099
      if (atX && atY && inZ && ++edge) expect(n[0]).toBeCloseTo(Math.SQRT1_2, 3)
      if (atX && !atY && inZ && y > 0.00099 && y < 0.2 - 0.00099 && ++flat) expect(n[0]).toBeCloseTo(1, 3)
    }
    expect(edge).toBeGreaterThan(0)
  })
  it('el borde de un cilindro también se redondea y la pared sigue lisa', () => {
    const d = docWith({ id: 'c', type: 'SOLID3D', layer: '0', props: { op: 'CYLINDER', base: [0, 0, 0], radius: 50, height: 700, segments: 48 } } as never)
    const p = soup(buildScene(d, 1).parts[0])
    let rim = 0
    for (let i = 0; i < p.position.length; i += 3) if (Math.abs(p.position[i + 1] - 0.7) < 1e-6 && Math.hypot(p.position[i], p.position[i + 2]) > 0.0499) {
      rim++
      expect(p.normal[i + 1]).toBeGreaterThan(0.6)
      expect(p.normal[i + 1]).toBeLessThan(0.8)
    }
    expect(rim).toBeGreaterThan(50)
    expect(p.position.length / 9).toBeLessThan(3000)
  })
})

describe('piezas redondas', () => {
  it('reconoce un cilindro y no una caja cuadrada', () => {
    const cyl = soup(buildScene(docWith({ id: 'c', type: 'SOLID3D', layer: '0', props: { op: 'CYLINDER', base: [0, 0, 0], radius: 50, height: 700, segments: 48 } } as never)).parts[0])
    expect(revolutionAxis(cyl.position, cyl.normal)).toBe(1)
    const b = soup(buildScene(docWith(box('a', [0, 0, 0], 50, 50, 700))).parts[0])
    expect(revolutionAxis(b.position, b.normal)).toBeNull()
  })
})

describe('material físico', () => {
  const m = (x: Partial<MaterialDef>): MaterialDef => ({ id: 'M', name: 'M', ...x })
  it('un vidrio tiene espesor y una lámina no', () => {
    expect(physicalValues(m({ transmission: 1 })).thickness).toBeGreaterThan(0)
    expect(physicalValues(m({ transmission: 1, thinWalled: true })).thickness).toBe(0)
    expect(physicalValues(m({})).attenuationDistance).toBe(Infinity)
    expect(physicalValues(m({ attenuationDistance: 20 })).attenuationDistance).toBeCloseTo(0.02)
  })
  it('un material translúcido siempre deja entrar luz', () => {
    const v = physicalValues(m({ translucency: 0.8 }))
    expect(v.transmission).toBeCloseTo(0.8)
    expect(v.attenuationDistance).toBeCloseTo(0.005)
  })
  it('el relieve se convierte en normales y una imagen que falta se ignora', () => {
    const maps = materialMaps(m({ bump: 1, maps: { bump: { proc: 'fabric' }, color: { image: 'nope' } } }), new Map())
    expect(Object.keys(maps)).toEqual(['normal'])
  })
  it('la textura se repite según su tamaño en milímetros', () => {
    expect(mapTransform(m({ mapWidth: 500, mapHeight: 250 })).repeat).toEqual([2, 4])
  })
})

describe('texturas calculadas', () => {
  it('dan valores entre 0 y 1, siempre iguales, y cierran al repetirse', () => {
    for (const kind of ['wood', 'fabric', 'concrete', 'marble', 'brushed', 'leather', 'plaster', 'tiles', 'noise', 'checker', 'wear'] as const) {
      const p = pattern(kind, 3, 128)
      let jump = 0
      let inner = 0
      for (let y = 0; y < 128; y++) {
        jump += Math.abs(p.height[y * 128] - p.height[y * 128 + 127])
        inner += Math.abs(p.height[y * 128 + 63] - p.height[y * 128 + 64])
      }
      expect(p.height.every((h) => h >= 0 && h <= 1), kind).toBe(true)
      expect(p.tint.every((h) => h >= 0 && h <= 1), kind).toBe(true)
      if (kind !== 'checker' && kind !== 'tiles') expect(jump, kind).toBeLessThan(inner * 3 + 12)
    }
  })
  it('un relieve plano da normales rectas y una rampa las inclina', () => {
    const flat = normalMap(new Float32Array(16).fill(0.5), 4, 4, 1, 10, 10)
    expect([...flat.data.slice(0, 3)]).toEqual([128, 128, 255])
    const ramp = normalMap(Float32Array.from({ length: 16 }, (_, i) => (i % 4) / 4), 4, 4, 4, 10, 10)
    expect(ramp.data[4 * 1]).toBeLessThan(110)
    expect(heightOf({ width: 1, height: 1, data: new Uint8ClampedArray([255, 255, 255, 255]) })[0]).toBeCloseTo(1)
  })
})

describe('luz', () => {
  const setup = readSetup({})
  it('el sol sale por donde se lo pide', () => {
    expect(sunDirection(0, 0).map((v) => Math.round(v))).toEqual([0, 0, -1])
    expect(sunDirection(90, 0).map((v) => Math.round(v))).toEqual([1, 0, -0])
    expect(sunDirection(0, 90)[1]).toBeCloseTo(1)
  })
  it('el cielo despejado es azul arriba y el sol bajo es más cálido', () => {
    const at = (el: number) => daySky(135, el, 3, 256, 128)
    const e = at(40)
    const up = 4 * (127 * 256 + 10)
    expect(e.data[up + 2]).toBeGreaterThan(e.data[up] * 1.3)
    const peak = (d: Float32Array) => {
      let k = 0
      for (let i = 0; i < d.length; i += 4) if (d[i] > d[k]) k = i
      return d[k] / d[k + 2]
    }
    expect(peak(at(6).data)).toBeGreaterThan(peak(e.data) * 2)
    expect(e.data.every((v) => Number.isFinite(v) && v >= 0)).toBe(true)
  })
  it('cada luz da valores válidos y sólo el cielo depende del sol', () => {
    for (const lighting of ['studio', 'softbox', 'overcast', 'night'] as const) {
      expect(makeEnvironment({ ...setup, lighting }).data.every((v) => Number.isFinite(v) && v >= 0)).toBe(true)
      expect(environmentKey({ ...setup, lighting, sunAzimuth: 3 })).toBe(lighting)
    }
    expect(environmentKey({ ...setup, lighting: 'sun' })).toContain('135')
  })
  it('Dramatic es mucho más oscura que Studio, y Night más que Dramatic, sin dejar la madera en negro', () => {
    const light = (lighting: 'studio' | 'softbox' | 'night'): number[] => {
      const { data, width, height } = makeEnvironment({ ...setup, lighting })
      const sum = [0, 0, 0]
      for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) for (let c = 0; c < 3; c++) sum[c] += data[(j * width + i) * 4 + c] * Math.sin(((j + 0.5) / height) * Math.PI)
      return sum.map((v) => v / (width * height))
    }
    const [studio, dramatic, night] = [light('studio'), light('softbox'), light('night')]
    expect(dramatic[1]).toBeLessThan(studio[1] * 0.4)
    expect(night[1]).toBeLessThan(dramatic[1])
    expect(night[0] / night[2]).toBeGreaterThan(0.6)
  })
})

describe('ajustes del render', () => {
  it('completa lo que falta y descarta lo inválido', () => {
    expect(readSetup(undefined)).toEqual(RENDER_DEFAULTS)
    const s = readSetup({ lighting: 'disco', exposure: 99, width: 100.6, backdropColor: 'red', lights: [{ kind: 'area', position: [0, 0, 1], target: [0, 0, 0] }, { kind: 'x' }], camera: { position: [0, 0, 0] } })
    expect(s.lighting).toBe('studio')
    expect(s.exposure).toBe(8)
    expect(s.width).toBe(101)
    expect(s.backdropColor).toBe(RENDER_DEFAULTS.backdropColor)
    expect(s.lights.map((l) => l.id)).toEqual(['RL1'])
    expect(s.camera).toBeUndefined()
  })
})
