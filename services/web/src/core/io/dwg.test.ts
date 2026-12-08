import { describe, expect, it, vi } from 'vitest'
import { importedView } from '../../test/importedView'
import { ACadVersion, BlockRecord, CadDocument, Circle, DwgWriter, DxfWriter, Field, FieldList, Hatch, HatchPattern, HatchPatternLine, Insert, Layer, Line, ModelerGeometryWire, Solid3D, XY, XYZ } from '@node-projects/acad-ts'
import { CadTimeoutError, dwgToDxfText, dwgVersion, importCadInWorker } from './dwg'
import { importDxf } from './dxf'
import { adoptOrphans, hatchAnglesToDegrees, solidsAsWires } from './dwgConvert'

/** Un DWG 2018 armado en el test: una línea y un círculo en una capa, y un bloque insertado dos veces. */
function sampleDwg(): ArrayBuffer {
  const doc = new CadDocument()
  doc.header!.version = ACadVersion.AC1032
  const ejes = new Layer('Ejes')
  doc.layers!.add(ejes)
  const line = new Line()
  line.startPoint = new XYZ(0, 0, 0)
  line.endPoint = new XYZ(100, 0, 0)
  line.layer = ejes
  doc.modelSpace!.entities.add(line)
  const circle = new Circle()
  circle.center = new XYZ(50, 50, 0)
  circle.radius = 10
  doc.modelSpace!.entities.add(circle)
  const br = new BlockRecord('Perno')
  const head = new Circle()
  head.center = new XYZ(0, 0, 0)
  head.radius = 3
  br.entities.add(head)
  doc.blockRecords!.add(br)
  for (const x of [200, 300]) {
    const ins = new Insert(br)
    ins.insertPoint = new XYZ(x, 20, 0)
    doc.modelSpace!.entities.add(ins)
  }
  const bytes = DwgWriter.writeToBuffer(doc)
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

describe('DWG en el navegador (acad-ts)', () => {
  it('lee capas, entidades y bloques de un DWG sin servidor', async () => {
    const data = sampleDwg()
    expect(dwgVersion(data)).toBe('AC1032')
    const r = importDxf(await dwgToDxfText(data))
    expect(r.layers.map((l) => l.name)).toContain('Ejes')
    const shown = importedView(r)
    const line = shown.find((e) => e.type === 'LINE')!
    expect(line.layerName).toBe('Ejes')
    const circles = shown.filter((e) => e.type === 'CIRCLE').map((e) => e.props as unknown as { center: number[]; radius: number })
    expect(circles.find((c) => c.radius === 10)?.center.slice(0, 2)).toEqual([50, 50])
    // El bloque queda como bloque de Cota y se dibuja en cada inserción.
    expect(r.entities.filter((e) => e.type === 'INSERT')).toHaveLength(2)
    const heads = circles.filter((c) => c.radius === 3).map((c) => c.center[0]).sort((a, b) => a - b)
    expect(heads).toEqual([200, 300])
  })

  it('LWDISPLAY del DWG (bit 0x200 de las banderas, invertido) llega al DXF', async () => {
    const shown = (on: boolean) => {
      const doc = new CadDocument()
      doc.header!.version = ACadVersion.AC1032
      doc.header!.displayLineWeight = on
      const bytes = DwgWriter.writeToBuffer(doc)
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
    }
    expect(importDxf(await dwgToDxfText(shown(true))).vars.LWDISPLAY).toBe(1)
    expect(importDxf(await dwgToDxfText(shown(false))).vars.LWDISPLAY).toBe(0)
  })

  it('un archivo que no es DWG se reconoce antes de intentar leerlo', () => {
    expect(dwgVersion(new TextEncoder().encode('0\nSECTION').buffer as ArrayBuffer)).toBeNull()
  })
})

describe('guardar DWG en el navegador', () => {
  it('el DXF de Cota se escribe como DWG 2018 y se vuelve a leer igual', async () => {
    const { exportDxf } = await import('./dxf')
    const { dxfTextToDwg } = await import('./dwg')
    const layers = [{ id: 'L1', name: 'Ejes', color: '#ff8000', visible: true, locked: false, frozen: false, printable: true, lineWeight: 0.25, lineType: 'CONTINUOUS' }]
    const ents = [
      { id: 'a', type: 'LINE', layer: 'L1', props: { start: [0, 0, 0], end: [120, 40, 0] } },
      { id: 'b', type: 'CIRCLE', layer: 'L1', props: { center: [60, 20, 0], radius: 15, normal: [0, 0, 1] } },
    ]
    const dwg = await dxfTextToDwg(exportDxf(ents as never, layers as never, 'L1'))
    expect(dwgVersion(dwg)).toBe('AC1032')
    const r = importDxf(await dwgToDxfText(dwg))
    expect(r.layers.find((l) => l.name === 'Ejes')?.color).toBe('#ff8000') // color verdadero: sin invertir rojo y azul
    const line = r.entities.find((e) => e.type === 'LINE')!
    expect((line.props as unknown as { end: number[] }).end.slice(0, 2)).toEqual([120, 40])
    expect(line.layerName).toBe('Ejes')
    expect((r.entities.find((e) => e.type === 'CIRCLE')!.props as unknown as { radius: number }).radius).toBe(15)
  })

  it('una malla va como una malla de caras y vuelve como la misma malla (no una por cara), en su capa', async () => {
    const { exportDxf } = await import('./dxf')
    const { dxfTextToDwg } = await import('./dwg')
    const layers = [{ id: 'L1', name: 'Mallas', color: '#ffffff', visible: true, locked: false, frozen: false, printable: true, lineWeight: 0.25, lineType: 'CONTINUOUS' }]
    const props = {
      vertices: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 1], [2, 0, 0], [3, 1, 0], [2, 2, 0]],
      faces: [[0, 1, 2, 3], [1, 4, 2], [1, 4, 5, 6, 2]],
    }
    const ents = [
      { id: 'a', type: 'MESH3D', layer: 'L1', props },
      { id: 'b', type: 'MESH3D', layer: 'L1', props: { vertices: props.vertices.slice(0, 3), faces: [[0, 1, 2]] } },
    ]
    const r = importDxf(await dwgToDxfText(await dxfTextToDwg(exportDxf(ents as never, layers as never, 'L1'))))
    const meshes = r.entities.filter((e) => e.type === 'MESH3D')
    expect(meshes.map((e) => e.props)).toEqual(ents.map((e) => e.props))
    expect(meshes.every((e) => e.layerName === 'Mallas')).toBe(true)
  })
})

describe('nombres repetidos entre tablas al guardar DWG', () => {
  it('un tipo de línea con el nombre de una capa sigue en sus objetos', async () => {
    // acad-ts buscaba el nombre en todas las tablas (capas primero) y descartaba la capa: el objeto quedaba sin tipo.
    const { exportDxf } = await import('./dxf')
    const { dxfTextToDwg } = await import('./dwg')
    const lay = { id: '0', name: '0', color: '#ffffff', lineWeight: 0.25, lineType: 'CONTINUOUS', locked: false, visible: true, printable: true }
    const layers = [lay, { ...lay, id: 'c', name: 'CENTER' }]
    const e = { id: 'a', type: 'LINE', layer: '0', lineType: 'CENTER', props: { start: [0, 0, 0], end: [10, 0, 0] } }
    const linetypes = [
      { name: 'CONTINUOUS', description: 'Solid line', pattern: [] },
      { name: 'CENTER', description: 'Center', pattern: [31.75, -6.35, 6.35, -6.35] },
    ]
    const r = importDxf(await dwgToDxfText(await dxfTextToDwg(exportDxf([e] as never, layers as never, '0', undefined, { linetypes }))))
    expect(r.entities[0].lineType).toBe('CENTER')
  })
})

describe('mensajes de error de DWG', () => {
  it('un módulo que no carga dice cómo resolverlo; otro error se muestra tal cual', async () => {
    const { dwgErrorMessage } = await import('./dwg')
    expect(dwgErrorMessage(new TypeError('Failed to fetch dynamically imported module: https://x/assets/dist-1.js'))).toContain('reload the page')
    expect(dwgErrorMessage(new Error('Entry not found'))).toBe('Entry not found')
  })

  it('trae la vista con que se guardó (VPORT *Active) para abrir ahí, como el CAD clásico', async () => {
    const doc = new CadDocument()
    doc.header!.version = ACadVersion.AC1032
    const line = new Line()
    line.startPoint = new XYZ(0, 0, 0)
    line.endPoint = new XYZ(100, 0, 0)
    doc.modelSpace!.entities.add(line)
    const active = [...doc.vPorts!].find((v) => v.name.toUpperCase() === '*ACTIVE')!
    active.center = new XY(40, 5)
    active.viewHeight = 12
    active.aspectRatio = 2
    const bytes = DwgWriter.writeToBuffer(doc)
    // Sin Worker (Node) lee en el hilo principal: mismo resultado.
    const r = await importCadInWorker('dwg', bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer)
    expect(r.view).toMatchObject({ center: [40, 5], height: 12, aspect: 2, direction: [0, 0, 1] })
  })

  it('los textos con acentos y eñes llegan intactos (el DXF se escribe en bytes UTF-8)', async () => {
    const doc = new CadDocument()
    doc.header!.version = ACadVersion.AC1032
    const capa = new Layer('Caños y bocas — Ø20')
    doc.layers!.add(capa)
    const line = new Line()
    line.startPoint = new XYZ(0, 0, 0)
    line.endPoint = new XYZ(10, 0, 0)
    line.layer = capa
    doc.modelSpace!.entities.add(line)
    const bytes = DwgWriter.writeToBuffer(doc)
    const r = await importCadInWorker('dwg', bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer)
    expect(r.layers.map((l) => l.name)).toContain('Caños y bocas — Ø20')
    expect(r.entities.find((e) => e.type === 'LINE')?.layerName).toBe('Caños y bocas — Ø20')
  })
  it('un DXF también se lee aparte (mismo importador)', async () => {
    const dxf = '0\nSECTION\n2\nENTITIES\n0\nLINE\n8\n0\n10\n0\n20\n0\n30\n0\n11\n5\n21\n0\n31\n0\n0\nENDSEC\n0\nEOF\n'
    const r = await importCadInWorker('dxf', new TextEncoder().encode(dxf).buffer as ArrayBuffer)
    expect(r.entities.map((e) => e.type)).toEqual(['LINE'])
  })
  it('un DWG que no termina de leerse se corta con un mensaje (no queda "leyendo" para siempre)', async () => {
    let terminated = false
    class Stuck {
      onmessage: unknown = null
      onerror: unknown = null
      postMessage() {}
      terminate() {
        terminated = true
      }
    }
    vi.stubGlobal('Worker', Stuck)
    try {
      await expect(importCadInWorker('dwg', new ArrayBuffer(8), { timeoutMs: 30 })).rejects.toBeInstanceOf(CadTimeoutError)
      expect(terminated).toBe(true)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('los sólidos ACIS se traen por sus aristas guardadas (también dentro de bloques), en su capa', () => {
    const doc = new CadDocument()
    const capa = new Layer('Pieza')
    doc.layers!.add(capa)
    const solid = (pts: XYZ[][]) => {
      const s = new Solid3D()
      s.layer = capa
      s.wires = pts.map((p) => Object.assign(new ModelerGeometryWire(), { points: p, applyTransformPresent: false }))
      return s
    }
    doc.modelSpace!.entities.add(solid([[new XYZ(0, 0, 0), new XYZ(10, 0, 0)], [new XYZ(0, 0, 0), new XYZ(0, 5, 0), new XYZ(0, 5, 8)]]))
    const br = new BlockRecord('Perno')
    br.entities.add(solid([[new XYZ(0, 0, 0), new XYZ(0, 0, 20)]]))
    doc.blockRecords!.add(br)
    const ins = new Insert(br)
    ins.insertPoint = new XYZ(100, 0, 0)
    doc.modelSpace!.entities.add(ins)
    expect(solidsAsWires(doc)).toBe(2)
    const parts: string[] = []
    DxfWriter.writeToStream({ write: (t: string) => void parts.push(t), flush: () => {}, close: () => {} } as unknown as Parameters<typeof DxfWriter.writeToStream>[0], doc, false)
    const r = importDxf(parts.join(''))
    expect(r.unsupported).not.toContain('3DSOLID')
    const shown = importedView(r)
    const lines = shown.filter((e) => e.type === 'LINE')
    const polys = shown.filter((e) => e.type === 'POLYLINE')
    expect(lines).toHaveLength(2) // una del modelo y la del bloque insertado
    expect(polys).toHaveLength(1)
    expect((polys[0].props as unknown as { vertices: number[][] }).vertices).toEqual([[0, 0, 0], [0, 5, 0], [0, 5, 8]])
    expect(lines.every((e) => e.layerName === 'Pieza')).toBe(true)
    const inBlock = lines.find((e) => (e.props as unknown as { start: number[] }).start[0] === 100)
    expect((inBlock?.props as unknown as { end: number[] }).end).toEqual([100, 0, 20])
  })

  it('los sólidos vacíos se quitan y se cuentan; uno guardado aparte que no se pudo leer sigue avisándose', () => {
    const doc = new CadDocument()
    const solid = (set: (s: Solid3D) => void) => {
      const s = new Solid3D()
      set(s)
      doc.modelSpace!.entities.add(s)
      return s
    }
    // Un vértice suelto (así los exporta algunos programas) y uno con el bit de «ACIS vacío» (sin modelo ni aristas).
    solid((s) => (s.acisData = new TextEncoder().encode('400 2 1 0\n9 Cota test 8 ASM 1.0 0\n1 1e-06 1e-10\nvertex $-1 $-1 $1 #\npoint $-1 0 0 0 #\nEnd-of-ACIS-data\n')))
    solid((s) => (s.modelerFormatVersion = 48))
    // De 2013 en adelante el modelo va aparte (versión 2): sin él no se sabe si está vacío.
    solid((s) => (s.modelerFormatVersion = 2))
    const empty: Record<string, number> = {}
    expect(solidsAsWires(doc, undefined, false, empty)).toBe(0)
    expect(empty).toEqual({ '3DSOLID': 2 })
    expect([...doc.modelSpace!.entities].filter((e) => e instanceof Solid3D)).toHaveLength(1)
  })
})

describe('entidades proxy de un DXF', () => {
  it('su dibujo de reemplazo entra como polilíneas', async () => {
    const { dxfProxyShapes } = await import('./dwgConvert')
    const { importDxf } = await import('./dxf')
    // Un comando "polilínea" (6) con tres puntos: tamaño, tipo, cantidad y los puntos en doubles.
    const pts = [[0, 0, 0], [10, 0, 0], [10, 5, 0]]
    const cmd = new DataView(new ArrayBuffer(12 + pts.length * 24))
    cmd.setInt32(0, cmd.byteLength, true)
    cmd.setInt32(4, 6, true)
    cmd.setInt32(8, pts.length, true)
    pts.flat().forEach((v, i) => cmd.setFloat64(12 + i * 8, v, true))
    const all = new Uint8Array(8 + cmd.byteLength)
    const head = new DataView(all.buffer)
    head.setInt32(0, all.length, true)
    head.setInt32(4, 1, true)
    all.set(new Uint8Array(cmd.buffer), 8)
    const hex = [...all].map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase()
    const text = `  0\nSECTION\n  2\nENTITIES\n  0\nACAD_PROXY_ENTITY\n  5\nAB\n  8\n0\n 92\n${all.length}\n310\n${hex}\n 93\n0\n  0\nENDSEC\n  0\nEOF\n`
    const shapes = dxfProxyShapes(text)
    expect(shapes.get('AB')).toEqual([{ pts }])
    const r = importDxf(text, { proxyShapes: shapes })
    expect(r.entities.map((e) => e.type)).toEqual(['POLYLINE'])
    expect(r.unsupported).toEqual([])
  })

  it('un campo anidado sin dueño (así lo deja el lector) no impide escribir el DXF intermedio', () => {
    const doc = new CadDocument()
    const parent = new Field()
    const child = new Field()
    parent.children.push(child)
    const list = new FieldList()
    list.fields.push(parent)
    doc.rootDictionary!.add(Object.assign(list, { name: 'ACAD_FIELDLIST' }))
    ;(child as unknown as { owner: unknown }).owner = null
    adoptOrphans(doc)
    expect(child.owner).toBe(parent)
    expect(parent.owner).toBe(list)
  })

  it('los ángulos de los sombreados van en grados al DXF intermedio (acad-ts los guarda en radianes)', () => {
    const doc = new CadDocument()
    const pat = new HatchPattern('GRAVEL')
    const a = new Hatch()
    a.pattern = pat
    a.patternAngle = Math.PI / 6
    const line = new HatchPatternLine()
    line.angle = (228.0128 * Math.PI) / 180
    pat.lines.push(line)
    const b = new Hatch()
    b.pattern = pat // el mismo patrón en dos sombreados: se convierte una vez
    doc.modelSpace!.entities.add(a)
    doc.modelSpace!.entities.add(b)
    hatchAnglesToDegrees(doc)
    expect(line.angle).toBeCloseTo(228.0128, 9)
    expect(a.patternAngle).toBeCloseTo(30, 9)
  })
})
