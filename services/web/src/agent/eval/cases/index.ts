import { DRAW_2D } from './draw2d'
import { SOLIDS } from './solids'
import { EDIT } from './edit'
import { ANNOTATE } from './annotate'
import { SCENE } from './scene'
import { ROBUSTNESS } from './robustness'
import { RENDER } from './render'
import { SUBAGENTS } from './subagents'
import type { EvalCase } from './types'

export type { Category, EvalCase } from './types'

/** Set de evaluación del agente. Cada caso tiene su cassette en `../cassettes/<id>.json`. */
export const CASES: EvalCase[] = [...DRAW_2D, ...SOLIDS, ...EDIT, ...ANNOTATE, ...SCENE, ...ROBUSTNESS, ...SUBAGENTS, ...RENDER]
