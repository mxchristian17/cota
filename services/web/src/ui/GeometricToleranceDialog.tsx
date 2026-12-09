import { useEffect, useState } from 'react'
import { GDT_GLYPHS, GDT_SYMBOLS, gdtLayout, gdtSymbolInfo, type GdtFrame, type GdtMc, type GdtSymbol } from '../core/dimension/gdt'
import { focusCommandLine } from './focus'
import { UiIcon } from './uiIcons'

/**
 * Diálogo «Geometric Tolerance», como el del CAD clásico: dos renglones con símbolo, dos tolerancias (⌀,
 * valor y condición de material) y tres referencias; debajo, altura y símbolo de zona proyectada e identificador de
 * referencia, con la vista previa del cuadro.
 */

/** Pedido abierto por TOLERANCE (fuera del store: la respuesta es una promesa). */
let request: { initial: GdtFrame; resolve: (f: GdtFrame | null) => void } | null = null
const listeners = new Set<() => void>()

export function requestToleranceDialog(initial: GdtFrame): Promise<GdtFrame | null> {
  request?.resolve(null)
  return new Promise((resolve) => {
    request = { initial, resolve }
    listeners.forEach((l) => l())
  })
}

interface TolCell {
  diameter: boolean
  value: string
  mc: GdtMc
}
interface RefCell {
  letter: string
  mc: GdtMc
}
interface RowForm {
  symbol: GdtSymbol | null
  tols: [TolCell, TolCell]
  datums: [RefCell, RefCell, RefCell]
}
interface Form {
  rows: [RowForm, RowForm]
  height: string
  projected: boolean
  datumId: string
}

const tolCell = (t?: { diameter?: boolean; value: string; mc?: GdtMc }): TolCell => ({ diameter: !!t?.diameter, value: t?.value ?? '', mc: t?.mc ?? '' })
const refCell = (r?: { letter: string; mc?: GdtMc }): RefCell => ({ letter: r?.letter ?? '', mc: r?.mc ?? '' })

function toForm(f: GdtFrame): Form {
  const row = (i: number): RowForm => {
    const r = f.rows[i]
    return { symbol: r?.symbol ?? null, tols: [tolCell(r?.tols[0]), tolCell(r?.tols[1])], datums: [refCell(r?.datums[0]), refCell(r?.datums[1]), refCell(r?.datums[2])] }
  }
  return { rows: [row(0), row(1)], height: f.height ?? '', projected: !!f.projected, datumId: f.datumId ?? '' }
}

function formToFrame(form: Form): GdtFrame {
  const rows = form.rows
    .map((r) => ({
      symbol: r.symbol,
      tols: r.tols.filter((t) => t.value.trim()).map((t) => ({ ...(t.diameter ? { diameter: true } : {}), value: t.value.trim(), ...(t.mc ? { mc: t.mc } : {}) })),
      datums: r.datums.filter((d) => d.letter.trim()).map((d) => ({ letter: d.letter.trim().toUpperCase(), ...(d.mc ? { mc: d.mc } : {}) })),
    }))
    .filter((r) => r.symbol || r.tols.length || r.datums.length)
  return {
    rows,
    ...(form.height.trim() ? { height: form.height.trim() } : {}),
    ...(form.projected ? { projected: true } : {}),
    ...(form.datumId.trim() ? { datumId: form.datumId.trim().toUpperCase() } : {}),
  }
}

/** Símbolo de una característica dibujado con sus trazos (cuadrado unitario, y hacia arriba). */
function Glyph({ id, size = 18 }: { id: GdtSymbol; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="-0.15 -0.15 1.3 1.3" aria-hidden="true">
      {GDT_GLYPHS[id].map((st, i) => (
        <polyline key={i} points={st.map(([x, y]) => `${x},${1 - y}`).join(' ')} fill="none" stroke="currentColor" strokeWidth={0.09} strokeLinecap="round" strokeLinejoin="round" />
      ))}
    </svg>
  )
}

/** Vista previa del cuadro con la misma geometría que el dibujo. */
function Preview({ frame }: { frame: GdtFrame }) {
  const lay = gdtLayout(frame, 1)
  if (!lay.segs.length) return <div className="gdt-preview empty">Empty frame</div>
  const [x0, y0, x1, y1] = lay.box
  const m = 0.6
  return (
    <svg className="gdt-preview" viewBox={`${x0 - m} ${-y1 - m} ${x1 - x0 + 2 * m} ${y1 - y0 + 2 * m}`} preserveAspectRatio="xMidYMid meet" data-testid="tol-preview">
      {lay.segs.map(([a, b], i) => (
        <line key={`s${i}`} x1={a[0]} y1={-a[1]} x2={b[0]} y2={-b[1]} stroke="currentColor" strokeWidth={0.08} />
      ))}
      {lay.strokes.map((st, i) => (
        <polyline key={`t${i}`} points={st.map(([x, y]) => `${x},${-y}`).join(' ')} fill="none" stroke="currentColor" strokeWidth={0.07} strokeLinecap="round" strokeLinejoin="round" />
      ))}
    </svg>
  )
}

const MC_OPTIONS: Array<[GdtMc, string]> = [['', '—'], ['M', 'Ⓜ'], ['L', 'Ⓛ'], ['S', 'Ⓢ']]

function McSelect({ value, onChange, testId, label }: { value: GdtMc; onChange: (v: GdtMc) => void; testId: string; label: string }) {
  return (
    <select className="gdt-mc" value={value} onChange={(e) => onChange(e.target.value as GdtMc)} data-testid={testId} aria-label={label} title="Material condition">
      {MC_OPTIONS.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  )
}

export function GeometricToleranceDialog() {
  const [form, setForm] = useState<Form | null>(null)
  /** Renglón cuyo símbolo se está eligiendo. */
  const [picking, setPicking] = useState<number | null>(null)
  useEffect(() => {
    const l = () => {
      setForm(request ? toForm(request.initial) : null)
      setPicking(null)
    }
    listeners.add(l)
    return () => {
      listeners.delete(l)
    }
  }, [])
  if (!form || !request) return null
  const done = (r: GdtFrame | null) => {
    const q = request
    request = null
    setForm(null)
    q?.resolve(r)
    focusCommandLine()
  }
  const setRow = (ri: number, fn: (r: RowForm) => RowForm) => {
    const rows = [...form.rows] as Form['rows']
    rows[ri] = fn(rows[ri])
    setForm({ ...form, rows })
  }
  const setTol = (ri: number, ti: number, patch: Partial<TolCell>) =>
    setRow(ri, (r) => {
      const tols = [...r.tols] as RowForm['tols']
      tols[ti] = { ...tols[ti], ...patch }
      return { ...r, tols }
    })
  const setRef = (ri: number, di: number, patch: Partial<RefCell>) =>
    setRow(ri, (r) => {
      const datums = [...r.datums] as RowForm['datums']
      datums[di] = { ...datums[di], ...patch }
      return { ...r, datums }
    })
  const frame = formToFrame(form)
  return (
    <div className="modal-backdrop" onClick={() => done(null)} data-testid="tol-dialog" translate="no">
      <div
        className="modal gdt-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="gdt-title"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return
          if (picking !== null) setPicking(null)
          else done(null)
        }}
      >
        <div className="modal-header">
          <h2 id="gdt-title">Geometric Tolerance</h2>
          <button className="icon-btn" onClick={() => done(null)} aria-label="Close">
            <UiIcon name="close" />
          </button>
        </div>
        <div className="gdt-grid">
          <span className="gdt-head">Sym</span>
          <span className="gdt-head">Tolerance 1</span>
          <span className="gdt-head">Tolerance 2</span>
          <span className="gdt-head">Datum 1</span>
          <span className="gdt-head">Datum 2</span>
          <span className="gdt-head">Datum 3</span>
          {form.rows.map((r, ri) => [
            <button
              key={`sym${ri}`}
              className={'gdt-sym' + (picking === ri ? ' on' : '')}
              onClick={() => setPicking(picking === ri ? null : ri)}
              title={r.symbol ? gdtSymbolInfo(r.symbol).label : 'Choose symbol'}
              aria-label={`Row ${ri + 1} symbol: ${r.symbol ? gdtSymbolInfo(r.symbol).label : 'none'}`}
              data-testid={`tol-sym-${ri}`}
            >
              {r.symbol ? <Glyph id={r.symbol} /> : null}
            </button>,
            ...r.tols.map((t, ti) => (
              <span key={`tol${ri}${ti}`} className="gdt-cell">
                <button
                  className={'gdt-dia' + (t.diameter ? ' on' : '')}
                  aria-pressed={t.diameter}
                  onClick={() => setTol(ri, ti, { diameter: !t.diameter })}
                  title="Diameter zone"
                  aria-label={`Row ${ri + 1} tolerance ${ti + 1} diameter`}
                  data-testid={`tol-dia-${ri}-${ti}`}
                >
                  ⌀
                </button>
                <input
                  className="gdt-value"
                  value={t.value}
                  onChange={(e) => setTol(ri, ti, { value: e.target.value })}
                  aria-label={`Row ${ri + 1} tolerance ${ti + 1} value`}
                  data-testid={`tol-val-${ri}-${ti}`}
                />
                <McSelect value={t.mc} onChange={(mc) => setTol(ri, ti, { mc })} testId={`tol-mc-${ri}-${ti}`} label={`Row ${ri + 1} tolerance ${ti + 1} material condition`} />
              </span>
            )),
            ...r.datums.map((d, di) => (
              <span key={`ref${ri}${di}`} className="gdt-cell">
                <input
                  className="gdt-letter"
                  value={d.letter}
                  maxLength={5}
                  onChange={(e) => setRef(ri, di, { letter: e.target.value.toUpperCase() })}
                  aria-label={`Row ${ri + 1} datum ${di + 1}`}
                  data-testid={`tol-datum-${ri}-${di}`}
                />
                <McSelect value={d.mc} onChange={(mc) => setRef(ri, di, { mc })} testId={`tol-datum-mc-${ri}-${di}`} label={`Row ${ri + 1} datum ${di + 1} material condition`} />
              </span>
            )),
          ])}
        </div>
        {picking !== null && (
          <div className="gdt-symbols" role="listbox" aria-label="Symbol" data-testid="tol-symbols">
            {GDT_SYMBOLS.map((s) => (
              <button
                key={s.id}
                role="option"
                aria-selected={form.rows[picking].symbol === s.id}
                className={'gdt-sym' + (form.rows[picking].symbol === s.id ? ' on' : '')}
                title={s.label}
                aria-label={s.label}
                onClick={() => {
                  setRow(picking, (r) => ({ ...r, symbol: s.id }))
                  setPicking(null)
                }}
                data-testid={`tol-symbol-${s.id}`}
              >
                <Glyph id={s.id} size={22} />
              </button>
            ))}
            <button
              role="option"
              aria-selected={!form.rows[picking].symbol}
              className="gdt-sym gdt-none"
              title="None"
              onClick={() => {
                setRow(picking, (r) => ({ ...r, symbol: null }))
                setPicking(null)
              }}
              data-testid="tol-symbol-none"
            >
              None
            </button>
          </div>
        )}
        <div className="gdt-extra">
          <label>
            Height
            <input value={form.height} onChange={(e) => setForm({ ...form, height: e.target.value })} data-testid="tol-height" />
          </label>
          <label>
            <input type="checkbox" checked={form.projected} onChange={(e) => setForm({ ...form, projected: e.target.checked })} data-testid="tol-projected" />
            Projected tolerance zone Ⓟ
          </label>
          <label>
            Datum identifier
            <input
              className="gdt-letter"
              value={form.datumId}
              maxLength={2}
              onChange={(e) => setForm({ ...form, datumId: e.target.value.toUpperCase().replace(/[^A-Z]/g, '') })}
              data-testid="tol-datum-id"
            />
          </label>
        </div>
        <Preview frame={frame} />
        <div className="modal-actions">
          <button className="btn" onClick={() => done(null)} data-testid="tol-cancel">
            Cancel
          </button>
          <button className="btn primary" onClick={() => done(frame)} disabled={!frame.rows.length && !frame.height && !frame.projected && !frame.datumId} data-testid="tol-ok">
            OK
          </button>
        </div>
      </div>
    </div>
  )
}
