import { useState } from 'react'
import { useStore } from '../store/store'
import { assemblyIndex, billOfMaterials, bomCsv, childNodes, topNodes, type AssemblyNode, type ComponentKind } from '../core/assembly/structure'
import { UiIcon } from './uiIcons'

const KIND: Record<ComponentKind, string> = { assembly: 'Assembly', part: 'Part', loose: 'Solids' }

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

  const toggle = (key: string) =>
    setExpanded((s) => {
      const next = new Set(s)
      if (!next.delete(key)) next.add(key)
      return next
    })
  const done = () => {
    setPicked(null)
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
            <div className="asm-body" role="tree" aria-label="Components">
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
                  onClick={() => setPicked(node)}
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
                  <span className="asm-kind">{KIND[node.kind]}</span>
                  <span className="asm-solids" title="Solids per unit">
                    {node.kind === 'loose' ? '' : `${node.solids} solid(s)`}
                  </span>
                </div>
              ))}
            </div>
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
