/**
 * Temas: colores de la interfaz y del área de dibujo, en hex `#rrggbb`. Un tema se define con pocos
 * colores; las variables de `styles.css` salen de ellos (`uiTokens`).
 */
export interface Theme {
  id: string
  name: string
  /** Barras, paneles y diálogos. */
  surface: string
  text: string
  /** Acción principal, foco y selección. */
  accent: string
  /** Bordes marcados, foco grueso y textos secundarios más fuertes. */
  highContrast: boolean
  /** Fondo del área de dibujo (escena 3D). */
  background: string
  /** Líneas mayores de la grilla. */
  gridMajor: string
  /** Líneas menores de la grilla. */
  gridMinor: string
  /** Color del crosshair (líneas + pickbox). */
  crosshairColor: string
  /** Lado del pickbox central del crosshair, en píxeles. Es de la persona: no cambia al elegir otro tema. */
  crosshairSize: number
}

export type ThemeColorKey = 'surface' | 'text' | 'accent' | 'background' | 'gridMajor' | 'gridMinor' | 'crosshairColor'
export const THEME_COLORS: readonly ThemeColorKey[] = ['surface', 'text', 'accent', 'background', 'gridMajor', 'gridMinor', 'crosshairColor']

/** El oficial y de fábrica: los colores de `styles.css` tal cual. */
export const DEFAULT_THEME: Theme = {
  id: 'cota',
  name: 'Cota',
  surface: '#202226',
  text: '#e5e8ec',
  accent: '#2f5bff',
  highContrast: false,
  background: '#1e1e1e',
  gridMajor: '#444444',
  gridMinor: '#2a2a2a',
  crosshairColor: '#e6e6e6',
  crosshairSize: 14,
}

export const BUILTIN_THEMES: readonly Theme[] = [
  DEFAULT_THEME,
  {
    ...DEFAULT_THEME,
    id: 'light',
    name: 'Light',
    surface: '#eef0f3',
    text: '#1b1e23',
    background: '#f7f8f9',
    gridMajor: '#c3c7cd',
    gridMinor: '#e3e5e9',
    crosshairColor: '#2b2e33',
  },
  { ...DEFAULT_THEME, id: 'classic', name: 'Classic', surface: '#2b2f36', background: '#000000', gridMajor: '#3a3a3a', gridMinor: '#1c1c1c', crosshairColor: '#ffffff' },
  {
    ...DEFAULT_THEME,
    id: 'contrast',
    name: 'High contrast',
    surface: '#000000',
    text: '#ffffff',
    accent: '#5b8cff',
    highContrast: true,
    background: '#000000',
    gridMajor: '#6e6e6e',
    gridMinor: '#333333',
    crosshairColor: '#ffff00',
  },
]

const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)
export const isBuiltin = (id: string): boolean => BUILTIN_THEMES.some((t) => t.id === id)
export const sameColors = (a: Theme, b: Theme): boolean => a.highContrast === b.highContrast && THEME_COLORS.every((k) => a[k].toLowerCase() === b[k].toLowerCase())

const NAME_MAX = 40
const cleanName = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX) : '')

/**
 * Un objeto guardado como `Theme` válido: lo que falta o no es un color sale del tema oficial. Los temas de versiones
 * anteriores (sin nombre, sólo el área de dibujo) conservan sus colores como tema propio.
 */
export function normalizeTheme(raw: unknown): Theme {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Theme>
  const size = typeof r.crosshairSize === 'number' && r.crosshairSize > 0 ? Math.min(60, r.crosshairSize) : DEFAULT_THEME.crosshairSize
  const builtin = BUILTIN_THEMES.find((t) => t.id === r.id)
  if (builtin) return { ...builtin, crosshairSize: size }
  const t: Theme = { ...DEFAULT_THEME, crosshairSize: size, highContrast: r.highContrast === true }
  for (const k of THEME_COLORS) if (isHex(r[k])) t[k] = r[k]
  if (typeof r.id !== 'string' || !r.id) {
    const known = BUILTIN_THEMES.find((b) => sameColors(b, t))
    return known ? { ...known, crosshairSize: size } : { ...t, id: 'my-colors', name: 'My colors' }
  }
  return { ...t, id: r.id.slice(0, 60), name: cleanName(r.name) || 'My colors' }
}

/** Los temas propios guardados, sin repetidos; el activo siempre está si es propio. */
export function normalizeThemes(raw: unknown, active?: Theme): Theme[] {
  const out: Theme[] = []
  for (const x of Array.isArray(raw) ? raw.slice(0, 100) : []) {
    const t = normalizeTheme(x)
    if (!isBuiltin(t.id) && !out.some((o) => o.id === t.id)) out.push(t)
  }
  if (active && !isBuiltin(active.id) && !out.some((o) => o.id === active.id)) out.push(active)
  return out
}

/** Nombre que no usa otro tema: «Light 2», «Light 3»… */
export function freeName(name: string, themes: readonly Theme[]): string {
  const taken = new Set([...BUILTIN_THEMES, ...themes].map((t) => t.name.toLowerCase()))
  const base = cleanName(name) || 'My colors'
  if (!taken.has(base.toLowerCase())) return base
  for (let i = 2; ; i++) {
    const n = `${base.slice(0, NAME_MAX - 4)} ${i}`
    if (!taken.has(n.toLowerCase())) return n
  }
}

const newId = (): string => `user-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`

/** Copia editable de un tema. */
export const copyTheme = (t: Theme, themes: readonly Theme[], name = t.name): Theme => ({ ...t, id: newId(), name: freeName(name, themes) })

/** Cambia el tema activo. Los listos no se tocan: cambiarles un color crea uno propio. */
export function editTheme(active: Theme, themes: Theme[], patch: Partial<Theme>): { theme: Theme; themes: Theme[] } {
  const next = normalizeTheme({ ...active, ...patch, id: 'edit', name: patch.name ?? active.name })
  if (isBuiltin(active.id)) {
    if (sameColors(next, active)) return { theme: { ...active, crosshairSize: next.crosshairSize }, themes }
    const theme = copyTheme(next, themes, 'My colors')
    return { theme, themes: [...themes, theme] }
  }
  const theme = { ...next, id: active.id }
  return { theme, themes: themes.map((t) => (t.id === theme.id ? theme : t)) }
}

// --- Archivo para compartir ---

export const THEME_FORMAT = 'cota-theme'
export function themeFile(t: Theme): string {
  const colors = Object.fromEntries(THEME_COLORS.map((k) => [k, t[k]]))
  return JSON.stringify({ format: THEME_FORMAT, version: 1, name: t.name, highContrast: t.highContrast, colors }, null, 2)
}

/** Un tema de un archivo, o null si no es uno. Sólo toma el nombre y colores válidos. */
export function readThemeFile(text: string, themes: readonly Theme[]): Theme | null {
  let d: { format?: unknown; name?: unknown; highContrast?: unknown; colors?: Record<string, unknown> }
  try {
    d = JSON.parse(text)
  } catch {
    return null
  }
  if (d?.format !== THEME_FORMAT || !d.colors || !THEME_COLORS.every((k) => isHex(d.colors![k]))) return null
  return copyTheme(normalizeTheme({ ...d.colors, highContrast: d.highContrast, id: 'file', name: d.name }), themes)
}

// --- Colores ---

type Rgb = [number, number, number]
const rgbOf = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb
const hexOf = (c: number[]): string => '#' + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')
/** `a` con una parte `k` de `b`. */
export const mix = (a: string, b: string, k: number): string => {
  const [x, y] = [rgbOf(a), rgbOf(b)]
  return hexOf(x.map((v, i) => v + (y[i] - v) * k))
}
const luminance = (hex: string): number => {
  const [r, g, b] = rgbOf(hex).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
/** Contraste WCAG entre dos colores (1 a 21). */
export const contrast = (a: string, b: string): number => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}
export const isLight = (hex: string): boolean => luminance(hex) > 0.18
const alpha = (hex: string, a: number): string => `rgba(${rgbOf(hex).join(', ')}, ${a})`

/** El color más parecido a `c` que se lee sobre todos los fondos: se acerca de a poco a `to`. */
function legible(c: string, to: string, on: string[], ratio: number): string {
  for (let k = 0; k < 1; k += 0.04) {
    const m = mix(c, to, k)
    if (on.every((b) => contrast(m, b) >= ratio)) return m
  }
  return to
}

/** ¿Se lee el texto sobre la interfaz? (4,5:1, WCAG AA) */
export const textReadable = (t: Pick<Theme, 'surface' | 'text'>): boolean => contrast(t.surface, t.text) >= 4.5

/**
 * Las variables de color de la interfaz para un tema; vacío para el oficial, que usa las de `styles.css`. Los textos y los
 * colores de estado se corrigen hasta leerse sobre todos los fondos donde aparecen.
 */
export function uiTokens(t: Theme): Record<string, string> {
  const same = (['surface', 'text', 'accent'] as const).every((k) => t[k].toLowerCase() === DEFAULT_THEME[k])
  if (same && !t.highContrast) return {}
  const { surface: s, text } = t
  const light = isLight(s)
  const hc = t.highContrast
  const black = '#000000'
  const white = '#ffffff'
  const sunken = light ? mix(s, white, 0.75) : mix(s, black, 0.34)
  const raised = light ? mix(s, white, 0.9) : mix(s, text, 0.035)
  const ground = mix(s, black, light ? 0.05 : 0.19)
  const hover = mix(s, text, hc ? 0.2 : 0.08)
  const press = mix(s, text, hc ? 0.3 : 0.13)
  const on = [sunken, raised, ground, s, hover]
  const AA = hc ? 7 : 4.5
  const onInk = contrast(t.accent, white) >= contrast(t.accent, black) ? white : black
  // El botón principal se oscurece o aclara hasta que su texto se lea.
  const ink = legible(t.accent, onInk === white ? black : white, [onInk], 4.5)
  const inkText = legible(ink, text, on, AA)
  const dangerSoft = mix(s, '#e5484d', 0.12)
  const state = (c: string) => legible(c, text, [...on, dangerSoft], AA)
  return {
    '--c-sunken': sunken,
    '--c-ground': ground,
    '--c-shell': s,
    '--c-raised': raised,
    '--c-hover': hover,
    '--c-press': press,
    '--c-line': mix(s, text, hc ? 0.55 : light ? 0.16 : 0.11),
    '--c-line-strong': mix(s, text, hc ? 0.8 : light ? 0.34 : 0.25),
    '--c-text': text,
    '--c-text-2': legible(mix(s, text, hc ? 0.95 : 0.8), text, on, AA),
    '--c-text-3': legible(mix(s, text, hc ? 0.85 : 0.65), text, on, AA),
    '--c-text-disabled': mix(s, text, hc ? 0.55 : light ? 0.45 : 0.36),
    '--c-ink': ink,
    '--c-ink-hover': mix(ink, onInk === white ? black : white, 0.08),
    '--c-ink-press': mix(ink, onInk === white ? black : white, 0.16),
    '--c-on-ink': onInk,
    '--c-ink-text': inkText,
    '--c-ink-soft': alpha(ink, light ? 0.14 : 0.2),
    '--c-ink-line': alpha(inkText, hc ? 1 : 0.55),
    '--c-focus': inkText,
    '--c-stake': legible('#ff7e2d', text, on, 3),
    '--c-warn': state('#f3c443'),
    '--c-danger': state('#f66d67'),
    '--c-danger-soft': dangerSoft,
    '--c-ok': state('#5bcc80'),
    '--c-ink-text-hover': mix(inkText, text, 0.35),
    '--c-danger-text': legible(mix('#f66d67', text, 0.85), text, [dangerSoft], AA),
    '--c-agent': legible('#38bdf8', text, on, 3),
    '--swatch-line': alpha(text, 0.3),
    '--c-paper-table': light ? mix(s, black, 0.18) : mix(s, text, 0.19),
    '--icon-accent': legible(mix(ink, inkText, 0.6), text, [s, raised, hover], 3),
    '--scroll-thumb': alpha(mix(s, text, 0.65), light ? 0.45 : 0.3),
    '--scroll-thumb-hover': alpha(mix(s, text, 0.75), light ? 0.7 : 0.55),
  }
}
