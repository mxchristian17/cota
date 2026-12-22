import { create } from 'zustand'
import type { EngineKind, EngineStage } from '../render/realistic/types'

/** Estado de la vista de render. Aparte del store del dibujo: nada de esto se guarda ni se deshace. */
export type RenderTab = 'material' | 'light' | 'camera' | 'image'
/** Qué cambió del dibujo: valores de un material, la luz, cómo se revela, la cámara, o qué material usa cada pieza. */
export type RenderEditKind = 'material' | 'light' | 'look' | 'camera' | 'output' | 'scene'

export interface RenderEdit {
  from: number
  to: number
  kind: RenderEditKind
}
/** Último cambio hecho desde la vista de render, por revisión del dibujo: si no lo explica, se rehace todo. */
let lastEdit: RenderEdit | null = null
export const noteRenderEdit = (e: RenderEdit): void => {
  lastEdit = e
}
export const lastRenderEdit = (): RenderEdit | null => lastEdit

export interface RenderStatus {
  /** `live` = vista previa; `final` = imagen final en curso; `result` = imagen final terminada. */
  mode: 'live' | 'final' | 'result'
  stage: EngineStage | 'loading' | 'preparing' | 'heavy' | 'empty' | 'error'
  /** Avance al preparar la escena, de 0 a 1. */
  prepared: number
  samples: number
  maxSamples: number
  paused: boolean
  engine: EngineKind | null
  /** Parámetros que el motor en uso no calcula. */
  unsupported: ReadonlySet<string>
  message: string | null
  /** Segundos desde que empezó la imagen final. */
  seconds: number
}

export const RENDER_IDLE: RenderStatus = { mode: 'live', stage: 'loading', prepared: 0, samples: 0, maxSamples: 0, paused: false, engine: null, unsupported: new Set(), message: null, seconds: 0 }

interface RenderUi {
  open: boolean
  tab: RenderTab
  /** Panel de materiales en la vista del modelo. */
  materials: boolean
  status: RenderStatus
  show(tab?: RenderTab): void
  hide(): void
  setTab(tab: RenderTab): void
  toggleMaterials(on?: boolean): void
  setStatus(patch: Partial<RenderStatus>): void
}

export const useRender = create<RenderUi>((set) => ({
  open: false,
  tab: 'material',
  materials: false,
  status: RENDER_IDLE,
  show: (tab) => set((s) => ({ open: true, tab: tab ?? s.tab })),
  hide: () => set({ open: false }),
  setTab: (tab) => set({ tab }),
  toggleMaterials: (on) => set((s) => ({ materials: on ?? !s.materials })),
  setStatus: (patch) => set((s) => ({ status: { ...s.status, ...patch } })),
}))
