import { onlyTypes, type EvalCase } from './types'
import type { Check } from '../assert'

const PI = Math.PI

/** Un sólido válido, con su volumen y su caja. */
const oneSolid = (volume: number, min: number[], max: number[]): Check[] => [
  { kind: 'count', where: { type: 'SOLID3D' }, eq: 1 },
  { kind: 'solids' },
  // Volumen exacto; el de la malla facetada (cilindros, booleanas) se aparta menos del 0,5 %.
  { kind: 'volume', value: volume },
  { kind: 'extents', min, max },
  onlyTypes('SOLID3D'),
]

/** Modelado 3D: primitivas, perfiles extruidos o revolucionados y booleanas. */
export const SOLIDS: EvalCase[] = [
  {
    id: '3d-block-hole',
    category: 'solids',
    title: 'Block with a through hole',
    prompt: 'Model a 60 × 40 × 20 mm block with one corner at the origin and a Ø16 hole through its full height at the centre of the top face.',
    checks: oneSolid(60 * 40 * 20 - PI * 8 ** 2 * 20, [0, 0, 0], [60, 40, 20]),
    budget: 8,
    video: true,
  },
  {
    id: '3d-flange',
    category: 'solids',
    title: 'Round flange with bolt holes',
    prompt: 'Model a round flange centred at 0,0 on the XY plane: a Ø100 × 12 mm disc with a Ø40 bore and four Ø10 bolt holes on a Ø75 circle.',
    checks: oneSolid(PI * (50 ** 2 - 20 ** 2 - 4 * 5 ** 2) * 12, [-50, -50, 0], [50, 50, 12]),
    budget: 8,
    video: true,
  },
  {
    id: '3d-l-bracket',
    category: 'solids',
    title: 'Extruded L bracket',
    prompt: 'Model an L bracket: an L profile 80 mm wide and 60 mm tall with 15 mm thick legs, corner at the origin, extruded 40 mm.',
    checks: oneSolid((80 * 15 + 15 * 45) * 40, [0, 0, 0], [80, 60, 40]),
    budget: 8,
    video: true,
  },
  {
    id: '3d-stepped-shaft',
    category: 'solids',
    title: 'Stepped shaft by revolution',
    prompt: 'Model a stepped shaft along the Z axis, starting at the origin: Ø30 for the first 40 mm, then Ø20 for the next 60 mm.',
    checks: oneSolid(PI * (15 ** 2 * 40 + 10 ** 2 * 60), [-15, -15, 0], [15, 15, 100]),
    budget: 8,
    video: true,
  },
  {
    id: '3d-tube',
    category: 'solids',
    title: 'Tube',
    prompt: 'Model a tube 200 mm long standing on the XY plane at the origin: outside Ø40, wall thickness 3 mm.',
    checks: oneSolid(PI * (20 ** 2 - 17 ** 2) * 200, [-20, -20, 0], [20, 20, 200]),
    budget: 8,
    video: false,
  },
  {
    id: '3d-cross-fitting',
    category: 'solids',
    title: 'Cross fitting from two cylinders',
    prompt: 'Model a cross fitting: two Ø30 solid cylinders 120 mm long crossing at the origin, one along Z and one along X, joined into a single solid.',
    // Dos cilindros menos su intersección (sólido de Steinmetz, 16·r³/3).
    checks: oneSolid(2 * PI * 15 ** 2 * 120 - (16 * 15 ** 3) / 3, [-60, -15, -60], [60, 15, 60]),
    budget: 8,
    video: true,
  },
  {
    id: '3d-pocket',
    category: 'solids',
    title: 'Plate with a pocket',
    prompt: 'Model a 100 × 60 × 15 mm plate from the origin and cut a 40 × 20 mm pocket, 5 mm deep, centred in its top face.',
    checks: oneSolid(100 * 60 * 15 - 40 * 20 * 5, [0, 0, 0], [100, 60, 15]),
    budget: 8,
    video: true,
  },
  {
    id: '3d-hex-bar',
    category: 'solids',
    title: 'Hexagonal bar with a bore',
    prompt: 'Model a hexagonal bar 24 mm across flats and 30 mm long, standing on the XY plane at the origin, with a Ø12 hole along its axis.',
    checks: oneSolid((2 * Math.sqrt(3) * 12 ** 2 - PI * 6 ** 2) * 30, [-12 / Math.cos(PI / 6), -12, 0], [12 / Math.cos(PI / 6), 12, 30]),
    budget: 8,
    video: false,
  },
]
