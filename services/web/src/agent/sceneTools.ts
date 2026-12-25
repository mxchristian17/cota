import { MAPPING_KINDS } from '../core/materials/mapping'
import { PROCEDURAL_KINDS } from '../core/materials/types'
import { editAnimation, type AnimationArgs } from './film'
import { editMaterials, onlySearches, type MaterialArgs } from './materials'
import { editRenderScene, renderSceneText, type SceneArgs } from './scene'
import { outline, unknownKeys } from './sceneReport'
import type { Schema } from './validate'
import type { AgentHost, ToolDef, ToolResult } from './tools'

/** Herramientas de render, materiales y animación del agente. El detalle de cada valor está en la guía `render`. */

const str = { type: 'string' }
const num = { type: 'number' }
const flag = { type: 'boolean' }
const point = { type: 'array', items: num, minItems: 3, maxItems: 3 }
const names = { type: 'array', items: str }
const list = (properties: Record<string, unknown>, required?: string[], description?: string) => ({ type: 'array', items: { type: 'object', properties, ...(required ? { required } : {}) }, ...(description ? { description } : {}) })
const faces = { type: 'array', items: str, description: 'Only these faces of solids: +Z (its direction), flat, round, holes, or a point on it "x,y,z".' }
const look = {
  params: { type: 'object', description: 'color, roughness, metalness, transmission, bump, clearcoat, emission, mapWidth…: see read_doc render.' },
  maps: { type: 'object', description: `Textures by slot (color, roughness, metalness, bump, normal, opacity, emission): ${PROCEDURAL_KINDS.join(', ')}, {image: key} or null.` },
}

export const SCENE_TOOLS: ToolDef[] = [
  {
    name: 'get_render_scene',
    description: 'The render scene: light, environment, cameras, lights, image size, materials and what uses them, objects without a material, animations. Read it before changing any of that.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'edit_render_scene',
    description: 'Change the render scene: light, environment, cameras and lights. One undo step. Azimuth: where it comes from, 0 = +Y, 90 = +X, 180 = −Y (the front), 270 = −X. Read the guide render first.',
    parameters: {
      type: 'object',
      properties: {
        settings: { type: 'object', description: 'lighting (studio, softbox, sun, overcast, night), sunAzimuth, sunElevation, envIntensity, backdrop, width, height, samples…: see read_doc render.' },
        environment: { type: 'string', description: 'Light it with a photo: interior, studio, garden, morning, sunset, overcast, night, or one in the drawing.' },
        environmentLightFrom: { type: 'number', description: 'Turns the photo so its strongest light comes from this azimuth.' },
        removeEnvironment: str,
        cameras: list(
          {
            id: { type: 'string', description: 'Id or name of the one to change; without it, a new one.' },
            name: str,
            frame: { type: 'object', properties: { azimuth: num, elevation: num, ids: names }, required: ['azimuth', 'elevation'], description: 'Stands on that side, at that height angle, as far as needed to fit the model or ids.' },
            position: point,
            target: point,
            focalLength: { type: 'number', description: 'mm: 24 wide, 50 normal, 85 long.' },
            fStop: { type: 'number', description: '0: all in focus; 2.8: blurred background.' },
            focus: { description: 'Point in focus, or null.' },
            exposure: num,
            straightVerticals: flag,
            active: { type: 'boolean', description: 'It is the one that renders (a new one is).' },
            remove: flag,
          },
        ),
        lights: list({
          id: str,
          name: str,
          kind: { type: 'string', enum: ['area', 'spot', 'point'] },
          position: point,
          target: point,
          size: { type: 'array', items: num, minItems: 2, maxItems: 2, description: 'Area, mm.' },
          color: str,
          intensity: num,
          on: flag,
          angle: num,
          softness: num,
          remove: flag,
        }),
      },
    },
  },
  {
    name: 'edit_materials',
    description: 'Search the material library (woods, melamines, metals, glass, stone…), and create, edit and assign render materials, to objects or to single faces. One undo step; a search changes nothing. Materials go by id or name.',
    parameters: {
      type: 'object',
      properties: {
        search: { type: 'object', properties: { text: str, family: str, group: str } },
        create: list({ name: str, from: { type: 'string', description: 'Copy of this one.' }, ...look }, ['name']),
        edit: list({ id: str, name: str, ...look }, ['id'], 'Changes every object that uses it.'),
        assign: list({ material: { description: 'Id or name, from the drawing or the library; null takes it off.' }, ids: names, layers: names, all: flag, faces }, ['material']),
        map: list({ ids: names, all: flag, faces, type: { type: 'string', enum: [...MAPPING_KINDS] }, facing: str, center: point, size: { type: 'array', items: num }, repeats: { description: 'Copies [across, up]; null is the real size.' }, offset: { type: 'array', items: num }, rotation: num, mirror: { type: 'array', items: flag }, flatEnds: flag, reset: flag }, undefined, 'How the texture sits on objects or faces (read_doc render).'),
        libraries: list({ name: str, save: names, group: str, rename: str, remove: flag }, ['name'], "The user's own libraries, saved in the drawing."),
        purge: { type: 'boolean', description: 'Remove the unused ones.' },
      },
    },
  },
  {
    name: 'edit_animation',
    description: 'Create or change an animation: camera path, sun, joints, orbit, saved views, exploded view. One undo step. Keyframes are text, time in seconds:value (read_doc render).',
    parameters: {
      type: 'object',
      properties: {
        animation: { type: 'string', description: 'The one to change; without it, a new one.' },
        name: str,
        duration: num,
        fps: num,
        remove: flag,
        tracks: list({
          track: { type: 'number', description: 'Number of the one to change (1 = first); without it, a new one.' },
          kind: { type: 'string', enum: ['camera', 'sun', 'joint', 'orbit', 'views', 'explode'] },
          joint: str,
          dof: { type: 'string', enum: ['angle', 'offset'] },
          keys: { type: 'string', description: '"0:Camera 1, 4:Camera 2", "0:90/10, 6:240/35", "0:0, 2:90".' },
          easing: { type: 'string', enum: ['linear', 'smooth'] },
          repeat: { type: 'string', enum: ['none', 'loop', 'pingpong'] },
          remove: flag,
        }),
        output: { type: 'object', properties: { format: { type: 'string', enum: ['webm', 'gif', 'png'] }, samples: num, side: num } },
      },
    },
  },
  {
    name: 'render_preview',
    description: 'A quick realistic picture of the scene, returned to you, to check light, framing and materials. It takes from seconds to a minute.',
    parameters: {
      type: 'object',
      properties: { camera: { type: 'string', description: 'Id or name; without it, the one that renders.' }, animation: str, time: { type: 'number', description: 'Second of the animation.' }, quality: { type: 'string', enum: ['draft', 'good'] } },
    },
  },
  {
    name: 'render_image',
    description: 'Render the final image, or an animation, in the Render view. It keeps the computer busy for minutes and always asks the user: only when they want the final result.',
    parameters: { type: 'object', properties: { camera: str, animation: { type: 'string', description: 'Renders this animation as a video.' }, save: { type: 'boolean', description: 'Also download the image as PNG (a video always is).' } } },
  },
]

/** Lo que piden `render_preview` y `render_image`. */
export interface PictureArgs {
  camera?: string
  animation?: string
  time?: number
  quality?: 'draft' | 'good'
  save?: boolean
}

const EDITS: Readonly<Record<string, string>> = { edit_render_scene: 'Change the render scene', edit_materials: 'Change materials', edit_animation: 'Change an animation' }
/** Herramientas de acá que cambian el dibujo o la vista. */
export const changesScene = (name: string): boolean => name in EDITS || name === 'render_image'

/** Lo que se le muestra a la persona para que lo apruebe; null si la llamada no cambia nada. `always`: por qué se pregunta también en *Auto*. */
export interface Proposal {
  title: string
  text: string
  always?: string
}
export function sceneProposal(name: string, args: Record<string, unknown>): Proposal | null {
  if (name === 'render_image')
    return { title: args.animation ? 'Render this animation?' : 'Render the final image?', text: outline(args) || 'camera: the active one', always: 'It keeps this computer busy for a while, so it always needs your OK, also in Auto. You can stop it in Render.' }
  if (!(name in EDITS) || (name === 'edit_materials' && onlySearches(args as MaterialArgs))) return null
  return { title: `${EDITS[name]}?`, text: outline(args) }
}

const NO_SCENE = 'The render scene cannot be changed here.'
const NO_RENDER = 'Rendering is not available here (no graphics). Check the scene with get_render_scene instead.'

/** Corre una de estas herramientas; null si no es de acá. */
export async function runSceneTool(host: AgentHost, name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<ToolResult | null> {
  const def = SCENE_TOOLS.find((t) => t.name === name)
  if (!def) return null
  const odd = unknownKeys(def.parameters as Schema, args)
  if (odd.length) return { text: `Nothing was changed: ${odd.slice(0, 5).join('; ')}.`, isError: true }
  if (name === 'get_render_scene') return { text: renderSceneText(host.doc) }
  if (name === 'render_preview') return host.renderPreview ? host.renderPreview(args as PictureArgs, signal) : { text: NO_RENDER }
  if (name === 'render_image') return host.renderImage ? host.renderImage(args as PictureArgs, signal) : { text: NO_RENDER, isError: true }
  if (name === 'edit_materials' && onlySearches(args as MaterialArgs)) return editMaterials(host, args as MaterialArgs)
  if (!host.editRender) return { text: NO_SCENE, isError: true }
  if (name === 'edit_render_scene') return editRenderScene(host, args as SceneArgs)
  return name === 'edit_materials' ? editMaterials(host, args as MaterialArgs) : editAnimation(host, args as AnimationArgs)
}
