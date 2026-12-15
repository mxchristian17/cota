import { describe, expect, it } from 'vitest'
import type { DocumentData, Entity } from '../document/types'
import { DocumentModel } from '../document/DocumentModel'
import { entityFields } from './props'
import {
  ALL,
  applyCommon,
  applyCommonAll,
  applyFieldAll,
  categoryOf,
  fieldError,
  propertyGrid,
  supportsLinetype,
  type CommonDeps,
  type GridCtx,
  type GridRow,
} from './propertyGrid'

const ctx: GridCtx = {
  layers: [
    { id: '0', name: '0' },
    { id: 'L1', name: 'Walls' },
    { id: 'LK', name: 'Locked', locked: true },
  ],
  linetypes: ['CONTINUOUS', 'DASHED'],
}
const deps: CommonDeps = { loadLinetype: (n) => ['CONTINUOUS', 'DASHED'].includes(n), layerExists: (id) => ctx.layers.some((l) => l.id === id) }

let seq = 0
const ent = (type: string, props: object, extra: object = {}): Entity => ({ id: `e${++seq}`, type, layer: '0', props, ...extra }) as unknown as Entity
const box = { op: 'BOX', origin: [0, 0, 0], width: 10, depth: 10, height: 10 }

/** Una muestra de cada tipo (y de cada operación de sólido con campos). */
const samples = (): Record<string, Entity> => ({
  POINT: ent('POINT', { position: [1, 2, 0] }),
  LINE: ent('LINE', { start: [0, 0, 0], end: [30, 40, 0] }),
  CIRCLE: ent('CIRCLE', { center: [0, 0, 0], radius: 10, normal: [0, 0, 1] }),
  ARC: ent('ARC', { center: [0, 0, 0], radius: 10, startAngle: 0, endAngle: 1.5, normal: [0, 0, 1] }),
  ELLIPSE: ent('ELLIPSE', { center: [0, 0, 0], major: [20, 0, 0], ratio: 0.5, normal: [0, 0, 1] }),
  RECTANGLE: ent('RECTANGLE', { corner: [0, 0, 0], width: 20, height: 10 }),
  POLYLINE: ent('POLYLINE', { vertices: [[0, 0, 0], [10, 0, 0], [10, 10, 0]], closed: false }),
  SPLINE: ent('SPLINE', { controlPoints: [[0, 0, 0], [10, 10, 0], [20, 0, 0], [30, 10, 0]], degree: 3 }),
  TEXT: ent('TEXT', { position: [0, 0, 0], text: 'AB', height: 5, rotation: 0, justify: 'left', normal: [0, 0, 1] }),
  MTEXT: ent('TEXT', { position: [0, 0, 0], text: 'A\nB', height: 5, rotation: 0, justify: 'left', normal: [0, 0, 1], kind: 'mtext' }),
  HATCH: ent('HATCH', { loops: [{ vertices: [[0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0]] }], pattern: 'ANSI31', scale: 1, angle: 0, origin: [0, 0, 0], island: 'normal' }),
  HATCH_USER: ent('HATCH', { loops: [{ vertices: [[0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0]] }], pattern: 'USER', scale: 1, spacing: 2, angle: 0, origin: [0, 0, 0], island: 'normal' }),
  REGION: ent('REGION', { loops: [{ vertices: [[0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0]] }] }),
  BOX: ent('SOLID3D', box),
  CYLINDER: ent('SOLID3D', { op: 'CYLINDER', base: [0, 0, 0], radius: 5, height: 10, segments: 32 }),
  CONE: ent('SOLID3D', { op: 'CONE', base: [0, 0, 0], radius: 5, height: 10, segments: 32 }),
  SPHERE: ent('SOLID3D', { op: 'SPHERE', center: [0, 0, 0], radius: 5, segments: 32 }),
  TORUS: ent('SOLID3D', { op: 'TORUS', center: [0, 0, 0], radius: 10, tube: 2, segments: 32 }),
  PRISM: ent('SOLID3D', { op: 'PRISM', center: [0, 0, 0], radius: 5, sides: 6, height: 10 }),
  EXTRUDE: ent('SOLID3D', { op: 'EXTRUDE', profile: [[0, 0, 0], [10, 0, 0], [10, 10, 0]], height: 5 }),
  REVOLVE: ent('SOLID3D', { op: 'REVOLVE', base: [0, 0, 0], profile: [[0, 0], [5, 0], [5, 5]], segments: 32 }),
  FILLETEDGE: ent('SOLID3D', { op: 'FILLETEDGE', solid: box, edges: [{ at: [10, 5, 10] }], radius: 1 }),
  CHAMFEREDGE: ent('SOLID3D', { op: 'CHAMFEREDGE', solid: box, edges: [{ at: [10, 5, 10] }], d1: 1, d2: 1 }),
  UNION: ent('SOLID3D', { op: 'UNION', operands: [box, { ...box, origin: [5, 5, 5] }] }),
  MESH3D: ent('MESH3D', { vertices: [[0, 0, 0], [10, 0, 0], [0, 10, 0]], faces: [[0, 1, 2]] }),
  NOTE: ent('NOTE', { origin: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], size: [40, 20], text: 'hola', color: 'yellow' }),
  IMAGE: ent('IMAGE', { origin: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], size: [10, 10], file: 'x.png' }),
  ATTDEF: ent('ATTDEF', { position: [0, 0, 0], tag: 'T', prompt: 'P', value: 'V', height: 2, rotation: 0, justify: 'left', normal: [0, 0, 1] }),
  INSERT: ent('INSERT', { name: 'B1', position: [0, 0, 0], scale: [1, 1, 1], rotation: 0, attributes: [{ tag: 'NUM', value: '1' }] }),
  VIEWPORT: ent('VIEWPORT', { center: [100, 100, 0], width: 100, height: 80, target: [0, 0, 0], az: 270, el: 90, scale: 1, locked: false, on: true, visualStyle: '2dwireframe', shadePlot: 'asDisplayed', frozenLayers: [] }),
})

/** Un valor válido y distinto del actual para una fila editable (sin mirar qué hace `applyField`). */
function candidate(e: Entity, r: GridRow): number | string | boolean | undefined {
  const tries: Array<number | string | boolean> =
    r.kind === 'number'
      ? [Number(r.value) + 1, Number(r.value) / 2, 0.5, 45]
      : r.kind === 'bool'
        ? [!r.value]
        : r.kind === 'enum'
          ? (r.options ?? []).map((o) => o.value).filter((v) => v !== r.value)
          : [`${String(r.value)}X`]
  return tries.find((v) => v !== r.value && !fieldError(e, r.key, v))
}

const rowsOf = (e: Entity): GridRow[] => propertyGrid([e], ALL, ctx).categories.flatMap((c) => c.rows)

describe('propertyGrid: ningún campo editable sin efecto', () => {
  for (const [name, sample] of Object.entries(samples())) {
    it(`${name}: cada campo editable del tipo cambia la entidad`, () => {
      const rows = rowsOf(sample).filter((r) => r.scope === 'field' && !r.readOnly && r.kind !== 'action')
      for (const r of rows) {
        const e = structuredClone(sample)
        const v = candidate(e, r)
        expect(v, `${name}.${r.key} no tiene un valor válido distinto`).not.toBeUndefined()
        const before = JSON.stringify(e)
        expect(applyFieldAll([e], r.key, v!), `${name}.${r.key} = ${String(v)}`).toBe(1)
        expect(JSON.stringify(e)).not.toBe(before)
      }
    })

    it(`${name}: los de sólo lectura no se aplican`, () => {
      for (const r of rowsOf(sample).filter((x) => x.scope === 'field' && x.readOnly)) {
        const e = structuredClone(sample)
        const before = JSON.stringify(e)
        expect(applyFieldAll([e], r.key, typeof r.value === 'number' ? r.value + 7 : 'Z'), `${name}.${r.key}`).toBe(0)
        expect(JSON.stringify(e)).toBe(before)
      }
    })

    it(`${name}: las generales editables cambian la entidad`, () => {
      for (const r of rowsOf(sample).filter((x) => x.scope === 'common' && !x.readOnly)) {
        const e = structuredClone(sample)
        const v = r.kind === 'color' ? '#ff0000' : r.key === 'layer' ? 'L1' : r.key === 'lineType' ? 'DASHED' : r.key === 'lineWeight' ? '0.5' : r.key === 'transparency' ? 40 : 2
        expect(applyCommon(e, r.key as Parameters<typeof applyCommon>[1], v, deps), `${name}.${r.key}`).toBe(true)
      }
    })
  }

  it('el tipo de línea sólo se edita donde se dibuja', () => {
    const s = samples()
    for (const k of ['TEXT', 'HATCH', 'REGION', 'POINT', 'BOX', 'MESH3D', 'IMAGE', 'NOTE', 'VIEWPORT', 'ATTDEF']) {
      const lt = rowsOf(s[k]).filter((r) => r.key === 'lineType' || r.key === 'ltScale')
      expect(lt.map((r) => r.readOnly), k).toEqual([true, true])
      expect(applyCommon(structuredClone(s[k]), 'lineType', 'DASHED', deps), k).toBe(false)
    }
    for (const k of ['LINE', 'CIRCLE', 'ARC', 'ELLIPSE', 'RECTANGLE', 'POLYLINE', 'SPLINE', 'INSERT']) {
      expect(supportsLinetype(s[k]), k).toBe(true)
      expect(rowsOf(s[k]).find((r) => r.key === 'lineType')?.readOnly, k).toBe(false)
    }
  })
})

describe('propertyGrid: estructura como el CAD clásico', () => {
  it('categorías en orden y General con las seis comunes', () => {
    const g = propertyGrid([samples().TEXT], ALL, ctx)
    expect(g.categories.map((c) => c.name)).toEqual(['General', 'Geometry', 'Text'])
    expect(g.categories[0].rows.map((r) => r.label)).toEqual(['Color', 'Layer', 'Linetype', 'Linetype scale', 'Lineweight', 'Transparency'])
    expect(g.categories[2].rows.map((r) => r.key)).toEqual(['text', 'height', 'rotationDeg', 'justify'])
  })

  it('selector de tipo con cantidades; «All» sólo muestra General', () => {
    const s = samples()
    const l = (x: number) => ({ ...structuredClone(s.LINE), id: `l${x}`, props: { start: [0, 0, 0], end: [x, 0, 0] } }) as Entity
    const c = (x: number) => ({ ...structuredClone(s.CIRCLE), id: `c${x}` }) as Entity
    const sel = [l(1), l(2), l(3), c(1), c(2)]
    const g = propertyGrid(sel, ALL, ctx)
    expect(g.types.map((t) => t.label)).toEqual(['All (5)', 'Line (3)', 'Circle (2)'])
    expect(g.categories.map((c) => c.name)).toEqual(['General'])
    const lines = propertyGrid(sel, 'LINE', ctx)
    expect(lines.ents).toHaveLength(3)
    const geo = lines.categories.find((x) => x.name === 'Geometry')!.rows
    expect(geo.find((r) => r.key === 'end.x')?.value).toBeNull() // *VARIES*
    expect(geo.find((r) => r.key === 'start.x')?.value).toBe(0)
    // Editar End X en bloque cambia las 3 líneas.
    expect(applyFieldAll(lines.ents, 'end.x', 50)).toBe(3)
    expect(lines.ents.every((e) => (e.props as { end: number[] }).end[0] === 50)).toBe(true)
    // Un solo objeto: el tipo sin cantidad; uno de un solo tipo: con cantidad y sin «All».
    expect(propertyGrid([l(1)], ALL, ctx).types.map((t) => t.label)).toEqual(['Line'])
    expect(propertyGrid([l(1), l(2)], ALL, ctx).types.map((t) => t.label)).toEqual(['Line (2)'])
  })

  it('*VARIES* en las generales y edición en bloque', () => {
    const s = samples()
    const a = structuredClone(s.LINE)
    const b = { ...structuredClone(s.CIRCLE), color: '#ff0000', layer: 'L1' } as Entity
    const gen = propertyGrid([a, b], ALL, ctx).categories[0].rows
    expect(gen.find((r) => r.key === 'color')?.value).toBeNull()
    expect(gen.find((r) => r.key === 'layer')?.value).toBeNull()
    expect(gen.find((r) => r.key === 'lineType')?.value).toBe('BYLAYER')
    expect(applyCommonAll([a, b], 'layer', 'L1', deps)).toBe(1) // b ya estaba en L1
    expect(applyCommonAll([a, b], 'transparency', 30, deps)).toBe(2)
    expect([a.transparency, b.transparency]).toEqual([0.3, 0.3])
    expect(applyCommonAll([a, b], 'transparency', 0, deps)).toBe(2)
    expect('transparency' in a).toBe(false)
  })

  it('derivados en gris: largo, deltas, ángulo, diámetro, área, ángulo total, grado, tipo de sólido', () => {
    const s = samples()
    const ro = (e: Entity) => rowsOf(e).filter((r) => r.readOnly).map((r) => r.label)
    expect(ro(s.LINE)).toEqual(['Delta X', 'Delta Y', 'Delta Z', 'Length', 'Angle°'])
    expect(rowsOf(s.LINE).find((r) => r.key === '_len')?.value).toBe(50)
    expect(ro(s.CIRCLE)).toEqual(['Diameter', 'Circumference', 'Area'])
    expect(ro(s.ARC)).toEqual(expect.arrayContaining(['Total angle°', 'Arc length', 'Direction']))
    expect(ro(s.SPLINE)).toEqual(['Degree', 'Control pts'])
    const union = rowsOf(s.UNION).filter((r) => r.scope === 'field')
    expect(union).toEqual([expect.objectContaining({ label: 'Solid type', value: 'Union', kind: 'text', readOnly: true })])
    expect(rowsOf(s.BOX).find((r) => r.key === '_op')).toMatchObject({ value: 'Box', readOnly: true })
  })

  it('IMAGE sin cargar: el botón Load… corre IMAGE con un objeto; con varios queda el valor', () => {
    const s = samples()
    expect(rowsOf(s.IMAGE).find((r) => r.key === '_attached')).toMatchObject({ kind: 'action', readOnly: false, command: 'IMAGE', button: 'Load…' })
    const two = propertyGrid([s.IMAGE, { ...structuredClone(s.IMAGE), id: 'i2' } as Entity], ALL, ctx).categories.flatMap((c) => c.rows)
    expect(two.find((r) => r.key === '_attached')).toMatchObject({ kind: 'text', readOnly: true, value: 'Not loaded' })
  })

  it('capa bloqueada: nada editable', () => {
    const e = { ...structuredClone(samples().CIRCLE), layer: 'LK' } as Entity
    const g = propertyGrid([e], ALL, ctx)
    expect(g.locked).toBe(true)
    expect(g.categories.flatMap((c) => c.rows).filter((r) => !r.readOnly)).toEqual([])
  })

  it('valores inválidos: no cambian nada', () => {
    const s = samples()
    const vpTop = structuredClone(s.VIEWPORT)
    expect(applyFieldAll([vpTop], 'view', 'TOP')).toBe(1) // con una vista con nombre, «Custom» no es opción
    const bad: Array<[Entity, string, number | string]> = [
      [s.HATCH, 'scale', 0], [s.CIRCLE, 'radius', -3], [s.ELLIPSE, 'ratio', 3], [s.POLYLINE, 'globalWidth', -2],
      [s.REVOLVE, 'angleDeg', 361.5], [s.TEXT, 'height', 0], [s.TEXT, 'text', '  '], [s.VIEWPORT, 'width', -5],
      [s.NOTE, 'height', 0], [s.ATTDEF, 'tag', ''], [s.BOX, 'width', 0], [s.CYLINDER, 'segments', 2], [s.LINE, 'end.x', 'abc'],
      [vpTop, 'view', 'Custom'], [s.INSERT, 'scale.x', 0], [s.IMAGE, 'fade', 120],
    ]
    for (const [e, k, v] of bad) {
      expect(fieldError(e, k, v), `${e.type}.${k}=${v}`).not.toBeNull()
      expect(applyFieldAll([e], k, v), `${e.type}.${k}=${v}`).toBe(0)
    }
    expect(applyCommon(structuredClone(s.LINE), 'ltScale', 0, deps)).toBe(false)
    expect(applyCommon(structuredClone(s.LINE), 'transparency', 95, deps)).toBe(false)
  })

  it('VIEWPORT: «Custom» sólo se ofrece cuando es el valor actual', () => {
    const s = samples()
    const opts = (e: Entity, k: string) => (entityFields(e).find((f) => f.key === k) as { options: string[] }).options
    expect(opts(s.VIEWPORT, 'standardScale')).not.toContain('Custom') // escala 1 = 1:1
    const custom = { ...structuredClone(s.VIEWPORT), props: { ...(s.VIEWPORT.props as object), scale: 0.37, az: 10, el: 20 } } as Entity
    expect(opts(custom, 'standardScale')).toContain('Custom')
    expect(opts(custom, 'view')).toContain('Custom')
  })

  it('categorías de los campos', () => {
    expect(categoryOf('HATCH', 'pattern')).toBe('Pattern')
    expect(categoryOf('HATCH', '_area')).toBe('Geometry')
    expect(categoryOf('INSERT', 'attr:NUM')).toBe('Attributes')
    expect(categoryOf('INSERT', 'rotationDeg')).toBe('Misc')
    expect(categoryOf('TEXT', 'position.x')).toBe('Geometry')
    expect(categoryOf('VIEWPORT', 'visualStyle')).toBe('Misc')
  })

  it('aplicar un campo se deshace restaurando la copia del dibujo (como el undo del store)', () => {
    const doc = new DocumentModel({
      entities: [],
      layers: [{ id: '0', name: '0', color: '#fff', lineWeight: 0.25, lineType: 'CONTINUOUS', locked: false, visible: true, printable: true }],
      currentLayer: '0',
    } as unknown as DocumentData)
    const e = doc.addEntity({ type: 'LINE', layer: '0', props: { start: [0, 0, 0], end: [3, 4, 0] }, lineType: 'BYLAYER', ltScale: 1, color: 'BYLAYER', lineWeight: -1 })
    const snap = doc.toJSON()
    expect(applyFieldAll([doc.getEntity(e.id)!], 'end.x', 9)).toBe(1)
    expect(applyCommonAll([doc.getEntity(e.id)!], 'color', '#00ff00', deps)).toBe(1)
    expect((doc.getEntity(e.id)!.props as { end: number[] }).end[0]).toBe(9)
    doc.load(snap)
    expect((doc.getEntity(e.id)!.props as { end: number[] }).end[0]).toBe(3)
    expect(doc.getEntity(e.id)!.color).toBeUndefined()
  })

  it('dryRun no toca las entidades', () => {
    const e = structuredClone(samples().LINE)
    expect(applyFieldAll([e], 'end.x', 99, true)).toBe(1)
    expect((e.props as { end: number[] }).end[0]).toBe(30)
    expect(applyCommonAll([e], 'color', '#ff0000', deps, true)).toBe(1)
    expect(e.color).toBeUndefined()
  })

  it('applyCommonAll: la prueba en seco no toca nada y cuenta como la real', () => {
    const s = samples()
    const ents = [structuredClone(s.LINE), { ...structuredClone(s.CIRCLE), color: '#ff0000' } as Entity, structuredClone(s.ARC)]
    const before = structuredClone(ents)
    const props = ents.map((e) => e.props)
    for (const [key, value] of [['color', '#ff0000'], ['color', 'BYLAYER'], ['transparency', 0], ['lineWeight', 0.5], ['layer', 'L1']] as const) {
      const dry = applyCommonAll(ents, key, value, deps, true)
      expect(ents).toEqual(before)
      const copy = structuredClone(ents)
      expect(applyCommonAll(copy, key, value, deps)).toBe(dry)
    }
    // Mismas props (no se copian) y sin cambios.
    ents.forEach((e, i) => expect(e.props).toBe(props[i]))
    // Un color `null` (archivo viejo) vale como ByLayer: pasarlo a ByLayer no es un cambio, como con el JSON.
    const n = { ...structuredClone(s.LINE), color: null } as unknown as Entity
    expect(applyCommonAll([n], 'color', 'BYLAYER', deps, true)).toBe(0)
  })
})
