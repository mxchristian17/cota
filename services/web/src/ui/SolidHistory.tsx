import { useEffect, useMemo, useState } from 'react'
import { useStore } from '../store/store'
import type { Entity, SolidProps } from '../core/document/types'
import type { Vec3 } from '../core/math'
import { historyIssues, historyItems, rolledBackCount, type HistoryItem } from '../core/editing/solidHistory'
import { getParam, paramNames, paramPath, setParam, short } from '../core/editing/solidParams'
import { activeSolid } from '../core/editing/solidActive'
import { nearestEdge, solidTopology } from '../core/editing/topology'
import { editModes } from '../core/commands/impl/editfeature'
import { parseNumber } from '../core/editing/numberExpr'
import { kernelResult, onKernelResults } from '../render/occtKernel'
import { focusCommandLine } from './focus'
import { UiIcon } from './uiIcons'

type Solid = Extract<Entity, { type: 'SOLID3D' }>
type Run = (text: string, wait?: boolean) => void

/** Ruta como token de script (la raíz es `""`). */
const tok = (path: string): string => (path === '' ? '""' : path)

const LABELS: Record<string, string> = {
  radiusTop: 'Top radius',
  tube: 'Tube radius',
  d1: 'Distance 1',
  d2: 'Distance 2',
  taper: 'Taper angle',
  angle: 'Angle',
  rotation: 'Rotation',
  offset: 'Plane offset',
  origin: 'Position',
  base: 'Position',
  center: 'Center',
}
const DEGREES = new Set(['taper', 'angle', 'rotation'])

/** Nombre de un parámetro para leer: `origin.x` → «Position X». */
export function paramLabel(name: string): string {
  const [key, axis] = name.split('.')
  const text = LABELS[key] ?? key.charAt(0).toUpperCase() + key.slice(1)
  return `${text}${axis ? ` ${axis.toUpperCase()}` : ''}${DEGREES.has(key) ? '°' : ''}`
}

/** Las medidas primero y la posición al final. */
const ordered = (names: string[]): string[] => [...names.filter((n) => !n.includes('.')), ...names.filter((n) => n.includes('.'))]

/** Un campo de texto que se aplica con Enter o al salir; Esc vuelve al valor de antes. */
function Field({ label, value, placeholder, testId, commit }: { label: string; value: string; placeholder?: string; testId: string; commit: (text: string) => string | null }) {
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const done = (): void => {
    if (draft === null) return
    const bad = draft.trim() === value ? null : commit(draft)
    setError(bad)
    // Lo que no sirve queda escrito, con su motivo, para corregirlo.
    if (!bad) setDraft(null)
  }
  return (
    <label className="prop-row hist-field">
      <span className="prop-key">{label}</span>
      <input
        className="field prop-value"
        value={draft ?? value}
        placeholder={placeholder}
        aria-invalid={!!error}
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          setDraft(e.target.value)
          setError(null)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            done()
          } else if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            setDraft(null)
            setError(null)
          }
        }}
        onBlur={done}
        data-testid={testId}
      />
      {error && (
        <span className="hist-field-error" role="alert">
          {error}
        </span>
      )}
    </label>
  )
}

const BOOLEANS = ['Union', 'Subtract', 'Intersect']
const MODE_LABEL = { Sketch: 'Edit sketch', Tool: 'Edit this tool', Edges: 'Pick edges' }

/** Lo que se puede cambiar de una operación: nombre, tipo, medidas, boceto, orden. */
function Details({ solid, item, run, scope, moved }: { solid: Solid; item: HistoryItem; run: Run; scope: string; moved: (path: string | null) => void }) {
  const { path, node } = item
  const at = `${solid.id} ${tok(path)}`
  const history = (option: string, rest = ''): void => run(`-SOLIDHISTORY ${solid.id} ${option} ${tok(path)}${rest}`)
  const modes = editModes(solid.props, path)
  const up = path.replace(/\.?0$/, '')
  return (
    <div className="hist-details">
      <Field
        label="Name"
        value={node.name ?? ''}
        placeholder={item.kind}
        testId={`${scope}-name-${path || 'root'}`}
        commit={(t) => {
          history('Name', ` "${t.replace(/"/g, '').trim()}"`)
          return null
        }}
      />
      {'operands' in node && !node.from && (
        <label className="prop-row">
          <span className="prop-key">Operation</span>
          <select className="field prop-value" value={item.kind} onChange={(e) => history('Operation', ` ${e.target.value}`)} data-testid={`${scope}-op-${path || 'root'}`}>
            {BOOLEANS.map((o) => (
              <option key={o}>{o}</option>
            ))}
          </select>
        </label>
      )}
      {ordered(paramNames(node)).map((k) => {
        const now = getParam(node, k) ?? 0
        const full = paramPath(path, k)
        return (
          <Field
            key={k}
            label={paramLabel(k)}
            value={short(now)}
            testId={`${scope}-param-${full}`}
            commit={(t) => {
              const v = parseNumber(t)
              if (v === null) return 'Not a number'
              const r = setParam(solid.props, full, v)
              if (!r.ok) return why(r.error, full)
              run(`SOLIDPARAM ${solid.id} ${full} ${v}`)
              return null
            }}
          />
        )
      })}
      {node.op === 'BREP' && <p className="hist-note">An imported solid brings no history: what you do to it from here on is listed after this step.</p>}
      <div className="hist-actions">
        {modes.map((m) => (
          <button key={m} className="btn btn-sm" onClick={() => run(`EDITFEATURE ${at}${modes.length > 1 ? ` ${m}` : ''}`, m === 'Edges')} data-testid={`${scope}-edit-${m.toLowerCase()}-${path || 'root'}`}>
            {MODE_LABEL[m]}
          </button>
        ))}
        {item.spine && (
          <button className="btn btn-sm ghost" onClick={() => history('Rollback')} data-testid={`${scope}-roll-${path || 'root'}`}>
            Roll back to here
          </button>
        )}
        <span className="hist-order">
          <button className="icon-btn" disabled={!item.canEarlier} title="Move one step earlier" aria-label={`Move ${item.label} one step earlier`} onClick={() => (history('Earlier'), moved(path === '' ? '0' : `${path}.0`))} data-testid={`${scope}-earlier-${path || 'root'}`}>
            <UiIcon name="arrow-up" />
          </button>
          <button className="icon-btn" disabled={!item.canLater} title="Move one step later" aria-label={`Move ${item.label} one step later`} onClick={() => (history('Later'), moved(up))} data-testid={`${scope}-later-${path || 'root'}`}>
            <UiIcon name="arrow-down" />
          </button>
          <button className="icon-btn" disabled={!item.canSuppress} title="Delete this operation" aria-label={`Delete ${item.label}`} onClick={() => (history('Delete'), moved(null))} data-testid={`${scope}-delete-${path || 'root'}`}>
            <UiIcon name="trash" />
          </button>
        </span>
      </div>
    </div>
  )
}

/** El motivo solo, sin repetir la ruta que el campo ya dice. */
function why(error: string, path: string): string {
  const t = error.replace(path, '').replace(/^[\s:]+/, '')
  return t.charAt(0).toUpperCase() + t.slice(1)
}

/** Lo que aporta una operación, para marcarlo en la vista: sus aristas, su herramienta o su forma. */
function ghostsOf(solid: Solid, item: HistoryItem): Entity[] {
  const { node } = item
  const as = (props: SolidProps, i: number): Entity => ({ id: `feature-${i}`, type: 'SOLID3D', layer: solid.layer, props })
  if (node.op === 'FILLETEDGE' || node.op === 'CHAMFEREDGE') {
    const topo = solidTopology(node.solid)
    if (!topo) return []
    return node.edges.flatMap((r, i): Entity[] => {
      const hit = nearestEdge(topo, r.at, Math.max(topo.diag * 1e-3, 1e-6))
      if (!hit) return []
      const e = topo.edges[hit.edge]
      return [{ id: `feature-${i}`, type: 'POLYLINE', layer: solid.layer, props: { vertices: e.pts as Vec3[], closed: e.closed } }]
    })
  }
  if ('operands' in node && node.from !== 'EXTRUDE' && node.from !== 'REVOLVE') return node.from ? [] : node.operands.slice(1).map(as)
  return item.base && node.op !== 'BREP' ? [as(node, 0)] : []
}

/** Marca la operación en la vista mientras está abierta o con el cursor encima. */
function useFeatureMark(solid: Solid | null, item: HistoryItem | undefined): void {
  const set = useStore((s) => s.setAgentOverlay)
  useEffect(() => {
    if (!solid || !item || useStore.getState().agentOverlay) return
    const mine = { ghosts: ghostsOf(solid, item), marks: [], tone: 'touched' as const }
    if (!mine.ghosts.length) return
    set(mine)
    // Si mientras tanto el agente puso lo suyo, no se le borra.
    return () => {
      if (useStore.getState().agentOverlay === mine) set(null)
    }
  }, [solid, item, set])
}

/** Fallo del núcleo exacto con el árbol activo (null si no falló o todavía no se sabe). */
function kernelFailure(props: SolidProps): { op: string; message: string; path?: string } | null {
  const r = kernelResult(JSON.stringify(activeSolid(props)))
  return r && !r.ok ? { op: r.op, message: r.message, path: r.path } : null
}

/**
 * La historia de un sólido: sus operaciones en el orden en que se hicieron (la base arriba, las herramientas debajo de su operación). Cada una se abre para cambiar sus
 * medidas, su boceto, su nombre o su lugar, y se apaga con su casilla. La usan Propiedades y el panel SOLIDHISTORY. Todo pasa por comandos: cada cambio es un paso de deshacer.
 */
export function SolidHistory({ solid, scope }: { solid: Solid; scope: string }) {
  const runScript = useStore((s) => s.runScript)
  const editing = useStore((s) => s.doc.featureEdit)
  const [open, setOpen] = useState<string | null>(null)
  const [hover, setHover] = useState<string | null>(null)
  const [kernelTick, setKernelTick] = useState(0)
  useEffect(() => onKernelResults(() => setKernelTick((t) => t + 1)), [])
  useEffect(() => setOpen(null), [solid.id])

  const props = solid.props
  const items = useMemo(() => historyItems(props), [props])
  const issues = useMemo(() => new Map(historyIssues(props, kernelFailure(props)).map((i) => [i.path, i.message])), [props, kernelTick])
  const rolled = rolledBackCount(props)
  useFeatureMark(editing ? null : solid, items.find((i) => i.path === (hover ?? open)))

  const run: Run = (text, wait) => {
    // Como un botón de la barra: cancela el comando en curso y, salvo que haya que elegir en el dibujo, no deja nada esperando.
    void runScript(text, { fresh: true, finish: wait ? 'leave' : 'cancel' }).finally(focusCommandLine)
  }
  const spine = items.filter((i) => i.spine)
  const lastBuilt = rolled ? spine[spine.findIndex((i) => i.state === 'rolledBack') - 1]?.path : undefined
  // La línea va después de las herramientas de la última operación que se ve.
  const mark = lastBuilt === undefined ? -1 : items.findIndex((i, k) => k > items.findIndex((x) => x.path === lastBuilt) && i.spine)

  return (
    <ol className="hist-list" onMouseLeave={() => setHover(null)}>
      {items.map((it, k) => {
        const err = issues.get(it.path)
        const isOpen = open === it.path
        return [
          k === mark && (
            <li key="marker" className="hist-marker" data-testid={`${scope}-rolled`}>
              <span title="These operations are not built. What you do to the solid now goes here, before them.">
                {rolled} operation{rolled === 1 ? '' : 's'} rolled back
              </span>
              <button className="btn btn-sm" onClick={() => run(`-SOLIDHISTORY ${solid.id} Forward`)} data-testid={`${scope}-forward`}>
                Roll forward
              </button>
            </li>
          ),
          <li key={it.path} className={`hist-item hist-${it.state}${isOpen ? ' hist-open' : ''}`} style={{ paddingLeft: `${it.depth * 14}px` }} data-testid={`${scope}-item-${it.path || 'root'}`}>
            <div className="hist-row" onMouseEnter={() => setHover(it.path)}>
              <input
                type="checkbox"
                checked={!it.node.suppressed}
                disabled={!it.canSuppress}
                title={it.canSuppress ? 'Active (clear to suppress)' : 'The base of the solid cannot be suppressed'}
                aria-label={`${it.label} active`}
                onChange={(e) => run(`-SOLIDHISTORY ${solid.id} ${e.target.checked ? 'Unsuppress' : 'Suppress'} ${tok(it.path)}`)}
                data-testid={`${scope}-active-${it.path || 'root'}`}
              />
              <button className="hist-name" onClick={() => setOpen(isOpen ? null : it.path)} aria-expanded={isOpen} data-testid={`${scope}-open-${it.path || 'root'}`}>
                <UiIcon name={isOpen ? 'caret-down' : 'chevron-right'} size={12} />
                <span className="hist-label">{it.label}</span>
                <span className="hist-summary">{it.summary}</span>
              </button>
              {it.state !== 'active' && <span className="hist-tag">{{ suppressed: 'off', rolledBack: 'rolled back', off: 'off' }[it.state]}</span>}
            </div>
            {err && (
              <p className="hist-error" role="alert">
                {err}
              </p>
            )}
            {isOpen && <Details solid={solid} item={it} run={run} scope={scope} moved={setOpen} />}
          </li>,
        ]
      })}
    </ol>
  )
}
