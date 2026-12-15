import { describe, expect, it } from 'vitest'
import { DocumentModel } from './DocumentModel'
import { UndoPrefetch } from './undoPrefetch'
import type { Entity } from './types'

/** Un dibujo con líneas en el modelo, una malla, una imagen, un bloque y una hoja con entidades. */
function drawing(n = 300): DocumentModel {
  const d = DocumentModel.createDefault('x')
  for (let i = 0; i < n; i++) d.addEntity({ type: 'LINE', layer: d.firstLayerId, props: { start: [i, 0, 0], end: [i, 10, 0] } } as Omit<Entity, 'id'>)
  d.addEntity({ type: 'MESH3D', layer: d.firstLayerId, props: { vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], faces: [[0, 1, 2]] } } as Omit<Entity, 'id'>)
  d.addEntity({ type: 'IMAGE', layer: d.firstLayerId, props: { data: 'data:image/png;base64,AAAA', position: [0, 0, 0], width: 10, height: 10 } } as unknown as Omit<Entity, 'id'>)
  d.setBlock({ name: 'B', entities: [{ id: 'b1', type: 'CIRCLE', layer: '0', props: { center: [0, 0, 0], radius: 5 } } as Entity] })
  d.touch()
  return d
}

/** Pasos chicos: un reloj que avanza 1 ms por consulta (cada 64 entidades). */
const ticks = () => {
  let t = 0
  return () => (t += 1)
}

describe('copia para deshacer preparada', () => {
  it('de a tramos da lo mismo que toJSON, y la copia no comparte nada que se edite en el lugar', () => {
    const d = drawing()
    const p = new UndoPrefetch(d)
    const clock = ticks()
    let steps = 0
    while (!p.step(2, clock)) steps++
    expect(steps).toBeGreaterThan(0)
    expect(p.ready).toBe(true)
    const copy = p.take()!
    expect(copy).toEqual(d.toJSON())
    // Las mallas y las imágenes comparten sus datos pesados, como toJSON; el resto es propio.
    const mesh = (copy.entities.find((e) => e.type === 'MESH3D')!.props as { vertices: unknown }).vertices
    expect(mesh).toBe((d.entities.find((e) => e.type === 'MESH3D')!.props as { vertices: unknown }).vertices)
    const line = d.entities[0] as Entity & { props: { start: number[] } }
    line.props.start[0] = 99
    expect((copy.entities[0].props as { start: number[] }).start[0]).toBe(0)
    expect(p.take()).toBeNull() // se entregó: no queda nada preparado
  })

  it('a medias, take completa lo que falta', () => {
    const d = drawing()
    const p = new UndoPrefetch(d)
    expect(p.step(1, ticks())).toBe(false)
    expect(p.take()).toEqual(d.toJSON())
  })

  it('no vale si el dibujo cambió o se reemplazó una entidad sin avisar', () => {
    const d = drawing()
    const p = new UndoPrefetch(d)
    p.step(Infinity)
    d.addEntity({ type: 'LINE', layer: d.firstLayerId, props: { start: [0, 0, 0], end: [1, 1, 0] } } as Omit<Entity, 'id'>)
    expect(p.take()).toBeNull()

    p.step(Infinity)
    const list = d.liveData.entities
    list[3] = { ...list[3] } // reemplazo sin `touch`
    expect(p.take()).toBeNull()
  })

  it('las capas y variables se copian al tomarla (pueden cambiar sin contar cambio)', () => {
    const d = drawing()
    const p = new UndoPrefetch(d)
    p.step(Infinity)
    d.liveData.layers[0].color = '#123456'
    const copy = p.take()!
    expect(copy.layers[0].color).toBe('#123456')
    expect(copy).toEqual(d.toJSON())
  })

  it('una copia que no se usó sirve para la próxima si el dibujo no cambió', () => {
    const d = drawing()
    const p = new UndoPrefetch(d)
    const copy = d.toJSON()
    p.giveBack(copy, d.revision)
    expect(p.ready).toBe(true)
    const again = p.take()!
    expect(again).toEqual(d.toJSON())
    expect(again.entities[0]).toBe(copy.entities[0]) // las mismas copias de las entidades

    p.giveBack(d.toJSON(), d.revision - 1) // de otro estado: no sirve
    expect(p.take()).toBeNull()
  })
})
