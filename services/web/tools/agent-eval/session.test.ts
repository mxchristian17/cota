import { describe, expect, it } from 'vitest'
import { AGENT_STORAGE } from '../../src/agent/storage'
import { DB_NAME, STORE } from '../../src/core/io/idb'
import { PREFS_KEY } from '../../src/core/ui/prefs'
import { chromeArgs, profileSeed } from './session'

describe('Sesión del navegador', () => {
  it('perfil temporal: ajustes, decisión de la key ya tomada, panel abierto y cuenta oculta', () => {
    const seed = profileSeed({ agent: { provider: 'gemini', model: 'm', mode: 'ask' }, key: 'k-123' }, 42)
    expect(JSON.parse(seed.local[AGENT_STORAGE.settings])).toEqual({ provider: 'gemini', model: 'm', baseUrl: '', mode: 'ask' })
    expect(JSON.parse(seed.local[AGENT_STORAGE.keyDecision])).toBe('remember')
    expect(JSON.parse(seed.local[PREFS_KEY])).toEqual({ agentOpen: true, hideAccount: true, savedAt: 42 })
    expect(seed.idb).toEqual({ db: DB_NAME, store: STORE, key: AGENT_STORAGE.keys, value: { gemini: 'k-123' } })
  })

  it('modo servidor: sin key en el navegador', () => {
    const seed = profileSeed({ agent: { provider: 'compatible', model: 'm', baseUrl: 'https://x/v4', mode: 'auto' } })
    expect(seed.idb).toBeUndefined()
    expect(JSON.parse(seed.local[AGENT_STORAGE.settings]).baseUrl).toBe('https://x/v4')
  })

  it('Chromium: kiosco a pantalla completa con grabación; sólo GL por software sin ella', () => {
    const headed = chromeArgs({ width: 2560, height: 1440 }, true)
    expect(headed).toEqual(expect.arrayContaining(['--kiosk', '--window-size=2560,1440', '--window-position=0,0', '--force-device-scale-factor=1', '--no-first-run']))
    const headless = chromeArgs({ width: 1920, height: 1080 }, false)
    expect(headless).toEqual(expect.arrayContaining(['--use-angle=swiftshader', '--disable-background-networking']))
    expect(headless).not.toContain('--kiosk')
  })
})
