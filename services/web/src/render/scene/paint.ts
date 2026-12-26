import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { paramOf } from '../../core/materials/material'
import type { MaterialDef, TextureRef } from '../../core/materials/types'
import { pattern, patternPixels } from '../realistic/procedural'
import type { Entity, Layer, SolidEntity } from '../../core/document/types'
import { lookIds } from '../../core/editing/faceLooks'
import type { Vec3 } from '../../core/math'
import { isLaid, laidParts, trianglesOf, type LaidPart } from '../realistic/convert'
import { layingKey } from '../realistic/physical'
import type { Pixels } from '../realistic/types'

/** Materiales del visor en la vista de Render: parecidos a los del render, a precio de visor. */

/** Alcanza para reconocer la veta y pesa 16 veces menos que la del render. */
const DETAIL = 256
/** Triángulos de piezas sin mapeo elegido que se apoyan una por una: con más, abrir la vista se hace esperar. */
const LAY_MAX = 30_000
/** Atributo de cada vértice de un lote con textura: el orden de los ejes de su pieza (`axisCode`) y su esquina menor; o −1 y sus coordenadas. */
export const GRAIN_ATTR = 'grain'

/** Ejes de una caja, del más largo al más corto, en un número: así la veta corre a lo largo de cada pieza. */
export function axisCode(size: readonly [number, number, number]): number {
  const o = [0, 1, 2].sort((a, b) => size[b] - size[a] || a - b)
  return o[0] + 3 * o[1]
}

/** Un `grain` por vértice de una pieza, desde sus posiciones; si es una parte, desde las de la pieza entera (`like`). */
export function writeGrain(out: Float32Array, at: number, pos: ArrayLike<number>, like = pos): void {
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < like.length; i++) {
    const k = i % 3
    if (like[i] < lo[k]) lo[k] = like[i]
    if (like[i] > hi[k]) hi[k] = like[i]
  }
  const code = axisCode([hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]])
  for (let v = 0; v < pos.length / 3; v++) {
    const w = 4 * (at + v)
    out[w] = code
    out[w + 1] = lo[0]
    out[w + 2] = lo[1]
    out[w + 3] = lo[2]
  }
}

/** Un `grain` por vértice de una pieza que ya trae sus coordenadas. */
export function writeUv(out: Float32Array, at: number, uv: ArrayLike<number>): void {
  for (let v = 0; v < uv.length / 2; v++) out.set([-1, uv[2 * v], uv[2 * v + 1], 0], 4 * (at + v))
}

const VERTEX = `attribute vec4 ${GRAIN_ATTR};
varying vec3 vMapPos;
varying vec3 vMapNormal;
flat varying float vAxes;
`
/** U a lo largo de la pieza y V a lo ancho, sobre el plano de la cara dominante: como la proyección de caja del render. */
const FRAGMENT = `uniform sampler2D sceneMap;
uniform vec4 sceneMapSize;
uniform vec2 sceneMapTurn;
varying vec3 vMapPos;
varying vec3 vMapNormal;
flat varying float vAxes;
vec4 sceneTexel() {
  float axes = max(vAxes, 1.0);
  int a = int(mod(axes + 0.5, 3.0));
  int b = int(floor((axes + 0.5) / 3.0));
  int c = 3 - a - b;
  vec3 n = abs(vMapNormal);
  int f = n.x > n.y && n.x > n.z ? 0 : n.y >= n.z ? 1 : 2;
  int u = f == a ? b : a;
  int v = f == c ? b : c;
  vec2 q = vAxes < -0.5 ? vMapPos.xy : vec2(vMapPos[u], vMapPos[v]);
  vec2 r = vec2(q.x * sceneMapTurn.x + q.y * sceneMapTurn.y, q.y * sceneMapTurn.x - q.x * sceneMapTurn.y);
  return texture2D(sceneMap, r * sceneMapSize.xy + sceneMapSize.zw);
}
`

interface Uniforms {
  sceneMap: { value: THREE.Texture }
  sceneMapSize: { value: THREE.Vector4 }
  sceneMapTurn: { value: THREE.Vector2 }
}

const refKey = (t: TextureRef): string => ('image' in t ? `i:${t.image}` : `p:${t.proc}:${t.seed ?? 1}`)

export class ScenePaint {
  private readonly made = new Map<string, { mat: THREE.MeshStandardMaterial; uniforms: Uniforms }>()
  private readonly textures = new Map<string, THREE.Texture>()
  private readonly blank: THREE.DataTexture
  private readonly room: THREE.WebGLRenderTarget
  private defs = new Map<string, MaterialDef>()
  private images: ReadonlyMap<string, Pixels> = new Map()

  constructor(renderer: THREE.WebGLRenderer, private readonly anisotropy = 4) {
    this.blank = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1)
    this.blank.needsUpdate = true
    const gen = new THREE.PMREMGenerator(renderer)
    const room = new RoomEnvironment()
    this.room = gen.fromScene(room, 0.04)
    room.dispose()
    gen.dispose()
  }

  /** Los valores de los materiales del dibujo; `mm`: milímetros por unidad. Devuelve si hay que rehacer los lotes. */
  set(defs: readonly MaterialDef[], images: ReadonlyMap<string, Pixels>, mm: number): boolean {
    this.defs = new Map(defs.map((d) => [d.id, d]))
    this.images = images
    this.mm = mm
    const laying = `${mm}|${defs.map(layingKey).join()}`
    const moved = this.anyLaid && laying !== this.laying
    this.laying = laying
    for (const [id, m] of this.made) this.dress(this.defs.get(id), m.mat, m.uniforms)
    const used = new Set(defs.flatMap((d) => (d.maps?.color ? [refKey(d.maps.color)] : [])))
    for (const [k, t] of this.textures)
      if (!used.has(k)) {
        t.dispose()
        this.textures.delete(k)
      }
    return moved
  }
  private mm = 1
  /** Lo que mueve una textura ya apoyada. */
  private laying = ''
  /** ¿Alguna pieza trae sus coordenadas? Dependen de las medidas del material. */
  anyLaid = false
  private left = 0
  private readonly laidBy = new WeakMap<object, { at: string; parts: LaidPart[]; cost: number }>()
  /** Se van a armar los lotes de nuevo. */
  begin(): void {
    this.anyLaid = false
    this.left = LAY_MAX
  }
  /**
   * Una pieza con la textura apoyada como en la imagen: las que tienen un mapeo elegido y, mientras alcance `LAY_MAX`, las
   * demás. null: sobre las caras de una caja, que lo hace la placa de video.
   */
  laid(e: Entity, origin: Vec3, layers: readonly Layer[]): LaidPart[] | null {
    const chosen = isLaid(e)
    if (!chosen && (e.type !== 'SOLID3D' || this.left <= 0 || !this.textured(e, layers))) return null
    const at = `${origin}|${e.material ?? layers.find((l) => l.id === e.layer)?.material}|${this.laying}`
    let have = this.laidBy.get(e.props)
    if (have?.at !== at) {
      const cost = chosen ? 0 : trianglesOf(e)
      if (cost > this.left) return null
      this.laidBy.set(e.props, (have = { at, parts: laidParts(e, this.mm / 1000, origin, layers, this.defs), cost }))
    }
    this.left -= have.cost
    this.anyLaid = true
    return have.parts
  }
  private textured(e: SolidEntity, layers: readonly Layer[]): boolean {
    const ids = [e.material ?? layers.find((l) => l.id === e.layer)?.material ?? '', ...lookIds(e.props)]
    return ids.some((id) => this.defs.get(id)?.maps?.color)
  }

  has(id: string): boolean {
    return this.defs.has(id)
  }

  /** El material `id`, siempre el mismo objeto: los lotes lo comparten. */
  material(id: string): THREE.MeshStandardMaterial {
    let m = this.made.get(id)
    if (!m) {
      const mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, envMap: this.room.texture })
      mat.envMapRotation.set(Math.PI / 2, 0, 0) // el entorno viene con Y hacia arriba
      const uniforms: Uniforms = { sceneMap: { value: this.blank }, sceneMapSize: { value: new THREE.Vector4() }, sceneMapTurn: { value: new THREE.Vector2(1, 0) } }
      mat.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, uniforms)
        sh.vertexShader = VERTEX + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n  vMapPos = ${GRAIN_ATTR}.x < -0.5 ? vec3(${GRAIN_ATTR}.yz, 0.0) : position - ${GRAIN_ATTR}.yzw;\n  vMapNormal = normal;\n  vAxes = ${GRAIN_ATTR}.x;`)
        sh.fragmentShader = FRAGMENT + sh.fragmentShader.replace('#include <map_fragment>', 'diffuseColor *= sceneTexel();')
      }
      mat.customProgramCacheKey = () => 'scene-paint'
      this.made.set(id, (m = { mat, uniforms }))
      this.dress(this.defs.get(id), mat, uniforms)
    }
    return m.mat
  }

  private dress(d: MaterialDef | undefined, mat: THREE.MeshStandardMaterial, u: Uniforms): void {
    const metal = paramOf(d, 'metalness')
    mat.color.set(paramOf(d, 'color'))
    mat.metalness = metal
    mat.roughness = Math.max(0.05, paramOf(d, 'roughness'))
    mat.envMapIntensity = 0.5 + 0.5 * metal
    const glow = paramOf(d, 'emission')
    mat.emissive.set(paramOf(d, 'emissionColor'))
    mat.emissiveIntensity = Math.min(1, glow)
    // El vidrio, translúcido: refractar es cosa del render.
    const opacity = Math.min(paramOf(d, 'opacity'), 1 - 0.72 * paramOf(d, 'transmission'))
    const see = opacity < 0.995
    if (mat.transparent !== see) mat.needsUpdate = true
    mat.transparent = see
    mat.depthWrite = !see
    mat.opacity = Math.max(0.12, opacity)
    const [w, h] = [paramOf(d, 'mapWidth'), paramOf(d, 'mapHeight')]
    const turn = (paramOf(d, 'mapRotation') * Math.PI) / 180
    u.sceneMapSize.value.set(this.mm / w, this.mm / h, paramOf(d, 'mapOffsetX') / w, paramOf(d, 'mapOffsetY') / h)
    u.sceneMapTurn.value.set(Math.cos(turn), Math.sin(turn))
    u.sceneMap.value = d?.maps?.color ? this.texture(d.maps.color) : this.blank
  }

  private texture(ref: TextureRef): THREE.Texture {
    const key = refKey(ref)
    const have = this.textures.get(key)
    if (have) return have
    const px = 'image' in ref ? this.images.get(ref.image) : patternPixels(pattern(ref.proc, ref.seed, DETAIL))
    if (!px) return this.blank
    const t = new THREE.DataTexture(new Uint8Array(px.data.buffer as ArrayBuffer, px.data.byteOffset, px.data.byteLength), px.width, px.height)
    t.colorSpace = THREE.SRGBColorSpace
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.magFilter = THREE.LinearFilter
    t.minFilter = THREE.LinearMipmapLinearFilter
    t.generateMipmaps = true
    t.anisotropy = this.anisotropy
    t.needsUpdate = true
    this.textures.set(key, t)
    return t
  }

  owns(m: unknown): boolean {
    for (const x of this.made.values()) if (x.mat === m) return true
    return false
  }

  dispose(): void {
    for (const m of this.made.values()) m.mat.dispose()
    for (const t of this.textures.values()) t.dispose()
    this.made.clear()
    this.textures.clear()
    this.blank.dispose()
    this.room.dispose()
  }
}
