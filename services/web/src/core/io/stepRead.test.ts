import { beforeAll, describe, expect, it } from 'vitest'
import { OcctKernel } from 'occt-wasm'
import type { BrepProps, InsertProps } from '../document/types'
import type { Vec3 } from '../math'
import { pointMap } from '../editing/block'
import type { Affine } from '../geom/affine'
import type { DxfEntitySpec } from './dxf'
import { insertOfMatrix, readStepExact, type StepReadResult } from './stepRead'
import { writeStepAssembly, writeStepExact } from './stepWrite'
import type { BlockDef, Entity, Layer, SolidProps } from '../document/types'
import { expandEntities } from '../editing/block'
import { brepOfSolid } from '../occt/occtEval'
import { stepAssemblyOf } from './stepTree'

let k: OcctKernel
beforeAll(async () => {
  k = await OcctKernel.init()
}, 30_000)

/** Matriz de una inserción (por sus puntos). */
function insertMatrix(ins: InsertProps): Affine {
  const P = pointMap(ins)
  const o = P([0, 0, 0])
  const [x, y, z] = (
    [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ] as Vec3[]
  ).map((d) => P(d).map((v, i) => v - o[i]))
  return [x[0], y[0], z[0], o[0], x[1], y[1], z[1], o[1], x[2], y[2], z[2], o[2]]
}

const mul = (a: Affine, b: Affine): Affine => {
  const out: number[] = []
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) out[r * 4 + c] = a[r * 4] * b[c] + a[r * 4 + 1] * b[4 + c] + a[r * 4 + 2] * b[8 + c]
    out[r * 4 + 3] = a[r * 4] * b[3] + a[r * 4 + 1] * b[7] + a[r * 4 + 2] * b[11] + a[r * 4 + 3]
  }
  return out as Affine
}
const I: Affine = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]

/** Cada sólido del resultado en el mundo: su caja (del núcleo), su volumen, su color y el bloque que lo contiene. */
function placed(r: StepReadResult) {
  const out: Array<{ box: number[]; volume: number; color?: string; block?: string }> = []
  const walk = (list: DxfEntitySpec[], m: Affine, block?: string, color?: string) => {
    for (const e of list) {
      if (e.type === 'INSERT') {
        const ins = e.props as InsertProps
        // Como al dibujar: «por bloque» toma el color de la inserción de afuera; sin color, por capa.
        const own = e.color === 'BYBLOCK' ? color : e.color
        walk(r.blocks!.find((b) => b.name === ins.name)!.entities, mul(m, insertMatrix(ins)), ins.name, own)
      } else if (e.type === 'SOLID3D') {
        const leaf = e.props as BrepProps
        const s = k.transform(k.fromBREPBinary(r.breps![leaf.ref].bytes), leaf.m ? mul(m, leaf.m as Affine) : m)
        const b = k.getBoundingBox(s)
        out.push({ box: [b.xmin, b.ymin, b.zmin, b.xmax, b.ymax, b.zmax], volume: k.getVolume(s), color: e.color === 'BYBLOCK' ? color : e.color, block })
      }
    }
  }
  walk(r.entities, I)
  return out.sort((a, b) => a.box[0] - b.box[0] || a.box[1] - b.box[1] || a.box[2] - b.box[2])
}

const boxOf = (s: ReturnType<OcctKernel['makeBox']>) => {
  const b = k.getBoundingBox(s)
  return [b.xmin, b.ymin, b.zmin, b.xmax, b.ymax, b.zmax]
}

describe('STEP exacto', () => {
  it('una inserción por cada semejanza: vuelve la misma matriz (con giro fuera de planta y con simetría)', () => {
    const c = Math.cos(0.7)
    const s = Math.sin(0.7)
    for (const m of [
      [1, 0, 0, 5, 0, 1, 0, 6, 0, 0, 1, 7],
      [c, -s, 0, 1, s, c, 0, 2, 0, 0, 1, 3],
      [1, 0, 0, 0, 0, c, -s, 0, 0, s, c, 0],
      [c, 0, s, 4, 0, 1, 0, 0, -s, 0, c, 9],
      [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0],
      [0, 0, 2, 1, 2, 0, 0, 1, 0, 2, 0, 1],
    ] as Affine[]) {
      const ins = insertOfMatrix(m)!
      const back = insertMatrix({ name: 'x', ...ins })
      back.forEach((v, i) => expect(v, `${m} [${i}]`).toBeCloseTo(m[i], 12))
    }
    expect(insertOfMatrix([2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0])).toBeNull()
  })

  it('un ensamble con un subensamble, piezas repetidas y giradas: bloques con sus nombres, una pieza = un modelo', () => {
    const doc = k.createXCAFDocument()
    const caja = k.makeBox(10, 20, 30)
    const eje = k.makeCylinder(3, 40)
    const root = doc.addShape(k.makeCompound([]), { name: 'Maquina' })
    const sub = doc.addChild(root, k.makeCompound([]), { name: 'Soporte', location: { tx: 100 } })
    const subDef = doc.getReferredLabel(sub)!
    doc.addChild(subDef, caja, { name: 'Caja', color: [1, 0, 0] })
    doc.addChild(subDef, eje, { name: 'Eje', location: { tx: 5, ty: 10, rx: Math.PI / 2 } })
    doc.addChild(root, caja, { name: 'Caja', location: { tx: -50, rz: Math.PI / 2 } })
    doc.addChild(root, caja, { name: 'Caja', location: { ty: 200, ry: 0.3 } })
    const step = doc.exportSTEP()
    // Lo que se espera: cada pieza en su lugar, leída del mismo STEP como una sola forma.
    const whole = k.importStep(step)
    const want = k.getSubShapes(whole, 'solid').map((s) => ({ box: boxOf(s), volume: k.getVolume(s) }))
    doc.close()

    const r = readStepExact(k, step)
    // La caja repetida es un solo modelo (y un solo bloque), el eje otro.
    expect(r.stats).toEqual({ models: 2, solids: 4, inserts: 5 })
    expect(Object.keys(r.breps!)).toHaveLength(2)
    expect(Object.values(r.breps!).every((b) => b.fmt === 'brep' && b.display.tri.length > 0 && b.display.wireCounts.length > 0)).toBe(true)
    const names = r.blocks!.map((b) => b.name).sort()
    expect(names).toEqual(['Caja', 'Eje', 'Soporte'])
    expect(r.entities.filter((e) => e.type === 'INSERT')).toHaveLength(3)
    const got = placed(r)
    expect(got).toHaveLength(want.length)
    want.sort((a, b) => a.box[0] - b.box[0] || a.box[1] - b.box[1] || a.box[2] - b.box[2])
    got.forEach((g, i) => {
      g.box.forEach((v, j) => expect(v, `sólido ${i} caja ${j}`).toBeCloseTo(want[i].box[j], 6))
      expect(g.volume).toBeCloseTo(want[i].volume, 6)
    })
    // El color de la caja del soporte (dado en la instancia) llega a su sólido: los sólidos sin color propio van «por
    // bloque» y toman el de su inserción; las demás piezas, sin color, quedan por capa.
    expect(got.filter((g) => g.color === '#ff0000')).toHaveLength(1)
    expect(got.filter((g) => g.color === undefined)).toHaveLength(3)
  })

  it('una sola pieza: suelta, sin bloque, con su caja', () => {
    const box = k.makeBox(10, 20, 30)
    const s = k.fillet(box, k.getSubShapes(box, 'edge').slice(0, 2), 2)
    const r = readStepExact(k, k.exportStep(s))
    expect(r.blocks).toBeUndefined()
    expect(r.entities.map((e) => e.type)).toEqual(['SOLID3D'])
    const [g] = placed(r)
    expect(g.volume).toBeCloseTo(k.getVolume(s), 6)
    g.box.forEach((v, j) => expect(v).toBeCloseTo(boxOf(s)[j], 6))
    // La caja de la hoja es la de la pieza.
    const leaf = r.entities[0].props as BrepProps
    expect(leaf.box.flat()).toEqual(boxOf(s).map((v) => expect.closeTo(v, 6)))
  })

  it('EXPORT STEP: cada sólido (de Cota o importado, movido) con su forma, su nombre y su color; vuelve igual', () => {
    const box: SolidProps = { op: 'BOX', origin: [0, 0, 0], width: 10, depth: 20, height: 30 }
    const holed: SolidProps = { op: 'SUBTRACT', operands: [box, { op: 'CYLINDER', base: [5, 10, -5], radius: 3, height: 40 } as SolidProps] }
    const bytes = k.toBREPBinary(k.makeTorus(10, 2))
    const torus: SolidProps = {
      op: 'BREP',
      ref: 'toro',
      box: [
        [-12, -12, -2],
        [12, 12, 2],
      ],
      m: [0, -1, 0, 100, 1, 0, 0, 0, 0, 0, 1, 5],
    }
    const out = writeStepExact(
      k,
      [
        { props: holed, name: 'Bloque', color: [0, 0.5, 1] },
        { props: torus, name: 'Aro' },
      ],
      { models: { toro: { fmt: 'brep', bytes } } },
    )
    expect(out).toMatchObject({ written: 2, failed: 0 })
    expect(out.step).toContain('AUTOMOTIVE_DESIGN')
    const r = readStepExact(k, out.step)
    expect(r.blocks!.map((b) => b.name).sort()).toEqual(['Aro', 'Bloque'])
    const got = placed(r)
    expect(got.map((g) => g.block)).toEqual(['Bloque', 'Aro'])
    expect(got[0].volume).toBeCloseTo(10 * 20 * 30 - Math.PI * 9 * 30, 4)
    expect(got[0].color).toBe('#0080ff')
    expect(got[1].volume).toBeCloseTo(2 * Math.PI ** 2 * 10 * 4, 4)
    expect(got[1].box).toEqual([88, -12, 3, 112, 12, 7].map((v) => expect.closeTo(v, 6)))
  })

  it('en un dibujo en metros, un STEP en mm se escala al ubicarlo (y se escribe en metros)', () => {
    const out = writeStepExact(k, [{ props: { op: 'BOX', origin: [0, 0, 0], width: 1, depth: 2, height: 3 }, name: 'Caja' }], { unit: 'm', mmPerUnit: 1000 })
    expect(out.step).toMatch(/SI_UNIT\(\.MILLI\.,\.METRE\.\)|SI_UNIT\(\$,\.METRE\.\)/)
    const r = readStepExact(k, out.step, { scale: 1 / 1000 })
    expect(placed(r)[0].box).toEqual([0, 0, 0, 1, 2, 3].map((v) => expect.closeTo(v, 9)))
  })

  it('una pieza que llega como un ensamble de un solo sólido (un compuesto) es la pieza, con su nombre y su color', () => {
    const doc = k.createXCAFDocument()
    const root = doc.addShape(k.makeCompound([]), { name: 'Cuadro' })
    const sub = doc.getReferredLabel(doc.addChild(root, k.makeCompound([]), { name: 'Delantero' }))!
    // Lo que devuelve una booleana: un compuesto con un sólido.
    const tubo = k.makeCompound([k.cut(k.makeCylinder(10, 100), k.makeCylinder(9, 100))])
    doc.addChild(sub, tubo, { name: 'Tubo', color: [0.5, 0, 0] })
    doc.addChild(sub, tubo, { name: 'Tubo', color: [0.5, 0, 0], location: { tx: 50 } })
    const step = doc.exportSTEP()
    doc.close()
    const r = readStepExact(k, step)
    expect(r.blocks!.map((b) => [b.name, b.entities.map((e) => e.type)])).toEqual([
      ['Tubo', ['SOLID3D']],
      ['Delantero', ['INSERT', 'INSERT']],
    ])
    expect(r.blocks!.flatMap((b) => b.entities).every((e) => e.type !== 'INSERT' || e.color === '#800000')).toBe(true)
    // Las dos instancias con el mismo color: va en el sólido (explotado, lo conserva).
    expect(r.blocks![0].entities[0].color).toBe('#800000')
    expect(placed(r).map((g) => g.color)).toEqual(['#800000', '#800000'])
    expect(r.stats).toEqual({ models: 1, solids: 2, inserts: 3 })
  })
  it('una pieza de varios sólidos con un color: OpenCascade lo deja en sus sólidos y vuelven con él (también suelta)', () => {
    const dos = () => k.makeCompound([k.makeBox(1, 2, 3), k.translate(k.makeCylinder(1, 5), 10, 0, 0)])
    const doc = k.createXCAFDocument()
    const part = doc.addShape(dos(), { name: 'Dos', color: [1, 0, 0] })
    const root = doc.addShape(k.makeCompound([]), { name: 'Top' })
    const shape = doc.getLabelInfo(part).shapeHandle!
    doc.addChild(root, shape, { location: { tz: 10 } })
    doc.addChild(root, shape, { location: { tz: 20 }, color: [0, 1, 0] })
    const step = doc.exportSTEP()
    doc.close()
    const r = readStepExact(k, step)
    expect(r.blocks!.map((b) => [b.name, b.entities.map((e) => e.color)])).toEqual([['Dos', ['#ff0000', '#ff0000']]])
    // El color de la pieza gana al de la instancia (como un sólido con color propio dentro de un bloque).
    expect(placed(r).map((g) => g.color)).toEqual(['#ff0000', '#ff0000', '#ff0000', '#ff0000'])
    // Un archivo de una sola pieza de dos sólidos: sueltos, con su color.
    const one = k.createXCAFDocument()
    one.addShape(dos(), { name: 'Dos', color: [0, 0, 1] })
    const solo = readStepExact(k, one.exportSTEP())
    one.close()
    expect(solo.entities.map((e) => [e.type, e.color])).toEqual([
      ['SOLID3D', '#0000ff'],
      ['SOLID3D', '#0000ff'],
    ])
  })

  it('un ensamble con una pieza de su mismo nombre en su lugar: es el contenido propio de su bloque', () => {
    const doc = k.createXCAFDocument()
    const caja = doc.addShape(k.makeBox(1, 1, 1), { name: 'Caja' })
    const sop = doc.addShape(k.makeCompound([]), { name: 'Soporte' })
    doc.addChild(sop, k.makeBox(5, 5, 1), { name: 'Soporte' })
    doc.addChild(sop, doc.getLabelInfo(caja).shapeHandle!, { name: 'Caja:1', location: { tz: 1 } })
    const root = doc.addShape(k.makeCompound([]), { name: 'Top' })
    const s = doc.getLabelInfo(sop).shapeHandle!
    doc.addChild(root, s, { location: { tx: 10 } })
    doc.addChild(root, s, { location: { tx: 20 } })
    const step = doc.exportSTEP()
    doc.close()
    const r = readStepExact(k, step)
    expect(r.blocks!.map((b) => [b.name, b.entities.map((e) => e.type)])).toEqual([
      ['Caja', ['SOLID3D']],
      ['Soporte', ['SOLID3D', 'INSERT']],
    ])
    expect(r.stats).toEqual({ models: 2, solids: 4, inserts: 3 })
    expect(placed(r).map((g) => g.box[0])).toEqual([10, 10, 20, 20].map((v) => expect.closeTo(v, 9)))
  })
})

describe('EXPORT STEP con ensamble', () => {
  const lay = (id: string, color: string): Layer => ({ id, name: id, color, lineWeight: 0, lineType: 'Continuous', locked: false, visible: true, printable: true })
  const LAYERS = [lay('0', '#ffffff'), lay('L1', '#00ff00')]
  let seq = 0
  const solid = (props: SolidProps, more: Partial<Entity> = {}): Entity => ({ id: `s${++seq}`, type: 'SOLID3D', layer: '0', props, ...more }) as Entity
  const insert = (name: string, p: Partial<InsertProps> = {}, more: Partial<Entity> = {}): Entity =>
    ({ id: `i${++seq}`, type: 'INSERT', layer: '0', props: { name, position: [0, 0, 0], scale: [1, 1, 1], rotation: 0, ...p }, ...more }) as Entity
  /** Orden por centro, redondeado (dos sólidos en la misma X no se cruzan por el ruido de la cuenta). */
  const byCenter = (a: { c: number[] }, b: { c: number[] }): number => {
    const d = a.c.map((v, i) => Math.round(v * 1000) - Math.round(b.c[i] * 1000)).find((x) => x !== 0)
    return d ?? 0
  }
  const com = (s: ReturnType<OcctKernel['makeBox']>, f = 1): number[] => {
    const p = k.getCenterOfMass(s)
    return [p.x * f, p.y * f, p.z * f]
  }
  const BOX = (w: number, d: number, h: number, o: Vec3 = [0, 0, 0]): SolidProps => ({ op: 'BOX', origin: o, width: w, depth: d, height: h })
  const blocks: BlockDef[] = [
    { name: 'Caja', entities: [solid(BOX(10, 20, 30), { color: '#ff0000' })] },
    { name: 'Eje', entities: [solid({ op: 'CYLINDER', base: [0, 0, 0], radius: 3, height: 40, segments: 32 } as SolidProps, { color: 'BYBLOCK' })] },
    // Un subensamble con un sólido propio (en la capa L1), una caja y un eje «por bloque».
    { name: 'Soporte', entities: [solid(BOX(50, 50, 5), { layer: 'L1' }), insert('Caja', { position: [5, 5, 5] }), insert('Eje', { position: [30, 30, 5], rotation: 0.5, normal: [0, 1, 0] }, { color: 'BYBLOCK' })] },
  ]
  const entities: Entity[] = [
    insert('Soporte', { position: [100, 0, 0], rotation: 0.3 }),
    insert('Soporte', { position: [0, 200, 0], rotation: 0.4, normal: [1, 0, 0] }, { color: '#ffff00' }),
    insert('Caja', { position: [-50, 0, 0] }),
    insert('Caja', { position: [-50, 100, 0], rotation: Math.PI / 2 }),
    insert('Caja', { position: [0, -80, 10], normal: [0, 0, -1] }),
    solid(BOX(5, 5, 5, [300, 0, 0])),
  ]
  /** Los sólidos del dibujo en el mundo: volumen, centro de masa y color que se ve (sin color propio, el de su capa). */
  const world = (list: Entity[], defs: BlockDef[]) =>
    expandEntities(list, defs)
      .filter((e): e is Entity & { type: 'SOLID3D' } => e.type === 'SOLID3D')
      .map((e) => {
        const s = k.fromBREP(brepOfSolid(k, e.props).brep)
        return { volume: k.getVolume(s), c: com(s), color: e.color?.startsWith('#') ? e.color : LAYERS.find((l) => l.id === e.layer)!.color }
      })
      .sort(byCenter)
  /** Lo mismo de lo leído (en mm; sin color, el de la capa 0). */
  const read = (r: StepReadResult, scale = 1) => {
    const out: Array<{ volume: number; c: number[]; color: string }> = []
    const walk = (list: DxfEntitySpec[], m: Affine, color?: string) => {
      for (const e of list) {
        if (e.type === 'INSERT') {
          const ins = e.props as InsertProps
          walk(r.blocks!.find((b) => b.name === ins.name)!.entities, mul(m, insertMatrix(ins)), e.color === 'BYBLOCK' ? color : e.color)
        } else if (e.type === 'SOLID3D') {
          const leaf = e.props as BrepProps
          const s = k.transform(k.fromBREPBinary(r.breps![leaf.ref].bytes), leaf.m ? mul(m, leaf.m as Affine) : m)
          out.push({ volume: k.getVolume(s) * scale ** 3, c: com(s, scale), color: (e.color === 'BYBLOCK' ? color : e.color) ?? '#ffffff' })
        }
      }
    }
    walk(r.entities, I)
    return out.sort(byCenter)
  }

  it('ida y vuelta: árbol, instancias, ubicaciones, nombres y colores; una definición por bloque', () => {
    const asm = stepAssemblyOf(entities, blocks, LAYERS, 'maquina')
    const out = writeStepAssembly(k, asm)
    expect(out).toMatchObject({ written: 10, failed: 0, parts: 4, instances: 9 })
    // Piezas compartidas: un producto por bloque (más la pieza propia de Soporte, el sólido suelto y la raíz).
    expect(out.step.match(/PRODUCT\('/g)).toHaveLength(6)
    expect(out.step.match(/NEXT_ASSEMBLY_USAGE_OCCURRENCE\(/g)).toHaveLength(9)
    const r = readStepExact(k, out.step)
    expect(r.blocks!.map((b) => [b.name, b.entities.map((e) => (e.type === 'INSERT' ? (e.props as InsertProps).name : e.type))])).toEqual([
      ['Caja', ['SOLID3D']],
      ['Eje', ['SOLID3D']],
      ['Soporte', ['SOLID3D', 'Caja', 'Eje']],
      ['Solid 1', ['SOLID3D']],
    ])
    expect(r.entities.map((e) => (e.props as InsertProps).name)).toEqual(['Soporte', 'Soporte', 'Caja', 'Caja', 'Caja', 'Solid 1'])
    expect(r.stats).toEqual({ models: 4, solids: 10, inserts: 8 })
    const want = world(entities, blocks)
    const got = read(r)
    expect(got).toHaveLength(10)
    got.forEach((g, i) => {
      expect(g.volume / want[i].volume, `sólido ${i}`).toBeCloseTo(1, 6)
      g.c.forEach((v, j) => expect(v, `sólido ${i} centro ${j}`).toBeCloseTo(want[i].c[j], 6))
      expect(g.color, `sólido ${i}`).toBe(want[i].color)
    })
    // Leer → exportar → leer da lo mismo.
    const again = readStepExact(k, writeStepAssembly(k, asm).step)
    expect(again.stats).toEqual(r.stats)
    expect(again.blocks!.map((b) => b.name)).toEqual(r.blocks!.map((b) => b.name))
  })

  it('inserciones con escala o simetría: piezas sueltas en su lugar', () => {
    const list = [insert('Caja', { position: [0, 0, 0], scale: [2, 2, 2] }), insert('Caja', { position: [0, 0, 100], scale: [1, 1, -1] }), insert('Caja', { position: [500, 0, 0] })]
    const asm = stepAssemblyOf(list, blocks, LAYERS, 'x')
    expect(asm.baked).toBe(2)
    const r = readStepExact(k, writeStepAssembly(k, asm).step)
    expect(r.entities.map((e) => (e.props as InsertProps).name)).toEqual(['Caja', 'Caja (2)', 'Caja (3)'])
    const got = read(r)
    const want = world(list, blocks)
    got.forEach((g, i) => {
      expect(g.volume / want[i].volume).toBeCloseTo(1, 6)
      g.c.forEach((v, j) => expect(v).toBeCloseTo(want[i].c[j], 6))
    })
  })

  it('en metros: sale en metros, con las ubicaciones escaladas', () => {
    const m = [insert('Caja', { position: [1, 2, 3], rotation: 0.3 })]
    const asm = stepAssemblyOf(m, [{ name: 'Caja', entities: [solid(BOX(0.1, 0.2, 0.3))] }], LAYERS, 'x')
    const out = writeStepAssembly(k, asm, { unit: 'm', mmPerUnit: 1000 })
    expect(out.step).toMatch(/SI_UNIT\(\.MILLI\.,\.METRE\.\)|SI_UNIT\(\$,\.METRE\.\)/)
    const [g] = read(readStepExact(k, out.step, { scale: 1 / 1000 }))
    const [w] = world(m, [{ name: 'Caja', entities: [solid(BOX(0.1, 0.2, 0.3))] }])
    g.c.forEach((v, j) => expect(v).toBeCloseTo(w.c[j], 9))
    expect(g.volume).toBeCloseTo(w.volume, 9)
  })

  it('una pieza de dos sólidos con un color vuelve con él en los dos', () => {
    const two: BlockDef[] = [{ name: 'Dos', entities: [solid(BOX(1, 1, 1), { color: '#00ffff' }), solid(BOX(1, 1, 1, [5, 0, 0]), { color: '#00ffff' })] }]
    const r = readStepExact(k, writeStepAssembly(k, stepAssemblyOf([insert('Dos'), insert('Dos', { position: [0, 9, 0] })], two, LAYERS, 'x')).step)
    expect(r.blocks!.map((b) => [b.name, b.entities.map((e) => e.color)])).toEqual([['Dos', ['#00ffff', '#00ffff']]])
  })
})
