import { describe, expect, it } from 'vitest'
import { formText, toForm, type Form } from './AnnotationSymbolDialog'

/** Formularios de los diálogos de símbolos: cargar el texto, editarlo y volver al texto canónico. */
describe('AnnotationSymbolDialog: formulario ↔ texto', () => {
  it('estado superficial: ida y vuelta, cuatro renglones como mínimo y separadores fuera de los campos', () => {
    const text = 'MRR|Ra 3,2|U Rz 12,5|METHOD=Ground|LAY=⊥|ALLOW=0,5|AROUND'
    const f = toForm('SURFACE', text)
    expect(f).toMatchObject({ type: 'SURFACE', process: 'MRR', lines: ['Ra 3,2', 'U Rz 12,5', '', ''], method: 'Ground', lay: '⊥', allowance: '0,5', allAround: true })
    expect(formText(f)).toBe(text)
    const edited = { ...(f as Extract<Form, { type: 'SURFACE' }>), process: 'NMR' as const, lines: ['', 'Rz 6,3', ' ', ''], method: 'Ground | lapped', lay: '' as const, allAround: false }
    expect(formText(edited)).toBe('NMR|Rz 6,3|METHOD=Ground / lapped|ALLOW=0,5')
    expect(formText(toForm('SURFACE', ''))).toBe('APA')
  })

  it('soldadura: lados, opciones y sin ningún lado no hay texto', () => {
    const text = 'ARROW=a5 FILLET CONVEX TOES 100|OTHER=s6 V|BACKING=MR|DASH=ABOVE|AROUND|FIELD|TAIL=111'
    const f = toForm('WELD', text) as Extract<Form, { type: 'WELD' }>
    expect(f.arrow).toEqual({ kind: 'fillet', size: 'a5', length: '100', contour: 'convex', toes: true })
    expect(f.other).toMatchObject({ kind: 'v', size: 's6', length: '' })
    expect(formText(f)).toBe(text)
    expect(formText({ ...f, arrow: { ...f.arrow, kind: '' }, other: { ...f.other, kind: '' } })).toBe('')
    expect(formText({ ...f, arrow: { ...f.arrow, kind: '' }, tail: ' ', backing: '', dashAbove: false })).toBe('OTHER=s6 V|AROUND|FIELD')
  })

  it('aristas: valor con signo, área, nota general con excepciones; inválido no da texto', () => {
    const f = toForm('EDGE', '-0,3|A2') as Extract<Form, { type: 'EDGE' }>
    expect(f).toEqual({ type: 'EDGE', value: '-0,3', area: 'a2', general: false, exceptions: '' })
    expect(formText(f)).toBe('-0,3|A2')
    expect(formText({ ...f, value: '+-0,05', area: 'a1' })).toBe('±0,05')
    expect(formText({ ...f, value: '0,3' })).toBe('')
    // La nota general no lleva área; las excepciones van cada una entre paréntesis.
    expect(formText({ ...f, general: true, exceptions: '+0,3  -0,1' })).toBe('-0,3|GENERAL|(+0,3)|(-0,1)')
    expect(formText({ ...f, general: true, exceptions: '0,1' })).toBe('')
    expect(toForm('EDGE', '-0,3|GENERAL|(+0,3)')).toMatchObject({ general: true, exceptions: '+0,3', area: 'a1' })
  })
})
