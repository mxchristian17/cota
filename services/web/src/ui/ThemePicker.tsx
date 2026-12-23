import { useRef, useState } from 'react'
import { BUILTIN_THEMES, isBuiltin, textReadable, THEME_COLORS, themeFile, uiTokens, type Theme, type ThemeColorKey } from '../core/theme'
import { useStore } from '../store/store'
import { chooseFile } from '../store/filePicker'
import { fileAccept } from './appWindow'

/** El tema en chico: barra, panel y un dibujo con sus propios colores. */
function Miniature({ t }: { t: Theme }) {
  const tokens = uiTokens(t)
  const accent = tokens['--c-ink'] ?? t.accent
  return (
    <svg viewBox="0 0 96 54" aria-hidden="true">
      <rect width="96" height="54" fill={t.background} />
      <path d="M22 22h74M22 34h74M22 46h74M38 10v44M54 10v44M70 10v44M86 10v44" stroke={t.gridMinor} strokeWidth="0.6" />
      <path d="M22 34h74M54 10v44" stroke={t.gridMajor} strokeWidth="0.8" />
      <path d="M0 0h96v10H22v44H0z" fill={t.surface} />
      <path d="M4 5h18M28 5h10M42 5h10" stroke={t.text} strokeWidth="1.8" />
      <rect x="82" y="2.5" width="11" height="5" rx="1" fill={accent} />
      <path d="M4 17h13M4 23h9M4 29h11" stroke={t.text} strokeOpacity="0.55" strokeWidth="1.4" />
      <path d="M42 44V24h28v12H58v8z" fill="none" stroke={t.crosshairColor} strokeWidth="1.2" />
      <circle cx="64" cy="30" r="3" fill="none" stroke={accent} strokeWidth="1.2" />
    </svg>
  )
}

/** Los temas para elegir: los listos y, con `own`, los de la persona. */
export function ThemeCards({ own = false }: { own?: boolean }) {
  const theme = useStore((s) => s.theme)
  const mine = useStore((s) => s.userThemes)
  const pick = useStore((s) => s.pickTheme)
  const list = own || !isBuiltin(theme.id) ? [...BUILTIN_THEMES, ...mine.filter((t) => own || t.id === theme.id)] : BUILTIN_THEMES
  return (
    <div className="theme-cards" role="radiogroup" aria-label="Theme">
      {list.map((t) => (
        <button key={t.id} type="button" className="theme-card" role="radio" aria-checked={t.id === theme.id} onClick={() => pick(t.id)} data-testid={`theme-pick-${t.id}`}>
          <Miniature t={t} />
          <span className="theme-card-name">{t.name}</span>
        </button>
      ))}
    </div>
  )
}

const LABELS: Record<ThemeColorKey, string> = {
  surface: 'Interface',
  text: 'Text',
  accent: 'Accent',
  background: 'Background',
  gridMajor: 'Grid (major)',
  gridMinor: 'Grid (minor)',
  crosshairColor: 'Crosshair',
}

/** Editor del tema activo. Cambiarle un color a uno de los listos crea uno propio. */
export function ThemeEditor() {
  const theme = useStore((s) => s.theme)
  const setTheme = useStore((s) => s.setTheme)
  const newTheme = useStore((s) => s.newTheme)
  const deleteTheme = useStore((s) => s.deleteTheme)
  const importTheme = useStore((s) => s.importTheme)
  const [error, setError] = useState('')
  const link = useRef<HTMLAnchorElement>(null)
  const own = !isBuiltin(theme.id)

  const save = () => {
    const a = link.current!
    a.href = URL.createObjectURL(new Blob([themeFile(theme)], { type: 'application/json' }))
    a.download = `${theme.name.replace(/[\\/:*?"<>|]+/g, '-')}.theme.json`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  const load = async () => {
    const file = await chooseFile(fileAccept('.json'))
    if (file) setError(importTheme(await file.text()) ? '' : `"${file.name}" is not a theme file.`)
  }

  return (
    <>
      {own ? (
        <ThemeName key={theme.id} />
      ) : (
        <p className="muted">Change a color to make your own theme from {theme.name}.</p>
      )}
      {THEME_COLORS.map((k) => (
        <label key={k} className="color-row">
          <span>{LABELS[k]}</span>
          <input type="color" value={theme[k]} onChange={(e) => setTheme({ [k]: e.target.value })} data-testid={`theme-${k}`} />
        </label>
      ))}
      {!textReadable(theme) && (
        <p className="theme-warn" role="status" data-testid="theme-warn">
          The text is hard to read on this interface color.
        </p>
      )}
      <div className="theme-actions">
        <button className="btn" onClick={newTheme} data-testid="theme-new">
          New from this theme
        </button>
        <button className="btn" onClick={save} data-testid="theme-export">
          Export…
        </button>
        <button className="btn" onClick={() => void load()} data-testid="theme-import">
          Import…
        </button>
        {own && (
          <button className="btn" onClick={() => window.confirm(`Delete the theme "${theme.name}"?`) && deleteTheme(theme.id)} data-testid="theme-delete">
            Delete
          </button>
        )}
        <a ref={link} hidden />
      </div>
      {error && (
        <p className="theme-warn" role="alert">
          {error}
        </p>
      )}
    </>
  )
}

function ThemeName() {
  const name = useStore((s) => s.theme.name)
  const setTheme = useStore((s) => s.setTheme)
  const [text, setText] = useState(name)
  const commit = () => {
    if (text.trim() && text.trim() !== name) setTheme({ name: text })
    setText(useStore.getState().theme.name)
  }
  return (
    <label className="color-row">
      <span>Name</span>
      <input className="field" value={text} maxLength={40} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} data-testid="theme-name" />
    </label>
  )
}
