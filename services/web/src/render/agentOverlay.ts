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
  tone: 'preview' | 'touched'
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
