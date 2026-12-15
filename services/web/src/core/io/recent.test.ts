import { describe, expect, it } from 'vitest'
import type { FsDirHandle } from './fileSystem'
import { RECENT_MAX, forgetRecent, recentWhen, recentWhere, rememberRecent, validRecent, type RecentEntry } from './recent'

const dir = (name: string, same?: (o: FsDirHandle) => boolean): FsDirHandle =>
  ({
    kind: 'directory',
    name,
    getDirectoryHandle: async () => dir(name),
    getFileHandle: async () => {
      throw new Error('no')
    },
    values: async function* () {},
    ...(same ? { isSameEntry: async (o: FsDirHandle) => same(o) } : {}),
  }) as FsDirHandle

const A = dir('Obras')
const B = dir('Otros')
const f = (path: string, at: string, d = A): RecentEntry => ({ kind: 'folder', path, name: path.replace(/^.*\//, '').replace(/\.[^.]+$/, ''), dir: d, dirName: d.name, at })
const c = (id: string, at: string): RecentEntry => ({ kind: 'cloud', id, name: id, folder: '', at })

describe('dibujos recientes', () => {
  it('el último arriba, sin repetidos (misma ruta sin distinguir mayúsculas y misma carpeta) y con un máximo', async () => {
    let list: RecentEntry[] = []
    list = await rememberRecent(list, f('a.cota', '2026-12-15T10:00:00Z'))
    list = await rememberRecent(list, f('planos/b.cota', '2026-12-15T11:00:00Z'))
    list = await rememberRecent(list, c('doc1', '2026-12-15T12:00:00Z'))
    list = await rememberRecent(list, f('A.cota', '2026-12-15T13:00:00Z'))
    expect(list.map((e) => (e.kind === 'cloud' ? e.id : e.path))).toEqual(['A.cota', 'doc1', 'planos/b.cota'])
    // Mismo nombre en otra carpeta de trabajo: es otro dibujo.
    list = await rememberRecent(list, f('a.cota', '2026-12-15T14:00:00Z', B))
    expect(list).toHaveLength(4)
    for (let i = 0; i < 20; i++) list = await rememberRecent(list, c(`n${i}`, `2026-12-16T${String(i).padStart(2, '0')}:00:00Z`))
    expect(list).toHaveLength(RECENT_MAX)
    expect(list[0]).toMatchObject({ id: 'n19' })
  })

  it('la misma carpeta se reconoce con isSameEntry aunque el handle sea otro objeto', async () => {
    const real = dir('Obras', (o) => o.name === 'Obras')
    const again = dir('Obras', (o) => o.name === 'Obras')
    const list = await rememberRecent([f('a.cota', '2026-12-15T10:00:00Z', real)], f('a.cota', '2026-12-15T11:00:00Z', again))
    expect(list).toHaveLength(1)
    expect(list[0].at).toBe('2026-12-15T11:00:00Z')
  })

  it('forgetRecent saca el que ya no está; validRecent descarta lo mal formado y ordena por fecha', async () => {
    const list = [f('a.cota', '2026-12-15T10:00:00Z'), c('x', '2026-12-15T12:00:00Z')]
    expect(await forgetRecent(list, f('A.COTA', ''))).toEqual([list[1]])
    expect(validRecent([list[0], { kind: 'folder', path: 'z.cota' }, null, 3, list[1]])).toEqual([list[1], list[0]])
    expect(validRecent('nada')).toEqual([])
  })

  it('dónde y cuándo', () => {
    expect(recentWhere(f('planos/b.cota', ''))).toBe('Obras/planos')
    expect(recentWhere(f('a.cota', ''))).toBe('Obras')
    expect(recentWhere({ kind: 'cloud', id: '1', name: 'p', folder: 'obra', at: '' })).toBe('Cloud/obra')
    const now = new Date(2026, 11, 15, 18, 0)
    expect(recentWhen(new Date(2026, 11, 15, 14, 30).toISOString(), now)).toBe('today 14:30')
    expect(recentWhen(new Date(2026, 11, 14, 9, 5).toISOString(), now)).toBe('yesterday 09:05')
    expect(recentWhen(new Date(2026, 11, 11, 8, 0).toISOString(), now)).toBe('Fri 08:00')
    expect(recentWhen(new Date(2026, 2, 12, 8, 0).toISOString(), now)).toBe('12/03/2026')
    expect(recentWhen('no es fecha', now)).toBe('')
  })
})
