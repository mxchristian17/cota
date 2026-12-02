import { circlesAt, onlyTypes, OUTLINE, type EvalCase } from './types'

const COLS = 12
const ROWS = 10
/** La placa sin agujero (columna, fila). */
const MISSING: [number, number] = [7, 4]

/** Una chapa de 80 × 50 cada 100 × 70 mm con un agujero Ø20 en el centro; a una le falta el agujero. */
function platesScript(): string {
  const lines: string[] = []
  for (let j = 0; j < ROWS; j++)
    for (let i = 0; i < COLS; i++) {
      lines.push(`RECTANGLE ${100 * i},${70 * j} @80,50`)
      if (i !== MISSING[0] || j !== MISSING[1]) lines.push(`CIRCLE ${100 * i + 40},${70 * j + 25} 10`)
    }
  return lines.join('\n')
}

const PLATES = COLS * ROWS

/**
 * Escena grande: muchos objetos y el pedido toca pocos. Miden si el agente busca por región en vez de leer todo.
 * Pendiente: un tope de tokens, el cuadro de ruta 56 (`examples/`) y un plano sintético de ~5000 objetos.
 */
export const SCENE: EvalCase[] = [
  {
    id: 'scene-missing-hole',
    category: 'scene',
    title: 'Find the plate without a hole',
    prompt: 'One of the plates in this drawing is missing its centre hole. Find it and add a hole like the others.',
    seed: { script: platesScript() },
    checks: [
      { kind: 'count', where: { type: 'CIRCLE', radius: 10 }, eq: PLATES },
      ...circlesAt(10, [[100 * MISSING[0] + 40, 70 * MISSING[1] + 25]], { created: true }),
      { kind: 'seedKept' },
      onlyTypes('CIRCLE'),
    ],
    budget: 10,
    video: true,
  },
  {
    id: 'scene-row-layer',
    category: 'scene',
    title: 'Move one row of plates to a new layer',
    prompt: 'Move all the objects of the bottom row of plates to a new layer called Row-1, coloured blue.',
    seed: { script: platesScript() },
    checks: [
      { kind: 'layer', name: 'Row-1', color: 'blue' },
      { kind: 'count', where: { layer: 'Row-1' }, eq: 2 * COLS },
      { kind: 'count', where: { ...OUTLINE, layer: 'Row-1' }, eq: COLS },
      { kind: 'count', where: { layer: '0' }, eq: 2 * PLATES - 1 - 2 * COLS },
      { kind: 'count', where: { created: true }, eq: 0 },
    ],
    budget: 10,
    video: true,
  },
]
