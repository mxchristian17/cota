import { beforeEach, describe, expect, it, vi } from 'vitest'
import '../render/csg'
import { makeEngine } from '../test/engineHarness'
import { parseScript } from '../core/commands/script'
import type { Entity } from '../core/document/types'
import { faceMaterials, ownFaceMappings } from '../core/editing/faceLooks'
import { frameOf } from '../core/materials/mapping'
import { evalHost } from './eval/harness'
import { askFirst } from './loop'
import { SCENE_TOOLS, sceneProposal } from './sceneTools'
import { runTool, type AgentHost } from './tools'
import { sceneState, spaceTypes, summarizeTurn, summaryLines } from './turns'

/** Herramientas de escena, materiales y animación del agente, sobre el motor de tests. */
const h = makeEngine()
let host: AgentHost
let undone: () => number
const run = (tool: string, args: Record<string, unknown>) => runTool(host, tool, args)
const setup = () => h.doc.renderSetup

beforeEach(async () => {
  const clean = makeEngine().doc.toJSON()
  h.doc.load(clean)
  await h.engine.runScript(parseScript('-LAYER Make Doors ""\nBOX 0,0,0 600,20,0 700\n-LAYER Make Body ""\nBOX 0,20,0 600,420,0 700\nLINE 0,0 10,0 ""'), { finish: 'cancel' })
  const e = evalHost(h)
  host = e.host
  const seed = h.doc.toJSON()
  undone = () => {
    const r = e.undoAll(seed)
    expect(r.restoresSeed).toBe(true)
    return r.steps
  }
  host.environment = async (source) => (source === 'interior' ? { id: '', name: 'Interior', source, width: 2, height: 1, color: 'data:image/jpeg;base64,AA', gain: 'data:image/png;base64,AA', stops: 2, light: [90, 20] } : null)
})

describe('edit_render_scene', () => {
  it('luz, cámara y luces en un solo paso de deshacer', async () => {
    const r = await run('edit_render_scene', {
      settings: { lighting: 'sun', sunElevation: 20 },
      cameras: [{ name: 'Left', frame: { azimuth: 270, elevation: 10 }, focalLength: 35 }],
      lights: [{ kind: 'spot', position: [0, -2000, 2000], color: 'red' }],
    })
    expect(r.isError).toBeFalsy()
    const s = setup()
    const cam = s.cameras[0]
    expect([s.lighting, s.sunElevation, s.activeCamera, cam.name, cam.focalLength]).toEqual(['sun', 20, cam.id, 'Left', 35])
    // Desde la izquierda (−X), un poco arriba, y mirando el centro del mueble.
    expect(cam.position[0]).toBeLessThan(-300)
    expect(cam.position[2]).toBeGreaterThan(cam.target[2])
    expect(cam.target.map(Math.round)).toEqual([300, 210, 350])
    expect(s.lights[0]).toMatchObject({ kind: 'spot', color: '#ff0000', target: [300, 210, 350] })
    expect(undone()).toBe(1)
  })

  it('cambia y borra por nombre; lo que no se puede se dice y el resto se aplica', async () => {
    await run('edit_render_scene', { cameras: [{ name: 'A', position: [0, -900, 300], target: [0, 0, 300] }, { name: 'B', position: [0, 900, 300], target: [0, 0, 300] }] })
    const r = await run('edit_render_scene', { settings: { sunElevation: 900, envIntensity: 2, lighting: 'fog' }, cameras: [{ id: 'a', fStop: 2.8, active: true }, { id: 'b', remove: true }, { id: 'zz', fStop: 1 }] })
    expect(r.isError).toBe(true)
    expect(r.text).toContain('sunElevation must be a number from')
    expect(r.text).toContain('lighting must be one of')
    expect(r.text).toContain('there is no camera ⟦zz⟧')
    const s = setup()
    expect([s.envIntensity, s.cameras.map((c) => [c.name, c.fStop, c.id === s.activeCamera])]).toEqual([2, [['A', 2.8, true]]])
  })

  it('un entorno incluido se guarda en el dibujo y se gira para que la luz venga de donde se pide', async () => {
    const r = await run('edit_render_scene', { environment: 'interior', environmentLightFrom: 270 })
    expect(r.text).toContain('strongest light comes from azimuth 270')
    expect([setup().lighting, h.doc.environments.length]).toEqual(['image', 1])
    expect((await run('edit_render_scene', { environment: 'garden' })).text).toContain('could not be loaded')
    expect((await run('edit_render_scene', { environment: 'moon' })).text).toContain('Only the user can load')
    // El suelo de la foto necesita una foto.
    expect((await run('edit_render_scene', { settings: { lighting: 'studio', backdrop: 'ground' } })).isError).toBe(true)
  })

  it('una clave mal escrita no aplica nada', async () => {
    const r = await run('edit_render_scene', { settings: { lighting: 'sun' }, cameras: [{ aperture: 2 }] })
    expect(r.text).toContain('Nothing was changed: cameras[0].aperture is not known')
    expect(setup().lighting).toBe('studio')
    expect(undone()).toBe(0)
  })
})

describe('edit_materials', () => {
  const doors = () => h.doc.layers.find((l) => l.name === 'Doors')!
  const named = (id: string | undefined) => h.doc.materials.find((m) => m.id === id)

  it('buscar no cambia nada ni pide permiso', async () => {
    const r = await run('edit_materials', { search: { text: 'walnut' } })
    expect(r.text).toContain('Walnut melamine')
    expect((await run('edit_materials', { search: { text: 'unobtainium' } })).text).toContain('Families: Wood')
    expect(undone()).toBe(0)
    expect(sceneProposal('edit_materials', { search: { text: 'x' } })).toBeNull()
  })

  it('crear, editar, asignar a capas y objetos y guardar en una biblioteca: un paso', async () => {
    const [a, b] = h.doc.modelEntities
    const r = await run('edit_materials', {
      create: [{ name: 'Green', from: 'Satin green', params: { color: '#2f5d46', roughness: 0.3 } }],
      assign: [{ material: 'Green', layers: ['doors'] }, { material: 'Walnut melamine', ids: [b.id] }],
      libraries: [{ name: 'Mine', save: ['Green'] }],
    })
    expect(r.isError).toBeFalsy()
    expect(named(doors().material)).toMatchObject({ name: 'Green', color: '#2f5d46', roughness: 0.3 })
    expect(named(h.doc.getEntity(b.id)!.material)!.name).toBe('Walnut melamine')
    expect(h.doc.getEntity(a.id)!.material).toBeUndefined()
    expect(r.touched).toEqual([b.id])
    expect(h.doc.libraries[0].materials.map((m) => m.name)).toEqual(['Green'])
    expect(undone()).toBe(1)
  })

  it('lo que se pide a mano manda sobre lo que trae una textura; los errores no frenan lo demás', async () => {
    await run('edit_materials', { create: [{ name: 'M', maps: { color: 'wood' }, params: { color: 'red', roughness: 0.2 } }] })
    expect(named('MAT1') ?? h.doc.materials[0]).toMatchObject({ color: '#ff0000', roughness: 0.2, maps: { color: { proc: 'wood' } } })
    const line = h.doc.modelEntities.find((e) => e.type === 'LINE')!
    const r = await run('edit_materials', { edit: [{ id: 'M', params: { roughness: 7, shiny: 1 }, maps: { color: null, bump: { image: 'nope' } } }], assign: [{ material: 'M', ids: [line.id, 'e999'] }, { material: 'nope', all: true }] })
    expect(r.isError).toBe(true)
    for (const t of ['roughness must be a number from 0 to 1', 'shiny is not a material parameter', 'there is no image', 'not found: e999', `not ${line.id}`, 'there is no material ⟦nope⟧']) expect(r.text).toContain(t)
    expect(h.doc.materials[0].maps?.color).toBeUndefined()
  })

  it('quitar, avisar de los propios que tapan al de la capa y limpiar los que no se usan', async () => {
    const door = h.doc.modelEntities.find((e) => e.layer === doors().id)!
    await run('edit_materials', { assign: [{ material: 'White melamine', ids: [door.id] }] })
    expect((await run('edit_materials', { assign: [{ material: 'Walnut melamine', layers: ['Doors'] }] })).text).toContain('keep their own material')
    await run('edit_materials', { assign: [{ material: null, ids: [door.id] }], purge: true })
    expect(h.doc.getEntity(door.id)!.material).toBeUndefined()
    expect(h.doc.materials.map((m) => m.name)).toEqual(['Walnut melamine'])
  })

  const solid = (id: string) => (h.doc.getEntity(id) as Entity & { type: 'SOLID3D' }).props
  const box = () => h.doc.modelEntities.filter((e) => e.type === 'SOLID3D')[1].id

  it('un material sólo en unas caras: por dirección, por forma y por un punto', async () => {
    const id = box()
    const r = await run('edit_materials', { assign: [{ material: 'Walnut melamine', ids: [id] }, { material: 'White melamine', ids: [id], faces: ['+z', '300,20,350'] }] })
    expect(r.isError).toBeFalsy()
    expect(r.text).toContain('2 face(s) of 1 object(s)')
    expect(r.touched).toEqual([id])
    expect([...faceMaterials(solid(id)).values()].map((m) => named(m)!.name)).toEqual(['White melamine', 'White melamine'])
    expect(named(h.doc.getEntity(id)!.material)!.name).toBe('Walnut melamine')
    expect((await run('get_render_scene', {})).text).toContain(`faces of ${id}`)
    await run('edit_materials', { assign: [{ material: null, ids: [id], faces: ['flat'] }] })
    expect(faceMaterials(solid(id)).size).toBe(0)
    expect(undone()).toBe(2)
  })

  it('mapeo de un objeto y de una cara; lo que no se dice queda y reset lo saca', async () => {
    const id = box()
    expect((await run('edit_materials', { map: [{ ids: [id], type: 'cylinder', facing: '-X', repeats: [4, 2], flatEnds: true }, { ids: [id], faces: ['+Z'], type: 'planar', size: [100, 50], repeats: [1, 1], center: [10, 30, 700], rotation: 30 }] })).isError).toBeFalsy()
    expect(solid(id).mapping).toMatchObject({ kind: 'cylinder', copies: [4, 2], caps: true })
    const [face] = ownFaceMappings(solid(id)).values()
    const f = frameOf(face.box!)
    expect([face.kind, face.rotation, f.at.map(Math.round), f.half.slice(0, 2).map(Math.round)]).toEqual(['planar', 30, [10, 30, 700], [50, 25]])
    await run('edit_materials', { map: [{ ids: [id], repeats: null }] })
    expect(solid(id).mapping).toMatchObject({ kind: 'cylinder', caps: true })
    expect(solid(id).mapping!.copies).toBeUndefined()
    expect((await run('get_render_scene', {})).text).toContain(`Own mapping of the texture: ${id} cylinder + 1 face(s)`)
    await run('edit_materials', { map: [{ ids: [id], reset: true }, { ids: [id], faces: ['+Z'], reset: true }] })
    expect([solid(id).mapping, ownFaceMappings(solid(id)).size]).toEqual([undefined, 0])
    expect(undone()).toBe(3)
  })

  it('caras y mapeos que no se pueden: se dice por qué y no cambia nada', async () => {
    const id = box()
    const before = JSON.stringify(solid(id))
    for (const [args, why] of [
      [{ assign: [{ material: 'White melamine', ids: [id], faces: ['top'] }] }, 'faces takes flat, round, holes'],
      [{ assign: [{ material: 'White melamine', ids: [id], faces: ['round'] }] }, 'has no face like that (it has 6)'],
      [{ assign: [{ material: 'White melamine', layers: ['Doors'], faces: ['+Z'] }] }, 'not with layers'],
      [{ map: [{ type: 'box' }] }, 'map needs ids'],
      [{ map: [{ ids: [id], type: 'cube' }] }, 'type must be one of'],
      [{ map: [{ ids: [id], facing: 'X' }] }, 'need a type with a place'],
      [{ map: [{ ids: [id], type: 'box', facing: 'up' }] }, 'facing must be X, Y, Z'],
      [{ map: [{ ids: [id], type: 'box', repeats: [0, 1] }] }, 'repeats are two numbers'],
      [{ map: [{ ids: [id], type: 'box', size: [-1] }] }, 'size is a list of positive numbers'],
      [{ map: [{ ids: [id], repeats: [2, 2] }] }, 'auto goes at real size'],
    ] as const) {
      const r = await run('edit_materials', args)
      expect([r.isError, r.text.includes(why) || r.text]).toEqual([true, true])
    }
    expect(JSON.stringify(solid(id))).toBe(before)
  })
})

describe('edit_animation', () => {
  it('crea con sus cuadros, la duración sale del último y se cambia por número de pista', async () => {
    const r = await run('edit_animation', { name: 'Day', tracks: [{ kind: 'sun', keys: '0:90/10, 7:240/35' }, { kind: 'orbit', keys: '0:0, 7:360' }] })
    expect(r.isError).toBeFalsy()
    expect([h.doc.animations[0].duration, h.doc.animations[0].tracks.length, setup().lighting]).toEqual([7, 2, 'sun'])
    await run('edit_animation', { animation: 'day', fps: 24, tracks: [{ track: 1, remove: true }, { track: 2, keys: '0:0, 7:180', easing: 'linear' }], output: { format: 'gif' } })
    expect(h.doc.animations[0]).toMatchObject({ fps: 24, tracks: [{ kind: 'orbit', easing: 'linear' }] })
    expect(setup().animFormat).toBe('gif')
    await run('edit_animation', { animation: 'Day', remove: true })
    expect(h.doc.animations).toEqual([])
    expect(undone()).toBe(3)
  })

  it('dice qué falta: cámaras, uniones, cuadros mal escritos', async () => {
    const r = await run('edit_animation', { name: 'X', duration: 5, tracks: [{ kind: 'camera' }, { kind: 'joint', joint: 'hinge' }, { kind: 'orbit', keys: 'abc' }, { track: 4 }] })
    expect(r.isError).toBe(true)
    for (const t of ['needs two cameras', 'there is no joint ⟦hinge⟧', 'new orbit track:', 'there is no track 4']) expect(r.text).toContain(t)
    expect((await run('edit_animation', { animation: 'none', remove: true })).isError).toBe(true)
  })
})

describe('la escena, el permiso y el resumen', () => {
  it('get_render_scene cuenta luz, cámaras, materiales con quién los usa y piezas sin material', async () => {
    await run('edit_materials', { assign: [{ material: 'Walnut melamine', layers: ['Doors'] }] })
    const { text } = await run('get_render_scene', {})
    for (const t of ['Lighting: studio', 'Cameras: none', 'Walnut melamine', 'layers ⟦Doors⟧', 'Objects without a material (they render with their color): 1', 'Animations: none']) expect(text).toContain(t)
  })

  it('los cambios piden permiso en Ask; en Auto, sólo la imagen final; con argumentos malos no se pregunta', async () => {
    const approve = vi.fn(async () => false)
    const ask = (tool: string, args: Record<string, unknown>, mode: 'ask' | 'auto') => askFirst(tool, args, mode, host, approve)
    expect(await ask('edit_render_scene', { settings: { lighting: 'sun' } }, 'auto')).toBeNull()
    expect(await ask('render_preview', {}, 'ask')).toBeNull()
    expect(await ask('get_render_scene', {}, 'ask')).toBeNull()
    expect(await ask('edit_animation', { tracks: 'x' }, 'ask')).toBeNull()
    expect(approve).not.toHaveBeenCalled()
    expect(await ask('edit_render_scene', { settings: { lighting: 'sun' } }, 'ask')).toContain('rejected')
    expect(approve).toHaveBeenLastCalledWith('settings: lighting sun', expect.objectContaining({ title: 'Change the render scene?' }))
    expect(await ask('render_image', {}, 'auto')).toContain('rejected')
  })

  it('sin gráficos, las imágenes lo dicen; con una animación en marcha, el dibujo no cambia', async () => {
    expect((await run('render_preview', {})).text).toContain('not available here')
    host.locked = () => 'busy'
    expect(await run('edit_render_scene', { settings: { lighting: 'sun' } })).toEqual({ text: 'busy', isError: true })
    expect(await run('run_commands', { script: 'LINE 0,0 1,1 ""' })).toEqual({ text: 'busy', isError: true })
    expect((await run('get_render_scene', {})).text).toContain('Lighting: studio')
  })

  it('la tarjeta del turno cuenta los cambios de la escena', async () => {
    const [before, scene] = [spaceTypes(h.doc), sceneState(h.doc)]
    await run('edit_render_scene', { settings: { lighting: 'night' } })
    await run('edit_materials', { assign: [{ material: 'Walnut melamine', layers: ['Doors'] }] })
    expect(summaryLines(summarizeTurn(h.doc, before, [], [], { calls: 1, input: 0, output: 0 }, 1, scene))).toEqual(['Changed the render scene, materials'])
  })

  it('las descripciones de las herramientas entran en un catálogo chico', () => {
    expect(JSON.stringify(SCENE_TOOLS).length).toBeLessThan(9000)
  })
})
