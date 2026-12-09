import { describe, expect, it } from 'vitest'
import { makeEngine } from '../../../test/engineHarness'
import type { DimensionProps } from '../../document/types'
import { dimDisplay, formatDim, symbolParts } from '../../dimension/dimGeometry'
import { applyGrip, entityGrips } from '../../editing/grips'

type H = ReturnType<typeof makeEngine>
const dims = (h: H) => h.ofType('DIMENSION').map((e) => e.props as DimensionProps)
const close = (a: number[], b: number[]) => b.forEach((v, i) => expect(a[i]).toBeCloseTo(v, 9))

describe('-SURFTEXTURE / SURFTEXTURE', () => {
  it('campo por campo: proceso, dos renglones, método, orientación, sobremedida, todo el contorno y giro', async () => {
    const h = makeEngine()
    await h.run('-SURFTEXTURE', 'R', 'Ra 3,2', 'U Rz 12,5', '', 'Ground', 'PERP', '0,5', 'Y', '#10,10', '30')
    const [p] = dims(h)
    expect(p).toMatchObject({ dimType: 'SURFACE', textOverride: 'MRR|Ra 3,2|U Rz 12,5|METHOD=Ground|LAY=⊥|ALLOW=0,5|AROUND', textPos: [10, 10, 0], points: [] })
    expect(p.hdir).toBeCloseTo(30, 9)
    expect(formatDim(p)).toContain('MRR Ra 3,2 / U Rz 12,5')
    expect(dimDisplay(p).lines.length).toBeGreaterThan(3)
  })

  it('especificación entera en el primer prompt, Enter en el giro; proceso inválido se vuelve a pedir', async () => {
    const h = makeEngine()
    await h.run('-SURFTEXTURE', 'mrr|Ra 1,6|LAY=M', '#0,0', '')
    await h.run('-SURFTEXTURE', 'Q', 'Prohibited', '', '', '', '', '', '#20,0', '')
    await h.run('-SURFTEXTURE', 'APA', 'Rz 25', '', '', 'Z', 'C', '', '', '#40,0', '')
    const [a, b, c] = dims(h)
    expect(a).toMatchObject({ textOverride: 'MRR|Ra 1,6|LAY=M', textPos: [0, 0, 0] })
    expect(a.hdir).toBeUndefined()
    expect(b.textOverride).toBe('NMR')
    expect(c.textOverride).toBe('APA|Rz 25|LAY=C')
    const out = h.prints.join('\n')
    expect(out).toContain('Invalid option keyword.')
    expect(out).toContain('Invalid lay symbol. Use =, PERP, X, M, C, R or P.')
  })

  it('Leader: punta de flecha y ubicación; la directriz llega al símbolo', async () => {
    const h = makeEngine()
    await h.run('-SURFTEXTURE', 'MRR|Ra 3,2', 'L', '#0,0', '#20,10')
    const [p] = dims(h)
    expect(p).toMatchObject({ points: [[0, 0, 0]], textPos: [20, 10, 0] })
    expect(dimDisplay(p).fills.length).toBeGreaterThan(0) // punta de flecha
  })

  it('con diálogo usa el texto elegido (normalizado); Cancel no dibuja; sin diálogo pide por la línea de comandos', async () => {
    let asked: [string, string] | null = null
    const h = makeEngine({
      symbolDialog: async (type, initial) => {
        asked = [type, initial]
        return 'ra 0,8|nmr'
      },
    })
    await h.run('SURFTEXTURE', '#5,5', '')
    expect(asked).toEqual(['SURFACE', 'MRR|Ra 3,2'])
    expect(dims(h)[0]).toMatchObject({ dimType: 'SURFACE', textOverride: 'NMR|ra 0,8' })

    const c = makeEngine({ symbolDialog: async () => null })
    await c.run('ROUGHNESS')
    expect(dims(c)).toHaveLength(0)
    expect(c.engine.busy).toBe(false)

    const s = makeEngine({ symbolDialog: async () => undefined })
    await s.run('SURFTEXTURE', 'MRR|Rz 6,3', '#0,0', '')
    expect(dims(s)[0].textOverride).toBe('MRR|Rz 6,3')
  })

  it('vista previa: el símbolo sigue al cursor y gira con el ángulo', async () => {
    const h = makeEngine()
    await h.run('-SURFTEXTURE', 'MRR|Ra 3,2')
    expect(h.engine.computePreview({ x: 10, y: 0, z: 0 }).length).toBeGreaterThan(0)
    await h.run('#10,0')
    expect(h.engine.computePreview({ x: 10, y: 10, z: 0 }).length).toBeGreaterThan(0)
    h.engine.cancel()
    expect(dims(h)).toHaveLength(0)
  })
})

describe('-WELDSYMBOL / WELDSYMBOL', () => {
  it('lado de la flecha, otro lado, cola y símbolos suplementarios; punta y comienzo de la línea de referencia', async () => {
    const h = makeEngine()
    await h.run('-WELDSYMBOL', 'a5 FILLET 100', 'a5 fillet', '111', 'field around', '#0,0', '#10,10')
    const [p] = dims(h)
    expect(p).toMatchObject({ dimType: 'WELD', textOverride: 'ARROW=a5 FILLET 100|OTHER=a5 FILLET|AROUND|FIELD|TAIL=111', points: [[0, 0, 0]], textPos: [10, 10, 0] })
    expect(formatDim(p)).toContain('arrow side a5 fillet 100')
  })

  it('símbolo desconocido, opciones inválidas y ningún lado', async () => {
    const h = makeEngine()
    await h.run('-WELDSYMBOL', 'a5 FOO', 'V', '', '', 'XYZ', 'M', '#0,0', '#-10,10')
    await h.run('-WELDSYMBOL', '', '')
    const all = dims(h)
    expect(all).toHaveLength(1)
    expect(all[0].textOverride).toBe('ARROW=V|BACKING=M')
    const out = h.prints.join('\n')
    expect(out).toContain('Unknown weld symbol.')
    expect(out).toContain('Use FIELD, AROUND, M, MR or DASHABOVE.')
    expect(out).toContain('No weld given.')
  })

  it('especificación entera; línea de referencia a la izquierda de la flecha', async () => {
    const h = makeEngine()
    await h.run('-WELDSYMBOL', 'arrow=a4 fillet|other=a4 fillet|tail=135', '#0,0', '#-20,10')
    const [p] = dims(h)
    expect(p.textOverride).toBe('ARROW=a4 FILLET|OTHER=a4 FILLET|TAIL=135')
    // La flecha queda a la derecha: el símbolo se dibuja reflejado y la línea de referencia termina en la ubicación.
    const s = symbolParts(p)
    expect(s.local.segs.length).toBeGreaterThan(2)
  })

  it('diálogo: texto elegido, Cancel y sin diálogo', async () => {
    const h = makeEngine({ symbolDialog: async (type, initial) => (type === 'WELD' && initial === 'ARROW=a5 FILLET' ? 'ARROW=s6 V|TAIL=141' : null) })
    await h.run('WELD', '#0,0', '#10,5')
    expect(dims(h)[0].textOverride).toBe('ARROW=s6 V|TAIL=141')
    const c = makeEngine({ symbolDialog: async () => null })
    await c.run('WELDSYMBOL')
    expect(dims(c)).toHaveLength(0)
  })
})

describe('-EDGESYMBOL / EDGESYMBOL', () => {
  it('tamaño con signo, posición y ubicación con directriz', async () => {
    const h = makeEngine()
    await h.run('-EDGESYMBOL', '-0,3', 'A2', '#0,0', '#5,5')
    await h.run('-EDGESYMBOL', '+-0,05', '', '#20,0', '#25,5')
    const [a, b] = dims(h)
    expect(a).toMatchObject({ dimType: 'EDGE', textOverride: '-0,3|A2', points: [[0, 0, 0]], textPos: [5, 5, 0] })
    expect(b.textOverride).toBe('±0,05')
  })

  it('tamaño inválido se vuelve a pedir; Enter cancela', async () => {
    const h = makeEngine()
    await h.run('-EDGESYMBOL', '0,3', '+0,3 -0,1', 'A3', '#0,0', '#5,5')
    await h.run('-EDGESYMBOL', '')
    expect(dims(h).map((d) => d.textOverride)).toEqual(['+0,3 -0,1|A3'])
    expect(h.prints.join('\n')).toContain('Edge sizes start with +, - or ±')
  })

  it('General: excepciones y nota sin directriz', async () => {
    const h = makeEngine()
    await h.run('-EDGESYMBOL', '-0,3', '', 'G', '0,3', '+0,3 -0,1', '#100,10')
    const [p] = dims(h)
    expect(p).toMatchObject({ dimType: 'EDGE', textOverride: '-0,3|GENERAL|(+0,3)|(-0,1)', points: [], textPos: [100, 10, 0] })
    expect(h.prints.join('\n')).toContain('Each exception is one edge size with its sign')
    expect(dimDisplay(p).fills).toHaveLength(0)
  })

  it('especificación entera de la nota general: va directo a la ubicación', async () => {
    const h = makeEngine({ symbolDialog: async () => 'GENERAL|-0,5' })
    await h.run('EDGESYMBOL', '#0,0')
    expect(dims(h)[0]).toMatchObject({ textOverride: '-0,5|GENERAL', points: [] })
  })
})

describe('símbolos como objetos de dibujo', () => {
  async function drawn() {
    const h = makeEngine()
    await h.run('-SURFTEXTURE', 'MRR|Ra 3,2', '#10,0', '')
    await h.run('-WELDSYMBOL', 'a5 FILLET', '', '', '', '#0,0', '#10,10')
    const [s, w] = h.ofType('DIMENSION')
    return { h, s, w }
  }

  it('ROTATE gira la dirección del símbolo (hdir) y su ubicación', async () => {
    const { h, s } = await drawn()
    h.setSelection([s.id])
    await h.run('ROTATE', '#0,0', '90')
    const p = h.doc.getEntity(s.id)!.props as DimensionProps
    expect(p.hdir).toBeCloseTo(90, 9)
    close(p.textPos, [0, 10, 0])
    close(symbolParts(p).u, [0, 1, 0])
  })

  it('MOVE mueve punta y ubicación; los pinzamientos son la punta y el símbolo', async () => {
    const { h, w } = await drawn()
    h.setSelection([w.id])
    await h.run('MOVE', '#0,0', '#5,5')
    const e = h.doc.getEntity(w.id)!
    expect((e.props as DimensionProps).points).toEqual([[5, 5, 0]])
    const grips = entityGrips(e)
    expect(grips.map((g) => g.role.t)).toEqual(['dim-point', 'dim-textpos'])
    applyGrip(e, grips[1], [30, 30, 0])
    expect((e.props as DimensionProps).textPos).toEqual([30, 30, 0])
  })

  it('MIRROR: el símbolo ocupa el lugar reflejado y la punta de la soldadura se refleja', async () => {
    const { h, s, w } = await drawn()
    h.setSelection([s.id, w.id])
    await h.run('MIRROR', '#0,-10', '#0,10', 'Y')
    const [ms, mw] = dims(h)
    close(ms.textPos, [-10, 0, 0])
    close(mw.points[0], [0, 0, 0])
    close(mw.textPos, [-10, 10, 0])
    expect(dimDisplay(mw).lines.length).toBeGreaterThan(2)
  })

  it('DIMSYMBOL no toca los símbolos', async () => {
    const { h, s, w } = await drawn()
    h.setSelection([s.id, w.id])
    await h.run('DIMSYMBOL')
    expect(h.prints.join('\n')).toContain('No dimensions selected.')
  })
})
