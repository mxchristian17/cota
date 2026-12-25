import { paramOf } from '../../core/materials/material'
import type { MapProjection, MapSlot, MaterialDef, TextureRef } from '../../core/materials/types'
import type { Lay } from './faceUv'
import { finishLay, finishMap } from './finish'
import { heightOf, normalMap, pattern, patternPixels } from './procedural'
import type { Pixels } from './types'

/** Valores del material como los piden los motores: metros, radianes y colores en `#rrggbb`. */
export interface PhysicalValues {
  color: string
  diffuseRoughness: number
  roughness: number
  metalness: number
  ior: number
  specularIntensity: number
  specularColor: string
  anisotropy: number
  anisotropyRotation: number
  transmission: number
  /** 0 = lámina: la luz pasa sin desviarse. */
  thickness: number
  attenuationColor: string
  attenuationDistance: number
  dispersion: number
  scatterStrength: number
  multiscatterColor: string
  scatterAnisotropy: number
  normalScale: number
  clearcoat: number
  clearcoatRoughness: number
  sheen: number
  sheenColor: string
  sheenRoughness: number
  iridescence: number
  iridescenceIOR: number
  iridescenceThicknessRange: [number, number]
  emissive: string
  emissiveIntensity: number
  opacity: number
  transparent: boolean
}

export function physicalValues(m: MaterialDef): PhysicalValues {
  const p = <K extends Parameters<typeof paramOf>[1]>(k: K) => paramOf(m, k)
  const rad = Math.PI / 180
  const nm = p('iridescenceThickness')
  // Un material translúcido (cera, mármol fino) necesita un alcance de la luz: sin uno elegido, 5 mm.
  const milky = p('translucency')
  const reach = p('attenuationDistance') || (milky > 0 ? 5 : 0)
  return {
    color: p('color'),
    diffuseRoughness: p('diffuseRoughness'),
    // Un espejo perfecto da puntos blancos sueltos en los dos motores; la diferencia no se ve.
    roughness: Math.max(0.003, p('roughness')),
    metalness: p('metalness'),
    ior: p('ior'),
    specularIntensity: p('specular'),
    specularColor: p('specularColor'),
    anisotropy: p('anisotropy'),
    anisotropyRotation: p('anisotropyRotation') * rad,
    transmission: Math.max(p('transmission'), milky),
    thickness: p('thinWalled') ? 0 : 0.01,
    attenuationColor: p('attenuationColor'),
    attenuationDistance: !reach || p('thinWalled') ? Infinity : reach / 1000,
    dispersion: p('dispersion'),
    scatterStrength: milky,
    multiscatterColor: p('translucencyColor'),
    scatterAnisotropy: p('translucencyDirection'),
    normalScale: p('normalScale'),
    clearcoat: p('clearcoat'),
    clearcoatRoughness: p('clearcoatRoughness'),
    sheen: p('sheen'),
    sheenColor: p('sheenColor'),
    sheenRoughness: p('sheenRoughness'),
    iridescence: p('iridescence'),
    iridescenceIOR: p('iridescenceIOR'),
    iridescenceThicknessRange: [nm, nm],
    emissive: p('emissionColor'),
    emissiveIntensity: p('emission'),
    opacity: p('opacity'),
    transparent: p('opacity') < 1 || !!m.maps?.opacity,
  }
}

/** Una textura del material lista para subir. */
export interface MaterialMap {
  /** Igual clave = igual imagen: se sube una sola vez. */
  key: string
  srgb: boolean
  pixels(): Pixels
  /** Su lugar, si no es el de las demás texturas del material. */
  at?: MapTransform
}
export interface MapTransform {
  repeat: [number, number]
  rotation: number
  offset: [number, number]
}

/** Texturas de los motores: el relieve ya viene como normales, y metal y rugosidad comparten imagen. */
export type EngineSlot = 'map' | 'metalnessRoughness' | 'normal' | 'emissive' | 'alpha'

const texKey = (t: TextureRef): string => ('image' in t ? `i:${t.image}` : `p:${t.proc}:${t.seed ?? 1}`)

export function materialMaps(m: MaterialDef, images: ReadonlyMap<string, Pixels>, detail?: number): Partial<Record<EngineSlot, MaterialMap>> {
  const out: Partial<Record<EngineSlot, MaterialMap>> = {}
  // Una imagen que no se pudo leer no rompe el render: el material se ve sin ella.
  const tex = (s: MapSlot): TextureRef | undefined => {
    const t = m.maps?.[s]
    return t && (!('image' in t) || images.has(t.image)) ? t : undefined
  }
  const pixels = (t: TextureRef, gray: boolean): Pixels => ('image' in t ? images.get(t.image)! : patternPixels(pattern(t.proc, t.seed, detail), gray))
  const color = tex('color')
  if (color) out.map = { key: `${texKey(color)}|c`, srgb: true, pixels: () => pixels(color, false) }
  const [rough, metal] = [tex('roughness'), tex('metalness')]
  if (rough || metal) out.metalnessRoughness = { key: `${rough ? texKey(rough) : '-'}|${metal ? texKey(metal) : '-'}|mr`, srgb: false, pixels: () => metalRough(rough && pixels(rough, true), metal && pixels(metal, true)) }
  const [normal, bump] = [tex('normal'), tex('bump')]
  const finish = finishMap(m, detail)
  if (finish) out.normal = finish
  else if (normal) out.normal = { key: `${texKey(normal)}|n`, srgb: false, pixels: () => pixels(normal, false) }
  else if (bump && paramOf(m, 'bump') !== 0) {
    const [d, w, h, turn] = [paramOf(m, 'bump'), paramOf(m, 'mapWidth'), paramOf(m, 'mapHeight'), mapTransform(m).rotation]
    out.normal = {
      key: `${texKey(bump)}|b|${d}|${w}|${h}${turn ? `|${turn}` : ''}`,
      srgb: false,
      pixels: () => {
        if ('proc' in bump) {
          const p = pattern(bump.proc, bump.seed, detail)
          return normalMap(p.height, p.size, p.size, d, w, h, turn)
        }
        const px = images.get(bump.image)!
        return normalMap(heightOf(px), px.width, px.height, d, w, h, turn)
      },
    }
  }
  const glow = tex('emission')
  if (glow) out.emissive = { key: `${texKey(glow)}|e`, srgb: true, pixels: () => pixels(glow, false) }
  const alpha = tex('opacity')
  if (alpha) out.alpha = { key: `${texKey(alpha)}|a`, srgb: false, pixels: () => pixels(alpha, true) }
  return out
}

/** Rugosidad en el verde y metal en el azul, como los leen los motores (cada uno multiplica a su parámetro). */
function metalRough(rough: Pixels | undefined, metal: Pixels | undefined): Pixels {
  const base = (rough ?? metal)!
  const data = new Uint8ClampedArray(base.width * base.height * 4).fill(255)
  for (let y = 0, i = 0; y < base.height; y++) for (let x = 0; x < base.width; x++, i++) {
    const at = (p: Pixels): number => p.data[4 * (Math.floor((y * p.height) / base.height) * p.width + Math.floor((x * p.width) / base.width))]
    if (rough) data[4 * i + 1] = at(rough)
    if (metal) data[4 * i + 2] = at(metal)
  }
  return { width: base.width, height: base.height, data }
}

/** Cómo se apoyan las texturas de un material en las piezas. `tile` y `lay`: ver `ShapeOptions`. */
/** Todo lo que, al cambiar en un material, mueve la textura de una pieza con un mapeo elegido. */
export const layingKey = (m: MaterialDef): string => JSON.stringify([wrapping(m), paramOf(m, 'mapWidth'), paramOf(m, 'mapHeight')])

export function wrapping(m: MaterialDef): { projection: MapProjection; tile: number; lay?: Lay } {
  const projection = paramOf(m, 'mapProjection')
  const finish = finishLay(m)
  if (finish) return { projection: 'auto', ...finish }
  const lined = paramOf(m, 'anisotropy') > 0 || Object.values(m.maps ?? {}).some((t) => t && 'proc' in t && t.proc === 'brushed')
  return { projection, tile: lined ? paramOf(m, 'mapWidth') / 1000 : 0 }
}

/** Repetición de las texturas: las UV van en metros. */
export function mapTransform(m: MaterialDef): MapTransform {
  const [w, h] = [paramOf(m, 'mapWidth'), paramOf(m, 'mapHeight')]
  return { repeat: [1000 / w, 1000 / h], rotation: (paramOf(m, 'mapRotation') * Math.PI) / 180, offset: [paramOf(m, 'mapOffsetX') / w, paramOf(m, 'mapOffsetY') / h] }
}
