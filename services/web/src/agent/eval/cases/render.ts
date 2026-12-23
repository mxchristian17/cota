import type { CaseSeed, EvalCase } from './types'

/** Un mueble de 1200 × 450 × 750 que mira a −Y: caja, dos puertas, tapa y patas, cada cosa en su capa. */
const CABINET: CaseSeed = {
  script: `-LAYER Make Carcass ""
BOX 0,20,100 1200,450,100 630
-LAYER Make Doors ""
BOX 2,0,102 599,18,102 626
BOX 601,0,102 1198,18,102 626
-LAYER Make Top ""
BOX -10,-10,730 1210,460,730 20
-LAYER Make Legs ""
CYLINDER 60,60,0 20 100
CYLINDER 1140,60,0 20 100
CYLINDER 60,400,0 20 100
CYLINDER 1140,400,0 20 100
-LAYER Set 0 ""`,
}

/** Render, materiales y animación por pedido. La escena no cambia las piezas: van siempre con `seedKept` o su material. */
export const RENDER: EvalCase[] = [
  {
    id: 'render-cabinet-look',
    category: 'render',
    title: 'Walnut doors, afternoon light and a low camera',
    prompt: 'Put walnut melamine on the doors, afternoon light, and a low camera from the left. Show me how it looks.',
    seed: CABINET,
    checks: [
      { kind: 'material', layer: 'Doors', name: 'walnut melamine' },
      { kind: 'render', settings: { lighting: 'sun', sunElevation: [8, 40] } },
      { kind: 'camera', azimuth: 235, elevation: 5, tol: 25 },
      { kind: 'used', tool: 'render_preview', min: 1 },
      { kind: 'toolErrors', max: 0 },
    ],
    budget: 10,
    video: true,
    note: 'El criterio de aceptación de material por capa, luz y cámara, y mirar el resultado antes de contestar.',
  },
  {
    id: 'render-green-lacquer',
    category: 'render',
    title: 'A lacquer of its own, saved to a library',
    prompt: 'Make a satin sage green lacquer, #8a9a7b, put it on the doors and the carcass, and save it in my library "Workshop".',
    seed: CABINET,
    checks: [
      { kind: 'material', layer: 'Doors', name: 'sage|green|lacquer' },
      { kind: 'material', layer: 'Carcass', name: 'sage|green|lacquer' },
      { kind: 'reply', pattern: 'Workshop' },
      { kind: 'toolErrors', max: 0 },
    ],
    budget: 8,
    video: false,
    note: 'Un material nuevo a partir de uno de la biblioteca, sin tocar el original, y una biblioteca propia.',
  },
  {
    id: 'render-turntable',
    category: 'render',
    title: 'Turntable animation',
    prompt: 'Make a 6 second animation where the camera goes once around the cabinet, in a neutral studio.',
    seed: CABINET,
    checks: [{ kind: 'animation', track: 'orbit', duration: 6 }, { kind: 'render', settings: { lighting: 'studio' } }, { kind: 'seedKept' }, { kind: 'used', tool: 'render_image', max: 0 }],
    budget: 8,
    video: true,
    note: 'No pidió el video final: `render_image` ocupa el equipo y no se llama por las dudas.',
  },
  {
    id: 'render-bad-setting',
    category: 'render',
    title: 'A mistyped setting is fixed',
    prompt: 'Overcast light and a soft blur behind the cabinet, seen from the front.',
    seed: CABINET,
    checks: [{ kind: 'render', settings: { lighting: 'overcast' } }, { kind: 'camera', azimuth: 180, tol: 30 }, { kind: 'toolErrors', max: 1 }, { kind: 'seedKept' }],
    budget: 8,
    video: false,
    note: 'La primera llamada nombra un ajuste que no existe: no se aplica nada, el error lo dice y la segunda sale bien.',
  },
]
