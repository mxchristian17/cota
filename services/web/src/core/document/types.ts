import type { Vec3 } from '../math'
import type { NamedView, VisualStyle } from '../view'
import type { DimStyleDef, DimVars } from '../dimension/style'
import type { Mapping } from '../materials/mapping'

export interface Layer {
  id: string
  name: string
  color: string // hex, p.ej. "#ffffff"
  lineWeight: number // mm
  lineType: string
  locked: boolean
  visible: boolean
  printable: boolean
  /**
   * *Freeze*: no se dibuja, no se regenera, no da snaps, no se selecciona ni se plotea (en todo
   * el dibujo y en todos los viewports). La capa actual no puede estar congelada. Ausente = descongelada.
   */
  frozen?: boolean
  /** *New VP Freeze*: la capa nace congelada en los viewports de layout nuevos (VPLAYER Vpvisdflt). */
  newVpFreeze?: boolean
  /** Material de render de lo que está en la capa y no tiene uno propio: id de `materials`. */
  material?: string
}

export interface UcsDef {
  id: string
  name: string
  origin: Vec3
  xAxis: Vec3
  yAxis: Vec3
}

export type EntityType =
  | 'LINE'
  | 'CIRCLE'
  | 'ARC'
  | 'ELLIPSE'
  | 'TEXT'
  | 'POLYLINE'
  | 'RECTANGLE'
  | 'SPLINE'
  | 'SOLID3D'
  | 'MESH3D'
  | 'DIMENSION'
  | 'INSERT'
  | 'VIEWPORT'
  | 'ATTDEF'
  | 'HATCH'
  | 'SHADE'
  | 'POINT'
  | 'IMAGE'
  | 'REGION'
  | 'NOTE'

/** Nombre de un tipo de línea de la tabla del dibujo, p. ej. `CONTINUOUS`, `HIDDEN`, `CENTER`. */
export type LineType = string

export interface LineProps {
  start: Vec3
  end: Vec3
  /** Línea infinita: `both` = línea constructiva (XLINE), `end` = rayo desde `start` (RAY). `end` marca la dirección. */
  extend?: 'both' | 'end'
}

/** Punto (POINT): una marca en el dibujo con el estilo de PDMODE/PDSIZE; da snap NODE. */
export interface PointProps {
  position: Vec3
}

export interface CircleProps {
  center: Vec3
  radius: number
  normal: Vec3
}

/**
 * Arco de circunferencia. Convención DXF: va de `startAngle` a `endAngle` **antihorario
 * dentro de su plano**; un arco dibujado en sentido horario se guarda con `normal = [0,0,-1]`.
 * Los helpers de `core/geom/arc.ts` resuelven ambos casos sin distinción.
 */
export interface ArcProps {
  center: Vec3
  radius: number
  /** Ángulo inicial en radianes, medido en el plano de `normal` desde su eje `u`. */
  startAngle: number
  /** Ángulo final en radianes (el arco va de start a end en sentido antihorario del plano). */
  endAngle: number
  normal: Vec3
  /** Arco de 3/4 de una rosca (THREAD): fondo de un eje o nominal de un agujero. */
  thread?: import('../thread/tables').ThreadInfo
}

/** Elipse en un plano arbitrario (estilo DXF): centro, semieje mayor (vector), relación menor/mayor
 *  y normal del plano. El semieje menor se deriva de `normal × major` con longitud |major|·ratio. */
export interface EllipseProps {
  center: Vec3
  major: Vec3
  ratio: number
  normal: Vec3
  /** Parámetro inicial del arco de elipse, en radianes (ausente = elipse completa). Códigos DXF 41/42. */
  startParam?: number
  endParam?: number
}

export interface PolylineProps {
  /**
   * Normal del plano de la polilínea: orienta los tramos curvos (*bulge*). Ausente = +Z (planta).
   */
  normal?: Vec3
  vertices: Vec3[]
  /**
   * Curvatura de cada tramo: `bulges[i]` corresponde al tramo `i → i+1` y vale la tangente
   * de un cuarto del ángulo incluido (0 o ausente = tramo recto). Es la convención de la
   * `LWPOLYLINE` del DXF, así que el round-trip con el CAD clásico es directo.
   */
  bulges?: number[]
  closed: boolean
  /**
   * Ancho de cada tramo, `[inicial, final]` como los códigos 40/41 de la LWPOLYLINE. Ausente = 0
   * (línea fina). Una polilínea ancha se dibuja rellena.
   */
  widths?: Array<[number, number]>
  /** *Ltype gen* (PEDIT): el patrón del tipo de línea corre continuo por los vértices. */
  ltGen?: boolean
  /** Curva de ajuste de PEDIT: `fit` (arcos por los vértices) o B-spline cuadrática/cúbica. */
  fit?: 'fit' | 'quadratic' | 'cubic'
  /** Vértices de control (el marco) de una polilínea ajustada: `Decurve` vuelve a ellos. */
  frame?: Vec3[]
  /** Tangente fijada en cada vértice del marco (PEDIT ▸ Edit vertex ▸ Tangent), radianes; null = automática. */
  tangents?: Array<number | null>
}

export interface RectangleProps {
  corner: Vec3
  width: number
  height: number
}

export interface SplineProps {
  controlPoints: Vec3[]
  degree: number
}

/** Referencia a un bloque (INSERT): ubica la geometría de una definición con escala y rotación (Z).
 *  Es una referencia REAL: al editar la definición del bloque, todas las inserciones se actualizan. */
export interface InsertProps {
  name: string // nombre del bloque referenciado (clave en DocumentData.blocks)
  position: Vec3 // punto de inserción (donde se coloca el origen/base del bloque)
  scale: Vec3 // escala por eje (X/Y/Z)
  rotation: number // rotación en su plano (alrededor de su normal), en radianes
  /** Normal del plano de la inserción (OCS del CAD clásico). Ausente = +Z (en planta). */
  normal?: Vec3
  /** Vista de dibujo (VIEWBASE/VIEWPROJ): la inserción muestra la proyección del modelo. */
  view?: import('../drawing/views').DrawingViewData
  /** Valores de los atributos de la inserción, por tag. Ubicación y estilo salen del ATTDEF. */
  attributes?: AttributeValue[]
}

/** Valor de un atributo en una inserción (el ATTRIB del CAD clásico). */
export interface AttributeValue {
  tag: string
  value: string
}

/**
 * Definición de atributo (ATTDEF): texto variable de un bloque. Dentro de una definición genera el
 * atributo de cada inserción; suelta en el dibujo muestra su tag, como el CAD clásico.
 */
export interface AttdefProps extends Omit<TextProps, 'text'> {
  tag: string
  prompt: string
  /** Valor por defecto (puede contener campos). */
  value: string
  /** No se dibuja ni se plotea (salvo ATTDISP ON). */
  invisible?: boolean
  /** Valor fijo: no se pide al insertar ni se edita. */
  constant?: boolean
  /** Toma el valor por defecto sin preguntarlo al insertar (editable después). */
  preset?: boolean
}

/** Texto (TEXT de una línea o MTEXT multilínea) en un plano. Las líneas se separan con `\n`. */
export interface TextProps {
  position: Vec3
  text: string
  height: number
  rotation: number // radianes en el plano
  justify: 'left' | 'center' | 'right'
  normal: Vec3
  /**
   * `text`: texto de un renglón del CAD clásico (TEXT/DTEXT): `position` es el punto de la línea base (al inicio,
   * centro o final según `justify`). `mtext`: párrafo (MTEXT): `position` es la esquina de arriba. Ausente (dibujos
   * anteriores, rótulos): como `mtext`, salvo que se muestra como TEXT si tiene un solo renglón.
   */
  kind?: 'text' | 'mtext'
  /** Fuente TrueType del estilo (p. ej. `Arial`); ausente = la de Cota. Las angostas llegan como su familia con `widthFactor`. */
  font?: string
  bold?: boolean
  italic?: boolean
  /** Ancho de las letras respecto del normal (estilo de texto, código 41, `\W`); ausente = 1. */
  widthFactor?: number
  /** Dibujado con la fuente de un trazo (la de las cotas, como las SHX `simplex`/`romans` del plano). */
  stroke?: boolean
  /** Interlineado en altos de texto; ausente = el de Cota (1.35). Un MTEXT importado trae el del CAD clásico (5/3). */
  lineSpacing?: number
  /**
   * Ancho de su celda (rótulos): si el texto ya evaluado (campos incluidos) es más ancho, se comprime su ancho de
   * letra (y, muy largo, también el alto) para no pisar la celda vecina. Ausente = sin límite.
   */
  fitWidth?: number
  /**
   * Tramos con formato propio de un MTEXT importado (negrita, itálica, subrayado, fuente, alto relativo `h`, color):
   * su texto unido es `text`. Si el texto se edita y deja de coincidir, se ignoran.
   */
  runs?: TextRun[]
}

export interface TextRun {
  s: string
  b?: boolean
  i?: boolean
  u?: boolean
  f?: string
  h?: number
  c?: string
}

export interface ExtrudeProps {
  op: 'EXTRUDE'
  /** Polígono base (en su propio plano) que se extruye a lo largo de `axis`. */
  profile: Vec3[]
  height: number
  /** Eje de extrusión (normal del plano del perfil). Ausente = +Z mundo (compat. con dibujos previos). */
  axis?: Vec3
  /**
   * Tramos del perfil que son arcos (teselados): pares `[i, j]` de índices, de `profile[i]` a `profile[j]` (`j` puede
   * valer `profile.length`: el arco que cierra en el primer vértice). Dan CEN/QUA/MID reales a las aristas curvas.
   */
  arcs?: Array<[number, number]>
}

/** Caja paramétrica: esquina mínima `origin` y extensión en +X/+Y/+Z. */
/** Orientación de una primitiva alineada a la UCS: ejes X e Y unitarios en mundo. */
export interface SolidBasis {
  x: Vec3
  y: Vec3
}

export interface BoxProps {
  op: 'BOX'
  origin: Vec3
  width: number
  depth: number
  height: number
  /** Ejes X/Y de la caja (alineada a la UCS); ausente = ejes del mundo. `origin` es su esquina. */
  basis?: SolidBasis
}

/** Cilindro paramétrico: centro de la base, radio, altura y teselación radial.
 *  `axis` es la dirección de extrusión (unitaria); por defecto +Z (mundo). Permite cilindros
 *  perpendiculares al plano de la vista activa (front/left/…), no solo verticales. */
export interface CylinderProps {
  op: 'CYLINDER'
  base: Vec3
  radius: number
  height: number
  segments: number
  axis?: Vec3
}

/** Cono paramétrico: centro de la base, radio, altura (al ápice), teselación y `axis` (por defecto +Z).
 *  `radiusTop` > 0 lo convierte en un tronco de cono (frustum); 0/omitido = cono completo. */
export interface ConeProps {
  op: 'CONE'
  base: Vec3
  radius: number
  height: number
  segments: number
  axis?: Vec3
  radiusTop?: number
}

/** Esfera paramétrica: centro, radio y teselación. */
export interface SphereProps {
  op: 'SPHERE'
  center: Vec3
  radius: number
  segments: number
}

/** Prisma: N-gono regular en XY a z=center[2], extruido +Z. `rotation` en radianes (default 0). */
export interface PrismProps {
  op: 'PRISM'
  center: Vec3
  radius: number
  sides: number
  height: number
  rotation?: number
  /** Ejes X/Y del prisma; ausente = ejes del mundo (la altura va por X × Y). */
  basis?: SolidBasis
}

/**
 * Revolución: `profile` = pares [radio, altura], revolucionado alrededor de un eje por `base`. `angle`
 * (radianes, con signo = sentido) default 2π.
 *
 * Sin `axis`/`ref` el eje es Z (perfiles del generador con IA). Con ellos (comando `REVOLVE`):
 * `axis` es la dirección del eje y `ref` la dirección (⟂ al eje) donde está el perfil al empezar; la
 * revolución gira de `ref` hacia `axis × ref`.
 */
export interface RevolveProps {
  op: 'REVOLVE'
  base: Vec3
  profile: Array<[number, number]>
  segments: number
  angle?: number
  axis?: Vec3
  ref?: Vec3
}

/** Toro: centro, radio (al centro del tubo), radio del tubo y eje (default +Z). */
export interface TorusProps {
  op: 'TORUS'
  center: Vec3
  radius: number
  tube: number
  segments: number
  axis?: Vec3
}

/** Barrido: perfil 2D cerrado barrido a lo largo de un path 3D. */
export interface SweepProps {
  op: 'SWEEP'
  profile: Array<[number, number]>
  path: Vec3[]
  steps?: number
  /**
   * Dirección de la X del perfil al inicio del recorrido. Ausente = la que elige el barrido por su
   * cuenta (compatibilidad); se fija al rotar o reflejar el sólido para que el perfil gire con él.
   */
  ref?: Vec3
  /** El perfil quedó espejado (MIRROR): su Y se invierte respecto del recorrido. */
  mirror?: boolean
  /** El recorrido son los puntos de control de una spline: se suaviza (como se dibuja) antes de barrer. */
  smooth?: boolean
}

/** Loft: secciones (anillos) con MISMA cantidad de vértices, unidas con caras laterales + tapas. */
export interface LoftProps {
  op: 'LOFT'
  sections: Vec3[][]
  closed?: boolean
}

/** Vaciado aproximado: `solid` menos una copia escalada hacia el centroide (pared ≈ thickness). */
export interface ShellProps {
  op: 'SHELL'
  solid: SolidProps
  thickness: number
}

/**
 * Sólido exacto importado (3DSOLID, BODY o REGION de un DWG/DXF): su modelo está en `DocumentData.breps[ref]` y no
 * tiene puntos que editar. Se mueve, gira, escala o refleja componiendo `m`, la matriz afín 3×4 por filas
 * (`[r00, r01, r02, tx, r10, …, tz]`, la de `transform` de OpenCascade); ausente = identidad. `box` es la caja del
 * modelo sin transformar (límites y boceto sin leer el modelo).
 */
export interface BrepProps {
  op: 'BREP'
  ref: string
  m?: number[]
  box: [Vec3, Vec3]
}

/**
 * Modelo exacto de un sólido importado: `fmt` es el formato (el ACIS original en binario o texto, o el BREP binario de
 * OpenCascade) y `data` sus bytes comprimidos (deflate) en base64. Es texto: las copias del dibujo (deshacer, cada
 * comando) lo comparten sin copiarlo y va tal cual al archivo.
 */
export interface BrepModel {
  fmt: 'sab' | 'sat' | 'brep'
  data: string
}

/** Un modelo sin comprimir (lo recién importado, mientras se comprime): lo que se manda al núcleo exacto. */
export interface BrepBytes {
  fmt: BrepModel['fmt']
  bytes: Uint8Array
}

/** Un modelo tal como lo recibe el núcleo exacto: comprimido o, si todavía no lo está, sus bytes. */
export type BrepSource = BrepModel | BrepBytes

/** Hoja de un árbol de sólido: extrusión o primitiva paramétrica. */
export type SolidLeaf =
  | BrepProps
  | ExtrudeProps
  | BoxProps
  | CylinderProps
  | ConeProps
  | SphereProps
  | PrismProps
  | RevolveProps
  | TorusProps
  | SweepProps
  | LoftProps

export interface BooleanProps {
  op: 'UNION' | 'SUBTRACT' | 'INTERSECT'
  operands: SolidProps[]
  /**
   * La booleana salió de una sola operación: extruir o revolucionar una región con agujeros, o un corte con SLICE. El historial la muestra como esa operación.
   */
  from?: 'EXTRUDE' | 'REVOLVE' | 'SLICE'
}

/**
 * Arista de un sólido, referida por un punto sobre ella: la topología se deriva de la malla
 * evaluada, así que la arista se vuelve a encontrar en cada evaluación. `base` (sólo CHAMFEREDGE) es
 * un punto sobre la cara de referencia, sobre la que se mide `d1`.
 */
export interface EdgeRef {
  at: Vec3
  base?: Vec3
}

/** Redondeo de aristas (FILLETEDGE): el sólido original queda intacto como hijo del nodo. */
export interface FilletEdgeProps {
  op: 'FILLETEDGE'
  solid: SolidProps
  edges: EdgeRef[]
  radius: number
}

/** Chaflán de aristas (CHAMFEREDGE): `d1` sobre la cara de referencia, `d2` sobre la otra. */
export interface ChamferEdgeProps {
  op: 'CHAMFEREDGE'
  solid: SolidProps
  edges: EdgeRef[]
  d1: number
  d2: number
}

export type EdgeBlendProps = FilletEdgeProps | ChamferEdgeProps

/** Árbol paramétrico de un sólido: hojas (extrusión/primitivas) combinadas por booleanas, vaciado (SHELL) o redondeo/chaflán de aristas. */
export type SolidProps = (SolidLeaf | BooleanProps | ShellProps | EdgeBlendProps) & {
  threads?: SolidThread[]
  /** Materiales de sus caras; no cambian la forma (ver `activeSolid`). */
  looks?: FaceLook[]
  /** Cómo se apoya la textura en la pieza; ausente = cada cara según su forma. */
  mapping?: Mapping
  /** Nombre que le puso el usuario a la operación; ausente = el de su tipo. */
  name?: string
  /** Operación suprimida desde el historial: no se evalúa (ver `activeSolid`), pero queda en el árbol. */
  suppressed?: boolean
  /** Operación posterior al punto de retroceso del historial: no se evalúa hasta avanzar. */
  rolledBack?: boolean
}

/**
 * Material de una cara de un sólido: `at`, un punto de la cara, y `out`, otro afuera, en la dirección a la que mira.
 * Sólo puntos, como en una rosca. `material` vacío: el de la pieza, aunque la cara venga pintada de más abajo en el historial.
 */
export interface FaceLook {
  at: Vec3
  out: Vec3
  material: string
  /** Cómo se apoya ahí la textura; ausente = como en la pieza. */
  mapping?: Mapping
}

/**
 * Rosca de una cara cilíndrica (THREAD): eje de `a` a `b` (el tramo roscado) y `rim`, un punto de la cara
 * (el radio). Sólo puntos, así cualquier transformación del sólido la lleva consigo.
 */
export interface SolidThread {
  a: Vec3
  b: Vec3
  rim: Vec3
  info: import('../thread/tables').ThreadInfo
}

/**
 * Edición a medio hacer de una operación de un sólido (EDITFEATURE): su boceto o su herramienta están en el dibujo como objetos sueltos hasta ENDFEATURE. Va en el dibujo para
 * que deshacer y guardar la lleven.
 */
export interface FeatureEdit {
  /** Id del sólido y ruta de la operación en su árbol. */
  solid: string
  path: string
  kind: 'sketch' | 'tool'
  /** Objetos que se sacaron del sólido. */
  ids: string[]
  /** Los que ya estaban en el dibujo: lo que no esté acá se dibujó durante la edición. */
  before: string[]
  /** Nombre de la operación, para la barra. */
  label: string
  /** UCS y vista de antes, para volver al terminar. */
  ucs?: { origin: Vec3; xAxis: Vec3; yAxis: Vec3 }
  view?: import('../view').ViewState
  /** Plano del boceto: la UCS mientras se edita. */
  plane?: { origin: Vec3; xAxis: Vec3; yAxis: Vec3 }
}

/** Malla poligonal no paramétrica (p. ej. importada de OBJ): vértices + caras por índices. */
export interface MeshProps {
  vertices: Vec3[]
  /** Cada cara es una lista de índices a `vertices` (triángulos o polígonos convexos). */
  faces: number[][]
  /** Cómo se apoya la textura. */
  mapping?: Mapping
}

/** Tipos de cota soportados (taxonomía el CAD clásico). */
export const DIM_TYPES = [
  'LINEAR',
  'ALIGNED',
  'ANGULAR',
  'RADIUS',
  'DIAMETER',
  'JOGGED',
  'ARCLEN',
  'ORDINATE',
  'LEADER',
  'CENTER',
  'MLEADER',
  'CENTERLINE',
  /** Cuadro de control de tolerancia geométrica (ISO 1101): el texto del cuadro va en `textOverride`. */
  'TOLERANCE',
  /** Símbolo de referencia (ISO 5459): la letra va en `textOverride`. */
  'DATUM',
  /** Estado superficial (ISO 21920-1): `MRR|Ra 3,2|…` en `textOverride`, vértice en `textPos`. */
  'SURFACE',
  /** Símbolo de soldadura (ISO 2553): `ARROW=a5 FILLET|…` en `textOverride`, línea de referencia desde `textPos`. */
  'WELD',
  /** Símbolo de aristas (ISO 13715): `-0,3|A2|…` en `textOverride`, esquina en `textPos`. */
  'EDGE',
] as const
export type DimType = (typeof DIM_TYPES)[number]

/**
 * Referencia asociativa de un punto definitorio: entidad + qué punto de ella. Si la entidad
 * cambia, la cota se recalcula; si desaparece, la referencia se descarta (cota no asociativa).
 */
export interface DimAssocRef {
  id: string
  /** Extremo inicial/final, medio, centro, cuadrante, vértice `index`, o punto sobre la curva (`t`). */
  kind: 'start' | 'end' | 'mid' | 'center' | 'quadrant' | 'vertex' | 'on'
  index?: number
  t?: number
  /** Cota del papel asociada al modelo a través de este viewport (trans-espacial). */
  vp?: string
}

export interface DimensionProps {
  dimType: DimType
  /** Puntos definitorios (según el tipo: extremos, vértice, centro, etc.). */
  points: Vec3[]
  /** Posición de la línea de cota (y del texto, salvo que se haya movido con `textAt`). */
  textPos: Vec3
  /** Variables resueltas (estilo + overrides): lo que se dibuja. */
  style: DimVars
  /** Estilo de cota (`DIMSTYLE`); ausente en `.cota` previos (se migra a `Standard`). */
  styleName?: string
  /** Lo que difiere del estilo en esta cota (`DIMOVERRIDE`, paleta). */
  overrides?: Partial<DimVars>
  /** Fuente TrueType del texto (estilo de texto de la cota en un DWG/DXF); ausente = la de trazo de Cota. */
  textFont?: string
  /** Texto manual que reemplaza la medida (null = medida automática); `<>` inserta la medida. */
  textOverride?: string | null
  /** Eje para ORDINATE ('X' o 'Y'). */
  axis?: 'X' | 'Y'
  /**
   * Normal del plano de la cota, **hacia el observador**: la de la vista al crearla (TOP = +Z,
   * FRONT = −Y…) o la del círculo/arco acotado. Define qué es "horizontal"/"vertical" y la lectura del
   * texto, así una cota en un plano vertical no queda espejada ni mide en el plano equivocado. Ausente = +Z.
   */
  normal?: Vec3
  /** Posición del texto movido por el usuario (grip, `DIMTEDIT`); ausente = automática. */
  textAt?: Vec3
  /** Ángulo del texto (`DIMTEDIT Angle`), grados; ausente = según la alineación del estilo. */
  textAngle?: number
  /** Ángulo de una cota lineal rotada (`DIMLINEAR Rotated`), grados; ausente = H/V según `textPos`. */
  rotation?: number
  /**
   * Dirección horizontal de la cota, grados desde la X de la base del plano: la X de la UCS al
   * crearla (código 51 de DXF). Define qué es H/V, la horizontal del texto y los ejes de las ordenadas.
   */
  hdir?: number
  /** Oblicuidad de las líneas de referencia (`DIMEDIT Oblique`), grados. */
  oblique?: number
  /** Asociatividad por punto definitorio. */
  assoc?: Array<DimAssocRef | null>
  /** Cortes manuales de la línea de cota (`DIMBREAK Manual`): tramos [t0, t1] desde el primer extremo. */
  breaks?: Array<[number, number]>
  /** Objetos que cortan la cota (`DIMBREAK`): los cortes se recalculan cuando cambia la geometría. */
  breakWith?: string[]
  /** Puntos de corte calculados de `breakWith` (derivado; lo actualiza `updateAssociativeDims`). */
  autoBreaks?: Vec3[]
  /** Cota de inspección (`DIMINSPECT`): etiqueta, frecuencia y forma del marco. */
  inspect?: { label: string; rate: string; shape: 'round' | 'angular' | 'none' }
  /** Quiebre en la línea de cota (`DIMJOGLINE`): distancia desde el primer extremo. */
  jog?: number
  /**
   * Cómo se elige el ángulo de una ANGULAR/ARCLEN: `lines` (dos rectas: el cuadrante donde está el texto,
   * por defecto), `points` (vértice y dos puntos: el ángulo o su complemento a 360°, también > 180°) o
   * `arc` (el barrido del arco, de `points[1]` a `points[2]` antihorario visto desde `normal`).
   */
  angMode?: 'lines' | 'points' | 'arc'
  /**
   * Cota trans-espacial (en el papel, asociada al modelo por un viewport): unidades de modelo por mm de
   * papel; las longitudes medidas se multiplican por él para mostrar la medida real del modelo.
   */
  transScale?: number
  /** Flechas invertidas con *Flip Arrow* (primera y segunda). */
  flip?: [boolean, boolean]
  /** Multileader: tramos de cada línea de guía (cantidad de puntos de cada una dentro de `points`). */
  leaderSizes?: number[]
  /** Multileader con bloque como contenido. */
  blockName?: string
  /** Símbolo de referencia (`DATUM`) con el triángulo vacío; ausente = lleno. */
  datumOpen?: boolean
}

/** Lazo cerrado de un sombreado: vértices y bulges como una LWPOLYLINE cerrada. */
export interface HatchLoop {
  vertices: Vec3[]
  bulges?: number[]
}

/** Línea de un patrón de sombreado (formato `.pat`): ángulo (grados), origen, desplazamiento y trazos. */
export interface PatternLine {
  angle: number
  origin: [number, number]
  /** Desplazamiento entre líneas sucesivas: a lo largo de la línea y perpendicular. */
  delta: [number, number]
  dashes: number[]
}

/** Detección de islas (HPISLANDDETECTION): alternada, sólo el área exterior o sin islas. */
export type HatchIsland = 'normal' | 'outer' | 'ignore'

/**
 * Sombreado (HATCH): lazos cerrados rellenos con la regla par-impar, en un plano. Las líneas del
 * patrón no se guardan: se regeneran a partir del nombre, la escala, el ángulo y el origen.
 */
export interface HatchProps {
  loops: HatchLoop[]
  /** Normal del plano (ausente = +Z). Los ángulos se miden desde la X de `arcBasis(normal)`. */
  normal?: Vec3
  /** Nombre del patrón de la biblioteca métrica, `SOLID` o `_USER` (líneas definidas por el usuario). */
  pattern: string
  scale: number
  /** Ángulo del patrón (radianes). */
  angle: number
  /** Origen del patrón (un punto del plano). */
  origin: Vec3
  /** `_USER`: separación entre líneas y doble rayado (a 90°). */
  spacing?: number
  double?: boolean
  island: HatchIsland
  /**
   * Asociativo: objetos del contorno (`ids`), puntos internos con los que se recalcula (`seeds`) y objetos
   * elegidos enteros con *Select objects* (`objects`). Ausente = no asociativo.
   */
  assoc?: { ids: string[]; seeds?: Vec3[]; objects?: string[] }
  /** Definición propia de un patrón que no está en la biblioteca (llega de un DXF). */
  custom?: PatternLine[]
  /** El patrón es el de la biblioteca en pulgadas: se creó en un dibujo en unidades imperiales. */
  imperial?: boolean
  /** Máscara (WIPEOUT del CAD clásico): relleno del color del fondo que tapa lo que está debajo. */
  wipeout?: boolean
}

/**
 * Región (REGION): área plana cerrada, con un contorno exterior y sus agujeros (regla par-impar, como un sombreado
 * sin patrón). Los lazos usan rectas y bulges, así los arcos quedan exactos. Se hace con REGION, BOUNDARY y las
 * booleanas; EXTRUDE y REVOLVE la convierten en sólido.
 */
export interface RegionProps {
  loops: HatchLoop[]
  /** Normal del plano (ausente = +Z). */
  normal?: Vec3
}

/** Cómo se plotea un viewport: como se ve, alambre o líneas ocultas. */
export type ShadePlot = 'asDisplayed' | 'wireframe' | 'hidden'

/**
 * Viewport flotante de un layout: ventana del papel hacia el modelo, a escala. Vive sólo en
 * el espacio papel; al ser entidad hereda selección, grips, MOVE/COPY/ERASE, undo y paleta.
 */
export interface ViewportProps {
  /** Centro en el papel (mm, z = 0). */
  center: Vec3
  /** Ancho y alto en el papel (mm). */
  width: number
  height: number
  /** Punto del modelo que queda en el centro del viewport. */
  target: Vec3
  /** Orientación de la vista: azimut y elevación en radianes (convención de `CameraController`). */
  az: number
  el: number
  /** Escala papel:modelo como relación de longitudes (1:50 → 0.02); las unidades del dibujo la convierten a mm. */
  scale: number
  /** *Display locked*: zoom/pan dentro del viewport no cambian la escala ni la vista. */
  locked: boolean
  on: boolean
  visualStyle: VisualStyle
  shadePlot: ShadePlot
  /** Capas congeladas sólo en este viewport (VPLAYER). */
  frozenLayers: string[]
  /** Contorno de recorte en el papel (VPCLIP); ausente = el rectángulo. */
  clip?: [number, number][]
}

export type EntityProps =
  | PointProps
  | LineProps
  | CircleProps
  | ArcProps
  | EllipseProps
  | TextProps
  | PolylineProps
  | RectangleProps
  | SplineProps
  | SolidProps
  | MeshProps
  | DimensionProps
  | InsertProps
  | ViewportProps
  | AttdefProps
  | HatchProps
  | ShadeProps
  | ImageProps
  | RegionProps
  | NoteProps

/**
 * Propiedades comunes de todo objeto: tipo de línea (ausente = ByLayer; `BYBLOCK` o un nombre de
 * la tabla) y su escala propia (ausente = 1).
 */
export interface EntityCommon {
  lineType?: string
  ltScale?: number
  /** Color propio `#rrggbb`; ausente = ByLayer. En un `EntityInput`, `'BYLAYER'` explícito evita tomar CECOLOR. */
  color?: string
  /** Grosor propio en mm (0 = Default); ausente = ByLayer. En un `EntityInput`, -1 explícito evita tomar CELWEIGHT. */
  lineWeight?: number
  /** Transparencia propia, 0 (opaco) a 1; ausente = opaco. Se ve como su color mezclado con el fondo. */
  transparency?: number
  /** Material de render propio: id de `materials`; ausente = el de la capa. */
  material?: string
  /** Firma de tamaño de sólidos y mallas: esfera envolvente y clave del contenido. */
  size?: import('../render/lod').SizeSig
}

export interface PointEntity extends EntityCommon {
  id: string
  type: 'POINT'
  layer: string
  props: PointProps
}

export interface LineEntity extends EntityCommon {
  id: string
  type: 'LINE'
  layer: string
  props: LineProps
}

export interface CircleEntity extends EntityCommon {
  id: string
  type: 'CIRCLE'
  layer: string
  props: CircleProps
}

export interface ArcEntity extends EntityCommon {
  id: string
  type: 'ARC'
  layer: string
  props: ArcProps
}

export interface EllipseEntity extends EntityCommon {
  id: string
  type: 'ELLIPSE'
  layer: string
  props: EllipseProps
}

export interface TextEntity extends EntityCommon {
  id: string
  type: 'TEXT'
  layer: string
  props: TextProps
}

export interface PolylineEntity extends EntityCommon {
  id: string
  type: 'POLYLINE'
  layer: string
  props: PolylineProps
}

export interface RectangleEntity extends EntityCommon {
  id: string
  type: 'RECTANGLE'
  layer: string
  props: RectangleProps
}

export interface SplineEntity extends EntityCommon {
  id: string
  type: 'SPLINE'
  layer: string
  props: SplineProps
}

export interface SolidEntity extends EntityCommon {
  id: string
  type: 'SOLID3D'
  layer: string
  props: SolidProps
}

export interface MeshEntity extends EntityCommon {
  id: string
  type: 'MESH3D'
  layer: string
  props: MeshProps
}

export interface DimensionEntity extends EntityCommon {
  id: string
  type: 'DIMENSION'
  layer: string
  props: DimensionProps
}

export interface InsertEntity extends EntityCommon {
  id: string
  type: 'INSERT'
  layer: string
  props: InsertProps
}

export interface ViewportEntity extends EntityCommon {
  id: string
  type: 'VIEWPORT'
  layer: string
  props: ViewportProps
}

export interface AttdefEntity extends EntityCommon {
  id: string
  type: 'ATTDEF'
  layer: string
  props: AttdefProps
}

export interface HatchEntity extends EntityCommon {
  id: string
  type: 'HATCH'
  layer: string
  props: HatchProps
}

/**
 * Sombreado de una vista de dibujo: triángulos con su color, pintados en orden (de atrás hacia
 * adelante) y debajo de las líneas. Entidad interna de los bloques de las vistas sombreadas.
 */
export interface ShadeProps {
  /**
   * Vértices: x, y, z de cada uno. Sin `index`, tres seguidos por triángulo (9 números por triángulo, los dibujos de
   * 2.48 y anteriores); con `index`, cada vértice una sola vez.
   */
  tris: number[]
  /** Triángulos como índices a los vértices de `tris` (3 por triángulo): los vértices compartidos no se repiten. */
  index?: number[]
  /** Color de cada triángulo: r, g, b en 0..1 (3 números por triángulo). */
  colors: number[]
  /**
   * Triángulos en el orden de pintado exacto, sin las caras tapadas (`orderShade`); los dibujos anteriores se
   * ordenan al abrirlos.
   */
  ordered?: boolean
}

export interface ShadeEntity extends EntityCommon {
  id: string
  type: 'SHADE'
  layer: string
  props: ShadeProps
}

/**
 * Imagen raster (IMAGE): `origin` es la esquina inferior izquierda; `u` y `v`, los vectores de un píxel a lo ancho y
 * hacia arriba. Los píxeles van en `data` (data URL) cuando se adjuntó el archivo; si no, se ve el marco con el nombre.
 */
export interface ImageProps {
  origin: Vec3
  u: Vec3
  v: Vec3
  /** Ancho y alto en píxeles. */
  size: [number, number]
  /** Archivo de la imagen (ruta como venía en el dibujo). */
  file: string
  data?: string
  /** Recorte: polígono en píxeles con origen en la esquina superior izquierda (dos puntos = rectángulo). */
  clip?: Array<[number, number]>
  /** Desvanecido 0..100. */
  fade?: number
}

export interface ImageEntity extends EntityCommon {
  id: string
  type: 'IMAGE'
  layer: string
  props: ImageProps
}

export interface RegionEntity extends EntityCommon {
  id: string
  type: 'REGION'
  layer: string
  props: RegionProps
}

/** Color del papel de una nota rápida. */
export type NoteColor = 'yellow' | 'violet' | 'pink' | 'green' | 'blue' | 'orange'

/**
 * Nota rápida (NOTE, sólo en `.cota`): un papel de nota sobre un plano del dibujo. `origin` es la esquina inferior
 * izquierda; `u` y `v`, los ejes unitarios del papel (ancho y alto); `size`, ancho y alto en unidades del dibujo. Cada
 * leader sale de un punto del borde (`at`, fracción del ancho y del alto) y apunta a `to`.
 */
export interface NoteProps {
  origin: Vec3
  u: Vec3
  v: Vec3
  size: [number, number]
  text: string
  color: NoteColor
  leaders?: Array<{ at: [number, number]; to: Vec3 }>
}

export interface NoteEntity extends EntityCommon {
  id: string
  type: 'NOTE'
  layer: string
  props: NoteProps
}

export type Entity =
  | PointEntity
  | LineEntity
  | CircleEntity
  | ArcEntity
  | EllipseEntity
  | TextEntity
  | PolylineEntity
  | RectangleEntity
  | SplineEntity
  | SolidEntity
  | MeshEntity
  | DimensionEntity
  | InsertEntity
  | ViewportEntity
  | AttdefEntity
  | HatchEntity
  | ShadeEntity
  | ImageEntity
  | RegionEntity
  | NoteEntity

/**
 * Entidad a agregar. Sin `lineType`/`ltScale` es un objeto nuevo y toma `CELTYPE`/`CELTSCALE`; con
 * `BYLAYER`/1 explícitos (copias, importación) queda ByLayer y escala 1.
 */
export interface EntityInput extends EntityCommon {
  type: EntityType
  layer: string
  props: EntityProps
}

/** Definición de un bloque: geometría en coordenadas del bloque (origen = punto base de inserción). */
/** ATTDISP: Normal = según cada atributo; ON = todos visibles; OFF = ninguno. */
export type AttDisp = 'normal' | 'on' | 'off'

export interface BlockDef {
  name: string
  entities: Entity[]
  /**
   * Referencia externa: su contenido es el modelo de otro archivo (DWG, DXF, `.cota` o STEP), con la ruta con que se
   * guardó. El contenido es la copia que viaja en el `.cota`: el dibujo se abre aunque falte la fuente.
   */
  xref?: XrefLink
  /** Pieza estándar: con qué medidas se armó. El contenido es su geometría: el dibujo se abre igual donde no se conozca la pieza. */
  part?: PartRecipe
}

/** Con qué se arma una pieza estándar. */
export interface PartRecipe {
  /** Familia, p. ej. `ISO4017`. */
  family: string
  /** Medida nominal, p. ej. `M8`. */
  size: string
  /** Largo en mm, si la familia lo tiene. */
  length?: number
}

/** Tipo de ruta guardada de una referencia externa: desde la carpeta del dibujo, desde la raíz o sólo el nombre. */
export type XrefPathType = 'full' | 'relative' | 'none'

/** Vínculo de una referencia externa. */
export interface XrefLink {
  /** Ruta como el CAD clásico: `.\\piezas\\eje.cota`, `\\comun\\base.dwg`, `eje.cota` o la de otra computadora. */
  path: string
  /** Superpuesta: no viaja cuando este dibujo se vincula en otro. */
  overlay?: boolean
  /** Archivo con que se cargó (informativo). */
  file?: string
  pathType?: XrefPathType
  /** Descargada (XREF ▸ Unload): sin contenido hasta que se recarga. */
  unloaded?: boolean
  /** Fecha (ms) y tamaño de la fuente cuando se leyó: al abrir, una fuente igual no se vuelve a leer. */
  stamp?: { modified: number; size?: number }
}

export type PaperOrientation = 'landscape' | 'portrait'
export type PlotStyle = 'color' | 'monochrome' | 'grayscale'

/** Configuración de página de un layout (PAGESETUP). */
export interface PageSetup {
  /** Clave del papel en `PAPER_SIZES` (`core/layout/paper.ts`) o `'CUSTOM'`. */
  paper: string
  /** Tamaño en mm [ancho, alto] en vertical; sólo para papel personalizado. */
  customSize?: [number, number]
  orientation: PaperOrientation
  /** Márgenes no imprimibles en mm: [arriba, derecha, abajo, izquierda]. */
  marginsMm: [number, number, number, number]
  plotStyle: PlotStyle
  plotLineweights: boolean
  /** Plotear el papel después de los viewports. */
  paperspaceLast: boolean
  /** Líneas ocultas también en las entidades 3D del papel. */
  hidePaperspaceObjects: boolean
}

/** Layout (espacio papel): hoja con su configuración de página y entidades en mm del papel. */
export interface LayoutDef {
  id: string
  name: string
  pageSetup: PageSetup
  entities: Entity[]
  /** Ya se creó el viewport inicial (se crea al abrir el layout por primera vez, como el CAD clásico). */
  initialized?: boolean
}

/** Tipo de línea de la tabla del dibujo (ver `core/linetype/linetypes.ts`). */
export interface LinetypeDefData {
  name: string
  description: string
  pattern: number[]
}

/** Variables del dibujo; ausentes = valor inicial del CAD clásico. */
export interface DrawingVars {
  LTSCALE?: number
  CELTYPE?: string
  /** Color de los objetos nuevos (`#rrggbb`); ausente = ByLayer. */
  CECOLOR?: string
  /** Grosor de los objetos nuevos en mm (0 = Default); ausente = ByLayer. */
  CELWEIGHT?: number
  /** Grosores de línea en pantalla en el modelo (LWT); los layouts los muestran siempre. */
  LWDISPLAY?: 0 | 1
  CELTSCALE?: number
  PSLTSCALE?: 0 | 1
  MSLTSCALE?: 0 | 1
  PLINEGEN?: 0 | 1
  HPNAME?: string
  HPSCALE?: number
  /** Grados. */
  HPANG?: number
  HPASSOC?: 0 | 1
  HPISLANDDETECTION?: 0 | 1 | 2
  /** Huecos menores que esto (unidades de dibujo) se cierran al buscar un contorno (HATCH, BOUNDARY). 0 = cerrado. */
  HPGAPTOL?: number
  HPSPACE?: number
  HPDOUBLE?: 0 | 1
  HPORIGIN?: [number, number]
  /** LIMITS: esquinas de los límites del modelo en el XY del mundo y su control. */
  LIMMIN?: [number, number]
  LIMMAX?: [number, number]
  LIMCHECK?: 0 | 1
  /** Proyección de las vistas de dibujo (VIEWSTD): primer diedro (ISO E / IRAM) o tercer diedro. */
  VIEWPROJECTION?: 'first' | 'third'
}

export interface DocumentData {
  schemaVersion: number
  id: string
  name: string
  units: string
  layers: Layer[]
  ucs: UcsDef[]
  entities: Entity[]
  /** Tabla de definiciones de bloque (referenciadas por INSERT). Ausente = sin bloques. */
  blocks?: BlockDef[]
  /** Cantidad de viewports del layout (1–4); ausente = 1. */
  viewportLayout?: number
  /** ATTDISP del dibujo (ausente = normal), como el ATTMODE del DWG. */
  attdisp?: AttDisp
  /** Layouts (espacio papel), en orden de pestaña. Ausente en `.cota` previos: se crea `Layout1`. */
  layouts?: LayoutDef[]
  /** Pestaña activa (id de layout); ausente = Model. */
  activeLayout?: string
  /** Capa actual al guardar (id), como el CLAYER del DWG; ausente = la primera capa. */
  currentLayer?: string
  /** TEXTSIZE: último alto de texto usado; ausente = 2.5. Como en el CAD clásico, vive en el dibujo. */
  textSize?: number
  /** Estilos de cota del dibujo; ausente en `.cota` previos (se crean al abrir). */
  dimStyles?: DimStyleDef[]
  /** Estilo de cota actual (`DIMSTYLE`). */
  dimStyle?: string
  /** Overrides del estilo actual para las cotas nuevas (variables `DIM*` tecleadas). */
  dimOverrides?: Partial<DimVars>
  /** Escala de anotación del modelo (`CANNOSCALE`), como relación papel:modelo (1:50 → 0.02). */
  cannoscale?: number
  /** DIMASSOC: 2 = cotas asociativas (por defecto), 1 = no asociativas. */
  dimAssoc?: 1 | 2
  /** Estado de las capas antes de `LAYISO` (para `LAYUNISO`). */
  layIso?: Array<{ id: string; visible: boolean; locked: boolean }>
  /** UCS actual del modelo; ausente = World. */
  modelUcs?: { origin: Vec3; xAxis: Vec3; yAxis: Vec3 }
  /** Vistas al guardar (como el CAD clásico guarda la vista de cada viewport); ausente = vista en planta a extensiones. */
  viewState?: SavedViews
  /** Grupos con nombre (GROUP): conjuntos de objetos que se seleccionan juntos (PICKSTYLE). */
  groups?: GroupDef[]
  /** Uniones y restricciones entre componentes de un ensamble (JOINT), en el orden en que se resuelven. */
  joints?: JointDef[]
  /** Componentes fijos del ensamble (ids de inserciones de primer nivel). */
  grounded?: string[]
  /** Edición de una operación de un sólido a medio hacer (EDITFEATURE). */
  featureEdit?: FeatureEdit
  /** Animaciones del ensamble y de la cámara (ANIMATE), en el orden del panel. */
  animations?: AnimationDef[]
  /** Tipos de línea cargados; `.cota` previos: se cargan los que usen sus capas. */
  linetypes?: LinetypeDefData[]
  /** Variables de tipo de línea y de sombreado guardadas en el dibujo, como en el DWG. */
  vars?: DrawingVars
  /** Vistas guardadas (-VIEW Save). */
  views?: NamedView[]
  /** Materiales de render del dibujo. */
  materials?: import('../materials/types').MaterialDef[]
  /** Mapas HDRI del render. */
  environments?: import('../render/environments').EnvironmentImage[]
  /** Bibliotecas de materiales propias. */
  materialLibraries?: import('../materials/libraries').MaterialLibraryDef[]
  /** Luz, cámara e imagen del render. Se lee con `readSetup`. */
  render?: import('../render/setup').RenderSetup
  /** Imágenes que usan los materiales, por su clave (`data:` URL). */
  textures?: Record<string, string>
  /** Modelos exactos de los sólidos importados (hojas `BREP`), por su `ref`. */
  breps?: Record<string, BrepModel>
  meta: {
    /** Fechas ISO: creación, último guardado y último ploteo (campos CreateDate/SaveDate/PlotDate). */
    created?: string
    modified?: string
    plotted?: string
    author?: string
    title?: string
    subject?: string
    keywords?: string
    /** Propiedades personalizadas (DWGPROPS), disponibles como campos. */
    custom?: Record<string, string>
    /** Autoversionado: cada guardado deja una versión. Sin definir = todavía no se preguntó. */
    autoVersion?: boolean
    /** Número de la versión que este contenido guardó (la última, en el archivo de trabajo). */
    version?: number
  }
}

/** Cámara guardada de un panel o del papel de un layout. */
export interface SavedCamera {
  target: Vec3
  az: number
  el: number
  radius: number
  mode?: 'ortho' | 'persp'
  up?: Vec3
}

/** Vistas del dibujo guardadas con él: cada panel del modelo (cámara y UCS), el activo, el papel de cada layout. */
export interface SavedViews {
  panes: Array<{ cam: SavedCamera; ucs?: { origin: Vec3; xAxis: Vec3; yAxis: Vec3 } }>
  active?: number
  paper?: Record<string, SavedCamera>
  visualStyle?: string
}

/** Grupo (GROUP): objetos que se seleccionan juntos si es seleccionable y PICKSTYLE está activo. */
export interface GroupDef {
  name: string
  ids: string[]
  selectable: boolean
  description?: string
}

/**
 * Tipo de unión: las de marco (`rigid`, `revolute`, `slider`, `cylindrical`) alinean un marco de cada pieza y
 * quedan determinadas por `angle` y `offset`; las restricciones (`coincident`, `concentric`, `distance`, `angle`) fijan
 * sólo algunos grados de libertad.
 */
export type JointType = 'rigid' | 'revolute' | 'slider' | 'cylindrical' | 'coincident' | 'concentric' | 'distance' | 'angle'

/**
 * Referencia de una unión sobre un componente, en coordenadas de su **bloque** (se mueve con la inserción): el marco
 * ya resuelto (origen `o` y dirección `z`) y el punto elegido `at`, para volver a encontrar la cara o la arista si la
 * pieza cambia (como `EdgeRef`). Plano: `o` sobre la cara y `z` su normal hacia afuera; eje: `o` en el eje (el centro
 * del extremo de una cara cilíndrica) y `z` su dirección; círculo: centro y normal; punto: `z` = +Z.
 */
export interface JointRef {
  kind: 'plane' | 'axis' | 'circle' | 'point'
  o: Vec3
  z: Vec3
  at: Vec3
}

/** Un extremo de una unión: el componente (id de una inserción de primer nivel) y su referencia. */
export interface JointEnd {
  id: string
  ref: JointRef
}

/**
 * Unión entre dos componentes: `a` se acomoda sobre `b`. `angle` (radianes) y `offset` (unidades del dibujo)
 * son el giro alrededor del eje y el desplazamiento sobre él en las uniones de marco (libres en `revolute`, `slider` y
 * `cylindrical`), o el valor de una restricción `angle` o `distance`. `flip` invierte el sentido de alineación.
 */
export interface JointDef {
  id: string
  name: string
  type: JointType
  a: JointEnd
  b: JointEnd
  angle?: number
  offset?: number
  flip?: boolean
  suppressed?: boolean
}

/** Suavizado de un tramo entre cuadros clave: `smooth` acelera y frena (ease in/out). */
export type AnimEasing = 'linear' | 'smooth'

/** Qué hace una pista después de su último cuadro clave: queda, vuelve a empezar o va y vuelve. */
export type AnimRepeat = 'none' | 'loop' | 'pingpong'

/** Cuadro clave: instante en segundos desde el comienzo de la animación y valor (radianes, unidades o factor). */
export interface AnimKey {
  t: number
  v: number
}

interface AnimTrackBase {
  easing?: AnimEasing
  repeat?: AnimRepeat
}

/** Pista de una unión: mueve su ángulo (radianes) o su desplazamiento (unidades del dibujo). */
export interface JointTrack extends AnimTrackBase {
  kind: 'joint'
  joint: string
  dof: 'angle' | 'offset'
  keys: AnimKey[]
}

/** Pista de órbita: giro de la cámara alrededor del eje Z del mundo (radianes, antihorario visto desde arriba). */
export interface OrbitTrack extends AnimTrackBase {
  kind: 'orbit'
  keys: AnimKey[]
}

/** Pista de vistas: la cámara pasa por vistas guardadas (`-VIEW Save`) en los instantes indicados. */
export interface ViewsTrack extends AnimTrackBase {
  kind: 'views'
  views: Array<{ t: number; view: string }>
}

/** Pista de explosión: separa los componentes de primer nivel desde el centro del ensamble (0 = armado). */
export interface ExplodeTrack extends AnimTrackBase {
  kind: 'explode'
  keys: AnimKey[]
}

/** Recorrido de cámara: pasa por cámaras del render (`id` de `SceneCamera`), con su lente, enfoque y exposición. */
export interface CameraTrack extends AnimTrackBase {
  kind: 'camera'
  cameras: Array<{ t: number; camera: string }>
}

/** Pista de sol del render: rumbo (0 = +Y, 90 = +X) y altura, en grados. */
export interface SunTrack extends AnimTrackBase {
  kind: 'sun'
  sun: Array<{ t: number; azimuth: number; elevation: number }>
}

export type AnimTrack = JointTrack | OrbitTrack | ViewsTrack | ExplodeTrack | CameraTrack | SunTrack

/** Animación guardada en el dibujo: duración en segundos, cuadros por segundo y pistas. */
export interface AnimationDef {
  id: string
  name: string
  duration: number
  fps: number
  tracks: AnimTrack[]
}
