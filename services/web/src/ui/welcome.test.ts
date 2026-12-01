import { describe, expect, it } from 'vitest'
import { exampleUrl, markWelcomeSeen, shouldShowWelcome, welcomeSeen, WELCOME_SEEN_KEY, type WelcomeContext } from './welcome'

const base: WelcomeContext = { search: '', hash: '', webdriver: false, phone: false, seen: false, hasContent: false }

describe('shouldShowWelcome', () => {
  it('se muestra la primera vez en un dibujo vacío', () => {
    expect(shouldShowWelcome(base)).toBe(true)
  })

  it('no se muestra si ya se cerró, si el dibujo tiene objetos o con un lote compartido', () => {
    expect(shouldShowWelcome({ ...base, seen: true })).toBe(false)
    expect(shouldShowWelcome({ ...base, hasContent: true })).toBe(false)
    expect(shouldShowWelcome({ ...base, hash: '#script=TElORQ' })).toBe(false)
  })

  it('no se muestra en tests ni en el celular', () => {
    expect(shouldShowWelcome({ ...base, webdriver: true })).toBe(false)
    expect(shouldShowWelcome({ ...base, phone: true })).toBe(false)
  })

  it('?welcome=1 la fuerza, salvo en el celular', () => {
    const forced = { ...base, search: '?welcome=1', webdriver: true, seen: true, hasContent: true }
    expect(shouldShowWelcome(forced)).toBe(true)
    expect(shouldShowWelcome({ ...forced, phone: true })).toBe(false)
    expect(shouldShowWelcome({ ...base, search: '?welcome=0', seen: true })).toBe(false)
  })
})

describe('welcomeSeen / markWelcomeSeen', () => {
  it('recuerda que se cerró', () => {
    const data = new Map<string, string>()
    const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) }
    expect(welcomeSeen(storage)).toBe(false)
    markWelcomeSeen(storage)
    expect(data.get(WELCOME_SEEN_KEY)).toBe('1')
    expect(welcomeSeen(storage)).toBe(true)
  })

  it('sin almacenamiento no falla', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    }
    expect(welcomeSeen(broken)).toBe(false)
    expect(() => markWelcomeSeen(broken)).not.toThrow()
    expect(welcomeSeen(undefined)).toBe(false)
  })
})

describe('exampleUrl', () => {
  it('cuelga de la base del sitio', () => {
    expect(exampleUrl('freno-disco.cota', '/')).toBe('/examples/freno-disco.cota')
    expect(exampleUrl('freno-disco.cota', '/cota/')).toBe('/cota/examples/freno-disco.cota')
    expect(exampleUrl('a b.cota', '/cota')).toBe('/cota/examples/a%20b.cota')
  })
})
