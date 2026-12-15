import { useEffect, useState, type KeyboardEvent, type ReactNode } from 'react'
import { normalizeSymbolText, symbolLocal, type AnnoSymbolType } from '../core/dimension/annoSymbols'
import { formatEdge, normalizeEdgeValue, parseEdge, validEdgeValue } from '../core/dimension/edgeSymbol'
import { formatSurface, LAY_SYMBOLS, parseSurface, SURFACE_PROCESSES, type LaySymbol, type SurfaceProcess } from '../core/dimension/surfaceSymbol'
import { arcPoints, layoutBox, textStrokes } from '../core/dimension/symbolDraw'
import { formatWeld, parseWeld, WELD_CONTOURS, WELD_KINDS, type WeldContour, type WeldKind, type WeldSide } from '../core/dimension/weldSymbol'
import type { Pt2 } from '../core/text/strokeFont'
import { focusCommandLine } from './focus'
import { UiIcon } from './uiIcons'

/**
 * Diálogos de los símbolos de fabricación: «Surface Texture» (ISO 21920-1), «Welding Symbol» (ISO 2553) y
 * «Edge Symbol» (ISO 13715), con la vista previa dibujada con la misma geometría que el dibujo. Devuelven el texto
 * canónico del símbolo (el mismo de la línea de comandos y del DXF), o `null` si se cancela.
 */

/** Pedido abierto por SURFTEXTURE / WELDSYMBOL / EDGESYMBOL o por el doble clic (fuera del store: es una promesa). */
let request: { type: AnnoSymbolType; initial: string; resolve: (text: string | null) => void } | null = null
const listeners = new Set<() => void>()

export function requestSymbolDialog(type: AnnoSymbolType, initial: string): Promise<string | null> {
  request?.resolve(null)
  return new Promise((resolve) => {
    request = { type, initial, resolve }
    listeners.forEach((l) => l())
  })
}

// --- Formularios -------------------------------------------------------------------------------------------------

interface SurfaceForm {
  type: 'SURFACE'
  process: SurfaceProcess
  lines: string[]
  method: string
  lay: LaySymbol | ''
  allowance: string
  allAround: boolean
}

interface SideForm {
  kind: WeldKind | ''
  size: string
  length: string
  contour: WeldContour | ''
  toes: boolean
}

interface WeldForm {
  type: 'WELD'
  arrow: SideForm
  other: SideForm
  tail: string
  backing: '' | 'M' | 'MR'
  dashAbove: boolean
  allAround: boolean
  field: boolean
}

interface EdgeForm {
  type: 'EDGE'
  value: string
  area: 'a1' | 'a2' | 'a3'
  general: boolean
  exceptions: string
}

export type Form = SurfaceForm | WeldForm | EdgeForm

/** Los separadores del texto del símbolo no pueden ir dentro de un campo. */
const clean = (s: string): string => s.replace(/\|/g, '/').trim()

const sideForm = (s?: WeldSide): SideForm => ({ kind: s?.kind ?? '', size: s?.size ?? '', length: s?.length ?? '', contour: s?.contour ?? '', toes: !!s?.toes })

const sideOf = (f: SideForm): WeldSide | undefined =>
  f.kind
    ? {
        kind: f.kind,
        ...(clean(f.size) ? { size: clean(f.size) } : {}),
        ...(clean(f.length) ? { length: clean(f.length) } : {}),
        ...(f.contour ? { contour: f.contour } : {}),
        ...(f.toes ? { toes: true } : {}),
      }
    : undefined

/** Formulario del diálogo cargado con el texto del símbolo. */
export function toForm(type: AnnoSymbolType, text: string): Form {
  if (type === 'SURFACE') {
    const s = parseSurface(text)
    const lines = [...s.lines]
    while (lines.length < 4) lines.push('')
    return { type, process: s.process, lines, method: s.method ?? '', lay: s.lay ?? '', allowance: s.allowance ?? '', allAround: !!s.allAround }
  }
  if (type === 'WELD') {
    const w = parseWeld(text)
    return { type, arrow: sideForm(w.arrow), other: sideForm(w.other), tail: w.tail ?? '', backing: w.backing ?? '', dashAbove: !!w.dashAbove, allAround: !!w.allAround, field: !!w.field }
  }
  const e = parseEdge(text)
  return { type, value: e.value, area: e.area ?? 'a1', general: !!e.general, exceptions: (e.exceptions ?? []).join(' ') }
}

/** Texto canónico del formulario; `''` si todavía no es válido. */
export function formText(f: Form): string {
  if (f.type === 'SURFACE') {
    return formatSurface({
      process: f.process,
      lines: f.lines.map(clean).filter(Boolean),
      ...(clean(f.method) ? { method: clean(f.method) } : {}),
      ...(f.lay ? { lay: f.lay } : {}),
      ...(clean(f.allowance) ? { allowance: clean(f.allowance) } : {}),
      ...(f.allAround ? { allAround: true } : {}),
    })
  }
  if (f.type === 'WELD') {
    const arrow = sideOf(f.arrow)
    const other = sideOf(f.other)
    if (!arrow && !other) return ''
    return formatWeld({
      ...(arrow ? { arrow } : {}),
      ...(other ? { other } : {}),
      ...(clean(f.tail) ? { tail: clean(f.tail) } : {}),
      ...(f.backing ? { backing: f.backing } : {}),
      ...(f.dashAbove ? { dashAbove: true } : {}),
      ...(f.allAround ? { allAround: true } : {}),
      ...(f.field ? { field: true } : {}),
    })
  }
  if (!validEdgeValue(f.value) || !edgeExceptionsOk(f)) return ''
  const exceptions = normalizeEdgeValue(f.exceptions).split(' ').filter(Boolean)
  return formatEdge({
    value: f.value,
    ...(f.area !== 'a1' && !f.general ? { area: f.area } : {}),
    ...(f.general ? { general: true, ...(exceptions.length ? { exceptions } : {}) } : {}),
  })
}

const edgeExceptionsOk = (f: EdgeForm): boolean => !f.general || normalizeEdgeValue(f.exceptions).split(' ').filter(Boolean).every(validEdgeValue)

// --- Vista previa ------------------------------------------------------------------------------------------------

const pts = (st: Pt2[]): string => st.map(([x, y]) => `${x},${-y}`).join(' ')

/** El símbolo (y, en soldadura y aristas, una directriz corta con su flecha) con la geometría del dibujo. */
export function SymbolPreview({ type, text, className = 'sym-preview', testId }: { type: AnnoSymbolType; text: string; className?: string; testId?: string }) {
  const leader: Pt2[] = type === 'SURFACE' ? [] : [[-2.5, -2.5]]
  const lay = symbolLocal(type, text, 1, 1, '', leader)
  const [x0, y0, x1, y1] = layoutBox(lay)
  const m = 0.6
  const w = Math.max(x1 - x0, 1) + 2 * m
  const h = Math.max(y1 - y0, 1) + 2 * m
  return (
    <svg className={className} viewBox={`${x0 - m} ${-y1 - m} ${w} ${h}`} preserveAspectRatio="xMidYMid meet" data-testid={testId} aria-hidden="true">
      {lay.segs.map(([a, b], i) => (
        <line key={`s${i}`} x1={a[0]} y1={-a[1]} x2={b[0]} y2={-b[1]} stroke="currentColor" strokeWidth={0.08} strokeLinecap="round" />
      ))}
      {lay.arcs.map((a, i) => (
        <polyline key={`a${i}`} points={pts(arcPoints(a))} fill="none" stroke="currentColor" strokeWidth={0.08} />
      ))}
      {lay.fills.map((f, i) => (
        <polygon key={`f${i}`} points={pts(f)} fill="currentColor" stroke="currentColor" strokeWidth={0.04} />
      ))}
      {lay.texts.flatMap((t, i) =>
        textStrokes(t).map((st, j) => (
          <polyline key={`t${i}-${j}`} points={pts(st)} fill="none" stroke="currentColor" strokeWidth={0.07} strokeLinecap="round" strokeLinejoin="round" />
        )),
      )}
    </svg>
  )
}

// --- Campos ------------------------------------------------------------------------------------------------------

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="sym-field">
      <span>{label}</span>
      {children}
    </label>
  )
}

function Check({ label, checked, onChange, testId, disabled }: { label: string; checked: boolean; onChange: (v: boolean) => void; testId: string; disabled?: boolean }) {
  return (
    <label className="sym-check">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} data-testid={testId} />
      {label}
    </label>
  )
}

function SurfaceFields({ f, set }: { f: SurfaceForm; set: (f: SurfaceForm) => void }) {
  const setLine = (i: number, v: string) => set({ ...f, lines: f.lines.map((l, j) => (j === i ? v : l)) })
  return (
    <>
      <div className="sym-choices" role="radiogroup" aria-label="Material removal">
        {SURFACE_PROCESSES.map((p) => (
          <button
            key={p.id}
            role="radio"
            aria-checked={f.process === p.id}
            className={'sym-choice' + (f.process === p.id ? ' on' : '')}
            onClick={() => set({ ...f, process: p.id })}
            title={p.label}
            data-testid={`surf-process-${p.id}`}
          >
            <SymbolPreview type="SURFACE" text={p.id} className="sym-glyph" />
            <span>{p.label}</span>
          </button>
        ))}
      </div>
      <div className="sym-grid">
        {f.lines.map((l, i) => (
          <Field key={i} label={i ? `Requirement ${i + 1}` : 'Requirement 1 (e.g. Ra 3,2)'}>
            <input value={l} autoFocus={i === 0} onChange={(e) => setLine(i, e.target.value)} data-testid={`surf-line-${i}`} />
          </Field>
        ))}
        <Field label="Manufacturing method">
          <input value={f.method} onChange={(e) => set({ ...f, method: e.target.value })} data-testid="surf-method" />
        </Field>
        <Field label="Lay">
          <select value={f.lay} onChange={(e) => set({ ...f, lay: e.target.value as LaySymbol | '' })} data-testid="surf-lay">
            <option value="">None</option>
            {LAY_SYMBOLS.map((l) => (
              <option key={l.id} value={l.id}>
                {l.id} {l.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Machining allowance">
          <input value={f.allowance} onChange={(e) => set({ ...f, allowance: e.target.value })} data-testid="surf-allow" />
        </Field>
      </div>
      <Check label="All around the outline" checked={f.allAround} onChange={(allAround) => set({ ...f, allAround })} testId="surf-around" />
    </>
  )
}

function SideFields({ name, label, f, set, focus }: { name: 'arrow' | 'other'; label: string; f: SideForm; set: (f: SideForm) => void; focus?: boolean }) {
  const off = !f.kind
  return (
    <fieldset className="sym-side">
      <legend>{label}</legend>
      <Field label="Weld">
        <select value={f.kind} autoFocus={focus} onChange={(e) => set({ ...f, kind: e.target.value as WeldKind | '' })} data-testid={`weld-kind-${name}`}>
          <option value="">None</option>
          {WELD_KINDS.map((k) => (
            <option key={k.id} value={k.id}>
              {k.label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Size (e.g. a5)">
        <input value={f.size} disabled={off} onChange={(e) => set({ ...f, size: e.target.value })} data-testid={`weld-size-${name}`} />
      </Field>
      <Field label="Length (e.g. 100, 3×50 (100))">
        <input value={f.length} disabled={off} onChange={(e) => set({ ...f, length: e.target.value })} data-testid={`weld-length-${name}`} />
      </Field>
      <Field label="Surface shape">
        <select value={f.contour} disabled={off} onChange={(e) => set({ ...f, contour: e.target.value as WeldContour | '' })} data-testid={`weld-contour-${name}`}>
          <option value="">None</option>
          {WELD_CONTOURS.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </Field>
      <Check label="Toes blended smoothly" checked={f.toes} disabled={off} onChange={(toes) => set({ ...f, toes })} testId={`weld-toes-${name}`} />
    </fieldset>
  )
}

function WeldFields({ f, set }: { f: WeldForm; set: (f: WeldForm) => void }) {
  return (
    <>
      <div className="sym-sides">
        <SideFields name="arrow" label="Arrow side" f={f.arrow} set={(arrow) => set({ ...f, arrow })} focus />
        <SideFields name="other" label="Other side" f={f.other} set={(other) => set({ ...f, other })} />
      </div>
      <div className="sym-row">
        <Check label="Identification line above" checked={f.dashAbove} onChange={(dashAbove) => set({ ...f, dashAbove })} testId="weld-dash" />
        <Check label="All around" checked={f.allAround} onChange={(allAround) => set({ ...f, allAround })} testId="weld-around" />
        <Check label="Field weld" checked={f.field} onChange={(field) => set({ ...f, field })} testId="weld-field" />
      </div>
      <div className="sym-grid">
        <Field label="Backing strip">
          <select value={f.backing} onChange={(e) => set({ ...f, backing: e.target.value as WeldForm['backing'] })} data-testid="weld-backing">
            <option value="">None</option>
            <option value="M">Permanent (M)</option>
            <option value="MR">Removable (MR)</option>
          </select>
        </Field>
        <Field label="Tail: welding process (e.g. 111)">
          <input value={f.tail} onChange={(e) => set({ ...f, tail: e.target.value })} data-testid="weld-tail" />
        </Field>
      </div>
    </>
  )
}

const EDGE_AREAS: ReadonlyArray<[EdgeForm['area'], string]> = [
  ['a1', 'A1: direction not specified'],
  ['a2', 'A2: horizontal direction'],
  ['a3', 'A3: vertical direction'],
]

function EdgeFields({ f, set }: { f: EdgeForm; set: (f: EdgeForm) => void }) {
  const badValue = !!f.value.trim() && !validEdgeValue(f.value)
  const badExceptions = !edgeExceptionsOk(f)
  return (
    <>
      <div className="sym-grid">
        <Field label="Edge size (+ burr, - undercut, ± sharp)">
          <input value={f.value} autoFocus onChange={(e) => set({ ...f, value: e.target.value })} aria-invalid={badValue} data-testid="edge-size" />
        </Field>
        <Field label="Size position">
          <select value={f.area} disabled={f.general} onChange={(e) => set({ ...f, area: e.target.value as EdgeForm['area'] })} data-testid="edge-area">
            {EDGE_AREAS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Check label="General note for the title block" checked={f.general} onChange={(general) => set({ ...f, general })} testId="edge-general" />
      <Field label="Exceptions (e.g. +0,3 -0,1)">
        <input value={f.exceptions} disabled={!f.general} onChange={(e) => set({ ...f, exceptions: e.target.value })} aria-invalid={badExceptions} data-testid="edge-exceptions" />
      </Field>
      {(badValue || badExceptions) && (
        <p className="sym-error" data-testid="edge-error">
          Edge sizes start with +, - or ± (e.g. -0,3); two values give the limits.
        </p>
      )}
    </>
  )
}

const TITLES: Record<AnnoSymbolType, string> = { SURFACE: 'Surface Texture', WELD: 'Welding Symbol', EDGE: 'Edge Symbol' }

function Fields({ form, set }: { form: Form; set: (f: Form) => void }) {
  if (form.type === 'SURFACE') return <SurfaceFields f={form} set={set} />
  if (form.type === 'WELD') return <WeldFields f={form} set={set} />
  return <EdgeFields f={form} set={set} />
}

export function AnnotationSymbolDialog() {
  const [form, setForm] = useState<Form | null>(null)
  useEffect(() => {
    const l = () => setForm(request ? toForm(request.type, request.initial) : null)
    listeners.add(l)
    return () => {
      listeners.delete(l)
    }
  }, [])
  if (!form || !request) return null
  const done = (r: string | null) => {
    const q = request
    request = null
    setForm(null)
    q?.resolve(r)
    focusCommandLine()
  }
  const text = formText(form)
  const ok = () => {
    if (text) done(normalizeSymbolText(form.type, text))
  }
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') done(null)
    else if (e.key === 'Enter' && e.target instanceof HTMLInputElement && e.target.type === 'text') ok()
  }
  return (
    <div className="modal-backdrop" onClick={() => done(null)} data-testid="sym-dialog" data-type={form.type} translate="no">
      <div className="modal sym-modal" role="dialog" aria-modal="true" aria-labelledby="sym-title" onClick={(e) => e.stopPropagation()} onKeyDown={onKeyDown}>
        <div className="modal-header">
          <h2 id="sym-title">{TITLES[form.type]}</h2>
          <button className="icon-btn" onClick={() => done(null)} aria-label="Close">
            <UiIcon name="close" />
          </button>
        </div>
        <div className="sym-body">
          <div className="sym-fields">
            <Fields form={form} set={setForm} />
          </div>
          {text ? <SymbolPreview type={form.type} text={text} testId="sym-preview" /> : <div className="sym-preview empty">No symbol</div>}
        </div>
        <div className="modal-actions">
          <button className="btn" onClick={() => done(null)} data-testid="sym-cancel">
            Cancel
          </button>
          <button className="btn primary" onClick={ok} disabled={!text} data-testid="sym-ok">
            OK
          </button>
        </div>
      </div>
    </div>
  )
}
