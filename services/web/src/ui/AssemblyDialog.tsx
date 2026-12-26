import { useState } from 'react'
import { useStore } from '../store/store'
import { assemblyIndex, billOfMaterials, bomCsv, childNodes, topNodes, type AssemblyNode, type ComponentKind } from '../core/assembly/structure'
import { JOINT_LABEL, jointValues, solveAssembly } from '../core/assembly/joints'
import type { JointStatus } from '../core/assembly/jointSolver'
import type { JointDef } from '../core/document/types'
import { UiIcon } from './uiIcons'

const KIND: Record<ComponentKind, string> = { assembly: 'Assembly', part: 'Part', loose: 'Solids' }
const DEG = 180 / Math.PI
const round = (v: number): number => Math.round(v * 1e6) / 1e6
/** Ángulo en (−180, 180] para el deslizador. */
const wrap = (deg: number): number => deg - 360 * Math.ceil((deg - 180) / 360)

type SetJointValue = (id: string, patch: { angle?: number; offset?: number }, phase?: 'live' | 'end') => void

/**
 * Un valor de una unión: campo numérico (se aplica con Enter o al salir) y, para un ángulo, un deslizador que
 * mueve las piezas en vivo (un paso de deshacer por gesto).
 */
function JointValue({ joint, dof, setValue }: { joint: JointDef; dof: 'angle' | 'offset'; setValue: SetJointValue }) {
  const value = dof === 'angle' ? (joint.angle ?? 0) * DEG : (joint.offset ?? 0)
  const [text, setText] = useState<string | null>(null)
  const patch = (v: number) => (dof === 'angle' ? { angle: v / DEG } : { offset: v })
  const commit = () => {
    if (text === null) return
    const v = Number(text)
    setText(null)
    if (text.trim() && Number.isFinite(v)) setValue(joint.id, patch(v))
  }
  const label = dof === 'angle' ? 'Angle (°)' : joint.type === 'distance' ? 'Distance' : 'Offset'
  return (
    <label className="asm-field">
      <span>{label}</span>
      {dof === 'angle' && (
        <input
          type="range"
          min={-180}
          max={180}
          step={1}
          value={wrap(value)}
          aria-label={`${label} slider`}
          onChange={(e) => setValue(joint.id, patch(Number(e.target.value)), 'live')}
          onPointerUp={(e) => setValue(joint.id, patch(Number(e.currentTarget.value)), 'end')}
          onKeyUp={(e) => setValue(joint.id, patch(Number(e.currentTarget.value)), 'end')}
          data-testid="joint-angle-slider"
        />
      )}
      <input
        type="number"
        className="asm-num"
        value={text ?? round(value)}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit()
        }}
        data-testid={`joint-${dof}`}
      />
    </label>
  )
}

/**
 * ASSEMBLY: la estructura del ensamble del dibujo (componentes de primer nivel y, debajo, sus componentes
 * agrupados por bloque con su cantidad) y la lista de piezas. Desde un componente: seleccionar, aislar u ocultar las
 * inserciones de primer nivel que lo contienen; «Show all» termina el aislamiento. La lista se descarga como CSV.
 */
export function AssemblyDialog() {
  const open = useStore((s) => s.assemblyOpen)
  const doc = useStore((s) => s.doc)
  const docName = useStore((s) => s.docName)
  const close = useStore((s) => s.closeAssembly)
  const act = useStore((s) => s.assemblyAct)
  const jointAct = useStore((s) => s.jointAct)
  const setJointValue = useStore((s) => s.setJointValue)
  useStore((s) => s.version) // las uniones cambian el dibujo: se vuelve a dibujar con cada cambio
  const [pickedJoint, setPickedJoint] = useState<string | null>(null)
  const [tab, setTab] = useState<'tree' | 'bom'>('tree')
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const [picked, setPicked] = useState<AssemblyNode | null>(null)
  if (!open) return null

  const entities = doc.editingBlock ? doc.entities : doc.modelEntities
  const index = assemblyIndex(doc.blocks)
  const rows: Array<{ node: AssemblyNode; depth: number }> = []
  const walk = (list: AssemblyNode[], depth: number) => {
    for (const node of list) {
      rows.push({ node, depth })
      if (node.expandable && expanded.has(node.key)) walk(childNodes(node, index), depth + 1)
    }
  }
  walk(topNodes(entities, index), 0)
  const bom = tab === 'bom' ? billOfMaterials(entities, doc.blocks) : []
  // Uniones del ensamble: sólo en el modelo, con su estado (un diagnóstico sin tocar el dibujo).
  const joints = doc.editingBlock ? [] : doc.joints
  const status: Map<string, JointStatus> = joints.length && tab === 'tree' ? solveAssembly(doc).status : new Map()
  const grounded = new Set(doc.grounded)
  const joint = joints.find((j) => j.id === pickedJoint) ?? null
  const nameOf = (id: string) => {
    const e = doc.getEntity(id)
    return e?.type === 'INSERT' ? e.props.name : '?'
  }
  const component = picked && !picked.key.includes('/') && picked.kind !== 'loose' ? picked.ids[0] : null

  const toggle = (key: string) =>
    setExpanded((s) => {
      const next = new Set(s)
      if (!next.delete(key)) next.add(key)
      return next
    })
  const done = () => {
    setPicked(null)
    setPickedJoint(null)
    close()
  }
  const run = (action: 'select' | 'isolate' | 'hide' | 'show') => {
    act(action, picked?.ids ?? [])
    setPicked(null)
  }
  const download = () => {
    const blob = new Blob([bomCsv(bom)], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${(docName || 'drawing').replace(/\.[a-z0-9]{2,4}$/i, '')}-parts.csv`
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <div className="modal-backdrop" onClick={done} data-testid="assembly-dialog">
      <div className="modal asm-modal" role="dialog" aria-modal="true" aria-labelledby="asm-title" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 id="asm-title">Assembly</h2>
          <button className="icon-btn" onClick={done} aria-label="Close">
            <UiIcon name="close" />
          </button>
        </div>
        <div className="options-tabs" role="tablist">
          {(
            [
              ['tree', 'Structure'],
              ['bom', 'Parts list'],
            ] as const
          ).map(([id, label]) => (
            <button key={id} role="tab" aria-selected={tab === id} className={`options-tab${tab === id ? ' active' : ''}`} onClick={() => setTab(id)} data-testid={`asm-tab-${id}`}>
              {label}
            </button>
          ))}
        </div>
        {tab === 'tree' ? (
          <>
            <div className={`asm-body${joint ? ' asm-body-short' : ''}`} role="tree" aria-label="Components">
              {rows.length === 0 && <p className="muted asm-empty">No components: the drawing has no block references or solids in 3D.</p>}
              {rows.map(({ node, depth }) => (
                <div
                  key={node.key}
                  role="treeitem"
                  aria-level={depth + 1}
                  aria-selected={picked?.key === node.key}
                  aria-expanded={node.expandable ? expanded.has(node.key) : undefined}
                  className={`asm-row${picked?.key === node.key ? ' picked' : ''}`}
                  style={{ paddingLeft: 6 + depth * 16 }}
                  onClick={() => {
                    setPicked(node)
                    setPickedJoint(null)
                  }}
                  onDoubleClick={() => node.expandable && toggle(node.key)}
                  data-testid="asm-row"
                  data-name={node.name}
                  data-depth={depth}
                >
                  <button
                    className="asm-twisty"
                    aria-label={expanded.has(node.key) ? 'Collapse' : 'Expand'}
                    disabled={!node.expandable}
                    onClick={(e) => {
                      e.stopPropagation()
                      toggle(node.key)
                    }}
                    data-testid="asm-twisty"
                  >
                    {node.expandable ? (expanded.has(node.key) ? '▾' : '▸') : ''}
                  </button>
                  <span className="asm-name">{node.name}</span>
                  {(depth > 0 || node.kind === 'loose') && <span className="asm-qty">×{node.qty}</span>}
                  {depth === 0 && grounded.has(node.ids[0]) && node.kind !== 'loose' && <span className="asm-kind asm-grounded">grounded</span>}
                  <span className="asm-kind">{KIND[node.kind]}</span>
                  <span className="asm-solids" title="Solids per unit">
                    {node.kind === 'loose' ? '' : `${node.solids} solid(s)`}
                  </span>
                </div>
              ))}
              {joints.length > 0 && (
                <div role="treeitem" aria-level={1} aria-expanded={expanded.has('joints')} className="asm-row" onClick={() => toggle('joints')} data-testid="asm-joints">
                  <span className="asm-twisty">{expanded.has('joints') ? '▾' : '▸'}</span>
                  <span className="asm-name">Joints</span>
                  <span className="asm-qty">×{joints.length}</span>
                </div>
              )}
              {expanded.has('joints') &&
                joints.map((j) => {
                  const state = status.get(j.id)?.state ?? 'ok'
                  return (
                    <div
                      key={j.id}
                      role="treeitem"
                      aria-level={2}
                      aria-selected={pickedJoint === j.id}
                      className={`asm-row${pickedJoint === j.id ? ' picked' : ''}`}
                      style={{ paddingLeft: 22 }}
                      onClick={() => {
                        setPickedJoint(j.id)
                        setPicked(null)
                      }}
                      data-testid="asm-joint-row"
                      data-name={j.name}
                    >
                      <span className="asm-name">{j.name}</span>
                      <span className="asm-kind">{JOINT_LABEL[j.type]}</span>
                      <span className="asm-kind">
                        {nameOf(j.a.id)} → {nameOf(j.b.id)}
                      </span>
                      <span className={`asm-state asm-state-${state}`} title={status.get(j.id)?.message} data-testid="asm-joint-state">
                        {state}
                      </span>
                    </div>
                  )
                })}
            </div>
            {joint && (
              <div className="asm-joint" data-testid="asm-joint-editor">
                {jointValues(joint.type).map((dof) => (
                  <JointValue key={`${joint.id}-${dof}`} joint={joint} dof={dof} setValue={setJointValue} />
                ))}
                <div className="asm-joint-actions">
                  <button className="btn" onClick={() => jointAct('flip', joint.id)} data-testid="joint-flip">
                    Flip
                  </button>
                  <button className="btn" onClick={() => jointAct('suppress', joint.id)} data-testid="joint-suppress">
                    {joint.suppressed ? 'Unsuppress' : 'Suppress'}
                  </button>
                  <button
                    className="btn"
                    onClick={() => {
                      jointAct('delete', joint.id)
                      setPickedJoint(null)
                    }}
                    data-testid="joint-delete"
                  >
                    Delete
                  </button>
                </div>
              </div>
            )}
            <p className="asm-note muted">A nested component acts on the top-level reference that contains it.</p>
            <div className="modal-actions">
              <button className="btn" disabled={!picked} onClick={() => run('select')} data-testid="asm-select">
                Select
              </button>
              <button className="btn" disabled={!picked} onClick={() => run('isolate')} data-testid="asm-isolate">
                Isolate
              </button>
              <button className="btn" disabled={!picked} onClick={() => run('hide')} data-testid="asm-hide">
                Hide
              </button>
              <button className="btn" onClick={() => run('show')} data-testid="asm-show">
                Show all
              </button>
              {component && (
                <button className="btn" onClick={() => jointAct('ground', component)} data-testid="asm-ground">
                  {grounded.has(component) ? 'Unground' : 'Ground'}
                </button>
              )}
              {joints.length > 0 && (
                <button className="btn" onClick={() => jointAct('update', '')} data-testid="asm-update" title="Find the joint faces again and solve">
                  Update
                </button>
              )}
            </div>
          </>
        ) : (
          <>
            <div className="asm-body">
              <table className="xref-table asm-table" data-testid="asm-bom">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>Name</th>
                    {bom.some((r) => r.part) && <th>Description</th>}
                    <th>Type</th>
                    <th>Quantity</th>
                    <th>Solids per unit</th>
                  </tr>
                </thead>
                <tbody>
                  {bom.map((r) => (
                    <tr key={r.item}>
                      <td>{r.item}</td>
                      <td>{r.name}</td>
                      {bom.some((x) => x.part) && <td>{r.part?.description}</td>}
                      <td>{KIND[r.kind]}</td>
                      <td>{r.qty}</td>
                      <td>{r.kind === 'loose' ? '' : r.solids}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="modal-actions">
              <button className="btn" disabled={!bom.length} onClick={download} data-testid="asm-csv">
                Download CSV
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
