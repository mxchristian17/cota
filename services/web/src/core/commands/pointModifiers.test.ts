import { describe, expect, it } from 'vitest'
import { makeEngine } from '../../test/engineHarness'
import type { LineProps } from '../document/types'

describe('modificadores de punto', () => {
  it('M2P: el medio entre dos puntos responde el prompt; FROM: base + desplazamiento', async () => {
    const h = makeEngine()
    await h.run('LINE', 'm2p', '#0,0', '#10,4', 'from', '#100,100', '@5,-5', '')
    const l = h.ofType('LINE')[0].props as LineProps
    expect(l.start).toEqual([5, 2, 0])
    expect(l.end).toEqual([105, 95, 0])
  })
})

describe('filtros de punto (.X, .Y, .Z, .XY, .XZ, .YZ)', () => {
  it('.X toma la X de un punto y (need YZ) el resto de otro; los prompts son los del CAD clásico', async () => {
    const h = makeEngine()
    await h.run('LINE', '.x', '#10,99', '#3,4', '.y', '#0,7', '#5,0', '')
    const l = h.ofType('LINE')[0].props as LineProps
    expect(l.start).toEqual([10, 4, 0])
    expect(l.end).toEqual([5, 7, 0])
    expect(h.prints).toContain('of: #10,99')
    expect(h.prints).toContain('(need YZ): #3,4')
    expect(h.prints).toContain('(need XZ): #5,0')
  })

  it('encadenados: .X de un punto, .Y de otro y la Z con un número; .XY y la Z de un tercer punto', async () => {
    const h = makeEngine()
    await h.run('LINE', '.x', '#1,50,60', '.y', '#70,2,80', '3', '.xy', '#4,5,90', '#0,0,6', '')
    const l = h.ofType('LINE')[0].props as LineProps
    expect(l.start).toEqual([1, 2, 3])
    expect(l.end).toEqual([4, 5, 6])
    expect(h.prints).toContain('(need Z): 3')
  })

  it('con clics y snaps: el punto del clic da los ejes del filtro', async () => {
    const h = makeEngine()
    await h.run('LINE', '.y')
    await h.click(40, 12)
    await h.click(3, 80)
    await h.run('#0,0', '')
    expect((h.ofType('LINE')[0].props as LineProps).start).toEqual([3, 12, 0])
  })

  it('COPY sólo en X: base en una pieza, segundo punto .X de otra y @ (la base) para Y y Z', async () => {
    const h = makeEngine()
    const c = h.add('CIRCLE', { center: [10, 10, 0], radius: 2 })
    await h.run('COPY', 'Last', '', '#10,10', '.x', '#50,33', '@', '')
    const copies = h.ofType('CIRCLE').filter((e) => e.id !== c.id)
    expect(copies.length).toBe(1)
    expect((copies[0].props as { center: number[] }).center).toEqual([50, 10, 0])
  })

  it('en la UCS activa: los ejes del filtro son los de la UCS (girada 90°)', async () => {
    const h = makeEngine()
    h.setUcs({ origin: { x: 100, y: 0, z: 0 }, x: [0, 1, 0], y: [-1, 0, 0] })
    // X de la UCS = Y del mundo; el punto UCS (5, 7) es el de mundo (93, 5).
    await h.run('LINE', '.x', '5,99', '0,7', '#0,0', '')
    const s = (h.ofType('LINE')[0].props as LineProps).start
    expect(s[0]).toBeCloseTo(93)
    expect(s[1]).toBeCloseTo(5)
  })

  it('la vista previa del comando sigue al cursor con los ejes ya tomados fijos', async () => {
    const h = makeEngine()
    await h.run('LINE', '#0,0', '.x', '#50,0')
    const shapes = h.engine.computePreview({ x: 1, y: 9, z: 0 })
    expect(shapes).toEqual([{ kind: 'line', a: { x: 0, y: 0, z: 0 }, b: { x: 50, y: 9, z: 0 } }])
  })

  it('un filtro inválido no es filtro; Enter o Esc en un paso cancelan el comando', async () => {
    const h = makeEngine()
    await h.run('LINE', '.xx')
    expect(h.prints.some((l) => /Invalid point/.test(l))).toBe(true)
    await h.run('.x', '#1,1', '')
    expect(h.engine.busy).toBe(false)
    expect(h.ofType('LINE').length).toBe(0)
  })
})

describe('distancia tecleada sobre una trayectoria de tracking', () => {
  it('sin punto base (primer punto de PLINE, centro de CIRCLE) y con él: desde el origen de la trayectoria', async () => {
    const h = makeEngine()
    // Alineación vertical desde el punto adquirido 10,0 (como al detenerse sobre un extremo y subir el cursor).
    h.setTrackPath({ origin: { x: 10, y: 0, z: 0 }, dir: { x: 0, y: 1, z: 0 } })
    await h.run('CIRCLE', '5', '2')
    const c = h.ofType('CIRCLE')[0].props as { center: number[] }
    expect(c.center).toEqual([10, 5, 0])
    await h.run('PLINE', '7')
    h.setTrackPath(null)
    await h.run('#20,7', '')
    const p = h.ofType('POLYLINE')[0].props as { vertices: number[][] }
    expect(p.vertices[0]).toEqual([10, 7, 0])
  })
})

describe('ORTHO y esquinas opuestas', () => {
  it('RECTANG y BOX: con ORTHO la esquina opuesta no se alinea con la primera (no queda una línea)', async () => {
    const h = makeEngine()
    h.setOrtho(true)
    await h.run('RECTANG', '#0,0')
    await h.click(10, 4)
    const r = h.ofType('RECTANGLE')[0].props as { width: number; height: number }
    expect([r.width, r.height]).toEqual([10, 4])
    await h.run('BOX', '#20,0')
    await h.click(30, 6)
    await h.run('3')
    const b = h.ofType('SOLID3D')[0].props as { width: number; depth: number }
    expect([b.width, b.depth]).toEqual([10, 6])
    // Una línea sí respeta ORTHO.
    await h.run('LINE', '#0,20')
    await h.click(10, 24)
    await h.run('')
    expect((h.ofType('LINE')[0].props as { end: number[] }).end).toEqual([10, 20, 0])
  })
})

describe('Ctrl+Z / U a mitad de un comando', () => {
  it('BOX: U en la altura vuelve a la esquina opuesta; el resultado usa la nueva', async () => {
    const h = makeEngine()
    await h.run('BOX', '#0,0', '#10,10', 'U', '#20,5', '3')
    const b = h.ofType('SOLID3D')
    expect(b.length).toBe(1)
    expect((b[0].props as { width: number; depth: number }).width).toBe(20)
    expect((b[0].props as { depth: number }).depth).toBe(5)
  })

  it('stepBack: el prompt con Undo propio (PLINE) lo usa', async () => {
    const h = makeEngine()
    await h.run('PLINE', '#0,0', '#10,0', '#10,10')
    expect(h.engine.stepBack()).toBe(true)
    await new Promise((r) => setTimeout(r, 20))
    await h.run('#0,10', '')
    const p = h.ofType('POLYLINE')[0].props as { vertices: number[][] }
    expect(p.vertices).toEqual([[0, 0, 0], [10, 0, 0], [0, 10, 0]])
  })
})
