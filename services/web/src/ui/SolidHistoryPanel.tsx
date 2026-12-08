import { useEffect, useMemo, useState } from 'react'
import { useStore } from '../store/store'
import type { Entity, SolidProps } from '../core/document/types'
import { historyIssues, historyItems, rolledBackCount, type HistoryItem } from '../core/editing/solidHistory'
import { getParam, paramNames, paramPath, short } from '../core/editing/solidParams'
import { activeSolid } from '../core/editing/solidActive'
import { kernelResult, onKernelResults } from '../render/occtKernel'
import { focusCommandLine } from './focus'
import { UiIcon } from './uiIcons'

type Solid = Extract<Entity, { type: 'SOLID3D' }>

/** Ruta como token de script (la raíz es `""`). */
const tok = (path: string): string => (path === '' ? '""' : path)

/** Fallo del núcleo exacto con el árbol activo (null si no falló o todavía no se sabe). */
function kernelFailure(props: SolidProps): { op: string; message: string; path?: string } | null {
  const r = kernelResult(JSON.stringify(activeSolid(props)))
  return r && !r.ok ? { op: r.op, message: r.message, path: r.path } : null
}

/** Campos numéricos de una operación: Enter (o salir del campo) aplica con SOLIDPARAM, un paso de deshacer. */
function Params({ item, apply }: { item: HistoryItem; apply: (path: string, value: number) => void }) {
  const names = paramNames(item.node)
  if (!names.length) return <p className="hist-params-none">No numeric parameters (move, rotate or scale the solid instead).</p>
  return (
    <div className="hist-params">
      {names.map((k) => {
        const now = getParam(item.node, k) ?? 0
        const full = paramPath(item.path, k)
        return (
          <label key={`${k}|${now}`} className="hist-param">
            <span>{k}</span>
            <input
              className="field"
              type="number"
              defaultValue={short(now)}
              data-testid={`hist-param-${full}`}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              onBlur={(e) => {
                const v = Number(e.target.value)
                if (e.target.value.trim() !== '' && Number.isFinite(v) && v !== now) apply(full, v)
              }}
            />
          </label>
        )
      })}
    </div>
  )
}

/**
 * Panel de historial (SOLIDHISTORY): las operaciones del sólido seleccionado en el orden en que se hicieron (la
 * base arriba, las herramientas debajo de su operación), con sus parámetros, la casilla para suprimirlas, el retroceso
 * y los errores de reconstrucción. No modal; sigue a la selección y, sin un sólido seleccionado, muestra el último.
 * Cada acción corre `SOLIDPARAM` o `-SOLIDHISTORY` (un paso de deshacer).
 */
export function SolidHistoryPanel() {
  const open = useStore((s) => s.solidHistoryOpen)
  const close = useStore((s) => s.closeSolidHistory)
  const doc = useStore((s) => s.doc)
  const selection = useStore((s) => s.selection)
  const runScript = useStore((s) => s.runScript)
  useStore((s) => s.version)
  const [pinned, setPinned] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<string | null>(null)
  const [kernelTick, setKernelTick] = useState(0)

  useEffect(() => onKernelResults(() => setKernelTick((t) => t + 1)), [])
  const picked = selection.length === 1 ? doc.getEntity(selection[0]) : undefined
  const selId = picked?.type === 'SOLID3D' ? picked.id : null
  useEffect(() => {
    if (selId && selId !== pinned) {
      setPinned(selId)
      setExpanded(null)
    }
  }, [selId, pinned])

  const found = pinned ? doc.getEntity(pinned) : undefined
  const solid = found?.type === 'SOLID3D' ? (found as Solid) : null
  const props = solid?.props
  const items = useMemo(() => (props ? historyItems(props) : []), [props])
  const issues = useMemo(() => (props && open ? historyIssues(props, kernelFailure(props)) : []), [props, open, kernelTick])
  if (!open) return null

  const issueAt = new Map(issues.map((i) => [i.path, i.message]))
  const rolled = props ? rolledBackCount(props) : 0
  const run = (text: string): void => {
    // Como un botón de la barra: cancela el comando en curso y no deja nada esperando al terminar.
    void runScript(text, { fresh: true, finish: 'cancel' }).finally(focusCommandLine)
  }
  const id = solid?.id ?? ''
  const done = (): void => {
    close()
    focusCommandLine()
  }

  return (
    <div className="hist-panel" role="dialog" aria-labelledby="hist-title" data-testid="solid-history">
      <div className="hist-head">
        <h2 id="hist-title">History</h2>
        {solid && <span className="hist-handle">Solid {solid.id}</span>}
        <button className="icon-btn" onClick={done} aria-label="Close">
          <UiIcon name="close" />
        </button>
      </div>
      {!solid ? (
        <p className="hist-empty">Select one 3D solid to see its operations.</p>
      ) : (
        <>
          {rolled > 0 && (
            <div className="hist-rollback" data-testid="hist-rolled">
              <span>Rolled back: {rolled} operation(s) not built.</span>
              <button className="btn btn-sm" onClick={() => run(`-SOLIDHISTORY ${id} Forward`)} data-testid="hist-forward">
                Roll forward
              </button>
            </div>
          )}
          <ol className="hist-list">
            {items.map((it) => {
              const err = issueAt.get(it.path)
              const isOpen = expanded === it.path
              return (
                <li key={it.path} className={`hist-item hist-${it.state}${err ? ' hist-bad' : ''}`} style={{ paddingLeft: `${it.depth * 16}px` }} data-testid={`hist-item-${it.path || 'root'}`}>
                  <div className="hist-row">
                    <input
                      type="checkbox"
                      checked={!it.node.suppressed}
                      disabled={!it.canSuppress}
                      title={it.canSuppress ? 'Active (clear to suppress)' : 'The base of the solid cannot be suppressed'}
                      aria-label={`${it.label} active`}
                      onChange={(e) => run(`-SOLIDHISTORY ${id} ${e.target.checked ? 'Unsuppress' : 'Suppress'} ${tok(it.path)}`)}
                      data-testid={`hist-active-${it.path || 'root'}`}
                    />
                    <button className="hist-name" onClick={() => setExpanded(isOpen ? null : it.path)} aria-expanded={isOpen}>
                      <span className="hist-step">{it.step}.</span> {it.label}
                      {it.tool && <span className="hist-tag">tool</span>}
                    </button>
                    <span className="hist-summary">{it.summary}</span>
                    {it.state !== 'active' && it.state !== 'suppressed' && <span className="hist-tag">{it.state === 'rolledBack' ? 'rolled back' : 'off'}</span>}
                    {it.spine && (
                      <button className="icon-btn hist-roll" title="Roll back to here" aria-label={`Roll back to ${it.label}`} onClick={() => run(`-SOLIDHISTORY ${id} Rollback ${tok(it.path)}`)} data-testid={`hist-roll-${it.path || 'root'}`}>
                        ⤒
                      </button>
                    )}
                  </div>
                  {err && (
                    <p className="hist-error" role="alert">
                      {err}
                    </p>
                  )}
                  {isOpen && <Params item={it} apply={(path, v) => run(`SOLIDPARAM ${id} ${path} ${v}`)} />}
                </li>
              )
            })}
          </ol>
          <p className="hist-note">
            Operations are not reordered: two cuts or two unions in a row give the same solid in any order, and other swaps change the result and lose the
            edges of the fillets and chamfers above them.
          </p>
        </>
      )}
    </div>
  )
}
