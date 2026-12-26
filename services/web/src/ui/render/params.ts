import { FINISH_PARAMS, type FinishKind, type MapSlot, type MaterialParam } from '../../core/materials/types'

/** Cómo se muestra cada parámetro del material: nombre, ayuda y recorrido del deslizador. */
export interface ParamInfo {
  key: MaterialParam
  label: string
  hint: string
  kind?: 'color' | 'bool' | 'projection' | 'finish'
  /** Recorrido del deslizador (el campo acepta todo el rango). */
  span?: [number, number]
  step?: number
  unit?: string
  /** Textura que puede manejar este parámetro. */
  map?: MapSlot
}

export interface ParamGroup {
  name: string
  /** Una línea que dice para qué sirve, sin jerga. */
  about: string
  params: ParamInfo[]
}

/** Lo que alcanza para casi todo. */
export const BASIC: ParamInfo[] = [
  { key: 'color', label: 'Color', hint: 'Color of the surface. With a texture, it tints it.', kind: 'color', map: 'color' },
  { key: 'roughness', label: 'Roughness', hint: '0 is a mirror, 1 is completely matte.', map: 'roughness' },
  { key: 'metalness', label: 'Metal', hint: '1 for metals, 0 for everything else.', map: 'metalness' },
  { key: 'transmission', label: 'Transparency', hint: 'How much light goes through, like glass or water.' },
]

export const TEXTURE_SIZE = 'Texture size'
export const GROUPS: ParamGroup[] = [
  {
    name: 'Relief',
    about: 'Grain, weave and pores that catch the light.',
    params: [
      { key: 'bump', label: 'Relief depth', hint: 'Height of the relief, in millimeters. It needs a relief texture.', span: [0, 3], unit: 'mm', map: 'bump' },
      { key: 'normalScale', label: 'Normal map strength', hint: 'Strength of the normal map, if there is one.', span: [0, 2], map: 'normal' },
    ],
  },
  {
    name: 'Machining',
    about: 'Tool marks at their real size. They follow each face: a spiral around a shaft, rings on its end.',
    params: [
      { key: 'finish', label: 'Finish', hint: 'Marks left by the lathe, the mill, the grinder or the knurling tool.', kind: 'finish' },
      { key: 'finishPitch', label: 'Feed per turn', hint: 'Distance between marks.', span: [0.05, 3], unit: 'mm' },
      { key: 'finishDepth', label: 'Depth', hint: 'How deep the marks are.', span: [0, 0.5], unit: 'mm' },
      { key: 'finishTool', label: 'Cutter diameter', hint: 'The marks are arcs of this diameter.', span: [5, 200], unit: 'mm' },
      { key: 'finishStep', label: 'Step between passes', hint: 'How far the cutter moves sideways for the next pass.', span: [2, 150], unit: 'mm' },
      { key: 'finishAngle', label: 'Direction', hint: 'Turns the marks on flat faces.', span: [-90, 90], unit: '°' },
      { key: 'finishReverse', label: 'Left-hand spiral', hint: 'The spiral turns the other way.', kind: 'bool' },
    ],
  },
  {
    name: TEXTURE_SIZE,
    about: 'Real size and placement of every texture of the material.',
    params: [
      { key: 'mapWidth', label: 'Width', hint: 'Real width of one repeat of the texture.', span: [10, 3000], unit: 'mm' },
      { key: 'mapHeight', label: 'Height', hint: 'Real height of one repeat of the texture.', span: [10, 3000], unit: 'mm' },
      { key: 'mapRotation', label: 'Rotation', hint: 'Turns the grain or the pattern.', span: [-180, 180], unit: '°' },
      { key: 'mapOffsetX', label: 'Offset X', hint: 'Slides the texture along the part.', span: [-1000, 1000], unit: 'mm' },
      { key: 'mapOffsetY', label: 'Offset Y', hint: 'Slides the texture across the part.', span: [-1000, 1000], unit: 'mm' },
      { key: 'mapProjection', label: 'Wrapping', hint: 'How the texture wraps the part. Auto follows the shape of each face.', kind: 'projection' },
    ],
  },
  {
    name: 'Reflection',
    about: 'How strong, tinted and stretched the reflections are.',
    params: [
      { key: 'specular', label: 'Reflection amount', hint: 'Strength of the reflections of non-metals.' },
      { key: 'specularColor', label: 'Reflection color', hint: 'Tints the reflections.', kind: 'color' },
      { key: 'ior', label: 'Refraction index', hint: 'Water 1.33, glass 1.52, crystal 1.6, diamond 2.4. Higher reflects and bends more.' },
      { key: 'anisotropy', label: 'Brushed stretch', hint: 'Stretches the highlights, like brushed metal.' },
      { key: 'anisotropyRotation', label: 'Brush direction', hint: 'Direction in which the highlights stretch.', span: [-180, 180], unit: '°' },
      { key: 'diffuseRoughness', label: 'Diffuse softness', hint: 'Flattens the shading of dusty surfaces: clay, concrete, wool.' },
    ],
  },
  {
    name: 'Glass and liquids',
    about: 'Tint, thickness and color split of transparent materials.',
    params: [
      { key: 'attenuationColor', label: 'Tint', hint: 'Color the light takes inside the material.', kind: 'color' },
      { key: 'attenuationDistance', label: 'Tint depth', hint: 'Thickness at which the tint is reached. Smaller is darker; 0 turns the tint off.', span: [0, 500], unit: 'mm' },
      { key: 'thinWalled', label: 'Thin sheet', hint: 'Window panes and films: light goes through without bending.', kind: 'bool' },
      { key: 'dispersion', label: 'Dispersion', hint: 'Splits light into colors, like a prism.', span: [0, 2] },
    ],
  },
  {
    name: 'Translucency',
    about: 'Light that spreads inside: wax, frosted plastic, thin marble.',
    params: [
      { key: 'translucency', label: 'Amount', hint: 'How much light spreads inside. Tint depth sets how far it goes.' },
      { key: 'translucencyColor', label: 'Inner color', hint: 'Color of the light that comes back out.', kind: 'color' },
      { key: 'translucencyDirection', label: 'Direction', hint: 'Negative sends light back, positive lets it through.' },
    ],
  },
  {
    name: 'Varnish',
    about: 'A clear glossy layer on top: lacquer, car paint.',
    params: [
      { key: 'clearcoat', label: 'Amount', hint: 'Strength of the varnish layer.' },
      { key: 'clearcoatRoughness', label: 'Varnish roughness', hint: '0 is a perfect gloss.' },
    ],
  },
  {
    name: 'Fabric sheen',
    about: 'The soft glow of velvet and wool at grazing angles.',
    params: [
      { key: 'sheen', label: 'Amount', hint: 'Strength of the sheen.' },
      { key: 'sheenColor', label: 'Sheen color', hint: 'Color of the sheen.', kind: 'color' },
      { key: 'sheenRoughness', label: 'Sheen spread', hint: 'Small is a thin rim, large covers the fabric.' },
    ],
  },
  {
    name: 'Iridescence',
    about: 'Colors that change with the angle: pearl, soap, coated metal.',
    params: [
      { key: 'iridescence', label: 'Amount', hint: 'Strength of the color shift.' },
      { key: 'iridescenceIOR', label: 'Film index', hint: 'Refraction index of the thin film.' },
      { key: 'iridescenceThickness', label: 'Film thickness', hint: 'Changes which colors appear.', span: [0, 1000], unit: 'nm' },
    ],
  },
  {
    name: 'Own light',
    about: 'Makes the material glow: LED strips, screens, lamps.',
    params: [
      { key: 'emission', label: 'Brightness', hint: '0 is off. An LED strip is around 40.', span: [0, 60] },
      { key: 'emissionColor', label: 'Light color', hint: 'Color of the light it gives.', kind: 'color', map: 'emission' },
    ],
  },
  {
    name: 'Cutout',
    about: 'Fades the part or cuts holes with an image.',
    params: [{ key: 'opacity', label: 'Opacity', hint: 'Below 1 the part fades. With a texture, black areas disappear.', map: 'opacity' }],
  },
]

export const TEXTURE_LABEL: Record<string, string> = {
  wood: 'Wood grain',
  fabric: 'Weave',
  concrete: 'Concrete',
  marble: 'Marble veins',
  brushed: 'Brushed',
  leather: 'Leather',
  plaster: 'Fine grain',
  tiles: 'Tiles',
  noise: 'Clouds',
  checker: 'Checker',
  grass: 'Grass',
  osb: 'Wood strands',
  chips: 'Chips and grains',
  brick: 'Bricks',
  wear: 'Smudges and scratches',
}

export const FINISH_LABEL: Record<FinishKind, string> = { none: 'None', turned: 'Turned', milled: 'Milled', ground: 'Ground', knurled: 'Knurled' }
/** La distancia entre marcas se llama distinto en cada oficio. */
const PITCH_LABEL: Partial<Record<FinishKind, string>> = { turned: 'Feed per turn', milled: 'Feed per turn', ground: 'Grain', knurled: 'Pitch' }
/** Un parámetro de mecanizado para la terminación elegida; null si ésa no lo usa. */
export function finishParam(p: ParamInfo, kind: FinishKind): ParamInfo | null {
  if (p.key === 'finish') return p
  if (!(FINISH_PARAMS[kind] as readonly MaterialParam[]).includes(p.key)) return null
  if (p.key === 'finishPitch') return { ...p, label: PITCH_LABEL[kind] ?? p.label, span: kind === 'ground' ? [0.02, 0.5] : p.span }
  if (p.key === 'finishDepth') return { ...p, span: kind === 'knurled' ? [0, 1] : [0, 0.1], step: kind === 'knurled' ? 0.01 : 0.001 }
  return p.key === 'finishAngle' && kind === 'knurled' ? { ...p, label: 'Angle', hint: 'Between the ridges and the axis. 0 gives straight ridges.', span: [0, 60] } : p
}
