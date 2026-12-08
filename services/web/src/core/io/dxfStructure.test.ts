import { describe, expect, it } from 'vitest'
import { Handles, ownedRecords } from './dxfStructure'
import { dxfHandleIssues } from '../../test/dxfHandles'

describe('estructura R2000 del DXF', () => {
  it('cada record recibe handle y dueño; los ATTRIB, VERTEX y SEQEND son de su INSERT o POLYLINE', () => {
    const body = ['0', 'LINE', '8', '0', '0', 'INSERT', '66', '1', '2', 'B', '0', 'ATTRIB', '1', 'x', '0', 'SEQEND', '0', 'POLYLINE', '70', '64', '0', 'VERTEX', '0', 'SEQEND', '0', 'CIRCLE'].join('\n') + '\n'
    const out = ownedRecords(body, '1F', new Handles(0x100), { paper: true }).split('\n')
    const recs: Array<{ type: string; h: string; owner: string; paper: boolean }> = []
    for (let i = 0; i + 1 < out.length; i += 2) {
      if (out[i] === '0') recs.push({ type: out[i + 1], h: out[i + 3], owner: out[i + 5], paper: out[i + 6] === '67' && out[i + 7] === '1' })
    }
    const own = Object.fromEntries(recs.map((r) => [r.h, r.type]))
    expect(recs.map((r) => `${r.type}>${own[r.owner] ?? r.owner}`)).toEqual(['LINE>1F', 'INSERT>1F', 'ATTRIB>INSERT', 'SEQEND>INSERT', 'POLYLINE>1F', 'VERTEX>POLYLINE', 'SEQEND>POLYLINE', 'CIRCLE>1F'])
    expect(recs.every((r) => r.paper)).toBe(true)
    expect(new Set(recs.map((r) => r.h)).size).toBe(recs.length)
  })

  it('el validador de los tests encuentra repetidos, dueños inexistentes y un $HANDSEED bajo', () => {
    const bad = ['0', 'SECTION', '2', 'HEADER', '9', '$HANDSEED', '5', '20', '0', 'ENDSEC', '0', 'LINE', '5', '30', '330', '99', '0', 'CIRCLE', '5', '30'].join('\n') + '\n'
    expect(dxfHandleIssues(bad)).toEqual(['handle 30 ≥ $HANDSEED', 'handle 30 repetido (CIRCLE)', '330 → 99 no existe'])
  })
})
