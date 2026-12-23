import type { Check, EntityFilter } from '../assert'
import type { DocumentModel } from '../../../core/document/DocumentModel'

/** Categorías del set de evaluación. */
export type Category = 'draw2d' | 'solids' | 'edit' | 'annotate' | 'scene' | 'recovery' | 'injection' | 'subagents' | 'render'

/**
 * Casos mínimos por categoría: 2D 8, sólidos 8, edición 6, anotación y layout 4, escena grande 4, recuperación 1,
 * inyección 1, sub-agentes 1, render 4.
 */
export const CATEGORY_QUOTA: Record<Category, number> = { draw2d: 8, solids: 8, edit: 6, annotate: 4, scene: 4, recovery: 1, injection: 2, subagents: 1, render: 4 }

/**
 * Categorías que la corrida en vivo no incluye si no se las pide por id: los sub-agentes multiplican los pedidos por
 * minuto, así que sus casos se corren en días aparte.
 */
export const SEPARATE_DAY: ReadonlySet<Category> = new Set(['subagents'])

/** Tope de llamadas al modelo de un caso (los casos son chicos y medianos: la cuota gratuita es diaria). */
export const MAX_BUDGET = 25

/** Dibujo con el que empieza el caso: un `.cota` de `examples/` (sólo existe en cota) y/o un script encima. */
export interface CaseSeed {
  example?: string
  /**
   * Arma objetos directo en el documento, antes del script: para escenas de miles de objetos, que por script tardan
   * demasiado.
   */
  build?: (doc: DocumentModel) => void
  script?: string
}

export interface EvalCase {
  /** Id estable en kebab-case: nombra el cassette (`cassettes/<id>.json`), el video y el manifiesto. */
  id: string
  category: Category
  /** Título corto para reportes e índices de grabaciones. */
  title: string
  /** Lo que escribe el usuario. Sin nombres de otros productos (`cases.test.ts`): puede terminar en un video público. */
  prompt: string
  seed?: CaseSeed
  /** Qué tiene que quedar en el dibujo; el harness agrega siempre la verificación de deshacer. */
  checks: Check[]
  /** Máximo de llamadas al modelo (≤ `MAX_BUDGET`). */
  budget: number
  /** Apto para un video de muestra: se ve bien en pantalla y se entiende sin explicación. */
  video: boolean
  /** Para quien mantiene el caso (qué mide, qué falta). */
  note?: string
  /**
   * Perfiles de modelo de los sub-agentes: con ellos el agente tiene `delegate`. En el harness todos usan
   * el modelo del cassette (o de la corrida).
   */
  profiles?: string[]
}

/** Un círculo de radio `r` en cada centro (uno por centro, no basta con contar). */
export const circlesAt = (r: number, centers: number[][], where: EntityFilter = {}): Check[] =>
  centers.map((center) => ({ kind: 'count', where: { type: 'CIRCLE', radius: r, center, ...where }, eq: 1 }))

/** Lo creado en el turno sólo puede ser de estos tipos. */
export const onlyTypes = (...types: string[]): Check => ({ kind: 'noExtra', allow: [{ type: types }] })

/** Contorno cerrado: un rectángulo o una polilínea cerrada (ROTATE o FILLET convierten el rectángulo en polilínea). */
export const OUTLINE: EntityFilter = { type: ['RECTANGLE', 'POLYLINE'], closed: true }
