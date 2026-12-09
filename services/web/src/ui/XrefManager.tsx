import { useEffect, useState } from 'react'
import { useStore } from '../store/store'
import { XREF_STATUS_TEXT, type XrefOp } from '../core/commands/types'
import type { XrefPathType } from '../core/document/types'

const PATH_TYPE: Record<XrefPathType, string> = { relative: 'Relative', full: 'Full', none: 'No path' }

/**
 * Administrador de referencias externas (XREF): estado de cada pieza vinculada y sus acciones (recargar,
 * descargar, desvincular, unir al dibujo, cambiar la ruta o el archivo, abrir la fuente). Cada acción es un paso de
 * deshacer.
 */
export function XrefManager() {
  const open = useStore((s) => s.xrefManagerOpen)
  useStore((s) => s.xrefRev) // se redibuja cuando cambia el estado de las referencias
  useStore((s) => s.version)
  const rows = useStore((s) => s.xrefRows)()
  const close = useStore((s) => s.closeXrefManager)
  const act = useStore((s) => s.xrefAct)
  const setPathType = useStore((s) => s.xrefSetPathType)
  const relink = useStore((s) => s.xrefRelink)
  const openSource = useStore((s) => s.xrefOpen)
  const listFiles = useStore((s) => s.xrefFiles)
  const submit = useStore((s) => s.submitCommand)
  const [selected, setSelected] = useState<string | null>(null)
  const [bindType, setBindType] = useState<'bind' | 'insert'>('bind')
  const [files, setFiles] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (open) void listFiles().then(setFiles)
  }, [open, listFiles])
  if (!open) return null
  const row = rows.find((r) => r.name === selected) ?? rows[0] ?? null
  const run = async (op: XrefOp, names: string[]) => {
    setBusy(true)
    await act(op, names).finally(() => setBusy(false))
  }
  const doRelink = async (path: string | null) => {
    if (!row) return
    setBusy(true)
    await relink(row.name, path).finally(() => setBusy(false))
  }
  return (
    <div className="modal-backdrop" onClick={close} data-testid="xref-manager">
      <div className="modal xref-modal xref-manager" role="dialog" aria-modal="true" aria-labelledby="xref-manager-title" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 id="xref-manager-title">External References</h2>
          <button className="btn" onClick={close} aria-label="Close" data-testid="xref-manager-close">
            ✕
          </button>
        </div>
        {rows.length === 0 ? (
          <p className="xref-intro">This drawing has no external references. Use Attach… to link a drawing or a STEP part.</p>
        ) : (
          <table className="xref-table">
            <thead>
              <tr>
                <th>Reference</th>
                <th>Status</th>
                <th>Type</th>
                <th>Inserts</th>
                <th>Found at</th>
                <th>Saved path</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.name} className={r.name === row?.name ? 'is-selected' : undefined} onClick={() => setSelected(r.name)} data-testid={`xref-mgr-row-${r.name}`}>
                  <td>{r.name}</td>
                  <td className={'xref-status is-' + r.status} title={r.message} data-testid={`xref-mgr-status-${r.name}`}>
                    {XREF_STATUS_TEXT[r.status]}
                  </td>
                  <td>{r.overlay ? 'Overlay' : 'Attach'}</td>
                  <td>{r.instances}</td>
                  <td className="xref-path" title={r.found ?? ''}>
                    {r.found ?? '—'}
                  </td>
                  <td className="xref-path" title={r.path}>
                    {r.path || '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {row && (
          <div className="xref-actions" data-testid="xref-mgr-actions">
            <div className="xref-actions-row">
              <button className="btn" disabled={busy} onClick={() => void run('reload', [row.name])} data-testid="xref-mgr-reload">
                Reload
              </button>
              <button className="btn" disabled={busy || row.status === 'unloaded'} onClick={() => void run('unload', [row.name])} data-testid="xref-mgr-unload">
                Unload
              </button>
              <button className="btn" disabled={busy} onClick={() => void run('detach', [row.name])} data-testid="xref-mgr-detach">
                Detach
              </button>
              <span className="xref-bind">
                <button className="btn" disabled={busy || row.status === 'unloaded'} onClick={() => void run(bindType, [row.name])} data-testid="xref-mgr-bind">
                  Bind
                </button>
                <select value={bindType} onChange={(e) => setBindType(e.target.value as 'bind' | 'insert')} aria-label="Bind type" data-testid="xref-mgr-bind-type">
                  <option value="bind">Bind (NAME$0$layer)</option>
                  <option value="insert">Insert (merge layers)</option>
                </select>
              </span>
              <button className="btn" disabled={busy || !row.found} onClick={() => openSource(row.name)} data-testid="xref-mgr-open">
                Open
              </button>
            </div>
            <div className="xref-actions-row">
              <label>
                Path type{' '}
                <select value={row.pathType} disabled={busy} onChange={(e) => setPathType(row.name, e.target.value as XrefPathType)} data-testid="xref-mgr-path-type">
                  {(['relative', 'full', 'none'] as XrefPathType[]).map((t) => (
                    <option key={t} value={t}>
                      {PATH_TYPE[t]}
                    </option>
                  ))}
                </select>
              </label>
              {files.length > 0 && (
                <label>
                  File{' '}
                  <select value="" disabled={busy} onChange={(e) => e.target.value && void doRelink(e.target.value)} data-testid="xref-mgr-relink">
                    <option value="">Choose from the working folder…</option>
                    {files.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <button className="btn" disabled={busy} onClick={() => void doRelink(null)} data-testid="xref-mgr-browse">
                Browse…
              </button>
            </div>
          </div>
        )}
        <div className="modal-actions">
          <button
            className="btn"
            onClick={() => {
              close()
              submit('XATTACH')
            }}
            data-testid="xref-mgr-attach"
          >
            Attach…
          </button>
          <button className="btn" disabled={busy || rows.length === 0} onClick={() => void run('reload', rows.filter((r) => r.status !== 'unloaded').map((r) => r.name))} data-testid="xref-mgr-reload-all">
            Reload all
          </button>
          <button className="btn primary" onClick={close}>
            Close
          </button>
        </div>
      </div>
    </div>
  )
}

/** Aviso que no bloquea: una fuente cambió (Reload) o no se encontró al abrir (External References…). */
export function XrefNoticeBar() {
  const notice = useStore((s) => s.xrefNotice)
  const act = useStore((s) => s.xrefAct)
  const dismiss = useStore((s) => s.dismissXrefNotice)
  const manager = useStore((s) => s.openXrefManager)
  if (!notice) return null
  const names = notice.names.join(', ')
  const changed = notice.kind === 'changed'
  return (
    <div className="solid-convert-bar xref-notice" role="status" data-testid="xref-notice">
      <span className="solid-convert-text" title={names}>
        {changed
          ? notice.names.length === 1
            ? `An external reference has changed: ${names}`
            : `${notice.names.length} external references have changed: ${names}`
          : `External reference(s) not found, shown from the copy saved in the drawing: ${names}`}
      </span>
      {changed ? (
        <button
          className="btn primary"
          onClick={() => {
            dismiss()
            void act('reload', notice.names)
          }}
          data-testid="xref-notice-reload"
        >
          Reload
        </button>
      ) : (
        <button
          className="btn"
          onClick={() => {
            dismiss()
            manager()
          }}
          data-testid="xref-notice-manager"
        >
          External References…
        </button>
      )}
      <button className="btn" onClick={dismiss} aria-label="Dismiss" data-testid="xref-notice-dismiss">
        ✕
      </button>
    </div>
  )
}
