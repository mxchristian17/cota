import { isLight, type Theme, uiTokens } from '../core/theme'

/** Lo que `public/theme.js` pone antes de cargar la aplicación, para que no se vea un destello del tema de fábrica. */
const BOOT_KEY = 'cota.themeBoot'
let applied: string[] = []

/** Pone el tema en la página: variables de color, crosshair, controles del navegador y color de la ventana. */
export function applyThemeToPage(theme: Theme): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  const tokens = uiTokens(theme)
  for (const k of applied) if (!(k in tokens)) root.style.removeProperty(k)
  for (const [k, v] of Object.entries(tokens)) root.style.setProperty(k, v)
  applied = Object.keys(tokens)
  const scheme = isLight(theme.surface) ? 'light' : 'dark'
  root.style.colorScheme = scheme
  root.dataset.contrast = theme.highContrast ? 'high' : 'normal'
  root.style.setProperty('--crosshair-color', theme.crosshairColor)
  root.style.setProperty('--crosshair-size', `${theme.crosshairSize}px`)
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme.surface)
  try {
    const ground = tokens['--c-ground']
    if (ground) localStorage.setItem(BOOT_KEY, `${scheme}|${ground}`)
    else localStorage.removeItem(BOOT_KEY)
  } catch {
    // Sin almacenamiento local: sólo se pierde el arranque sin destello.
  }
}
