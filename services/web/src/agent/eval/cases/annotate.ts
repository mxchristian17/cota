import { onlyTypes, type EvalCase } from './types'

const PLATE = 'RECTANGLE 0,0 @120,80\nCIRCLE 60,40 5'
/** La pieza del caso 3d-block-hole: bloque de 60 × 40 × 20 con un agujero pasante Ø16. */
const PART = 'BOX 0,0,0 60,40,0 20\nCYLINDER 30,20,0 8 20\nSUBTRACT 1,1,1 "" L ""'

/** Anotación (cotas, textos, sombreados) y hojas con vistas de dibujo. */
export const ANNOTATE: EvalCase[] = [
  {
    id: 'ann-dimensions',
    category: 'annotate',
    title: 'Dimension a plate',
    prompt: 'Dimension the plate: its overall width and height, and the diameter of the hole.',
    seed: { script: PLATE },
    checks: [
      { kind: 'count', where: { type: 'DIMENSION' }, eq: 3 },
      { kind: 'count', where: { type: 'DIMENSION', measure: 120 }, eq: 1 },
      { kind: 'count', where: { type: 'DIMENSION', measure: 80 }, eq: 1 },
      { kind: 'count', where: { type: 'DIMENSION', measure: 10 }, eq: 1 },
      { kind: 'seedKept' },
      onlyTypes('DIMENSION'),
    ],
    budget: 8,
    video: true,
  },
  {
    id: 'ann-text-leader',
    category: 'annotate',
    title: 'Title and leader note',
    prompt: 'Add the title BASE PLATE in 7 mm text, centred 10 mm above the plate, and a leader to the hole with the note Ø10 THRU.',
    seed: { script: PLATE },
    checks: [
      { kind: 'count', where: { type: 'TEXT', text: 'BASE PLATE' }, eq: 1 },
      { kind: 'extents', where: { type: 'TEXT' }, min: [31.1, 88.25, 0], max: [88.9, 97.7, 0], tol: 3 },
      { kind: 'count', where: { type: 'DIMENSION', text: '10 THRU' }, eq: 1 },
      { kind: 'seedKept' },
      onlyTypes('TEXT', 'DIMENSION'),
    ],
    budget: 8,
    video: true,
  },
  {
    id: 'ann-hatch',
    category: 'annotate',
    title: 'Hatch around a hole',
    prompt: 'Hatch the area between the rectangle and the circle with the ANSI31 pattern.',
    seed: { script: 'RECTANGLE 0,0 @100,60\nCIRCLE 50,30 15' },
    checks: [{ kind: 'count', where: { type: 'HATCH' }, eq: 1 }, { kind: 'area', where: { type: 'HATCH' }, value: 100 * 60 - Math.PI * 15 ** 2 }, { kind: 'seedKept' }, onlyTypes('HATCH')],
    budget: 6,
    video: true,
  },
  {
    id: 'layout-views',
    category: 'annotate',
    title: 'Drawing views on a sheet',
    prompt: 'On Layout1, replace the default viewport with drawing views of the part at 1:1: the front view, the top view below it and the left view to its right.',
    seed: { script: PART },
    checks: [
      { kind: 'count', where: { type: 'INSERT', name: '^\\*VIEW', space: 'layout' }, eq: 3 },
      { kind: 'count', where: { type: 'VIEWPORT', space: 'layout' }, eq: 0 },
      { kind: 'seedKept' },
      { kind: 'count', where: { created: true }, eq: 0 },
    ],
    budget: 10,
    video: true,
    note: 'The title block and the sheet border are created by Layout1 on first use (they are not leftovers).',
  },
]
