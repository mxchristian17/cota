import { describe, expect, it } from 'vitest'
import type { SolidProps } from '../core/document/types'
import { exactWait, viewKernelKey } from './csg'

const box: SolidProps = { op: 'BOX', origin: [0, 0, 0], width: 10, depth: 10, height: 10 }
const tree: SolidProps = { op: 'SUBTRACT', operands: [box, { op: 'CYLINDER', base: [5, 5, -1], radius: 2, height: 12, segments: 32 }] }
const brep = {
  op: 'BREP',
  ref: 'r1',
  box: [
    [0, 0, 0],
    [1, 1, 1],
  ],
} as unknown as SolidProps

describe('exactWait: qué resultado del núcleo espera cada uso', () => {
  it('una vista espera también a los árboles (si no, salía la malla de la CSG)', () => {
    expect(exactWait(tree, 'view')).toEqual({ key: JSON.stringify(tree), fine: false })
  })
  it('una pieza importada sola, en una vista, espera el teselado fino', () => {
    expect(exactWait(brep, 'view')).toEqual({ key: viewKernelKey(brep), fine: true })
  })
  it('una vista no espera a las hojas que la malla ya resuelve igual', () => {
    expect(exactWait(box, 'view')).toBeNull()
  })
  it('MASSPROP espera a todo, sin el fino', () => {
    expect(exactWait(box, 'mass')).toEqual({ key: JSON.stringify(box), fine: false })
    expect(exactWait(brep, 'mass')).toEqual({ key: JSON.stringify(brep), fine: false })
  })
  it('un cuadro de video espera lo mismo que dibuja la pantalla: el árbol, no la hoja ni la pieza sin convertir', () => {
    expect(exactWait(tree, 'screen')).toEqual({ key: JSON.stringify(tree), fine: false })
    expect(exactWait(box, 'screen')).toBeNull()
    expect(exactWait(brep, 'screen')).toBeNull()
  })
})
