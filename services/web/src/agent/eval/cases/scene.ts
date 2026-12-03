import type { DocumentModel } from '../../../core/document/DocumentModel'
import type { EntityInput } from '../../../core/document/types'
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

const f = (v: number): string => String(Number(v.toFixed(3)))
const P = (x: number, y: number): string => `${f(x)},${f(y)}`

/** Dirección del tubo diagonal del cuadro (3-4-5: números exactos) y sus agujeros de portabidón. */
const DOWN_TUBE = [0.8, 0.6]
const DOWN_TUBE_HOLE = 250
const BOTTLE_PITCH = 64
const MISSING_BOLT: [number, number] = [DOWN_TUBE[0] * (DOWN_TUBE_HOLE + BOTTLE_PITCH), DOWN_TUBE[1] * (DOWN_TUBE_HOLE + BOTTLE_PITCH)]

/**
 * Cuadro de bicicleta en vista lateral, sintético (el `.cota` de `examples/` son sólidos sin agujeros de portabidón):
 * ejes de los tubos, ruedas con cubierta, taco, llanta, rayos y maza, plato con sus tornillos, piñones, cadena y los
 * agujeros de portabidón (dos en el tubo del asiento, uno en el diagonal: falta el segundo). ~300 objetos.
 */
function bikeFrameScript(): string {
  const out: string[] = []
  const line = (a: number[], b: number[]) => out.push(`LINE ${P(a[0], a[1])} ${P(b[0], b[1])} ""`)
  const circle = (c: number[], r: number) => out.push(`CIRCLE ${P(c[0], c[1])} ${f(r)}`)
  const bb = [0, 0]
  const rear = [-400, 60]
  const front = [600, 60]
  const seatTop = [-150, 540]
  const headLow = [576, 432]
  const headTop = [536, 592]
  for (const [a, b] of [[bb, seatTop], [bb, headLow], [headLow, headTop], [seatTop, headTop], [bb, rear], [rear, seatTop], [headLow, front], [rear, [-400, 0]]]) line(a, b)
  const at = (c: number[], r: number, deg: number) => [c[0] + r * Math.cos((deg * Math.PI) / 180), c[1] + r * Math.sin((deg * Math.PI) / 180)]
  for (const w of [rear, front]) {
    for (const r of [340, 311, 295, 30]) circle(w, r)
    for (let i = 0; i < 32; i++) line(at(w, 25, i * 11.25), at(w, 295, i * 11.25 + 22.5))
    for (let i = 0; i < 72; i++) line(at(w, 334, i * 5), at(w, 340, i * 5))
  }
  circle(bb, 100)
  for (let i = 0; i < 5; i++) circle(at(bb, 65, 90 + i * 72), 4)
  for (let i = 0; i < 11; i++) circle(rear, 25 + i * 3.5)
  for (let i = 0; i < 31; i++) {
    circle([-12.7 * i, 100], 4)
    circle([-12.7 * i, -100 + (i * 50) / 31], 4)
  }
  const seatDir = [-150 / Math.hypot(150, 540), 540 / Math.hypot(150, 540)]
  for (const d of [200, 200 + BOTTLE_PITCH]) circle([seatDir[0] * d, seatDir[1] * d], 2.5)
  circle([DOWN_TUBE[0] * DOWN_TUBE_HOLE, DOWN_TUBE[1] * DOWN_TUBE_HOLE], 2.5)
  return out.join('\n')
}

/** Plano sintético: 25 × 20 locales de 6 × 5 m con pasillos; en cada uno, contorno, ventana, puerta, mesa, sillas y lámpara. */
const PLAN_COLS = 25
const PLAN_ROWS = 20
const ROOM = [6000, 5000]
const PITCH = [6500, 5500]
/** El local sin mesa (columna, fila). */
const NO_TABLE: [number, number] = [17, 12]
const TABLE_AT: [number, number] = [PITCH[0] * NO_TABLE[0] + ROOM[0] / 2, PITCH[1] * NO_TABLE[1] + ROOM[1] / 2]

/**
 * Arma el plano directo en el documento (por script, 5000 comandos tardan medio minuto): lo mismo que dibujarían
 * RECTANGLE, LINE y CIRCLE en la capa actual.
 */
function buildPlan(doc: DocumentModel): void {
  const layer = doc.currentLayer
  const add = (type: 'LINE' | 'CIRCLE' | 'RECTANGLE', props: EntityInput['props']) => doc.addEntity({ type, layer, props })
  const rect = (x: number, y: number, width: number, height: number) => add('RECTANGLE', { corner: [x, y, 0], width, height })
  const line = (x: number, y: number, dy: number) => add('LINE', { start: [x, y, 0], end: [x, y + dy, 0] })
  const circle = (x: number, y: number, radius: number) => add('CIRCLE', { center: [x, y, 0], radius, normal: [0, 0, 1] })
  for (let j = 0; j < PLAN_ROWS; j++)
    for (let i = 0; i < PLAN_COLS; i++) {
      const [x, y] = [PITCH[0] * i, PITCH[1] * j]
      const [cx, cy] = [x + ROOM[0] / 2, y + ROOM[1] / 2]
      rect(x, y, ROOM[0], ROOM[1])
      line(x + 2000, y + 5000, -200)
      line(x + 4000, y + 5000, -200)
      line(x + 600, y, 900)
      if (i !== NO_TABLE[0] || j !== NO_TABLE[1]) circle(cx, cy, 600)
      for (const [dx, dy] of [[-1100, -200], [700, -200], [-200, -1100], [-200, 700]]) rect(cx + dx, cy + dy, 400, 400)
      circle(x + 5600, y + 400, 150)
    }
}

/** Tope de tokens de los casos de escena grande: el resultado más largo y el turno entero. */
const SCENE_TOKENS = { result: 2500, turn: 40000 }

/**
 * Escena grande: muchos objetos y el pedido toca pocos. Miden si el agente busca por región en vez de leer todo; los
 * dos últimos (cuadro de bicicleta y plano de ~5000 objetos) además tienen tope de tokens: sin cajas de contexto o
 * consultas acotadas, un `query_objects` de todo el dibujo ya lo pasa.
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
  {
    id: 'scene-bike-bottle-bolt',
    category: 'scene',
    title: 'Add the missing bottle-cage bolt on a bicycle frame',
    prompt:
      'This bicycle frame drawing has bottle-cage bolt holes (circles of radius 2.5): two on the seat tube and one on the down tube. Add the second down-tube hole 64 mm from the existing one along the down tube, towards the head tube.',
    seed: { script: bikeFrameScript() },
    checks: [
      { kind: 'count', where: { type: 'CIRCLE', radius: 2.5 }, eq: 4 },
      ...circlesAt(2.5, [MISSING_BOLT], { created: true }),
      { kind: 'seedKept' },
      onlyTypes('CIRCLE'),
      { kind: 'tokens', ...SCENE_TOKENS },
    ],
    budget: 10,
    video: true,
    note: 'Cuadro sintético por script (~300 objetos); el agujero que falta está a 314 mm del pedalier sobre el diagonal (dirección 0,8; 0,6).',
  },
  {
    id: 'scene-plan-5000',
    category: 'scene',
    title: 'Find the room without a table in a plan of 5000 objects',
    prompt: `This floor plan has ${PLAN_COLS * PLAN_ROWS} rooms, each with a round table of radius 600 at its centre, except one. Find the room without a table and add one like the others.`,
    seed: { build: buildPlan },
    checks: [
      { kind: 'count', where: { type: 'CIRCLE', radius: 600 }, eq: PLAN_COLS * PLAN_ROWS },
      ...circlesAt(600, [TABLE_AT], { created: true }),
      { kind: 'seedKept' },
      onlyTypes('CIRCLE'),
      { kind: 'tokens', ...SCENE_TOKENS },
    ],
    budget: 12,
    video: false,
    note: 'Plano sintético de 4999 objetos (10 por local, al de la columna 18 y fila 13 le falta la mesa). Sin cajas, listar las mesas de todo el plano pasa el tope.',
  },
]
