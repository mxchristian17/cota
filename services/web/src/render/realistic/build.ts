import type * as Three from 'three'
import type { RenderSetup } from '../../core/render/setup'
import { environmentKey, makeEnvironment } from './environment'
import { mapTransform, materialMaps, physicalValues, type EngineSlot } from './physical'
import type { EngineCamera, Pixels, Prepared, RenderBounds, RenderScene, Shape } from './types'

/**
 * Arma la escena de three de un motor. Recibe `three` por parámetro porque cada motor usa su propia versión (WebGPU pide
 * una más nueva que la de la app) y no se pueden mezclar objetos de las dos.
 */
export type ThreeNs = typeof Three

/** Clave de la pieza del telón: no es un objeto del dibujo. */
export const BACKDROP = 'backdrop'

const SLOT: Record<EngineSlot, readonly string[]> = {
  map: ['map'],
  metalnessRoughness: ['metalnessMap', 'roughnessMap'],
  normal: ['normalMap'],
  emissive: ['emissiveMap'],
  alpha: ['alphaMap'],
}

export class SceneBuilder {
  readonly scene: Three.Scene
  private readonly materials = new Map<string, Three.MeshPhysicalMaterial>()
  private readonly textures = new Map<string, Three.DataTexture>()
  private readonly lights: Three.Light[] = []
  private env: { key: string; tex: Three.DataTexture } | null = null
  private frame: Pick<RenderScene, 'origin' | 'metersPerUnit' | 'bounds'> | null = null

  constructor(
    private readonly T: ThreeNs,
    /** Paso final de cada motor sobre un material (campos que sólo él entiende). */
    private readonly tune: (m: Three.MeshPhysicalMaterial) => void = () => {},
  ) {
    this.scene = new T.Scene()
  }

  setScene(src: RenderScene, setup: RenderSetup, camera: EngineCamera): void {
    this.clearMeshes()
    this.frame = src
    const used = new Set(src.parts.map((p) => p.material))
    for (const [id, m] of this.materials) if (!used.has(id)) {
      m.dispose()
      this.materials.delete(id)
    }
    this.applyMaterials(src)
    // Las piezas iguales comparten geometría: el motor WebGPU la guarda una sola vez.
    const made = new Map<Shape, Three.BufferGeometry>()
    for (const p of src.parts) {
      let g = made.get(p.shape)
      if (!g) made.set(p.shape, (g = this.geometry(p.shape)))
      const mesh = new this.T.Mesh(g, this.materials.get(p.material))
      mesh.position.set(...p.offset)
      this.scene.add(mesh)
    }
    this.addBackdrop(src.bounds, setup, camera)
    this.applyLighting(setup, src.prepared)
    this.scene.updateMatrixWorld(true)
  }

  /** `detail`: lado de las texturas calculadas (las muestras usan una más chica). */
  applyMaterials(src: RenderScene, detail?: number): void {
    const keep = new Set<string>()
    for (const [id, def] of src.materials) {
      let m = this.materials.get(id)
      if (!m) this.materials.set(id, (m = new this.T.MeshPhysicalMaterial({ side: this.T.DoubleSide })))
      const { color, specularColor, attenuationColor, sheenColor, emissive, multiscatterColor, normalScale, ...rest } = physicalValues(def)
      Object.assign(m, rest, { multiscatterColor: new this.T.Color(multiscatterColor) })
      m.color.set(color)
      m.specularColor.set(specularColor)
      m.attenuationColor.set(attenuationColor)
      m.sheenColor.set(sheenColor)
      m.emissive.set(emissive)
      m.normalScale.setScalar(normalScale)
      // Un vidrio es un volumen cerrado: por adentro la luz sale, no entra otra vez.
      m.side = rest.transmission > 0 ? this.T.FrontSide : this.T.DoubleSide
      const maps = materialMaps(def, src.images, detail)
      const at = mapTransform(def)
      for (const slot of Object.keys(SLOT) as EngineSlot[]) {
        const map = maps[slot]
        let tex: Three.DataTexture | null = null
        if (map) {
          const key = `${map.key}|${JSON.stringify(at)}`
          keep.add(key)
          tex = this.textures.get(key) ?? null
          if (!tex) {
            tex = this.texture(src.prepared?.maps.get(map.key) ?? map.pixels(), map.srgb)
            tex.repeat.set(...at.repeat)
            tex.offset.set(...at.offset)
            tex.rotation = at.rotation
            tex.updateMatrix()
            this.textures.set(key, tex)
          }
        }
        for (const field of SLOT[slot]) Object.assign(m, { [field]: tex })
      }
      this.tune(m)
      m.needsUpdate = true
    }
    for (const [k, t] of this.textures) if (!keep.has(k)) {
      t.dispose()
      this.textures.delete(k)
    }
  }

  applyLighting(setup: RenderSetup, prepared?: Prepared): void {
    const T = this.T
    const key = environmentKey(setup)
    if (this.env?.key !== key) {
      this.env?.tex.dispose()
      const e = prepared?.env.key === key ? prepared.env.env : makeEnvironment(setup)
      const tex = new T.DataTexture(e.data as Float32Array<ArrayBuffer>, e.width, e.height, T.RGBAFormat, T.FloatType)
      tex.mapping = T.EquirectangularReflectionMapping
      tex.minFilter = tex.magFilter = T.LinearFilter
      tex.wrapS = T.RepeatWrapping
      tex.needsUpdate = true
      this.env = { key, tex }
    }
    const s = this.scene
    s.environment = this.env.tex
    s.environmentIntensity = setup.envIntensity
    s.environmentRotation.set(0, (setup.envRotation * Math.PI) / 180, 0)
    s.background = setup.transparent ? null : setup.showSky ? this.env.tex : new T.Color(setup.backgroundColor)
    s.backgroundIntensity = setup.showSky ? setup.envIntensity : 1
    s.backgroundRotation.copy(s.environmentRotation)
    for (const l of this.lights) l.removeFromParent()
    this.lights.length = 0
    const f = this.frame
    if (!f) return
    const at = (p: readonly number[]): [number, number, number] => [(p[0] - f.origin[0]) * f.metersPerUnit, (p[2] - f.origin[2]) * f.metersPerUnit, -(p[1] - f.origin[1]) * f.metersPerUnit]
    for (const l of setup.lights) {
      if (!l.on || l.intensity <= 0) continue
      let light: Three.Light
      if (l.kind === 'area') light = new T.RectAreaLight(l.color, l.intensity, Math.max(0.001, l.size[0] / 1000), Math.max(0.001, l.size[1] / 1000))
      else if (l.kind === 'spot') light = new T.SpotLight(l.color, l.intensity, 0, Math.PI / 6, 0.4, 2)
      else light = new T.PointLight(l.color, l.intensity, 0, 2)
      light.position.set(...at(l.position))
      s.add(light)
      if (l.kind === 'spot') {
        const aim = (light as Three.SpotLight).target
        aim.position.set(...at(l.target))
        s.add(aim)
        aim.updateMatrixWorld()
        Object.assign(light, { radius: Math.max(l.size[0], 1) / 2000 })
      } else light.lookAt(...at(l.target))
      light.updateMatrixWorld()
      this.lights.push(light)
    }
  }

  /** Material de una pieza (para los motores que necesitan tocarlo). */
  material(id: string): Three.MeshPhysicalMaterial | undefined {
    return this.materials.get(id)
  }

  dispose(): void {
    this.clearMeshes()
    this.env?.tex.dispose()
    for (const t of this.textures.values()) t.dispose()
    for (const m of this.materials.values()) m.dispose()
    this.textures.clear()
    this.materials.clear()
  }

  private clearMeshes(): void {
    for (const o of [...this.scene.children]) {
      const mesh = o as Three.Mesh
      if (mesh.isMesh) {
        mesh.geometry.dispose()
        if (mesh.name === BACKDROP) (mesh.material as Three.Material).dispose()
      }
      this.scene.remove(o)
    }
    this.lights.length = 0
  }

  private geometry(p: Shape): Three.BufferGeometry {
    const g = new this.T.BufferGeometry()
    g.setAttribute('position', new this.T.BufferAttribute(p.position, 3))
    g.setAttribute('normal', new this.T.BufferAttribute(p.normal, 3))
    g.setAttribute('uv', new this.T.BufferAttribute(p.uv, 2))
    g.setAttribute('tangent', new this.T.BufferAttribute(p.tangent, 4))
    g.setIndex(new this.T.BufferAttribute(p.index, 1))
    return g
  }

  private texture(px: Pixels, srgb: boolean): Three.DataTexture {
    const T = this.T
    const t = new T.DataTexture(new Uint8Array(px.data.buffer as ArrayBuffer, px.data.byteOffset, px.data.length), px.width, px.height, T.RGBAFormat, T.UnsignedByteType)
    t.wrapS = t.wrapT = T.RepeatWrapping
    t.minFilter = t.magFilter = T.LinearFilter
    if (srgb) t.colorSpace = T.SRGBColorSpace
    t.needsUpdate = true
    return t
  }

  private addBackdrop(b: RenderBounds, setup: RenderSetup, camera: EngineCamera): void {
    if (setup.backdrop === 'none') return
    const g = backdropGeometry(setup.backdrop, b, camera)
    const mesh = new this.T.Mesh(this.geometry(g), new this.T.MeshPhysicalMaterial({ color: setup.backdropColor, roughness: 0.75, specularIntensity: 0.5, side: this.T.DoubleSide }))
    this.tune(mesh.material)
    mesh.name = BACKDROP
    this.scene.add(mesh)
  }
}

/** Rumbo de la cámara (de a 15°) con que se orienta el telón: al girar más, hay que rearmarlo. */
export function backdropHeading(camera: EngineCamera): number {
  const a = Math.atan2(camera.position[0] - camera.target[0], camera.position[2] - camera.target[2])
  return (Math.round((a * 180) / Math.PI / 15) * 15 + 360) % 360
}

/**
 * Piso o telón sin fin (piso, curva y pared en una sola superficie), detrás de la escena vista desde la cámara. El radio
 * de la curva crece con la escena: con uno chico se nota el quiebre.
 */
export function backdropGeometry(kind: 'floor' | 'cyclorama', b: RenderBounds, camera: EngineCamera): Shape {
  const size = Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2], 0.05)
  const cx = (b.min[0] + b.max[0]) / 2
  const cz = (b.min[2] + b.max[2]) / 2
  // Apenas debajo de lo apoyado: dos caras en el mismo plano se mezclan.
  const y0 = b.min[1] - size * 2e-4
  const half = size * (kind === 'floor' ? 60 : 9)
  // Perfil del telón: distancia hacia atrás, altura y normal.
  const prof: Array<[number, number, number, number]> = [[-half, 0, 0, 1]]
  if (kind === 'floor') prof.push([half, 0, 0, 1])
  else {
    const back = size * 1.5
    const r = size * 1.3
    const N = 48
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * (Math.PI / 2)
      prof.push([back + r * Math.sin(a), r * (1 - Math.cos(a)), -Math.sin(a), Math.cos(a)])
    }
    prof.push([back + r, size * 7, -1, 0])
  }
  const h = (backdropHeading(camera) * Math.PI) / 180
  // Hacia atrás = en contra de la cámara; de costado, perpendicular.
  const bx = -Math.sin(h), bz = -Math.cos(h)
  const sx = Math.cos(h), sz = -Math.sin(h)
  const tris = (prof.length - 1) * 2
  const position = new Float32Array(tris * 9)
  const normal = new Float32Array(tris * 9)
  const uv = new Float32Array(tris * 6)
  const tangent = new Float32Array(tris * 12)
  let v = 0
  const put = (i: number, side: number): void => {
    const [d, y, nd, ny] = prof[i]
    position.set([cx + bx * d + sx * side * half, y0 + y, cz + bz * d + sz * side * half], v * 3)
    normal.set([bx * nd, ny, bz * nd], v * 3)
    uv.set([side * half, d + y], v * 2)
    tangent.set([sx, 0, sz, 1], v * 4)
    v++
  }
  for (let i = 0; i + 1 < prof.length; i++) for (const [k, s] of [[i, -1], [i, 1], [i + 1, 1], [i, -1], [i + 1, 1], [i + 1, -1]] as const) put(k, s)
  return { position, normal, uv, tangent, index: Uint32Array.from({ length: tris * 3 }, (_, i) => i) }
}

/** Una `PhysicalCamera` de cualquiera de los dos motores. */
export type LensCamera = Three.PerspectiveCamera & { bokehSize: number; focusDistance: number }

/** Cámara con foco, apertura y lente descentrada. */
export function applyCamera(c: LensCamera, e: EngineCamera, width: number, height: number): void {
  c.fov = e.fov
  c.aspect = width / height
  c.near = 0.001
  c.far = 1e4
  c.position.set(...e.position)
  c.lookAt(...e.target)
  // El motor rehace la proyección: el descentrado va como recorte de vista, que se conserva.
  if (e.shiftY) c.setViewOffset(width, height, 0, -e.shiftY * height, width, height)
  else c.clearViewOffset()
  c.updateProjectionMatrix()
  // Diámetro de la apertura en milímetros: focal / f, con un sensor de 24 mm de alto.
  c.bokehSize = e.fStop > 0 ? 12 / Math.tan((e.fov * Math.PI) / 360) / e.fStop : 0
  c.focusDistance = Math.max(0.01, e.focus)
  c.updateMatrixWorld(true)
}

/** Curva de tonos y exposición del render, con las constantes de la versión de three del motor. */
/**
 * La curva «Film»: AgX (que apaga las luces fuertes sin virar el color) con el contraste y la saturación de un copiado
 * fotográfico, porque sola queda lavada. Cada motor la compila en su lenguaje de shaders.
 */
export const FILM = { contrast: 1.2, saturation: 1.14 } as const

export function applyLook(T: ThreeNs, r: { toneMapping: Three.ToneMapping; toneMappingExposure: number }, setup: RenderSetup): void {
  r.toneMapping = { agx: T.CustomToneMapping, aces: T.ACESFilmicToneMapping, neutral: T.NeutralToneMapping, linear: T.LinearToneMapping }[setup.toneMapping]
  // La curva Film comprime más: con el mismo brillo medio que las otras necesita un poco más de luz.
  r.toneMappingExposure = 2 ** setup.exposure * (setup.toneMapping === 'agx' ? 1.62 : 1)
}

/** Copia lo que muestra un lienzo de GPU. Hay que llamarla en la misma tarea en que se dibujó. */
export function grabCanvas(src: HTMLCanvasElement): Pixels {
  const c = document.createElement('canvas')
  c.width = src.width
  c.height = src.height
  const q = c.getContext('2d', { willReadFrequently: true })!
  q.drawImage(src, 0, 0)
  return { width: c.width, height: c.height, data: q.getImageData(0, 0, c.width, c.height).data }
}

/** Da vuelta las filas de una lectura de la GPU (WebGL las entrega de abajo hacia arriba). */
export function flipRows(data: Float32Array, width: number, height: number): Float32Array {
  const out = new Float32Array(data.length)
  const row = width * 4
  for (let y = 0; y < height; y++) out.set(data.subarray(y * row, (y + 1) * row), (height - 1 - y) * row)
  return out
}

/** Cierra todo aunque algo falle: una biblioteca que no sabe cerrarse no puede dejar tomada la memoria del resto. */
export function closeAll(steps: ReadonlyArray<() => void>): void {
  for (const close of steps) {
    try {
      close()
    } catch (err) {
      console.warn('Render: something could not be closed.', err)
    }
  }
}
