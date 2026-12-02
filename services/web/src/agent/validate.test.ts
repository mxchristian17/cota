import { describe, expect, it } from 'vitest'
import { validateArgs, type Schema } from './validate'
import { AGENT_TOOLS } from './tools'

const schemaOf = (name: string) => AGENT_TOOLS.find((t) => t.name === name)!.parameters as Schema

describe('validación de argumentos contra el JSON Schema de cada herramienta', () => {
  it('argumentos válidos: sin problemas (las propiedades extra se aceptan)', () => {
    expect(validateArgs(schemaOf('run_commands'), { script: 'LINE 0,0 10,0' })).toEqual([])
    expect(validateArgs(schemaOf('query_objects'), { box: { min: [0, 0, 0], max: [1, 1, 1] }, types: ['LINE'], limit: 5, extra: true })).toEqual([])
    expect(validateArgs(schemaOf('get_drawing'), {})).toEqual([])
  })

  it('falta un requerido o el tipo no es el del esquema', () => {
    expect(validateArgs(schemaOf('run_commands'), {})).toEqual(['script is required'])
    expect(validateArgs(schemaOf('run_commands'), { script: 3 })).toEqual(['script must be a string, got number'])
    expect(validateArgs(schemaOf('describe_object'), { ids: 'a1' })).toEqual(['ids must be an array, got string'])
    expect(validateArgs(schemaOf('undo'), { steps: '2' })).toEqual(['steps must be a number, got string'])
    expect(validateArgs(schemaOf('set_properties'), { ids: [1, 'b'] })).toEqual(['ids[0] must be a string, got number'])
  })

  it('anidados: caja con vectores de 3 números', () => {
    const p = validateArgs(schemaOf('query_objects'), { box: { min: [0, 0], max: [1, 1, Number.NaN] } })
    expect(p).toEqual(['box.min needs at least 3 item(s), got 2', 'box.max[2] must be a finite number'])
    expect(validateArgs(schemaOf('query_objects'), { box: { min: [0, 0, 0, 0] } })).toEqual(['box.max is required', 'box.min takes at most 3 item(s), got 4'])
  })

  it('enum, integer, null y argumentos que no son un objeto', () => {
    const s: Schema = { type: 'object', properties: { mode: { enum: ['a', 'b'] }, n: { type: 'integer' }, o: { type: 'object' } } }
    expect(validateArgs(s, { mode: 'c', n: 1.5, o: null })).toEqual(['mode must be one of "a", "b"', 'n must be an integer, got number', 'o must be an object, got null'])
    expect(validateArgs(s, null)).toEqual(['the arguments must be a JSON object'])
    expect(validateArgs(s, [1])).toEqual(['the arguments must be a JSON object'])
  })

  it('a lo sumo 5 problemas', () => {
    const s: Schema = { type: 'object', properties: { ids: { type: 'array', items: { type: 'string' } } } }
    expect(validateArgs(s, { ids: [1, 2, 3, 4, 5, 6, 7] })).toHaveLength(5)
  })
})
