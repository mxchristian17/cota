import { Fragment, useEffect, useRef, useState } from 'react'
import { useStore } from '../store/store'
import type { Command } from '../core/commands/types'
import { VARIABLE_COMMANDS } from '../core/commands/registry'
import { CATEGORIES, SPECIAL_COMMANDS } from '../core/ui/menus'
import { recentWhen, recentWhere } from '../core/io/recent'
import { TOOLBARS } from '../core/ui/toolbars'
import { focusCommandLine } from './focus'
import { UiIcon } from './uiIcons'

type MenuEntry = { kind: 'cmd'; cmd: Command } | { kind: 'section'; title: string } | { kind: 'special'; id: string }

/** Vista ▸ Zoom (etiqueta, respuesta a ZOOM, descripción). */
const ZOOM_ITEMS: Array<[string, string, string]> = [
  ['Realtime', '', 'Drag to zoom (Esc/Enter to exit)'],
  ['Previous', 'P', 'Previous view'],
  ['Window', 'W', 'Zoom to a window'],
  ['Dynamic', 'D', 'Move/resize a view box over the whole drawing'],
  ['Scale', 'S', 'Scale factor: n, nX or nXP'],
  ['Center', 'C', 'Center point and height'],
  ['Object', 'O', 'Zoom to the selected objects'],
  ['In', '2x', 'Zoom in (2x)'],
  ['Out', '0.5x', 'Zoom out (0.5x)'],
  ['All', 'A', 'Limits and extents'],
  ['Extents', 'E', 'Everything drawn'],
]

export function CommandBar() {
  const listCommands = useStore((s) => s.listCommands)
  const submitCommand = useStore((s) => s.submitCommand)
  const toolbars = useStore((s) => s.toolbars)
  const setToolbar = useStore((s) => s.setToolbar)
  const [open, setOpen] = useState<string | null>(null)
  /** Posición del desplegable (fija: la barra puede desplazarse en ventanas angostas sin recortarlo). */
  const [at, setAt] = useState<{ left: number; top: number }>({ left: 0, top: 0 })
  const place = (el: HTMLElement) => {
    const r = el.getBoundingClientRect()
    setAt({ left: Math.max(0, Math.min(r.left, window.innerWidth - 270)), top: r.bottom })
  }
  const recent = useStore((s) => s.recent)
  const openRecent = useStore((s) => s.openRecent)
  const clearRecent = useStore((s) => s.clearRecent)
  /** Submenú *File ▸ Open recent*: al costado del ítem, o debajo si no entra (ventana angosta). */
  const [recentAt, setRecentAt] = useState<{ left?: number; right?: number; top: number } | null>(null)
  // Cruzar en diagonal hacia el submenú pasa por otros ítems: se cierra recién si el mouse se queda fuera un momento.
  const closeTimer = useRef<number | null>(null)
  const keepRecent = () => {
    if (closeTimer.current !== null) window.clearTimeout(closeTimer.current)
    closeTimer.current = null
  }
  const closeRecentSoon = () => {
    if (closeTimer.current !== null) return
    closeTimer.current = window.setTimeout(() => {
      closeTimer.current = null
      setRecentAt(null)
    }, 300)
  }
  const showRecent = (el: HTMLElement) => {
    keepRecent()
    const r = el.getBoundingClientRect()
    const w = 340
    if (r.right + w <= window.innerWidth) setRecentAt({ left: r.right, top: r.top })
    // Sin lugar a la derecha (el menú ocupa casi todo el ancho): debajo, contra la flecha, para no tapar los nombres.
    else setRecentAt({ right: Math.max(0, window.innerWidth - r.right), top: r.bottom })
  }
  useEffect(() => {
    keepRecent()
    setRecentAt(null)
  }, [open])
  useEffect(() => keepRecent, [])

  // Con un menú abierto, Esc lo cierra (sin cancelar el comando en curso) y una tecla escrita lo cierra y sigue a la
  // línea de comandos; en los dos casos el foco vuelve a ella.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        e.preventDefault()
      } else if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return
      setOpen(null)
      focusCommandLine()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open])

  const commands = listCommands()
  const byName = new Map(commands.map((c) => [c.name, c]))
  const covered = new Set<string>()
  const groups: { label: string; entries: MenuEntry[] }[] = []
  for (const cat of CATEGORIES) {
    const entries: MenuEntry[] = []
    for (const n of cat.names) {
      if (n.startsWith('§')) entries.push({ kind: 'section', title: n.slice(1) })
      else if (n.startsWith('@')) {
        entries.push({ kind: 'special', id: n.slice(1) })
        const same = SPECIAL_COMMANDS[n.slice(1)]
        if (same) covered.add(same) // OPENRECENT no se repite en «Otros»
      }
      else {
        const c = byName.get(n)
        if (!c) continue
        covered.add(c.name)
        entries.push({ kind: 'cmd', cmd: c })
      }
    }
    // Sin secciones vacías (un comando que no está registrado deja su título solo).
    const clean = entries.filter((e, i) => e.kind !== 'section' || (entries[i + 1] && entries[i + 1].kind !== 'section'))
    if (clean.some((e) => e.kind !== 'section')) groups.push({ label: cat.label, entries: clean })
  }
  const others = commands.filter((c) => !covered.has(c.name) && !VARIABLE_COMMANDS.has(c.name) && !c.name.startsWith('-'))
  if (others.length) groups.splice(groups.length - 1, 0, { label: 'Otros', entries: others.map((cmd) => ({ kind: 'cmd' as const, cmd })) })

  const run = (name: string) => {
    setOpen(null)
    submitCommand(name)
    focusCommandLine()
  }
  const doc = useStore((s) => s.doc)
  useStore((s) => s.version) // vistas guardadas
  /** Comando con sus respuestas, como las macros de menú del CAD clásico (`^C^C_zoom _p`). */
  const runSeq = (...steps: string[]) => {
    setOpen(null)
    const next = (i: number) => {
      if (i >= steps.length) return focusCommandLine()
      submitCommand(steps[i])
      setTimeout(() => next(i + 1), 0)
    }
    next(0)
  }

  return (
    <div
      className={`command-bar${open ? ' open' : ''}`}
      data-testid="command-bar"
      // La rueda desplaza los menús cuando no entran (ventana angosta).
      onWheel={(e) => {
        if (e.deltaY) e.currentTarget.scrollLeft += e.deltaY
      }}
    >
      {groups.map((g) => (
        <div
          key={g.label}
          className="command-menu"
          onMouseEnter={(e) => {
            if (!open) return
            place(e.currentTarget)
            setOpen(g.label)
          }}
        >
          <button
            className={`command-cat${open === g.label ? ' active' : ''}`}
            onClick={(e) => {
              place(e.currentTarget)
              setOpen(open === g.label ? null : g.label)
            }}
            data-testid={`command-cat-${g.label}`}
          >
            {g.label}
          </button>
          {open === g.label && (
            <div
              className="command-dropdown"
              style={{ position: 'fixed', left: at.left, top: at.top }}
              data-testid={`command-dropdown-${g.label}`}
              // Quedarse en otro ítem cierra el submenú de recientes.
              onMouseOver={(e) => {
                if (!recentAt) return
                if ((e.target as HTMLElement).closest('[data-recent]')) keepRecent()
                else closeRecentSoon()
              }}
            >
              {g.entries.map((en, i) =>
                en.kind === 'section' ? (
                  <div key={`s${i}`} className="command-section muted">
                    {en.title}
                  </div>
                ) : en.kind === 'cmd' ? (
                  <button key={en.cmd.name} className="command-item" onClick={() => run(en.cmd.name)} title={en.cmd.description} data-testid={`menu-cmd-${en.cmd.name}`}>
                    <span className="command-item-name mono">{en.cmd.name}</span>
                    <span className="command-item-alias mono" title={en.cmd.aliases.join(', ') || undefined}>{en.cmd.aliases[0] ?? ''}</span>
                    <span className="command-item-desc">{en.cmd.description}</span>
                  </button>
                ) : en.id === 'zoom' ? (
                  <Fragment key="zoom">
                    {/* Vista ▸ Zoom del CAD clásico. */}
                    <div className="command-section muted">Zoom</div>
                    {ZOOM_ITEMS.map(([label, opt, desc]) => (
                      <button key={label} className="command-item" onClick={() => runSeq('ZOOM', opt)} title={desc} data-testid={`menu-zoom-${label}`}>
                        <span className="command-item-name mono">{label}</span>
                        <span className="command-item-alias mono">{opt || '↵'}</span>
                        <span className="command-item-desc">{desc}</span>
                      </button>
                    ))}
                  </Fragment>
                ) : en.id === 'recent' ? (
                  <Fragment key="recent">
                    <button
                      className={`command-item command-submenu${recentAt ? ' active' : ''}`}
                      data-recent
                      onMouseEnter={(e) => showRecent(e.currentTarget)}
                      // El puntero ya lo abrió al entrar: si el clic lo alternara, lo cerraría.
                      onClick={(e) => showRecent(e.currentTarget)}
                      title="The last drawings opened or saved, newest first (OPENRECENT)"
                      data-testid="menu-open-recent"
                    >
                      <span className="command-item-name">Open recent</span>
                      <span className="command-item-alias mono" />
                      <span className="command-item-desc">
                        Last drawings opened or saved<span className="command-submenu-arrow">▸</span>
                      </span>
                    </button>
                    {recentAt && (
                      <div className="command-dropdown command-subdropdown" data-recent style={{ position: 'fixed', left: recentAt.left ?? 'auto', right: recentAt.right ?? 'auto', top: recentAt.top }} data-testid="menu-recent-list">
                        {recent.length === 0 ? (
                          <div className="command-section muted">No recent drawings</div>
                        ) : (
                          recent.map((r, i) => (
                            <button
                              key={`${i}-${r.kind === 'cloud' ? r.id : r.path}`}
                              className="command-item command-recent"
                              onClick={() => {
                                setOpen(null)
                                focusCommandLine()
                                void openRecent(i)
                              }}
                              title={`${recentWhere(r)}/${r.name}`}
                              data-testid={`menu-recent-${i}`}
                            >
                              <span className="command-item-name">{r.name}</span>
                              <span className="command-item-desc muted">
                                {recentWhere(r)} · {recentWhen(r.at)}
                              </span>
                            </button>
                          ))
                        )}
                        {recent.length > 0 && (
                          <>
                            <div className="command-section muted" />
                            <button
                              className="command-item command-recent"
                              onClick={() => {
                                clearRecent()
                                setRecentAt(null)
                              }}
                              data-testid="menu-recent-clear"
                            >
                              <span className="command-item-name">Clear recent list</span>
                              <span />
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </Fragment>
                ) : en.id === 'views' ? (
                  <Fragment key="views">
                    {doc.namedViews().length > 0 && <div className="command-section muted">Named views</div>}
                    {doc.namedViews().map((v) => (
                      <button key={v.name} className="command-item" onClick={() => runSeq('-VIEW', 'R', v.name)} data-testid={`menu-view-${v.name}`}>
                        <span className="command-item-name mono">{v.name}</span>
                        <span className="command-item-alias mono" />
                        <span className="command-item-desc">Restore the named view</span>
                      </button>
                    ))}
                  </Fragment>
                ) : (
                  <Fragment key="toolbars">
                    {/* Herramientas ▸ Barras de herramientas: tilde = visible. */}
                    <div className="command-section muted">Toolbars</div>
                    {TOOLBARS.map((t) => (
                      <button
                        key={t.id}
                        className="command-item"
                        onClick={() => {
                          setToolbar(t.id, { visible: !toolbars[t.id]?.visible })
                          setOpen(null)
                          focusCommandLine()
                        }}
                        data-testid={`menu-toolbar-${t.id}`}
                      >
                        <span className="command-item-name mono">
                          <span className="command-check">{toolbars[t.id]?.visible ? <UiIcon name="check" size={13} /> : ''}</span>
                          {t.name}
                        </span>
                        <span className="command-item-alias mono" />
                        <span className="command-item-desc">{t.name} toolbar</span>
                      </button>
                    ))}
                    <div className="command-section muted" />
                  </Fragment>
                ),
              )}
            </div>
          )}
        </div>
      ))}
      {open && (
        <div
          className="command-backdrop"
          onClick={() => {
            setOpen(null)
            focusCommandLine()
          }}
        />
      )}
    </div>
  )
}
