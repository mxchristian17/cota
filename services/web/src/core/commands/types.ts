import type { TextEditState } from '../text/inplace'
import type { WindowPlane } from './selectionSets'
import type { Entity, ShadeProps, TextProps, XrefPathType } from '../document/types'
import type { FlatshotOptions } from '../projection/flatshot'
import type { ViewGenChoice } from '../drawing/viewgen'
import type { GdtFrame } from '../dimension/gdt'
import type { AnnoSymbolType } from '../dimension/annoSymbols'
import type { ProjBasis, ProjItem, ProjSegment } from '../projection/orthographic'
import type { Pt, Vec3 } from '../math'
import type { Deferred } from '../geom/tangency'
import type { DocumentModel } from '../document/DocumentModel'
import type { PreviewShape } from '../preview'
import type { Ucs } from '../ucs'
import type { CameraMode, ViewName, ViewState, VisualStyle } from '../view'
import type { SheetInit } from '../layout/layouts'

/** Datos del click que originó un punto: entidad bajo el cursor, punto sin snap y Shift. */
export interface PointPick {
  id: string | null
  raw: Pt
  shift: boolean
  /** TAN/PER diferido elegido con el clic: el comando resuelve el punto con el siguiente. */
  deferred?: Deferred
}

export type PointResult =
  | { kind: 'point'; point: Pt; pick?: PointPick }
  | { kind: 'keyword'; keyword: string }
  | { kind: 'cancel' }

export type DistanceResult =
  | { kind: 'distance'; value: number }
  | { kind: 'keyword'; keyword: string }
  | { kind: 'cancel' }

/** Ángulo en **grados** (positivo antihorario), tecleado o indicado con el cursor desde la base. */
export type AngleResult =
  | { kind: 'angle'; deg: number }
  | { kind: 'keyword'; keyword: string }
  | { kind: 'cancel' }

export interface GetPointOptions {
  /** Prompt que elige un objeto con un clic (TRIM/EXTEND): sin object snap, para que sus marcas no molesten. */
  noSnap?: boolean
  /** Punto base (rubber-band, coordenadas relativas, PER/TAN). `null` = sin base aunque haya un punto previo. */
  base?: Pt | null
  keywords?: string[]
  /**
   * Keyword que devuelve un **Enter vacío** en vez de cancelar (el CAD clásico usa Enter como atajo de una
   * opción, p. ej. `ARC` continúa el último trazo). ESC siempre cancela.
   */
  enterKeyword?: string
  /** Texto libre que el prompt acepta como keyword (se devuelve tal cual), p. ej. `ZOOM 1/50xp`. */
  textKeyword?: RegExp
  /** Construye la previsualización (rubber-band) para la posición actual del cursor. */
  preview?: (cursor: Pt) => PreviewShape[]
  /** Esquina opuesta de una ventana: sin ortho, que la dejaría en línea con la primera (como el CAD clásico). */
  corner?: boolean
  /** Geometría ya definida del comando que todavía no está en el dibujo (los tramos de una PLINE): da snaps. */
  snapEntities?: Entity[]
}

export interface GetDistanceOptions {
  base: Pt
  /** Cómo se mide un punto indicado (p. ej. en el plano del círculo); por defecto, la distancia 3D a `base`. */
  measure?: (p: Pt) => number
  keywords?: string[]
  /** Valor que devuelve un **Enter vacío** (el `<valor>` del prompt); sin él, Enter cancela. */
  default?: number
  /** Keyword que devuelve un Enter vacío cuando no hay `default`. */
  enterKeyword?: string
  preview?: (cursor: Pt) => PreviewShape[]
}

export interface GetAngleOptions {
  /** Vértice del ángulo: el cursor define la dirección respecto de este punto. */
  base: Pt
  /**
   * Cuando está presente, el ángulo indicado **con el cursor** se mide desde la dirección
   * `base → relativeTo` (ángulo *incluido*, como el `ARC ▸ Angle` del CAD clásico). Un número tecleado
   * se toma tal cual.
   */
  relativeTo?: Pt
  keywords?: string[]
  /** Ángulo (grados) que devuelve un Enter vacío; sin él, Enter cancela. */
  default?: number
  /** Keyword que devuelve un Enter vacío cuando no hay `default`. */
  enterKeyword?: string
  preview?: (cursor: Pt) => PreviewShape[]
}

/** Resultado de DIST: puntos (mundo), distancia, deltas y ángulos en grados. */
export interface Measure {
  a: Pt
  b: Pt
  dist: number
  dx: number
  dy: number
  dz: number
  angXY: number
  angFromXY: number
}

/** Modelo 3D leído por IMPORT (cada cuerpo, una malla), en las unidades y la orientación del archivo, como al abrirlo. */
export interface ImportedModel {
  /** Nombre del archivo, tal cual. */
  file: string
  /** Formato, para los mensajes: OBJ, STL, STEP o IGES. */
  format: string
  meshes: import('../document/types').MeshProps[]
  /**
   * STEP leído con el núcleo exacto (sin `meshes`): su árbol y sus piezas exactas. `place` lo agrega en la capa actual
   * o, con un nombre, todo en ese bloque (que se reemplaza si existe) insertado en el origen.
   */
  exact?: { summary: string; place(block?: string): void }
}

/** Hooks de nivel de aplicación (auth, persistencia, undo) que exponen diálogos/acciones. */
/** Estado de una referencia externa en el administrador. */
export type XrefStatus = 'loaded' | 'missing' | 'unloaded' | 'changed' | 'error'

/** Texto del estado como en el administrador del CAD clásico. */
export const XREF_STATUS_TEXT: Record<XrefStatus, string> = { loaded: 'Loaded', missing: 'Not found', unloaded: 'Unloaded', changed: 'Needs reloading', error: 'Could not be read' }

/** Un archivo elegido para vincular: su nombre, su carpeta en la carpeta de trabajo (null = del equipo) y cómo leerlo. */
export interface XrefPick {
  fileName: string
  folder: string | null
  /** Handle o archivo (lo interpreta el controlador). */
  source?: unknown
}

export interface XrefAttachOptions {
  name: string
  overlay: boolean
  pathType: XrefPathType
}

/** Lo elegido en el diálogo de XATTACH: archivo, opciones y ubicación (`point` null = en pantalla). */
export interface XrefChoice extends XrefAttachOptions {
  pick: XrefPick
  point: Vec3 | null
  scale: number
  /** Grados. */
  rotation: number
}

export interface XrefDefaults {
  name: string
  pathType: XrefPathType
  pathTypes: XrefPathType[]
}

/** Una fila del administrador de referencias externas. */
export interface XrefRow {
  name: string
  status: XrefStatus
  overlay: boolean
  path: string
  pathType: XrefPathType
  /** Dónde se encontró la fuente (ruta en la carpeta de trabajo o nombre del archivo del equipo). */
  found: string | null
  instances: number
  message?: string
}

export type XrefOp = 'reload' | 'unload' | 'detach' | 'bind' | 'insert'

/** Lo que XATTACH, -XATTACH, XREF y -XREF piden a la app. */
export interface XrefHooks {
  /** Diálogo de XATTACH (null = cancelado). */
  dialog?(): Promise<XrefChoice | null>
  /** `~` en -XATTACH: selector de archivos del equipo. */
  browse(): Promise<XrefPick | null>
  /** Ruta tecleada en -XATTACH, buscada desde la carpeta del dibujo en la carpeta de trabajo. */
  locate(path: string): Promise<XrefPick | null>
  defaults(pick: XrefPick): XrefDefaults
  /**
   * Lee la fuente y define (o reusa) el bloque de la referencia; `unitFactor` = unidades de la fuente a las del dibujo.
   * Un texto es el motivo por el que no se pudo.
   */
  define(pick: XrefPick, opts: XrefAttachOptions): Promise<{ name: string; created: boolean; unitFactor: number } | string>
  /** Reload, Unload, Detach, Bind o Bind tipo Insert de esas referencias; devuelve un renglón por cada una. */
  run(op: XrefOp, names: string[]): Promise<string[]>
  /** Nueva ruta de una referencia (y la recarga con ella). */
  setPath(name: string, path: string): Promise<string>
  rows(): XrefRow[]
  /** Abre el administrador External References. */
  manager?(): void
}

export interface AppHooks {
  newDocument(): void
  /** ¿El dibujo tiene cambios sin guardar? */
  isDirty?(): boolean
  /** Guarda ya (como SAVE, sin preguntar el nombre); false si no se pudo. */
  saveNow?(): Promise<boolean>
  openDialog(): void
  /** Guarda el dibujo; si se pasa `name`, lo renombra antes de guardar. */
  save(name?: string): void
  /** Abre el diálogo Save As; false si no corresponde (un script escribe el nombre en la línea de comandos). */
  saveAsDialog?(): boolean
  /** Escribe una copia en DXF o DWG; el dibujo sigue en su archivo. 'exists': ya hay uno con ese nombre. */
  saveCopy?(path: string, format: 'DXF' | 'DWG', replace?: boolean): Promise<'saved' | 'exists' | 'failed'>
  /** Nombre actual del dibujo (para prompt de SAVE). */
  docName(): string
  loginDialog(): void
  isAuthenticated(): boolean
  undo(): void
  redo(): void
  clearSelection(): void
  /**
   * Fija la UCS del viewport activo; `name` = la UCS guardada (o `World`) que se restauró.
   * `temporary` = UCS dinámica: no entra en `Previous` ni se guarda en el dibujo.
   */
  setUcs(ucs: Ucs, name?: string, temporary?: boolean): void
  /** UCS actual del viewport activo. */
  getUcs?(): Ucs
  /** Nombre de la UCS actual si es una guardada (null = sin nombre). */
  ucsName?(): string | null
  /** `UCS Previous`: restaura la anterior (hasta 10) y la devuelve; null si no hay. */
  previousUcs?(): Ucs | null
  /** Ejes de la pantalla en mundo (derecha y arriba) de la vista activa, para `UCS View`. */
  viewAxes?(): { right: Vec3; up: Vec3 } | null
  /** Vista en planta de una UCS (`PLAN`, `UCSFOLLOW`). */
  planView?(ucs: Ucs): void
  setView(view: ViewName): void
  setCameraMode(mode: CameraMode): void
  /** Normal del plano de construcción de la vista activa (eje de extrusión de primitivas 3D). */
  constructionNormal(): Vec3
  /**
   * Rayo de la vista activa que pasa por el punto de mundo `p`, con la tolerancia de picking (~8 px)
   * en unidades de mundo (picking de aristas de sólidos). null/ausente sin viewport.
   */
  viewRay?(p: Pt): { origin: Vec3; dir: Vec3; tol: number } | null
  zoomExtents(): void
  zoomWindow(a: Pt, b: Pt): void
  /** ZOOM Previous: vuelve a la vista anterior; false si no hay. */
  zoomPrevious?(): boolean
  /** Alto visible de la vista activa (unidades de mundo). */
  viewHeight?(): number
  /** ZOOM Center: centro y alto visible. */
  zoomCenter?(c: Pt, height: number): void
  /** ZOOM nX: divide el alto visible por `f`. */
  zoomScale?(f: number): void
  /** Encuadra una caja de mundo (ZOOM Object/All). */
  zoomBox?(min: Vec3, max: Vec3): void
  /** Extensión de lo dibujado en la vista activa (null si no hay nada). */
  extentsBox?(): { min: Vec3; max: Vec3 } | null
  /** ¿La vista activa mira en planta del mundo? */
  isPlanView?(): boolean
  /** -PAN: desplaza el dibujo `d`. */
  panBy?(d: Vec3): void
  /** Rectángulo visible en el plano del objetivo (ZOOM Dynamic). */
  viewRect?(): { center: Vec3; right: Vec3; up: Vec3; width: number; height: number } | null
  /** Modo Realtime de ZOOM/PAN (null sale). */
  realtime?(mode: 'zoom' | 'pan' | 'orbit' | 'forbit' | 'corbit' | null): void
  /** Vista que encuadraría la ventana `a`–`b`, sin aplicarla (-VIEW Window). */
  windowViewState?(a: Pt, b: Pt): ViewState | null
  /** Vista actual y restauración (vistas guardadas, ZOOM Dynamic). */
  getViewState?(): ViewState | null
  restoreViewState?(s: ViewState): void
  /** Abre el administrador de estilos de cota (`DIMSTYLE`). */
  openDimStyle(): void
  /** Fija la capa actual (sin mover la selección), p. ej. `-LAYER Set` o `LAYMCUR`. */
  setCurrentLayer?(id: string): void
  /** Normal del plano de construcción hacia el observador (plano de las cotas nuevas). */
  facingNormal?(): Vec3
  /** Ejes de la pantalla en el mundo: el plano en que se ve una ventana indicada con el mouse. */
  viewPlane?(): WindowPlane | null
  /** Cantidad de viewports del layout (1–4). */
  setViewportLayout(n: number): void
  /** Exporta el dibujo a PDF vectorial (descarga en el navegador). */
  exportPdf(): void
  /** QSELECT: abre el diálogo de selección rápida. */
  qselect?(): void
  /** Referencias externas vivas (XATTACH, XREF): las resuelve el controlador del store (`store/xrefs.ts`). */
  xrefs?: XrefHooks
  /** ASSEMBLY: abre el diálogo de la estructura del ensamble. */
  assembly?(): void
  /** RENDER: abre la vista de render. */
  renderView?(): void
  /** MATERIALS: muestra u oculta el panel de materiales de la vista del modelo. */
  materialsPanel?(): void
  /** PARTS: muestra u oculta el panel de piezas estándar, y `partUsed` avisa qué pieza se puso. */
  partsPanel?(): void
  partUsed?(r: import('../document/types').PartRecipe): void
  /** ANIMATE: abre el panel de animaciones. */
  animatePanel?(): void
  /** -ANIMATE Play/Time: abre el panel y reproduce (`t` null) o muestra un instante, después de terminar el comando. */
  animatePreview?(id: string, t: number | null): void
  /** Último cuadro mostrado en la vista previa de una animación (para `-ANIMATE Stop Keep`). */
  animateLast?(): { id: string; t: number } | null
  /** -ANIMATE Export: exporta el video (GIF o WebM; tamaño en píxeles o null = el de la vista) después del comando. */
  animateExport?(id: string, opts: { format: 'gif' | 'webm'; size: { width: number; height: number } | null }): void
  /** Malla de un sólido o de una malla 3D (para LIST, AREA y MASSPROP). */
  solidMesh?(e: Entity): import('../document/types').MeshProps | null
  /** Volumen exacto de un sólido (primitiva o resultado del núcleo exacto); null si sólo se conoce el de la malla. */
  solidVolume?(e: Entity): number | null
  /** Masa exacta (densidad 1) de un sólido calculado por el núcleo: volumen, centroide e inercia respecto de él. */
  solidMass?(e: Entity): { volume: number; centroid: import('../math').Vec3; inertia: number[] } | null
  /**
   * Espera el resultado exacto de los sólidos indicados (convierte antes las piezas importadas): `view` para proyectarlos
   * (con la teselación fina), `mass` para medirlos. Devuelve cuántos no llegaron a tiempo.
   */
  ensureExact?(ids: string[] | null, purpose: 'view' | 'mass'): Promise<number>
  /** PLOT: diálogo con vista previa; 'window' = el usuario pidió marcar una ventana (se vuelve a abrir con ella). */
  plotDialog?(window?: import('../io/pdf').PlotArea | null): Promise<'plot' | 'print' | 'window' | 'cancel'>
  /** PUBLISH: un PDF multipágina con los layouts indicados. */
  publish(layoutIds: string[]): void
  /**
   * IMPORT: selector de archivo. Un DXF o DWG se agrega al dibujo (y un `.cota` se abre) por su cuenta; un modelo 3D
   * (OBJ, STL, STEP, IGES) vuelve leído, con el mismo lector que OPEN, para que IMPORT pregunte cómo traerlo. null si no
   * hay modelo que traer (cancelado, otro formato o un error, ya avisado).
   */
  importFile(): Promise<ImportedModel | null>
  /** OPEN ▸ Device: selector de archivos del sistema (.cota/.dxf/.dwg). */
  openFromDevice(): void
  /** Dibujos recientes, el más reciente primero. */
  recentDrawings?(): { name: string; where: string; when: string }[]
  /** Abre el reciente `i` (0 = el último). */
  openRecent?(i: number): Promise<void>
  /** Vacía la lista de recientes. */
  clearRecent?(): void
  /** Autoversionado del dibujo: true/false, o undefined si todavía no se eligió. */
  autoVersion?(): boolean | undefined
  setAutoVersion?(on: boolean): void
  /** Versiones del dibujo, la última primero (`at` ISO); null si no está guardado en una carpeta ni en la cuenta. */
  drawingVersions?(): Promise<{ n: number; at: string }[] | null>
  /** Abre la versión `n` suelta (SAVE la vuelve el dibujo actual). */
  openVersion?(n: number): Promise<void>
  /** Abre la bienvenida: ejemplos, abrir un archivo, primeros comandos. */
  openWelcome?(): void
  /** IMAGE ▸ Reload: selector de los archivos de las imágenes del dibujo. */
  attachImages(): void
  /** Exporta el dibujo al formato indicado (descarga en el navegador). */
  exportModel(format: 'OBJ' | 'DXF' | 'DWG' | 'STEP'): void
  /** Abre el diálogo de configuración de UI (temas/colores). */
  openOptions(): void
  /** Temas de la interfaz: sus nombres, el activo primero, y elegir uno. */
  themes?(): string[]
  pickTheme?(name: string): boolean
  /** Abre el diálogo de object snaps (running osnaps). */
  openOsnap(): void
  /** Estilo visual del viewport activo (2D/3D wireframe, shaded, shaded+edges, hidden). */
  setVisualStyle(mode: VisualStyle): void
  /** Estilo visual vigente (el del viewport de MSPACE si se está dentro de uno). */
  visualStyle(): VisualStyle
  /** Muestra/oculta la paleta de Propiedades. */
  toggleProperties(): void
  /** Abre el administrador de capas (modal del comando LAYER). */
  openLayers(): void
  /** Abre el administrador de tipos de línea (LINETYPE). */
  openLinetypes?(): void
  /** Base de proyección de la vista actual del viewport activo (FLATSHOT, VIEWBASE ▸ Current). */
  currentViewBasis?(): ProjBasis | null
  /** Proyección 2D con líneas ocultas de lo 3D visible del modelo (o de los objetos `ids`). */
  projectModel?(ids: string[] | null, basis: ProjBasis, opts: { showObscured: boolean; tangential: boolean }): ProjItem[]
  /** Centro 3D (caja envolvente) de lo que se documenta: el punto que las vistas de dibujo ponen en su inserción. */
  viewAnchor?(ids: string[] | null): Vec3 | null
  /** Triángulos sombreados de lo 3D visible del modelo (o de `ids`) vistos en `basis`. */
  shadeModel?(ids: string[] | null, basis: ProjBasis): ShadeProps
  /** Tramos de la proyección con sus extremos 3D, sin unir (SOLPROF sin proyectar). */
  projectSegments?(ids: string[] | null, basis: ProjBasis, tangential: boolean): ProjSegment[]
  /** Id de una capa por nombre; la crea (con su tipo de línea) si no existe. */
  ensureLayer?(name: string, lineType?: string, color?: string): string
  /** VIEWUPDATE: recalcula vistas de dibujo (las desactualizadas, o todas con `force`); devuelve cuántas. */
  updateDrawingViews?(ids: string[] | null, force?: boolean): number
  /** FLATSHOT: diálogo de opciones (null = Cancel). */
  flatshotDialog?(): Promise<FlatshotOptions | null>
  /** Plantilla de dibujo (TEMPLATE): guardar, abrir, predeterminada y olvidarla. */
  template?(action: 'save' | 'open' | 'default' | 'clear' | 'status'): Promise<string>
  /** Diálogo de VIEWGEN: esquema de vistas de Monge para elegir cuáles generar. */
  viewGenDialog?(initial: ViewGenChoice): Promise<ViewGenChoice | null>
  /**
   * Diálogo «Geometric Tolerance»: el cuadro elegido, `null` si se canceló o `undefined` si no hay diálogo
   * (scripts, agentes): el comando lo pide entonces por la línea de comandos.
   */
  toleranceDialog?(initial: GdtFrame): Promise<GdtFrame | null | undefined>
  /**
   * Diálogos de los símbolos de fabricación («Surface Texture», «Welding Symbol», «Edge Symbol») con el texto del
   * símbolo: el elegido, `null` si se canceló o `undefined` si no hay diálogo (scripts, agentes: línea de comandos).
   */
  symbolDialog?(type: AnnoSymbolType, initial: string): Promise<string | null | undefined>
  /** FLATSHOT: lo 3D visible proyectado según la vista actual (líneas, arcos y círculos 2D). */
  flatshotProject?(opts: { showObscured: boolean; tangential: boolean }): ProjItem[]
  /** Descarga entidades como DXF; devuelve el nombre del archivo. */
  downloadDxf?(entities: Entity[], baseName: string): string
  /** Pantalla limpia, línea de comandos compacta y cubo de vistas (CLEANSCREENON…, NAVVCUBE). */
  screen?(patch: { cleanScreen?: boolean; commandLineCompact?: boolean; viewCubeOn?: boolean; mobileView?: boolean }): void
  /** DIST informa su medición (la vista mobile la muestra en grande). */
  reportMeasure?(m: Measure): void
  /** SCRIPT: abre el diálogo de multicomandos. */
  script?(): void
  /** Deja seleccionados estos objetos (SELECTSIMILAR). */
  selectIds?(ids: string[]): void
  /** Selecciona todos los objetos seleccionables del espacio actual (Ctrl+A, SELECTALL). */
  selectAll?(): number
  /** Objetos seleccionados antes del comando (PEDIT por doble clic o noun-verb). */
  preselection?(): string[]
  /** -TOOLBAR: muestra, oculta, acopla o hace flotar una barra (por nombre o id); false si no existe. */
  toolbar?(name: string, patch: { visible?: boolean; docked?: boolean; side?: 'left' | 'right' | 'top' | 'bottom' }): boolean
  /** TOOLBAR: abre el diálogo con la lista de barras. */
  openToolbars?(): void
  /** GRID: muestra u oculta la grilla (sin argumento, alterna); devuelve el estado nuevo. */
  grid?(on?: boolean): boolean
  gridOn?(): boolean
  /** FULLSCREEN: pantalla completa total; sin argumento, alterna. Devuelve el estado elegido. */
  fullscreen?(on?: boolean): boolean
  /**
   * Panel *Hatch Creation* / *Hatch Editor*: muestra los ajustes de los sombreados `ids` mientras
   * corre HATCH/HATCHEDIT; null lo cierra.
   */
  hatchPanel?(p: { mode: 'create' | 'edit'; ids: string[] } | null): void
  /** Elige la carpeta del sistema donde guardar/abrir los dibujos. */
  pickWorkspaceFolder(): void
  /** Vuelve a guardar en la cuenta (backend) en vez de la carpeta local. */
  useCloudStorage(): void
  /** Carpeta de trabajo actual, o null si se usa la nube. */
  workspaceName(): string | null
  /** Redibuja/regenera todos los viewports (REDRAW/REGEN). */
  redraw(): void
  /** Abre el diálogo de propiedades del dibujo (DWGPROPS). */
  openDwgProps(): void
  /** PAGESETUP del layout activo. */
  openPageSetup(): void
  /** Diálogo de plantillas: crear un layout desde una plantilla o guardar el activo como plantilla. */
  openTemplateDialog(mode: 'from' | 'save'): void
  /** Guarda un layout como plantilla `.cotat` (carpeta de trabajo o biblioteca del navegador). */
  saveLayoutTemplate(layoutId: string, name: string): void
  /** Cómo se arma la hoja de un layout nuevo (plantilla predeterminada de OPTIONS); undefined = la de fábrica. */
  sheetInit(): SheetInit | undefined
  /**
   * Diálogo de atributos (INSERT con ATTDIA=1, EATTEDIT): un valor por ítem, o null si se cancela.
   */
  editAttributes(title: string, items: { tag: string; prompt: string; value: string }[]): Promise<string[] | null>
  /**
   * Editor de texto en el lugar, sobre el dibujo (MTEXT); null = cancelado; `'lines'` (en un script o un agente, que no
   * tienen pantalla) = pedir los renglones en la línea de comandos, como sin él.
   */
  editTextInPlace?(props: TextProps): Promise<TextEditState | null | 'lines'>
  /**
   * Proyecta los sólidos 3D indicados (o todos si la lista está vacía) a las vistas ortográficas
   * estándar (front/top/right) con líneas visibles y ocultas, dispuestas según ISO E (primer diedro)
   * o ISO A (tercer diedro). Devuelve la cantidad de segmentos generados.
   */
  projectOrthographic(ids: string[], firstAngle: boolean, origin: Vec3): number
  /** SOLIDHISTORY: abre el panel de historial del sólido seleccionado. */
  solidHistory?(): void
  /** Fallo del núcleo exacto con el árbol activo de un sólido (op, mensaje y ruta del nodo); null si no falló o no se sabe. */
  solidKernelFailure?(props: import('../document/types').SolidProps): { op: string; message: string; path?: string } | null
}

/** API que un comando usa para interactuar con el usuario y el documento. */
export interface CommandContext {
  getPoint(prompt: string, opts?: GetPointOptions): Promise<PointResult>
  getDistance(prompt: string, opts: GetDistanceOptions): Promise<DistanceResult>
  /** Ángulo en grados: número tecleado, o dirección base→cursor al hacer click. */
  getAngle(prompt: string, opts: GetAngleOptions): Promise<AngleResult>
  /** Selección interactiva de objetos (click en viewport). Devuelve ids, o null si se cancela. */
  getSelection(prompt: string): Promise<string[] | null>
  /** Resalta objetos hasta que termina el comando (los encontrados por una ventana de STRETCH, etc.). */
  highlight(ids: string[]): void
  /**
   * Marca (resaltados) los objetos que el comando tomó con un clic (FILLET, OFFSET, BREAK…), sin cambiar la
   * selección: así se ve sobre qué se está trabajando. Se sueltan al terminar el comando.
   */
  markPicked(ids: string[]): void
  /**
   * Selección (sin tomar la pre-selección) que también acepta opciones tecleadas. null si se cancela. `tried`: el
   * usuario intentó elegir (punto, ventana…) aunque no encontró nada; así un Enter tras «0 found» no toma la opción
   * por defecto como si no se hubiera elegido.
   */
  getSelectionOrKeyword(prompt: string, keywords: string[]): Promise<{ kind: 'selection'; ids: string[]; tried?: boolean } | { kind: 'keyword'; keyword: string } | null>
  /**
   * El comando terminó sin efecto (cancelado a mitad): lo que haya cambiado en el dibujo (pestaña activa, capas o
   * bloques auxiliares) vuelve a como estaba al empezar y no queda un paso de UNDO.
   */
  discardChanges?(): void
  /** Solicita texto libre por la línea de comandos (p. ej. nombre de archivo). null si se cancela. */
  /** `word`: se espera una palabra (opción o número): la barra espaciadora confirma como Enter. */
  getString(prompt: string, opts?: { default?: string; word?: boolean }): Promise<string | null>
  print(msg: string): void
  openHelp(): void
  /** Abre la documentación en otra pestaña (`path` relativo a `docs/`, p. ej. `commands/#fillet`). */
  openDocs(path?: string): void
  app: AppHooks
  doc: DocumentModel
  currentLayerId(): string
}

export interface Command {
  name: string
  aliases: string[]
  description: string
  /**
   * Comando 2D o de primitivas: con una UCS que no es la universal corre en el marco de la UCS
   * (coordenadas locales, plano XY y ángulos desde su X), como en el CAD clásico.
   */
  planar?: boolean
  run(ctx: CommandContext): Promise<void>
}
