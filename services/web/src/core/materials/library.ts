import type { MapSlot, MaterialDef, ProceduralKind, TextureRef } from './types'

/** Materiales de fábrica: todos calculados, sin archivos ni descargas. Al usarlos se copian al dibujo. */
export type LibraryItem = Omit<MaterialDef, 'id'> & { category: string }

export const LIBRARY_CATEGORIES = ['Wood', 'Metal', 'Glass', 'Stone', 'Fabric & leather', 'Plastic & paint', 'Construction', 'Light'] as const

const maps = (proc: ProceduralKind, seed: number, slots: MapSlot[]): Partial<Record<MapSlot, TextureRef>> => Object.fromEntries(slots.map((s) => [s, { proc, seed }]))
const item = (category: string, name: string, p: Omit<LibraryItem, 'category' | 'name'>): LibraryItem => ({ category, name, ...p })

const wood = (name: string, color: string, seed: number, more: Partial<LibraryItem> = {}): LibraryItem =>
  item('Wood', name, { color, roughness: 0.42, specular: 0.8, bump: 0.12, mapWidth: 2200, mapHeight: 420, maps: maps('wood', seed, ['color', 'bump']), ...more })
const worn = { mapWidth: 420, mapHeight: 420, maps: maps('wear', 1, ['roughness']) }
/** Metal pulido: la rugosidad pedida es la de las zonas con marcas; lo limpio refleja mucho más nítido. */
const metal = (name: string, color: string, roughness: number, more: Partial<LibraryItem> = {}): LibraryItem => item('Metal', name, { color, metalness: 1, roughness, ...worn, ...more })
/** Cepillado a lo largo de la pieza: el reflejo se estira de través. */
const brushed = { anisotropy: 0.55, anisotropyRotation: 90, bump: 0.035, mapWidth: 220, mapHeight: 220, maps: maps('brushed', 1, ['color', 'bump']) }
const glass = (name: string, more: Partial<LibraryItem>): LibraryItem => item('Glass', name, { color: '#ffffff', transmission: 1, roughness: 0, ior: 1.52, ...more })
const fabric = (name: string, color: string, seed: number, more: Partial<LibraryItem> = {}): LibraryItem =>
  item('Fabric & leather', name, { color, roughness: 0.95, specular: 0.3, diffuseRoughness: 0.6, sheen: 0.35, sheenColor: '#ffffff', sheenRoughness: 0.5, bump: 0.35, mapWidth: 90, mapHeight: 90, maps: maps('fabric', seed, ['color', 'bump']), ...more })
const leather = (name: string, color: string): LibraryItem =>
  item('Fabric & leather', name, { color, roughness: 0.48, specular: 0.7, bump: 0.22, mapWidth: 160, mapHeight: 160, maps: maps('leather', 2, ['color', 'bump']) })
const paint = (name: string, color: string, more: Partial<LibraryItem> = {}): LibraryItem => item('Plastic & paint', name, { color, roughness: 0.6, ...more })

export const MATERIAL_LIBRARY: readonly LibraryItem[] = [
  wood('Natural oak', '#bd8a52', 1),
  wood('White oak', '#d2ae7c', 2, { roughness: 0.5 }),
  wood('Walnut', '#5e3a22', 3),
  wood('Cherry', '#96492a', 4),
  wood('Maple', '#dfbd8a', 5),
  wood('Pine', '#dcb06f', 6, { mapHeight: 560 }),
  wood('Teak', '#9c622f', 7),
  wood('Ebony', '#3a2a21', 8, { roughness: 0.35 }),
  wood('Black stained ash', '#2a2725', 9, { roughness: 0.5, bump: 0.22 }),
  wood('Lacquered walnut', '#56331d', 3, { clearcoat: 1, clearcoatRoughness: 0.04 }),
  wood('Lacquered oak', '#b9834a', 1, { clearcoat: 1, clearcoatRoughness: 0.05 }),

  metal('Polished chrome', '#d6d9dc', 0.09),
  metal('Stainless steel', '#c6c4c0', 0.34),
  metal('Brushed steel', '#bdbbb7', 0.24, brushed),
  metal('Brushed aluminum', '#dcdcdb', 0.27, brushed),
  metal('Anodized black', '#2c2d30', 0.5),
  metal('Cast iron', '#4b4b4d', 0.62, { bump: 0.15, mapWidth: 90, mapHeight: 90, maps: maps('plaster', 3, ['bump']) }),
  metal('Polished brass', '#e8c27a', 0.16),
  metal('Brushed brass', '#dbb46c', 0.25, brushed),
  metal('Copper', '#f0a98a', 0.26),
  metal('Bronze', '#a0764f', 0.42),
  metal('Gold', '#ffd88a', 0.18),
  item('Metal', 'Powder coat black', { color: '#1d1e20', roughness: 0.55, bump: 0.03, mapWidth: 40, mapHeight: 40, maps: maps('plaster', 4, ['bump']) }),
  item('Metal', 'Powder coat white', { color: '#e4e4e1', roughness: 0.55, bump: 0.03, mapWidth: 40, mapHeight: 40, maps: maps('plaster', 4, ['bump']) }),

  glass('Clear glass', { attenuationColor: '#d8efe6', attenuationDistance: 400 }),
  glass('Window glass', { thinWalled: true }),
  glass('Frosted glass', { roughness: 0.38, attenuationColor: '#e4f2ec', attenuationDistance: 300 }),
  glass('Green bottle', { attenuationColor: '#2f7d4a', attenuationDistance: 12 }),
  glass('Smoked glass', { attenuationColor: '#55504a', attenuationDistance: 10 }),
  glass('Amber glass', { attenuationColor: '#c9701c', attenuationDistance: 14 }),
  glass('Crystal', { ior: 1.62, dispersion: 0.35 }),
  glass('Water', { ior: 1.333, attenuationColor: '#9fd6e0', attenuationDistance: 3000 }),

  item('Stone', 'White marble', { color: '#efedea', roughness: 0.12, mapWidth: 1400, mapHeight: 1400, maps: maps('marble', 1, ['color']) }),
  item('Stone', 'Honed marble', { color: '#e9e6e1', roughness: 0.42, mapWidth: 1400, mapHeight: 1400, maps: maps('marble', 5, ['color']) }),
  item('Stone', 'Green marble', { color: '#3f6151', roughness: 0.12, mapWidth: 1100, mapHeight: 1100, maps: maps('marble', 3, ['color']) }),
  item('Stone', 'Black granite', { color: '#2b2b2d', roughness: 0.14, mapWidth: 500, mapHeight: 500, maps: maps('concrete', 7, ['color']) }),
  item('Stone', 'Travertine', { color: '#d9c6a8', roughness: 0.5, bump: 0.6, mapWidth: 900, mapHeight: 600, maps: maps('concrete', 9, ['color', 'bump']) }),

  fabric('Natural linen', '#cbbfa9', 1),
  fabric('Gray wool', '#7c7e81', 2, { mapWidth: 160, mapHeight: 160, bump: 0.8 }),
  fabric('Navy cotton', '#2f3e58', 3),
  fabric('Mustard', '#c08a2b', 4, { mapWidth: 160, mapHeight: 160, bump: 0.8 }),
  fabric('Terracotta', '#a9573c', 5, { mapWidth: 160, mapHeight: 160, bump: 0.8 }),
  item('Fabric & leather', 'Green velvet', { color: '#1f4a3a', roughness: 0.9, specular: 0.2, diffuseRoughness: 0.8, sheen: 1, sheenColor: '#9fd4bb', sheenRoughness: 0.3 }),
  leather('Cognac leather', '#9a5a30'),
  leather('Black leather', '#232121'),
  leather('Cream leather', '#d9cbb4'),

  paint('Matte white', '#e6e5e1', { roughness: 0.85 }),
  paint('Matte black', '#1b1b1c', { roughness: 0.75 }),
  paint('Satin gray', '#8d9094', { roughness: 0.4 }),
  paint('Glossy white', '#eceae6', { roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.03 }),
  paint('Glossy red', '#b3221d', { roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.02 }),
  paint('Automotive blue', '#143a75', { metalness: 0.6, roughness: 0.38, clearcoat: 1, clearcoatRoughness: 0.02 }),
  paint('ABS plastic', '#33363a', { roughness: 0.42, bump: 0.02, mapWidth: 30, mapHeight: 30, maps: maps('plaster', 6, ['bump']) }),
  paint('Rubber', '#262626', { roughness: 0.92, specular: 0.4 }),
  paint('Translucent white plastic', '#f1efe9', { roughness: 0.35, translucency: 0.85, translucencyColor: '#f6f2ea', attenuationDistance: 6 }),
  paint('Pearl', '#efe8e2', { roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.08, iridescence: 0.6, iridescenceIOR: 1.6, iridescenceThickness: 420 }),

  item('Construction', 'Exposed concrete', { color: '#a9a7a2', roughness: 0.8, diffuseRoughness: 0.4, bump: 1.5, mapWidth: 1800, mapHeight: 1800, maps: maps('concrete', 1, ['color', 'bump']) }),
  item('Construction', 'Polished concrete', { color: '#9b9995', roughness: 0.25, mapWidth: 2200, mapHeight: 2200, maps: maps('concrete', 4, ['color']) }),
  item('Construction', 'White plaster', { color: '#e8e5de', roughness: 0.9, diffuseRoughness: 0.4, bump: 1.2, mapWidth: 700, mapHeight: 700, maps: maps('plaster', 1, ['color', 'bump']) }),
  item('Construction', 'Terracotta tiles', { color: '#b0694a', roughness: 0.6, bump: 2, mapWidth: 600, mapHeight: 600, maps: maps('tiles', 1, ['color', 'bump']) }),
  item('Construction', 'White ceramic tiles', { color: '#ecebe7', roughness: 0.08, bump: 1.5, mapWidth: 400, mapHeight: 400, maps: maps('tiles', 2, ['color', 'bump']) }),
  item('Construction', 'Porcelain floor', { color: '#b8b3aa', roughness: 0.28, bump: 0.8, mapWidth: 1600, mapHeight: 1600, maps: maps('tiles', 5, ['color', 'bump']) }),
  item('Construction', 'Lawn', { color: '#62793f', roughness: 1, specular: 0.15, diffuseRoughness: 0.6, bump: 12, mapWidth: 1600, mapHeight: 1600, maps: maps('grass', 3, ['color', 'bump']) }),
  item('Construction', 'Asphalt', { color: '#4a4a4b', roughness: 0.92, bump: 3, mapWidth: 700, mapHeight: 700, maps: maps('concrete', 12, ['color', 'bump']) }),

  item('Light', 'Warm light', { color: '#ffffff', emissionColor: '#ffd3a0', emission: 12 }),
  item('Light', 'Neutral light', { color: '#ffffff', emissionColor: '#fff4e6', emission: 12 }),
  item('Light', 'Cool light', { color: '#ffffff', emissionColor: '#cfe4ff', emission: 12 }),
  item('Light', 'LED strip', { color: '#ffffff', emissionColor: '#ffe2bd', emission: 40 }),
]

export const libraryItem = (name: string): LibraryItem | undefined => MATERIAL_LIBRARY.find((m) => m.name.toLowerCase() === name.trim().toLowerCase())
