import type { Entity } from '../core/document/types'

/**
 * Lo que el agente muestra en la vista: el fantasma del lote que espera aprobación (lo que crearía o cómo
 * quedaría lo que cambia, y marcado lo que borraría o movería) o el resaltado temporal de lo que tocó un turno.
 */
export interface AgentOverlay {
  /** Copias de lo creado o cambiado por el lote (no están en el dibujo). */
  ghosts: Entity[]
  /** Objetos del dibujo a marcar: los que el lote borraría o cambiaría, o los que tocó el turno. */
  marks: string[]
  /** `context`: la pieza, tenue, detrás del boceto que se edita. */
  tone: 'preview' | 'touched' | 'context'
}

let held = false

/**
 * Congela las vistas mientras la vista previa corre el lote sobre una copia del dibujo: no la dibujan (ni rehacen sus
 * piezas por ella) y siguen mostrando el original, que vuelve intacto.
 */
export function holdViewports(on: boolean): void {
  held = on
}

export const viewportsHeld = (): boolean => held

/** Caja de contexto del agente tal como la dibujan las vistas. */
export interface ShownBox {
  id: string
  min: number[]
  max: number[]
}

let shownBoxes: readonly ShownBox[] = []

/**
 * Cajas de contexto de la conversación abierta: las vistas las dibujan con trazos encima del dibujo. Cada cambio es
 * una lista nueva (las vistas comparan la referencia).
 */
export function showContextBoxes(boxes: readonly ShownBox[]): void {
  shownBoxes = boxes
}

export const contextBoxesShown = (): readonly ShownBox[] => shownBoxes
