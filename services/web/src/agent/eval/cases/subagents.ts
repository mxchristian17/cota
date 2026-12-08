import { circlesAt, onlyTypes, OUTLINE, type EvalCase } from './types'

/** Tareas de los sub-agentes del caso (el cassette las usa como hilo de cada uno). */
export const PLATE_TASK = 'Draw a 100×60 plate with its lower-left corner at 0,0 and four Ø8 holes centred 10 mm from each corner.'
export const FLANGE_TASK = 'Draw a flange centred at 250,30: a Ø50 outline and a Ø20 bore.'

/**
 * Sub-agentes: el agente reparte partes independientes entre sub-agentes que corren en paralelo. Con
 * cuotas gratuitas el paralelo multiplica los pedidos por minuto: la corrida en vivo no los incluye si no se piden
 * por id (`SEPARATE_DAY`), y se corren en días aparte.
 */
export const SUBAGENTS: EvalCase[] = [
  {
    id: 'sub-parallel-parts',
    category: 'subagents',
    title: 'Two parts at once with sub-agents',
    prompt:
      'Use sub-agents in parallel to draw two separate parts: a 100×60 plate with its lower-left corner at 0,0 and four Ø8 holes 10 mm from each corner, and a flange centred at 250,30 with a Ø50 outline and a Ø20 bore.',
    profiles: ['fast'],
    checks: [
      { kind: 'count', where: OUTLINE, eq: 1 },
      { kind: 'extents', where: OUTLINE, min: [0, 0, 0], max: [100, 60, 0] },
      ...circlesAt(4, [
        [10, 10],
        [90, 10],
        [10, 50],
        [90, 50],
      ]),
      ...circlesAt(25, [[250, 30]]),
      ...circlesAt(10, [[250, 30]]),
      { kind: 'count', where: { type: 'CIRCLE' }, eq: 6 },
      onlyTypes('RECTANGLE', 'POLYLINE', 'CIRCLE'),
      { kind: 'used', tool: 'delegate', min: 2 },
      { kind: 'toolErrors', max: 0 },
    ],
    budget: 8,
    video: false,
    note: 'Two delegate calls in one answer (one with a profile); each sub-agent draws its part in one batch. The cassette keeps one thread per sub-agent, so the replay does not depend on how the parallel calls interleave.',
  },
]
