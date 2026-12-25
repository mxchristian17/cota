import { create } from 'zustand'
import type { FacePick } from '../core/editing/faceLooks'
import type { FilmFormat, RenderLight } from '../core/render/setup'
import type { GizmoMode } from '../render/scene/mapGizmo'
import type { EngineKind, EngineStage } from '../render/realistic/types'

/** Estado de la vista de render. Aparte del store del dibujo: nada de esto se guarda ni se deshace. */
/** Qué se está ajustando en el panel de la derecha. */
export type ScenePick = { kind: 'material' | 'environment' | 'image' | 'sun' | 'animation' } | { kind: 'camera' | 'light'; id: string }
/** Qué se está por poner en la escena con dos clics. */
export type Placing = 'camera' | RenderLight['kind']
/** Qué cambió del dibujo: valores de un material, la luz, cómo se revela, la cámara, o qué material usa cada pieza. */
export type RenderEditKind = 'material' | 'light' | 'look' | 'camera' | 'output' | 'scene'

/** Una cara elegida: de qué pieza, un punto sobre ella y hacia dónde mira, en coordenadas del dibujo. */
export interface PickedFace extends FacePick {
  id: string
}

export interface RenderEdit {
  from: number
  to: number
  kind: RenderEditKind
}
/** Último cambio hecho desde la vista de render, por revisión del dibujo: si no lo explica, se rehace todo. */
let lastEdit: RenderEdit | null = null
export const noteRenderEdit = (e: RenderEdit): void => {
  lastEdit = e
  if (e.kind !== 'scene') quiet += e.to - e.from
}
/** Revisiones del dibujo que no cambiaron ninguna pieza (luces, cámaras, valores de un material): el visor no rehace nada por ellas. */
let quiet = 0
export const quietRevisions = (): number => quiet
export const lastRenderEdit = (): RenderEdit | null => lastEdit

export interface RenderStatus {
  /** `live` = vista previa; `final` = imagen final en curso; `film` = animación en curso; `result` = lo pedido, terminado. */
  mode: 'live' | 'final' | 'film' | 'result'
  /** `idle` = todavía no se pidió ninguna imagen. */
  stage: EngineStage | 'idle' | 'loading' | 'preparing' | 'heavy' | 'empty' | 'error'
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
  film: FilmStatus | null
}

/** Una animación que se está renderizando, o el archivo que salió. */
export interface FilmStatus {
  done: number
  total: number
  /** Segundos que faltan, por lo que tardaron los cuadros ya hechos. */
  left: number | null
  /** El primer cuadro está listo y va a llevar un rato: falta que digan si sigue. */
  ask: boolean
  file?: { url: string; name: string; format: FilmFormat }
}

export const RENDER_IDLE: RenderStatus = { mode: 'live', stage: 'idle', prepared: 0, samples: 0, maxSamples: 0, paused: false, engine: null, unsupported: new Set(), message: null, seconds: 0, film: null }

interface RenderUi {
  open: boolean
  /** `scene` = el modelo con cámaras y luces; `image` = la vista previa o la imagen final. */
  view: 'scene' | 'image'
  pick: ScenePick
  /** Qué se elige al tocar una pieza: ella entera o la cara tocada. */
  by: 'part' | 'face'
  /** Las caras elegidas; con alguna, no hay piezas elegidas. */
  faces: readonly PickedFace[]
  placing: Placing | null
  /** Ya se eligió dónde va: falta a dónde apunta. */
  aiming: boolean
  /** Cámara por la que mira el visor. */
  looking: string | null
  /** Las próximas pulsaciones eligen dónde enfoca la cámara elegida. */
  focusing: boolean
  /** El mapeo de lo elegido está a la vista para acomodarlo, y con qué manejadores. */
  mapping: boolean
  gizmo: GizmoMode
  /** El próximo clic en el modelo le dice al mapeo hacia dónde mirar, de qué pieza copiarse o qué rectángulo ocupar. */
  mapPick: 'normal' | 'copy' | 'region' | null
  /** La vista previa sigue sola los cambios de materiales, luces y piezas. */
  auto: boolean
  /** La imagen es de antes del último cambio. */
  stale: boolean
  /** Línea de tiempo al pie. */
  timeline: boolean
  /** El panel del agente, dentro de esta vista. */
  agent: boolean
  /** Panel de materiales en la vista del modelo. */
  materials: boolean
  status: RenderStatus
  show(pick?: ScenePick): void
  hide(): void
  setPick(pick: ScenePick): void
  set(patch: Partial<Pick<RenderUi, 'view' | 'placing' | 'aiming' | 'looking' | 'focusing' | 'auto' | 'stale' | 'timeline' | 'agent' | 'by' | 'faces' | 'mapping' | 'gizmo' | 'mapPick'>>): void
  toggleMaterials(on?: boolean): void
  setStatus(patch: Partial<RenderStatus>): void
}

export const useRender = create<RenderUi>((set) => ({
  open: false,
  view: 'scene',
  pick: { kind: 'material' },
  by: 'part',
  faces: [],
  placing: null,
  aiming: false,
  looking: null,
  focusing: false,
  mapping: false,
  gizmo: 'move',
  mapPick: null,
  auto: false,
  stale: false,
  timeline: false,
  agent: false,
  materials: false,
  status: RENDER_IDLE,
  show: (pick) => set((s) => ({ open: true, view: 'scene', placing: null, aiming: false, looking: null, focusing: false, mapPick: null, stale: false, status: RENDER_IDLE, pick: pick ?? s.pick })),
  hide: () => set({ open: false, by: 'part', faces: [], view: 'scene', placing: null, aiming: false, looking: null, focusing: false, mapPick: null }),
  // Ir a otra cosa deja de colocar la cámara o la luz que estaba a medio poner.
  setPick: (pick) => set({ pick, placing: null, aiming: false, focusing: false, mapPick: null }),
  set: (patch) => set(patch),
  toggleMaterials: (on) => set((s) => ({ materials: on ?? !s.materials })),
  setStatus: (patch) => set((s) => ({ status: { ...s.status, ...patch } })),
}))
