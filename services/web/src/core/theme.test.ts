import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { BUILTIN_THEMES, contrast, copyTheme, DEFAULT_THEME, editTheme, freeName, mix, normalizeTheme, normalizeThemes, readThemeFile, textReadable, themeFile, uiTokens, type Theme } from './theme'

const SRC = new URL('..', import.meta.url).pathname
const css = readFileSync(join(SRC, 'styles.css'), 'utf8')
const root = /^:root \{([\s\S]*?)^\}/m.exec(css)![1]
/** Las variables de color de la hoja de estilos (el tema oficial). */
const official = Object.fromEntries([...root.matchAll(/(--[\w-]+): (#[0-9a-f]{6}|rgba\([^)]+\));/g)].map((m) => [m[1], m[2]]))
const tokensOf = (t: Theme): Record<string, string> => ({ ...official, ...uiTokens(t) })
const old = { background: '#1e1e1e', gridMajor: '#444444', gridMinor: '#2a2a2a', crosshairColor: '#e6e6e6', crosshairSize: 14 }

describe('normalizeTheme', () => {
  it('sin datos, o con basura, da el tema oficial', () => {
    for (const x of [undefined, null, {}, 'nope', 3]) expect(normalizeTheme(x)).toEqual(DEFAULT_THEME)
  })

  it('lo guardado antes de los temas: los colores de fábrica son el oficial y los cambiados, un tema propio', () => {
    expect(normalizeTheme({ ...old, crosshairSize: 22 })).toEqual({ ...DEFAULT_THEME, crosshairSize: 22 })
    const t = normalizeTheme({ ...old, background: '#123456', gridMajor: 'red' })
    expect(t).toMatchObject({ name: 'My colors', background: '#123456', gridMajor: '#444444', surface: DEFAULT_THEME.surface })
    expect(normalizeThemes(undefined, t)).toEqual([t])
  })

  it('el tamaño del cursor queda entre 1 y 60', () => {
    expect([200, 0, 22].map((crosshairSize) => normalizeTheme({ crosshairSize }).crosshairSize)).toEqual([60, 14, 22])
  })

  it('un tema listo no se puede guardar cambiado', () => {
    expect(normalizeTheme({ ...BUILTIN_THEMES[1], background: '#ff0000' })).toEqual(BUILTIN_THEMES[1])
  })
})

describe('temas propios', () => {
  it('cambiar un color de uno listo crea uno propio; el siguiente cambio lo edita', () => {
    const a = editTheme(DEFAULT_THEME, [], { background: '#101010' })
    expect(a.theme).toMatchObject({ name: 'My colors', background: '#101010', accent: DEFAULT_THEME.accent })
    const b = editTheme(a.theme, a.themes, { accent: '#ff0000' })
    expect(b.themes).toEqual([b.theme])
    expect(b.theme).toMatchObject({ id: a.theme.id, background: '#101010', accent: '#ff0000' })
  })

  it('el tamaño del cursor no crea un tema', () => {
    expect(editTheme(DEFAULT_THEME, [], { crosshairSize: 30 })).toEqual({ theme: { ...DEFAULT_THEME, crosshairSize: 30 }, themes: [] })
  })

  it('los nombres no se repiten, tampoco con los listos', () => {
    const one = copyTheme(BUILTIN_THEMES[1], [])
    expect([one.name, copyTheme(BUILTIN_THEMES[1], [one]).name, freeName('  a \n b ', [])]).toEqual(['Light 2', 'Light 3', 'a b'])
  })

  it('exportar e importar devuelve el mismo tema; un archivo que no lo es, nada', () => {
    const t = { ...copyTheme(BUILTIN_THEMES[3], []), name: 'Obra' }
    expect({ ...readThemeFile(themeFile(t), [])!, id: t.id }).toEqual(t)
    for (const bad of ['', '[]', 'null', '{"format":"cota-theme"}', themeFile(t).replace('#ffff00', 'url(x)')]) expect(readThemeFile(bad, [])).toBeNull()
  })
})

describe('colores de la interfaz', () => {
  it('el oficial usa la hoja de estilos sin cambiar nada, y los demás cambian todas sus variables de color', () => {
    expect(uiTokens(DEFAULT_THEME)).toEqual({})
    const all = Object.keys(official).filter((k) => k !== '--c-backdrop').sort()
    expect(Object.keys(uiTokens(BUILTIN_THEMES[1])).sort()).toEqual(all)
  })

  for (const t of BUILTIN_THEMES) {
    it(`${t.name}: los textos se leen (4,5:1) y los controles se ven (3:1) sobre todos los fondos`, () => {
      const c = tokensOf(t)
      const bad: string[] = []
      const check = (fg: string, bgs: string[], min: number) => {
        for (const bg of bgs) if (contrast(c[fg], c[bg]) < min) bad.push(`${fg} sobre ${bg}: ${contrast(c[fg], c[bg]).toFixed(2)}`)
      }
      const surfaces = ['--c-sunken', '--c-ground', '--c-shell', '--c-raised', '--c-hover']
      for (const fg of ['--c-text', '--c-text-2', '--c-text-3', '--c-ink-text']) check(fg, surfaces, 4.5)
      for (const fg of ['--c-warn', '--c-danger', '--c-ok']) check(fg, surfaces.slice(0, 4), 4.5)
      for (const fg of ['--c-focus', '--c-stake', '--icon-accent']) check(fg, ['--c-shell', '--c-raised', '--c-hover'], 3)
      check('--c-on-ink', ['--c-ink', '--c-ink-hover', '--c-ink-press'], 4.5)
      check('--c-danger-text', ['--c-danger-soft'], 4.5)
      expect(bad).toEqual([])
      // El cursor se ve sobre el dibujo.
      expect(contrast(t.crosshairColor, t.background)).toBeGreaterThan(7)
    })
  }

  it('un tema propio cualquiera también se lee si su texto se lee', () => {
    for (const [surface, text, accent] of [['#002b36', '#eee8d5', '#b58900'], ['#ffe4e1', '#40101a', '#ffff00'], ['#7a7a7a', '#ffffff', '#808080']]) {
      const c = uiTokens({ ...DEFAULT_THEME, surface, text, accent })
      expect(contrast(c['--c-on-ink'], c['--c-ink'])).toBeGreaterThanOrEqual(4.5)
      if (textReadable({ surface, text })) expect(contrast(c['--c-text-3'], c['--c-shell'])).toBeGreaterThanOrEqual(4.5)
    }
    expect(textReadable({ surface: '#7a7a7a', text: '#ffffff' })).toBe(false)
    expect(mix('#000000', '#ffffff', 0.5)).toBe('#808080')
  })

  it('ningún color de la interfaz queda fuera de las variables', () => {
    // Blanco, negro y sus transparencias son papel, sombras y tinta sobre papel, iguales en todos los temas.
    const neutral = /#(fff|ffffff|000|000000|a3a3a3|1b1b1b|e6e6e6)\b|rgba\((0, 0, 0|8, 9, 11|128, ?128, ?128), ?[\d.]+\)/g
    const loose = css
      .slice(css.indexOf('\n}\n'))
      .split('\n')
      .filter((l) => !l.startsWith('.touch-aim') && /#[0-9a-f]{3,8}\b|rgba?\(/i.test(l.replace(neutral, '')))
    expect(loose).toEqual([])
    const files = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? files(join(d, f)) : [join(d, f)]))
    const inline = files(join(SRC, 'ui'))
      .filter((f) => f.endsWith('.tsx') && !f.includes('/ui/render/'))
      .flatMap((f) => readFileSync(f, 'utf8').split('\n').filter((l) => /(background|color|border\w*): ?['"`][^'"`]*(#[0-9a-f]{3,6}\b|rgba?\()/i.test(l.replace(neutral, ''))).map((l) => `${f.slice(SRC.length)}: ${l.trim().slice(0, 120)}`))
    expect(inline).toEqual([])
  })
})
