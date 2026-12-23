/**
 * Materiales de render. Datos simples, sin nada de three: se guardan en el dibujo, se copian con las piezas y
 * los lee el motor de render. Un parámetro ausente vale lo que dice `MATERIAL_DEFAULTS`: así un material guardado hoy
 * se sigue leyendo igual cuando se agreguen parámetros.
 */

/** Cómo se apoya una textura en una pieza sin coordenadas propias (los sólidos no las traen). */
export type MapProjection = 'auto' | 'box' | 'cylinder' | 'sphere' | 'planar'
export const MAP_PROJECTIONS: readonly MapProjection[] = ['auto', 'box', 'cylinder', 'sphere', 'planar']

/** Texturas que se calculan en la computadora del usuario, sin archivos. */
export type ProceduralKind = 'wood' | 'fabric' | 'concrete' | 'marble' | 'brushed' | 'leather' | 'plaster' | 'tiles' | 'noise' | 'checker' | 'wear' | 'grass' | 'osb' | 'chips' | 'brick'

/** Una textura: una imagen guardada en el dibujo (`image`: clave de `textures`) o una calculada. */
export type TextureRef = { image: string } | { proc: ProceduralKind; seed?: number }

/** Parámetros con una textura posible. */
export type MapSlot = 'color' | 'roughness' | 'metalness' | 'bump' | 'normal' | 'opacity' | 'emission'

/** Parámetros numéricos y de color del material. Las medidas van en milímetros. */
export interface MaterialParams {
  // Difusión
  color: string
  diffuseRoughness: number
  // Reflejo
  specular: number
  specularColor: string
  roughness: number
  metalness: number
  ior: number
  anisotropy: number
  /** Grados. */
  anisotropyRotation: number
  // Refracción
  transmission: number
  /** Color que toma la luz al atravesar `attenuationDistance` de material. */
  attenuationColor: string
  /** 0 = sin teñir. */
  attenuationDistance: number
  dispersion: number
  /** Lámina sin espesor (una burbuja, un acrílico modelado como superficie): no desvía la luz. */
  thinWalled: boolean
  // Translucidez
  translucency: number
  translucencyColor: string
  /** −1 = vuelve hacia atrás, 1 = sigue hacia adelante. */
  translucencyDirection: number
  // Relieve
  /** Altura del relieve de la textura de `bump`, en milímetros. */
  bump: number
  normalScale: number
  // Capas
  clearcoat: number
  clearcoatRoughness: number
  sheen: number
  sheenColor: string
  sheenRoughness: number
  iridescence: number
  iridescenceIOR: number
  /** Espesor de la película en nanómetros. */
  iridescenceThickness: number
  // Luz propia y opacidad
  emission: number
  emissionColor: string
  opacity: number
  // Mapas
  /** Ancho y alto reales de una repetición de la textura. */
  mapWidth: number
  mapHeight: number
  /** Grados. */
  mapRotation: number
  mapOffsetX: number
  mapOffsetY: number
  mapProjection: MapProjection
}

export type MaterialParam = keyof MaterialParams

/** Un material del dibujo. */
export interface MaterialDef extends Partial<MaterialParams> {
  id: string
  name: string
  /** Grupo de la biblioteca (`Wood`, `Metal`…); sólo para ordenar. */
  category?: string
  maps?: Partial<Record<MapSlot, TextureRef>>
}

/** Valor de cada parámetro ausente: un plástico blanco mate. */
export const MATERIAL_DEFAULTS: Readonly<MaterialParams> = Object.freeze({
  color: '#d9d9d9',
  diffuseRoughness: 0,
  specular: 1,
  specularColor: '#ffffff',
  roughness: 0.5,
  metalness: 0,
  ior: 1.5,
  anisotropy: 0,
  anisotropyRotation: 0,
  transmission: 0,
  attenuationColor: '#ffffff',
  attenuationDistance: 0,
  dispersion: 0,
  thinWalled: false,
  translucency: 0,
  translucencyColor: '#ffffff',
  translucencyDirection: 0,
  bump: 0.5,
  normalScale: 1,
  clearcoat: 0,
  clearcoatRoughness: 0.05,
  sheen: 0,
  sheenColor: '#ffffff',
  sheenRoughness: 0.5,
  iridescence: 0,
  iridescenceIOR: 1.3,
  iridescenceThickness: 400,
  emission: 0,
  emissionColor: '#ffffff',
  opacity: 1,
  mapWidth: 1000,
  mapHeight: 1000,
  mapRotation: 0,
  mapOffsetX: 0,
  mapOffsetY: 0,
  mapProjection: 'auto',
})

/** Límites de cada parámetro numérico. */
export const PARAM_RANGE: Readonly<Partial<Record<MaterialParam, readonly [number, number]>>> = Object.freeze({
  diffuseRoughness: [0, 1],
  specular: [0, 1],
  roughness: [0, 1],
  metalness: [0, 1],
  ior: [1, 2.5],
  anisotropy: [0, 1],
  anisotropyRotation: [-360, 360],
  transmission: [0, 1],
  attenuationDistance: [0, 1e6],
  dispersion: [0, 5],
  translucency: [0, 1],
  translucencyDirection: [-0.95, 0.95],
  bump: [-100, 100],
  normalScale: [-5, 5],
  clearcoat: [0, 1],
  clearcoatRoughness: [0, 1],
  sheen: [0, 1],
  sheenRoughness: [0, 1],
  iridescence: [0, 1],
  iridescenceIOR: [1, 2.333],
  iridescenceThickness: [0, 2000],
  emission: [0, 1e5],
  opacity: [0, 1],
  mapWidth: [0.01, 1e6],
  mapHeight: [0.01, 1e6],
  mapRotation: [-360, 360],
  mapOffsetX: [-1e6, 1e6],
  mapOffsetY: [-1e6, 1e6],
})

export const MAP_SLOTS: readonly MapSlot[] = ['color', 'roughness', 'metalness', 'bump', 'normal', 'opacity', 'emission']
export const PROCEDURAL_KINDS: readonly ProceduralKind[] = ['wood', 'fabric', 'concrete', 'marble', 'brushed', 'leather', 'plaster', 'tiles', 'noise', 'checker', 'wear', 'grass', 'osb', 'chips', 'brick']
