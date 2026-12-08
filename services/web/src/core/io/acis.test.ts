import { describe, expect, it } from 'vitest'
import { acisEdges, acisIsEmpty, acisRecords, modelOf, satFromDxf } from './acis'

/** Un cuerpo con una recta y un arco de 90° de radio 10 en el origen, trasladado por su `transform` a (100, 0, 0). */
const SAT = `400 2 1 0
9 Cota test 8 ASM 1.0 0
1 1e-06 1e-10
body $-1 $1 $-1 $2 #
lump $-1 $-1 $-1 $0 #
transform $-1 1 0 0 0 1 0 0 0 1 100 0 0 1 no_rotate no_reflect no_shear #
edge $-1 $6 $7 $-1 $10 forward #
edge $-1 $7 $8 $-1 $11 forward #
edge $-1 $9 $9 $-1 $12 forward #
vertex $-1 $3 $13 #
vertex $-1 $3 $14 #
vertex $-1 $4 $15 #
vertex $-1 $5 $16 #
straight-curve $-1 0 0 0 1 0 0 I I #
ellipse-curve $-1 0 0 0 0 0 1 10 0 0 1 I I #
ellipse-curve $-1 50 0 0 0 0 1 5 0 0 1 I I #
point $-1 0 0 0 #
point $-1 10 0 0 #
point $-1 0 10 0 #
point $-1 55 0 0 #
End-of-ACIS-data
`

/** Cuerpo vacío como los que exportan algunos programas: sólo un vértice suelto en el origen, sin caras ni aristas. */
const EMPTY_SAT = `400 2 1 0
9 Cota test 8 ASM 1.0 0
1 1e-06 1e-10
vertex $-1 $-1 $1 #
point $-1 0 0 0 #
End-of-ACIS-data
`

describe('ACIS', () => {
  const edges = acisEdges(SAT)

  it('cuerpo vacío: se lee y no tiene nada que dibujar; uno con aristas o uno ilegible no es vacío', () => {
    expect(acisIsEmpty(EMPTY_SAT)).toBe(true)
    expect(acisIsEmpty(new TextEncoder().encode(EMPTY_SAT))).toBe(true)
    expect(acisIsEmpty(SAT)).toBe(false)
    expect(acisIsEmpty('')).toBe(false)
    expect(acisIsEmpty(new Uint8Array([65, 83, 77, 32, 66, 105, 110, 97, 114, 121, 70, 105, 108, 101, 52, 0, 1, 2]))).toBe(false)
  })

  it('aristas para dibujar: un círculo chico de una pieza grande sale redondo, no en los 8 lados de sus caras', () => {
    // Un punto lejos agranda la pieza (como un eje largo y fino): la tolerancia de las caras crece y el círculo de radio
    // 5 queda en 8 tramos; para dibujarlo, 24 o más, todos sobre el círculo.
    const recs = acisRecords(SAT.replace('point $-1 55 0 0 #', 'point $-1 55 0 0 #\npoint $-1 1200 0 0 #'))
    const circle = recs.filter((r) => r.type === 'edge')[2]
    const { edgePoints } = modelOf(recs)
    const faces = edgePoints(circle)!
    const drawn = edgePoints(circle, true)!
    expect(faces.length - 1).toBe(8)
    expect(drawn.length - 1).toBeGreaterThanOrEqual(24)
    for (const p of drawn) expect(Math.hypot(p[0] - 50, p[1], p[2])).toBeCloseTo(5, 9)
    // En un teléfono, menos (pero más que las caras).
    const light = modelOf(recs, true).edgePoints(circle, true)!
    expect(light.length - 1).toBeGreaterThanOrEqual(16)
    expect(light.length).toBeLessThan(drawn.length)
  })

  it('malla liviana (teléfonos): arcos en menos tramos, con un tope de tramos por vuelta', () => {
    const recs = acisRecords(SAT)
    const [full, light] = [modelOf(recs), modelOf(recs, true)]
    for (const r of [5, 10, 100]) expect(light.angleStep(r)).toBeGreaterThan(full.angleStep(r))
    expect((2 * Math.PI) / light.angleStep(1e6)).toBeCloseTo(18)
    expect((2 * Math.PI) / full.angleStep(1e6)).toBeCloseTo(36)
  })
  it('SAB con la matriz del cuerpo escrita como texto (así la guardan algunos DWG): el cuerpo se gira y se ubica', () => {
    const enc = new TextEncoder()
    const bytes: number[] = [...enc.encode('ACIS BinaryFile'), ...new Array(16).fill(0)]
    const i32 = (v: number) => { const d = new DataView(new ArrayBuffer(4)); d.setInt32(0, v, true); return [...new Uint8Array(d.buffer)] }
    const f64 = (v: number) => { const d = new DataView(new ArrayBuffer(8)); d.setFloat64(0, v, true); return [...new Uint8Array(d.buffer)] }
    const text = (tag: number, t: string) => [tag, t.length, ...enc.encode(t)]
    // Encabezado: producto, programa y fecha; tres reales.
    bytes.push(...text(0x07, 'Cota'), ...text(0x07, 'test'), ...text(0x07, 'hoy'), 0x06, ...f64(1), 0x06, ...f64(1e-6), 0x06, ...f64(1e-10))
    // 0: body (con su transformación en el registro 1); 1: transform con la matriz como texto (giro de 90° en Y).
    bytes.push(...text(0x0d, 'body'), 0x0c, ...i32(-1), 0x04, ...i32(-1), 0x0c, ...i32(-1), 0x0c, ...i32(-1), 0x0c, ...i32(1), 0x11)
    const m = '0 0 1 0 1 0 -1 0 0 10 20 30 1 rotate no_reflect no_shear'
    bytes.push(...text(0x0d, 'transform'), 0x0c, ...i32(-1), 0x04, ...i32(-1), 0x12, ...i32(m.length), ...enc.encode(m), 0x11)
    const { place, mirrored } = modelOf(acisRecords(new Uint8Array(bytes)))
    expect(place([1, 0, 0])).toEqual([10, 20, 31]) // el eje X del cuerpo pasa a Z
    expect(place([0, 0, 1])).toEqual([9, 20, 30])
    expect(mirrored).toBe(false)
  })
  it('una recta queda con sus dos vértices, transformada', () => {
    expect(edges[0]).toEqual([[100, 0, 0], [110, 0, 0]])
  })
  it('un arco se muestrea desde un vértice hasta el otro, a su radio', () => {
    const arc = edges[1]
    expect(arc[0]).toEqual([110, 0, 0])
    expect(arc[arc.length - 1][0]).toBeCloseTo(100)
    expect(arc[arc.length - 1][1]).toBeCloseTo(10)
    for (const p of arc) expect(Math.hypot(p[0] - 100, p[1])).toBeCloseTo(10)
  })
  it('un borde con un solo vértice es la curva cerrada', () => {
    const circle = edges[2]
    expect(circle[0]).toEqual([155, 0, 0])
    expect(circle[circle.length - 1][0]).toBeCloseTo(155)
    expect(circle.length).toBeGreaterThan(16)
  })
  it('un modelo ilegible no rompe la apertura', () => {
    expect(acisEdges(new Uint8Array([65, 83, 77, 32, 66, 105, 110, 97, 114, 121, 70, 105, 108, 101, 52, 0, 1, 2]))).toEqual([])
  })
  it('el SAT de un DXF viene con cada carácter invertido, y el grupo 3 continúa el renglón', () => {
    const enc = (s: string) => [...s].map((c) => (c === ' ' ? ' ' : String.fromCharCode(159 - c.charCodeAt(0)))).join('').replace(/\^/g, '^ ')
    // Un registro de más de 255 caracteres sigue en grupos 3, sin cortar el renglón (un número partido serían dos).
    expect(satFromDxf([[8, 'capa'], [1, enc('body $-1 -1 $-1 $2 $-1 $-1 #')], [1, enc('lump $-1 -1 $-1 $-1 $3 $1 #')], [1, enc('point $-1 -1 $-1 12.34')], [3, enc('56 7 8 #')]])).toBe(
      'body $-1 -1 $-1 $2 $-1 $-1 #\nlump $-1 -1 $-1 $-1 $3 $1 #\npoint $-1 -1 $-1 12.3456 7 8 #\n',
    )
  })
})
