import type { FinishKind, MapSlot, MaterialDef, ProceduralKind, TextureRef } from './types'

/** Materiales de fábrica: todos calculados, sin archivos ni descargas. Al usarlos se copian al dibujo. */
export type LibraryItem = Omit<MaterialDef, 'id'> & { category: string; group: string }

/** Familias y, dentro de cada una, sus subfamilias. */
export const LIBRARY_FAMILIES = {
  Wood: ['Light', 'Medium', 'Dark', 'Lacquered'],
  'Melamine & boards': ['Wood grain', 'Solid colors', 'Stone & concrete', 'Raw boards'],
  Metal: ['Steel & iron', 'Aluminum', 'Brass, bronze & copper', 'Precious', 'Coated', 'Machined'],
  Glass: ['Clear', 'Frosted', 'Tinted', 'Liquids'],
  'Stone & ceramic': ['Marble', 'Granite & quartz', 'Tiles & porcelain'],
  'Fabric & leather': ['Fabric', 'Velvet', 'Leather'],
  'Paint & plastic': ['Matte & satin', 'Gloss', 'Plastic & rubber'],
  Construction: ['Concrete', 'Plaster', 'Brick', 'Ground'],
  Light: ['Lamps', 'LED strips'],
} as const satisfies Record<string, readonly string[]>
export type LibraryFamily = keyof typeof LIBRARY_FAMILIES
export const LIBRARY_CATEGORIES = Object.keys(LIBRARY_FAMILIES) as LibraryFamily[]

type Look = Omit<LibraryItem, 'category' | 'group' | 'name'>
const maps = (proc: ProceduralKind, seed: number, slots: MapSlot[]): Partial<Record<MapSlot, TextureRef>> => Object.fromEntries(slots.map((s) => [s, { proc, seed }]))
/** Una entrada de una subfamilia: nombre y aspecto. */
type Entry = [name: string, look: Look]
const group = <F extends LibraryFamily>(category: F, sub: (typeof LIBRARY_FAMILIES)[F][number], ...list: Entry[]): LibraryItem[] => list.map(([name, look]) => ({ category, group: sub, name, ...look }))

const wood = (name: string, color: string, seed: number, more: Look = {}): Entry => [name, { color, roughness: 0.42, specular: 0.8, bump: 0.12, mapWidth: 2200, mapHeight: 420, maps: maps('wood', seed, ['color', 'bump']), ...more }]
/** Melamina con veta impresa: pareja, casi sin relieve, con el brillo bajo del papel decorativo. */
const grain = (name: string, color: string, seed: number, more: Look = {}): Entry => [name, { color, roughness: 0.46, specular: 0.6, bump: 0.05, mapWidth: 2600, mapHeight: 620, maps: maps('wood', seed, ['color', 'bump']), ...more }]
/** Melamina lisa: el poro fino de la chapa de prensa. */
const solid = (name: string, color: string, more: Look = {}): Entry => [name, { color, roughness: 0.44, specular: 0.65, bump: 0.025, mapWidth: 60, mapHeight: 60, maps: maps('plaster', 8, ['bump']), ...more }]
const worn = { mapWidth: 420, mapHeight: 420, maps: maps('wear', 1, ['roughness']) }
/** Metal pulido: la rugosidad pedida es la de las zonas con marcas; lo limpio refleja mucho más nítido. */
const metal = (name: string, color: string, roughness: number, more: Look = {}): Entry => [name, { color, metalness: 1, roughness, ...worn, ...more }]
/** Cepillado a lo largo de la pieza: el reflejo se estira de través. */
const brushed = { anisotropy: 0.55, anisotropyRotation: 90, bump: 0.035, mapWidth: 220, mapHeight: 220, maps: maps('brushed', 1, ['color', 'bump']) }
/** Metal con las marcas de la máquina que lo hizo. */
const machined = (name: string, color: string, roughness: number, finish: FinishKind, more: Look = {}): Entry => [name, { color, metalness: 1, roughness, finish, ...more }]
const powder = (name: string, color: string): Entry => [name, { color, roughness: 0.55, bump: 0.03, mapWidth: 40, mapHeight: 40, maps: maps('plaster', 4, ['bump']) }]
const glass = (name: string, more: Look): Entry => [name, { color: '#ffffff', transmission: 1, roughness: 0, ior: 1.52, ...more }]
const marble = (name: string, color: string, seed: number, roughness: number, size = 1400): Entry => [name, { color, roughness, mapWidth: size, mapHeight: size, maps: maps('marble', seed, ['color']) }]
const grains = (name: string, color: string, seed: number, roughness: number, size: number): Entry => [name, { color, roughness, mapWidth: size, mapHeight: size, maps: maps('chips', seed, ['color']) }]
const fabric = (name: string, color: string, seed: number, more: Look = {}): Entry => [
  name,
  { color, roughness: 0.95, specular: 0.3, diffuseRoughness: 0.6, sheen: 0.35, sheenColor: '#ffffff', sheenRoughness: 0.5, bump: 0.35, mapWidth: 90, mapHeight: 90, maps: maps('fabric', seed, ['color', 'bump']), ...more },
]
const wool = { mapWidth: 160, mapHeight: 160, bump: 0.8 }
const velvet = (name: string, color: string, sheenColor: string): Entry => [name, { color, roughness: 0.9, specular: 0.2, diffuseRoughness: 0.8, sheen: 1, sheenColor, sheenRoughness: 0.3 }]
const leather = (name: string, color: string): Entry => [name, { color, roughness: 0.48, specular: 0.7, bump: 0.22, mapWidth: 160, mapHeight: 160, maps: maps('leather', 2, ['color', 'bump']) }]
const paint = (name: string, color: string, more: Look = {}): Entry => [name, { color, roughness: 0.6, ...more }]
const surface = (name: string, color: string, proc: ProceduralKind, seed: number, size: number, more: Look): Entry => [name, { color, mapWidth: size, mapHeight: size, maps: maps(proc, seed, ['color', 'bump']), ...more }]
const lamp = (name: string, emissionColor: string, emission: number): Entry => [name, { color: '#ffffff', emissionColor, emission }]

export const MATERIAL_LIBRARY: readonly LibraryItem[] = [
  ...group('Wood', 'Light', wood('Natural oak', '#bd8a52', 1), wood('White oak', '#d2ae7c', 2, { roughness: 0.5 }), wood('Maple', '#dfbd8a', 5), wood('Pine', '#dcb06f', 6, { mapHeight: 560 }), wood('Birch', '#e3cda6', 11, { mapHeight: 700 }), wood('Ash', '#d3bb94', 12, { bump: 0.2 })),
  ...group('Wood', 'Medium', wood('Cherry', '#96492a', 4), wood('Teak', '#9c622f', 7), wood('Beech', '#c48e60', 13, { mapHeight: 260 }), wood('Mahogany', '#7d3b26', 14)),
  ...group('Wood', 'Dark', wood('Walnut', '#5e3a22', 3), wood('Ebony', '#3a2a21', 8, { roughness: 0.35 }), wood('Black stained ash', '#2a2725', 9, { roughness: 0.5, bump: 0.22 }), wood('Wenge', '#44322a', 15, { mapHeight: 240 })),
  ...group(
    'Wood',
    'Lacquered',
    wood('Lacquered walnut', '#56331d', 3, { clearcoat: 1, clearcoatRoughness: 0.04 }),
    wood('Lacquered oak', '#b9834a', 1, { clearcoat: 1, clearcoatRoughness: 0.05 }),
    wood('Lacquered rosewood', '#5b2c1f', 16, { clearcoat: 1, clearcoatRoughness: 0.03 }),
  ),

  ...group(
    'Melamine & boards',
    'Wood grain',
    grain('White oak melamine', '#d9bf97', 21),
    grain('Natural oak melamine', '#c39a66', 22),
    grain('Gray oak melamine', '#a39788', 23),
    grain('Smoked oak melamine', '#6f5a48', 24),
    grain('Walnut melamine', '#76502f', 25),
    grain('Dark walnut melamine', '#4d3424', 26),
    grain('Ash melamine', '#d8c8ab', 27),
    grain('Whitewashed melamine', '#e2dbcf', 28, { bump: 0.09 }),
    grain('Beech melamine', '#cf9f70', 29, { mapHeight: 380 }),
    grain('Cherry melamine', '#9d5835', 30),
    grain('Wenge melamine', '#40312b', 31, { mapHeight: 340 }),
    grain('Black oak melamine', '#2b2826', 32, { bump: 0.09 }),
  ),
  ...group(
    'Melamine & boards',
    'Solid colors',
    solid('White melamine', '#ebebe8'),
    solid('Ivory melamine', '#e6dfce'),
    solid('Light gray melamine', '#c3c4c3'),
    solid('Graphite melamine', '#4a4c4f'),
    solid('Black melamine', '#1f1f20', { roughness: 0.4 }),
    solid('Sand melamine', '#c9b79c'),
    solid('Sage green melamine', '#8b9a83'),
    solid('Navy melamine', '#2d3b52'),
  ),
  ...group(
    'Melamine & boards',
    'Stone & concrete',
    surface('Light concrete melamine', '#bdbab4', 'concrete', 21, 2400, { roughness: 0.5, specular: 0.6, bump: 0.05 }),
    surface('Dark concrete melamine', '#6f6e6d', 'concrete', 22, 2400, { roughness: 0.5, specular: 0.6, bump: 0.05 }),
    marble('White marble melamine', '#ecebe8', 21, 0.35, 1800),
    marble('Black marble melamine', '#2f2f31', 22, 0.35, 1800),
  ),
  ...group(
    'Melamine & boards',
    'Raw boards',
    surface('Raw MDF', '#b8936a', 'plaster', 21, 90, { roughness: 0.85, specular: 0.35, diffuseRoughness: 0.4, bump: 0.03 }),
    surface('Plywood', '#d9b684', 'wood', 33, 2400, { roughness: 0.68, specular: 0.45, bump: 0.15, mapHeight: 1300 }),
    surface('OSB', '#dcb377', 'osb', 1, 1200, { roughness: 0.7, specular: 0.45, bump: 0.5 }),
    surface('Chipboard', '#cfab7b', 'chips', 21, 260, { roughness: 0.82, specular: 0.35, bump: 0.12 }),
  ),

  ...group(
    'Metal',
    'Steel & iron',
    metal('Polished chrome', '#d6d9dc', 0.09),
    metal('Stainless steel', '#c6c4c0', 0.34),
    metal('Brushed steel', '#bdbbb7', 0.24, brushed),
    metal('Galvanized steel', '#b4babd', 0.42, { mapWidth: 160, mapHeight: 160, maps: maps('chips', 3, ['color', 'roughness']) }),
    metal('Blackened steel', '#3d3d40', 0.42),
    metal('Cast iron', '#4b4b4d', 0.62, { bump: 0.15, mapWidth: 90, mapHeight: 90, maps: maps('plaster', 3, ['bump']) }),
    surface('Weathered steel', '#8a4a2a', 'noise', 5, 700, { roughness: 0.88, metalness: 0.25, bump: 0.25 }),
  ),
  ...group('Metal', 'Aluminum', metal('Polished aluminum', '#e3e4e5', 0.12), metal('Brushed aluminum', '#dcdcdb', 0.27, brushed), metal('Anodized aluminum', '#c3c5c8', 0.46), metal('Anodized black', '#2c2d30', 0.5)),
  ...group('Metal', 'Brass, bronze & copper', metal('Polished brass', '#e8c27a', 0.16), metal('Brushed brass', '#dbb46c', 0.25, brushed), metal('Aged brass', '#a98a52', 0.5), metal('Copper', '#f0a98a', 0.26), metal('Bronze', '#a0764f', 0.42), metal('Dark bronze', '#5b4636', 0.46)),
  ...group('Metal', 'Precious', metal('Gold', '#ffd88a', 0.18), metal('Rose gold', '#eebda4', 0.18), metal('Silver', '#eceae4', 0.14)),
  ...group(
    'Metal',
    'Machined',
    machined('Turned steel', '#c2c1be', 0.22, 'turned'),
    machined('Turned aluminum', '#dfe0e0', 0.24, 'turned', { finishPitch: 0.15 }),
    machined('Turned brass', '#dfb870', 0.2, 'turned', { finishPitch: 0.15 }),
    machined('Milled steel', '#bfbfbd', 0.24, 'milled'),
    machined('Milled aluminum', '#dcdddd', 0.26, 'milled', { finishPitch: 0.8, finishTool: 80, finishStep: 60 }),
    machined('Ground steel', '#c6c6c4', 0.18, 'ground'),
    machined('Knurled steel', '#bcbbb8', 0.26, 'knurled'),
  ),
  ...group('Metal', 'Coated', powder('Powder coat black', '#1d1e20'), powder('Powder coat gray', '#77797c'), powder('Powder coat white', '#e4e4e1')),

  ...group('Glass', 'Clear', glass('Clear glass', { attenuationColor: '#d8efe6', attenuationDistance: 400 }), glass('Window glass', { thinWalled: true }), glass('Crystal', { ior: 1.62, dispersion: 0.35 })),
  ...group('Glass', 'Frosted', glass('Frosted glass', { roughness: 0.38, attenuationColor: '#e4f2ec', attenuationDistance: 300 }), glass('Lightly frosted glass', { roughness: 0.18, attenuationColor: '#e4f2ec', attenuationDistance: 300 })),
  ...group(
    'Glass',
    'Tinted',
    glass('Green bottle', { attenuationColor: '#2f7d4a', attenuationDistance: 12 }),
    glass('Smoked glass', { attenuationColor: '#55504a', attenuationDistance: 10 }),
    glass('Amber glass', { attenuationColor: '#c9701c', attenuationDistance: 14 }),
    glass('Blue glass', { attenuationColor: '#2c6fb0', attenuationDistance: 14 }),
    glass('Bronze glass', { attenuationColor: '#8a6a4c', attenuationDistance: 12 }),
  ),
  ...group('Glass', 'Liquids', glass('Water', { ior: 1.333, attenuationColor: '#9fd6e0', attenuationDistance: 3000 }), glass('Red wine', { ior: 1.345, attenuationColor: '#6d0f22', attenuationDistance: 14 }), glass('Olive oil', { ior: 1.47, attenuationColor: '#c9a81f', attenuationDistance: 30 })),

  ...group(
    'Stone & ceramic',
    'Marble',
    marble('White marble', '#efedea', 1, 0.12),
    marble('Honed marble', '#e9e6e1', 5, 0.42),
    marble('Green marble', '#3f6151', 3, 0.12, 1100),
    marble('Black marble', '#28282a', 6, 0.1),
    ['Travertine', { color: '#d9c6a8', roughness: 0.5, bump: 0.6, mapWidth: 900, mapHeight: 600, maps: maps('concrete', 9, ['color', 'bump']) }],
  ),
  ...group(
    'Stone & ceramic',
    'Granite & quartz',
    ['Black granite', { color: '#2b2b2d', roughness: 0.14, mapWidth: 500, mapHeight: 500, maps: maps('concrete', 7, ['color']) }],
    grains('Gray granite', '#b5b3b0', 4, 0.16, 320),
    grains('White quartz', '#f3f1ec', 5, 0.14, 180),
    grains('Terrazzo', '#e6dfd4', 6, 0.2, 1500),
  ),
  ...group(
    'Stone & ceramic',
    'Tiles & porcelain',
    surface('Terracotta tiles', '#b0694a', 'tiles', 1, 600, { roughness: 0.6, bump: 2 }),
    surface('White ceramic tiles', '#ecebe7', 'tiles', 2, 400, { roughness: 0.08, bump: 1.5 }),
    surface('Porcelain floor', '#b8b3aa', 'tiles', 5, 1600, { roughness: 0.28, bump: 0.8 }),
    ['White porcelain', { color: '#f0efec', roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.03 }],
    ['Matte ceramic', { color: '#ddd8cd', roughness: 0.7, bump: 0.05, mapWidth: 80, mapHeight: 80, maps: maps('plaster', 7, ['bump']) }],
  ),

  ...group(
    'Fabric & leather',
    'Fabric',
    fabric('Natural linen', '#cbbfa9', 1),
    fabric('White cotton', '#e8e6e0', 6),
    fabric('Gray wool', '#7c7e81', 2, wool),
    fabric('Navy cotton', '#2f3e58', 3),
    fabric('Mustard', '#c08a2b', 4, wool),
    fabric('Terracotta', '#a9573c', 5, wool),
  ),
  ...group('Fabric & leather', 'Velvet', velvet('Green velvet', '#1f4a3a', '#9fd4bb'), velvet('Blue velvet', '#1f3560', '#9fb8e6'), velvet('Burgundy velvet', '#5a1a26', '#e0a0aa')),
  ...group('Fabric & leather', 'Leather', leather('Cognac leather', '#9a5a30'), leather('Black leather', '#232121'), leather('Cream leather', '#d9cbb4')),

  ...group('Paint & plastic', 'Matte & satin', paint('Matte white', '#e6e5e1', { roughness: 0.85 }), paint('Matte black', '#1b1b1c', { roughness: 0.75 }), paint('Satin gray', '#8d9094', { roughness: 0.4 }), paint('Satin green', '#5f7362', { roughness: 0.4 })),
  ...group(
    'Paint & plastic',
    'Gloss',
    paint('Glossy white', '#eceae6', { roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.03 }),
    paint('Glossy black', '#121213', { roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.02 }),
    paint('Glossy red', '#b3221d', { roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.02 }),
    paint('Automotive blue', '#143a75', { metalness: 0.6, roughness: 0.38, clearcoat: 1, clearcoatRoughness: 0.02 }),
    paint('Pearl', '#efe8e2', { roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.08, iridescence: 0.6, iridescenceIOR: 1.6, iridescenceThickness: 420 }),
  ),
  ...group(
    'Paint & plastic',
    'Plastic & rubber',
    paint('ABS plastic', '#33363a', { roughness: 0.42, bump: 0.02, mapWidth: 30, mapHeight: 30, maps: maps('plaster', 6, ['bump']) }),
    paint('White plastic', '#e9e9e6', { roughness: 0.32 }),
    paint('Rubber', '#262626', { roughness: 0.92, specular: 0.4 }),
    paint('Translucent white plastic', '#f1efe9', { roughness: 0.35, translucency: 0.85, translucencyColor: '#f6f2ea', attenuationDistance: 6 }),
    paint('Clear acrylic', '#ffffff', { transmission: 1, roughness: 0.01, ior: 1.49 }),
  ),

  ...group(
    'Construction',
    'Concrete',
    surface('Exposed concrete', '#a9a7a2', 'concrete', 1, 1800, { roughness: 0.8, diffuseRoughness: 0.4, bump: 1.5 }),
    ['Polished concrete', { color: '#9b9995', roughness: 0.25, mapWidth: 2200, mapHeight: 2200, maps: maps('concrete', 4, ['color']) }],
  ),
  ...group('Construction', 'Plaster', surface('White plaster', '#e8e5de', 'plaster', 1, 700, { roughness: 0.9, diffuseRoughness: 0.4, bump: 1.2 }), surface('Warm plaster', '#d3bfa3', 'plaster', 2, 700, { roughness: 0.9, diffuseRoughness: 0.4, bump: 1.2 })),
  ...group('Construction', 'Brick', surface('Red brick', '#cdc3b6', 'brick', 1, 500, { roughness: 0.88, diffuseRoughness: 0.4, bump: 5, mapHeight: 450 }), surface('Dark brick', '#8d8782', 'brick', 2, 500, { roughness: 0.85, diffuseRoughness: 0.4, bump: 5, mapHeight: 450 })),
  ...group(
    'Construction',
    'Ground',
    surface('Lawn', '#62793f', 'grass', 3, 1600, { roughness: 1, specular: 0.15, diffuseRoughness: 0.6, bump: 12 }),
    surface('Asphalt', '#4a4a4b', 'concrete', 12, 700, { roughness: 0.92, bump: 3 }),
    surface('Gravel', '#b3aca1', 'chips', 7, 900, { roughness: 0.9, diffuseRoughness: 0.5, bump: 9 }),
    surface('Sand', '#d2bd97', 'plaster', 9, 500, { roughness: 0.95, diffuseRoughness: 0.6, specular: 0.25, bump: 3 }),
  ),

  ...group('Light', 'Lamps', lamp('Warm light', '#ffd3a0', 12), lamp('Neutral light', '#fff4e6', 12), lamp('Cool light', '#cfe4ff', 12)),
  ...group('Light', 'LED strips', lamp('LED strip', '#ffe2bd', 40), lamp('Neutral LED strip', '#fff4e6', 40)),
]

const byName = new Map(MATERIAL_LIBRARY.map((m) => [m.name.toLowerCase(), m]))
export const libraryItem = (name: string): LibraryItem | undefined => byName.get(name.trim().toLowerCase())
