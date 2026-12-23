import { describe, expect, it, vi } from 'vitest'
import '../../../render/csg'
import { makeEngine } from '../../../test/engineHarness'
import type { AppHooks } from '../types'
import type { Entity, InsertProps, SolidProps } from '../../document/types'
import { affinePoint } from '../../geom/affine'
import { insertMatrix } from '../../assembly/joints'

const solid = (id: string, props: SolidProps): Entity => ({ id, type: 'SOLID3D', layer: '0', props }) as Entity

/** Base (caja 40×40×10) y palanca (caja 60×10×5) unidas por una bisagra (JOINT con puntos tecleados). */
async function hinge(hooks: Partial<AppHooks> = {}) {
  const h = makeEngine(hooks)
  h.doc.setBlock({ name: 'Base', entities: [solid('b1', { op: 'BOX', origin: [0, 0, 0], width: 40, depth: 40, height: 10 })] })
  h.doc.setBlock({ name: 'Lever', entities: [solid('l1', { op: 'BOX', origin: [0, -5, 0], width: 60, depth: 10, height: 5 })] })
  h.add('INSERT', { name: 'Base', position: [0, 0, 0], scale: [1, 1, 1], rotation: 0 })
  const lever = h.add('INSERT', { name: 'Lever', position: [100, 0, 0], scale: [1, 1, 1], rotation: 0 })
  await h.run('JOINT', 'Revolute', '110,0,0', '30,30,10')
  const tip = () => affinePoint(insertMatrix(h.doc.getEntity(lever.id)!.props as InsertProps), [60, 0, 0]).map((v) => Math.round(v * 1e6) / 1e6)
  return { h, tip }
}

describe('-ANIMATE', () => {
  it('el ejemplo de la referencia: New, Track de la bisagra y eXport en GIF', async () => {
    const animateExport = vi.fn()
    const { h } = await hinge({ animateExport } as Partial<AppHooks>)
    await h.run('-ANIMATE', 'New', 'Hinge', '2', '24')
    await h.run('-ANIMATE', 'Track', 'Hinge', 'Joint', 'Revolute1', 'Angle', '0', '90', 'Smooth', 'None')
    expect(h.doc.animations![0]).toMatchObject({ name: 'Hinge', duration: 2, fps: 24 })
    expect(h.doc.animations![0].tracks).toHaveLength(1)
    await h.run('-ANIMATE', 'eXport', 'Hinge', 'Gif', '1280x720')
    await new Promise((r) => setTimeout(r, 0))
    expect(animateExport).toHaveBeenCalledTimes(1)
  })

  it('pistas de cámara y de sol del render', async () => {
    const { h } = await hinge()
    await h.run('-ANIMATE', 'New', 'Paseo', '4', '24')
    await h.run('-ANIMATE', 'Track', '', 'Camera')
    expect(h.prints.at(-1)).toContain('two cameras')
    const cam = (id: string, name: string, x: number) => ({ id, name, position: [x, -5, 2] as [number, number, number], target: [0, 0, 0] as [number, number, number], focalLength: 50, fStop: 0, exposure: 0, straightVerticals: false })
    h.doc.setRenderSetup({ cameras: [cam('CAM1', 'Camera 1', 0), cam('CAM2', 'Puerta', 9)], lighting: 'sun' })
    await h.run('-ANIMATE', 'Track', '', 'Camera', 'Camera 1, puerta, Camera 1', '', '')
    expect(h.doc.animations[0].tracks[0]).toEqual({ kind: 'camera', cameras: [{ t: 0, camera: 'CAM1' }, { t: 2, camera: 'CAM2' }, { t: 4, camera: 'CAM1' }], easing: 'smooth', repeat: 'none' })
    expect(h.prints.at(-1)).toContain('Camera path 0:Camera 1, 2:Puerta, 4:Camera 1')
    await h.run('-ANIMATE', 'Track', '', 'Sun', '0:90/5, 4:180/60', '', '')
    expect(h.doc.animations[0].tracks[1]).toEqual({ kind: 'sun', sun: [{ t: 0, azimuth: 90, elevation: 5 }, { t: 4, azimuth: 180, elevation: 60 }], easing: 'linear', repeat: 'none' })
  })

  it('New, Track (unión, órbita con claves, vistas, explosión) y List; cada cambio cambia el dibujo', async () => {
    const { h } = await hinge()
    expect(h.doc.joints).toHaveLength(1)
    let rev = h.doc.revision
    await h.run('-ANIMATE', 'New', '', '2', '10')
    expect(h.doc.animations).toEqual([{ id: 'A1', name: 'Animation1', duration: 2, fps: 10, tracks: [] }])
    expect(h.doc.revision).not.toBe(rev)
    expect(h.prints.at(-1)).toBe('Animation1: 2 s at 10 fps, no tracks yet (-ANIMATE Track or the ANIMATE panel adds them).')
    await h.run('-ANIMATE', 'Track', '', 'Joint', 'Revolute1', 'Angle', '0', '90', 'Linear', 'None')
    expect(h.doc.animations[0].tracks[0]).toEqual({ kind: 'joint', joint: 'J1', dof: 'angle', keys: [{ t: 0, v: 0 }, { t: 2, v: Math.PI / 2 }], easing: 'linear', repeat: 'none' })
    expect(h.prints.at(-1)).toBe('Animation1: track 1 added: Revolute1 angle 0:0, 2:90 (linear).')
    await h.run('-ANIMATE', 'Track', 'animation1', 'Orbit', 'Keys', '0:0, 2:180', '', 'Loop')
    expect(h.doc.animations[0].tracks[1]).toMatchObject({ kind: 'orbit', keys: [{ t: 0, v: 0 }, { t: 2, v: Math.PI }], easing: 'linear', repeat: 'loop' })
    h.doc.saveNamedView({ name: 'Top', view: { target: [0, 0, 0], az: -Math.PI / 2, el: Math.PI / 2, radius: 100 } })
    h.doc.saveNamedView({ name: 'Side', view: { target: [0, 0, 0], az: 0, el: 0, radius: 100 } })
    await h.run('-ANIMATE', 'Track', '', 'Views', 'Side, Top', '', '')
    expect(h.doc.animations[0].tracks[2]).toMatchObject({ kind: 'views', views: [{ t: 0, view: 'Side' }, { t: 2, view: 'Top' }], easing: 'smooth' })
    await h.run('-ANIMATE', 'Track', '', 'Explode', '0', '0.5', 'Smooth', 'Pingpong')
    expect(h.doc.animations[0].tracks[3]).toMatchObject({ kind: 'explode', keys: [{ t: 0, v: 0 }, { t: 2, v: 0.5 }], repeat: 'pingpong' })
    rev = h.doc.revision
    h.prints.length = 0
    await h.run('-ANIMATE', '')
    expect(h.doc.revision).toBe(rev) // List no cambia el dibujo: no deja paso de deshacer
    expect(h.prints.slice(-5)).toEqual([
      'Animation1: 2 s at 10 fps, 4 track(s).',
      '  1. Revolute1 angle 0:0, 2:90 (linear)',
      '  2. Camera orbit 0:0, 2:180 (linear, loop)',
      '  3. Views 0:Side, 2:Top (smooth)',
      '  4. Explode 0:0, 2:0.5 (smooth, pingpong)',
    ])
  })

  it('valores inválidos se vuelven a pedir; sin uniones ni vistas no hay pista', async () => {
    const h = makeEngine()
    await h.run('-ANIMATE', 'Track')
    expect(h.prints.at(-1)).toBe('The drawing has no animations (-ANIMATE New creates one).')
    await h.run('-ANIMATE', 'New', 'Spin', '0', '700', '3', '0', '12.5', '12')
    expect(h.prints).toContain('Requires a duration between 0.1 and 600 seconds.')
    expect(h.prints).toContain('Requires a whole number of frames per second between 1 and 60.')
    expect(h.doc.animations[0]).toMatchObject({ name: 'Spin', duration: 3, fps: 12 })
    await h.run('-ANIMATE', 'New', 'spin', 'Other', '', '')
    expect(h.prints).toContain('An animation named "spin" already exists.')
    expect(h.doc.animations.map((a) => a.name)).toEqual(['Spin', 'Other'])
    await h.run('-ANIMATE', 'Track', 'Spin', 'Joint')
    expect(h.prints.at(-1)).toBe('No joints with an angle or an offset to animate (JOINT creates them).')
    await h.run('-ANIMATE', 'Track', 'Spin', 'Views')
    expect(h.prints.at(-1)).toBe('Needs at least two saved views (-VIEW Save).')
    await h.run('-ANIMATE', 'Track', 'Nope', 'Spin', 'Orbit', 'Keys', '0:x', '0:0 3:360', 'Linear', 'None')
    expect(h.prints).toContain('No animation named "Nope". Animations: Spin, Other.')
    expect(h.prints).toContain('Write keyframes as time:value pairs, e.g. 0:0, 2:90, 4:0 (time in seconds, not negative).')
    expect(h.doc.animations[0].tracks).toHaveLength(1)
  })

  it('Edit cambia nombre, duración y fps; DElete quita una pista o la animación', async () => {
    const h = makeEngine()
    await h.run('-ANIMATE', 'New', 'A', '', '')
    await h.run('-ANIMATE', 'New', 'B', '', '')
    await h.run('-ANIMATE', 'Edit', 'B', 'Name', 'a')
    expect(h.prints.at(-1)).toBe('An animation named "a" already exists.')
    await h.run('-ANIMATE', 'Edit', 'B', 'Name', 'C')
    await h.run('-ANIMATE', 'Edit', 'C', '', '6')
    await h.run('-ANIMATE', 'Edit', 'C', 'Fps', '30')
    expect(h.prints.at(-1)).toBe('C: 6 s at 30 fps.')
    expect(h.doc.animations.map((a) => [a.name, a.duration, a.fps])).toEqual([
      ['A', 4, 24],
      ['C', 6, 30],
    ])
    await h.run('-ANIMATE', 'Track', 'C', 'Orbit', '', '', '', '')
    await h.run('-ANIMATE', 'Track', 'C', 'Explode', '', '', '', '')
    await h.run('-ANIMATE', 'DElete', 'Track', 'C', '1')
    expect(h.doc.animations[1].tracks.map((t) => t.kind)).toEqual(['explode'])
    expect(h.prints.at(-1)).toBe('C: track 1 deleted.')
    await h.run('-ANIMATE', 'DElete', '', 'A')
    expect(h.doc.animations.map((a) => a.name)).toEqual(['C'])
  })

  it('Play y Time piden la vista previa al panel sin cambiar el dibujo; Stop Keep deja el último cuadro', async () => {
    const animatePreview = vi.fn()
    let last: { id: string; t: number } | null = null
    const { h, tip } = await hinge({ animatePreview, animateLast: () => last })
    await h.run('-ANIMATE', 'New', 'Open', '2', '10')
    const j = h.doc.joints[0]
    const deg = ((j.angle ?? 0) * 180) / Math.PI
    await h.run('-ANIMATE', 'Track', '', 'Joint', '', 'Angle', String(deg), String(deg + 90), 'Linear', 'None')
    const rev = h.doc.revision
    await h.run('-ANIMATE', 'Play', '')
    await h.run('-ANIMATE', 'Time', '', '3', '1')
    expect(h.prints).toContain('Requires a time between 0 and 2 seconds.')
    expect(animatePreview.mock.calls).toEqual([
      ['A1', null],
      ['A1', 1],
    ])
    expect(h.doc.revision).toBe(rev)
    expect(tip()).toEqual([80, 30, 10])
    await h.run('-ANIMATE', 'Stop', 'Keep')
    expect(h.prints.at(-1)).toBe('No animation frame has been shown (-ANIMATE Time shows one).')
    last = { id: 'A1', t: 2 }
    await h.run('-ANIMATE', 'Stop', '')
    expect(h.prints.at(-1)).toBe('Animation preview stopped: the parts and the camera are back.')
    expect(tip()).toEqual([80, 30, 10])
    await h.run('-ANIMATE', 'Stop', 'Keep')
    expect(h.prints.at(-1)).toBe('Open: the frame at 2 s is now the drawing (joint values and positions).')
    expect(tip()).toEqual([30, 80, 10]) // +90°
    expect(((h.doc.joints[0].angle ?? 0) * 180) / Math.PI).toBeCloseTo(deg + 90, 9)
  })

  it('ANIMATE abre el panel; sin ventana de dibujo, avisa', async () => {
    const animatePanel = vi.fn()
    await makeEngine({ animatePanel }).run('ANIM')
    expect(animatePanel).toHaveBeenCalledTimes(1)
    const h = makeEngine({ animatePanel: undefined, animatePreview: undefined })
    await h.run('ANIMATE')
    expect(h.prints.at(-1)).toBe('The animation panel needs the drawing window.')
    await h.run('-ANIMATE', 'New', '', '', '')
    await h.run('-ANIMATE', 'Play')
    expect(h.prints.at(-1)).toBe('Playing an animation needs the drawing window.')
    const n = makeEngine({ animateExport: undefined })
    await n.run('-ANIMATE', 'X')
    expect(n.prints.at(-1)).toBe('Exporting video needs the drawing window.')
  })

  it('eXport pide formato y tamaño (o el de la vista) y exporta después del comando, sin cambiar el dibujo', async () => {
    const animateExport = vi.fn()
    const h = makeEngine({ animateExport })
    await h.run('-ANIMATE', 'New', 'Spin', '2', '12')
    const rev = h.doc.revision
    await h.run('-ANIMATE', 'eXport', '', '', '')
    expect(h.prints.at(-1)).toBe('Exporting Spin as GIF (25 frames, view size): the ANIMATE panel shows the progress; any command cancels it.')
    await h.run('-ANIMATE', 'X', 'Spin', 'W', '0x5', '1280 x 721')
    expect(h.prints).toContain('Requires a size such as 1280x720 (2 to 4096 pixels per side) or View.')
    expect(h.prints.at(-1)).toBe('Exporting Spin as WEBM (25 frames, 1280×720): the ANIMATE panel shows the progress; any command cancels it.')
    await h.run('-ANIMATE', 'eXport', '', 'Gif', 'v')
    expect(animateExport.mock.calls).toEqual([
      ['A1', { format: 'gif', size: null }],
      ['A1', { format: 'webm', size: { width: 1280, height: 720 } }],
      ['A1', { format: 'gif', size: null }],
    ])
    expect(h.doc.revision).toBe(rev)
  })
})
