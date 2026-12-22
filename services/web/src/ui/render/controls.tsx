import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { UiIcon } from '../uiIcons'

const VARIES = '*VARIES*'
const tidy = (v: number): string => String(Math.round(v * 1000) / 1000)

/** Número con deslizador. `value` null = la selección tiene valores distintos. */
export function Slider(p: {
  label: string
  value: number | null
  min: number
  max: number
  step?: number
  unit?: string
  hint?: string
  disabled?: boolean
  note?: string
  testId: string
  extra?: ReactNode
  onChange: (v: number, live: boolean) => void
}) {
  const id = useId()
  const [text, setText] = useState<string | null>(null)
  const step = p.step ?? (p.max - p.min > 20 ? 1 : 0.01)
  const pct = p.value === null ? 0 : Math.max(0, Math.min(100, ((p.value - p.min) / (p.max - p.min)) * 100))
  const commit = (): void => {
    if (text === null) return
    const v = Number(text.replace(',', '.'))
    setText(null)
    if (text.trim() && Number.isFinite(v) && v !== p.value) p.onChange(v, false)
  }
  return (
    <div className={`rv-row${p.disabled ? ' is-off' : ''}`} title={p.hint}>
      <div className="rv-row-head">
        <label htmlFor={id}>{p.label}</label>
        {p.extra}
        <span className="rv-num">
          <input
            className="field"
            value={text ?? (p.value === null ? '' : tidy(p.value))}
            placeholder={p.value === null ? VARIES : undefined}
            inputMode="decimal"
            aria-label={`${p.label}, value`}
            disabled={p.disabled}
            onFocus={(e) => e.target.select()}
            onChange={(e) => setText(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
              else if (e.key === 'Escape') {
                e.stopPropagation()
                setText(null)
              }
            }}
            data-testid={`${p.testId}-num`}
          />
          {p.unit && <i>{p.unit}</i>}
        </span>
      </div>
      <input
        id={id}
        type="range"
        className={`rv-range${p.value === null ? ' is-varies' : ''}`}
        style={{ '--pct': `${pct}%` } as React.CSSProperties}
        min={p.min}
        max={p.max}
        step={step}
        value={p.value ?? p.min}
        disabled={p.disabled}
        onChange={(e) => p.onChange(Number(e.target.value), true)}
        data-testid={p.testId}
      />
      {p.note && <p className="rv-note">{p.note}</p>}
    </div>
  )
}

export function ColorField(p: { label: string; value: string | null; hint?: string; testId: string; extra?: ReactNode; onChange: (v: string, live: boolean) => void }) {
  const id = useId()
  const [text, setText] = useState<string | null>(null)
  const commit = (): void => {
    if (text === null) return
    const v = `#${text.trim().replace(/^#/, '')}`.toLowerCase()
    setText(null)
    if (/^#[0-9a-f]{6}$/.test(v) && v !== p.value) p.onChange(v, false)
  }
  return (
    <div className="rv-row rv-row-line" title={p.hint}>
      <label htmlFor={id}>{p.label}</label>
      {p.extra}
      <span className="rv-color">
        <input
          className="field rv-hex"
          value={text ?? p.value ?? ''}
          placeholder={VARIES}
          aria-label={`${p.label}, hexadecimal`}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && commit()}
          data-testid={`${p.testId}-hex`}
        />
        <input id={id} type="color" className={p.value === null ? 'is-varies' : ''} value={p.value ?? '#808080'} onChange={(e) => p.onChange(e.target.value, true)} data-testid={p.testId} />
      </span>
    </div>
  )
}

export function Toggle(p: { label: string; value: boolean | null; hint?: string; testId: string; onChange: (v: boolean) => void }) {
  return (
    <label className="rv-row rv-row-line rv-toggle" title={p.hint}>
      <span>{p.label}</span>
      {p.value === null && <em>{VARIES}</em>}
      <input type="checkbox" role="switch" checked={!!p.value} onChange={(e) => p.onChange(e.target.checked)} data-testid={p.testId} />
    </label>
  )
}

/** Opciones a la vista, una sola elegida. */
export function Choice<T extends string>(p: { label: string; value: T | null; options: Array<{ value: T; label: string; hint?: string }>; testId: string; onChange: (v: T) => void }) {
  return (
    <div className="rv-choice" role="radiogroup" aria-label={p.label}>
      {p.options.map((o) => (
        <button key={o.value} role="radio" aria-checked={p.value === o.value} className={p.value === o.value ? 'is-on' : ''} title={o.hint} onClick={() => p.onChange(o.value)} data-testid={`${p.testId}-${o.value}`}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** Sección que se abre y se cierra; recuerda cómo quedó mientras la app esté abierta. */
const openSections = new Map<string, boolean>()
export function Section(p: { name: string; about?: string; open?: boolean; active?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(openSections.get(p.name) ?? p.open ?? false)
  const id = useId()
  return (
    <section className="rv-section">
      <button
        className="rv-section-head"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          openSections.set(p.name, !open)
          setOpen(!open)
        }}
        data-testid={`rv-section-${p.name.toLowerCase().replace(/\W+/g, '-')}`}
      >
        <UiIcon name={open ? 'caret-down' : 'chevron-right'} size={12} />
        <span>{p.name}</span>
        {p.active && <b title="In use">In use</b>}
      </button>
      {open && (
        <div id={id} className="rv-section-body">
          {p.about && <p className="rv-about">{p.about}</p>}
          {p.children}
        </div>
      )}
    </section>
  )
}

/** Botón con un menú chico que se cierra al elegir, con Esc o tocando afuera. */
export function MenuButton(p: { label: ReactNode; title: string; className?: string; testId: string; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!open) return
    const out = (e: PointerEvent): void => {
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    const key = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      setOpen(false)
    }
    window.addEventListener('pointerdown', out)
    window.addEventListener('keydown', key, true)
    return () => {
      window.removeEventListener('pointerdown', out)
      window.removeEventListener('keydown', key, true)
    }
  }, [open])
  return (
    <span className="rv-menu" ref={box}>
      <button className={p.className ?? 'btn'} title={p.title} aria-label={p.title} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} data-testid={p.testId}>
        {p.label}
      </button>
      {open && <div className="rv-menu-pop">{p.children(() => setOpen(false))}</div>}
    </span>
  )
}
