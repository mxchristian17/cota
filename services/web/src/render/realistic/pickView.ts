import * as THREE from 'three'
import { MeshBVH, acceleratedRaycast, type MeshBVHOptions } from 'three-mesh-bvh'
import { paramOf } from '../../core/materials/material'
import { fitOrbit, orbitPosition, type Orbit, type P3 } from './camera'
import { attachOrbit } from './orbitControls'
import type { RenderScene, Shape } from './types'

/** Con más triángulos que esto, sin las aristas de cada pieza: pesan tanto como el modelo. */
const MAX_OUTLINED = 300_000

export interface PickHost {
  /** Clic: suma (o con Shift quita) la pieza; null = clic en el vacío. */
  pick(id: string | null, remove: boolean): void
  pickMany(ids: string[], remove: boolean): void
}

interface Piece {
  id: string
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>
  edges: THREE.LineSegments
}

const FOV = 32
const INK = new THREE.Color('#4d7dff')

/**
 * Vista del modelo dentro del render: liviana (sin trazado de rayos), para girar y elegir piezas. También resuelve qué
 * pieza hay bajo un punto de la imagen del render.
 */
export class PickView {
  readonly canvas: HTMLCanvasElement
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.001, 1e4)
  private readonly group = new THREE.Group()
  private readonly ray = new THREE.Raycaster()
  private readonly detach: () => void
  private pieces: Piece[] = []
  private view: Orbit | null = null
  private bounds: RenderScene['bounds'] | null = null
  private raf = 0
  private chosen = new Set<string>()
  /** Ventana de selección en píxeles, para dibujarla. */
  onBox: ((r: { x0: number; y0: number; x1: number; y1: number } | null) => void) | null = null

  constructor(private readonly host: PickHost) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    this.canvas = this.renderer.domElement
    const sky = new THREE.HemisphereLight('#ffffff', '#8b8f98', 2.1)
    const key = new THREE.DirectionalLight('#ffffff', 1.9)
    key.position.set(-1.5, 3, 2.5)
    this.scene.add(sky, key, this.group)
    this.detach = attachOrbit(this.canvas, {
      orbit: () => this.view ?? { target: [0, 0, 0], az: 0, el: 0, dist: 1 },
      move: (o) => {
        this.view = o
        this.draw()
      },
      viewHeight: () => 2 * Math.tan((FOV * Math.PI) / 360) * (this.view?.dist ?? 1),
      click: (x, y, remove) => this.host.pick(this.at(x, y), remove),
      box: (r, phase, remove) => {
        this.onBox?.(phase === 'drag' ? r : null)
        if (phase === 'end') this.host.pickMany(this.inBox(r), remove)
      },
      double: () => this.fit(),
    })
  }

  setSize(w: number, h: number): void {
    if (w < 2 || h < 2) return
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    if (this.bounds && !this.view) this.fit()
    this.draw()
  }

  setScene(s: RenderScene): void {
    this.clear()
    // Sin filos ni texturas, y las piezas iguales comparten geometría.
    const many = s.parts.reduce((n, p) => n + p.shape.index.length / 3, 0) > MAX_OUTLINED
    const made = new Map<Shape, { g: THREE.BufferGeometry; e: THREE.BufferGeometry }>()
    for (const p of s.parts) {
      let shared = made.get(p.shape)
      if (!shared) {
        const g = new THREE.BufferGeometry()
        g.setAttribute('position', new THREE.BufferAttribute(p.shape.position as Float32Array<ArrayBuffer>, 3))
        g.setAttribute('normal', new THREE.BufferAttribute(p.shape.normal as Float32Array<ArrayBuffer>, 3))
        g.setIndex(new THREE.BufferAttribute(p.shape.index as Uint32Array<ArrayBuffer>, 1))
        made.set(p.shape, (shared = { g, e: many ? new THREE.BufferGeometry() : new THREE.EdgesGeometry(g, 28) }))
      }
      const mesh = new THREE.Mesh(shared.g, new THREE.MeshStandardMaterial({ roughness: 0.75, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }))
      mesh.raycast = acceleratedRaycast
      const edges = new THREE.LineSegments(shared.e, new THREE.LineBasicMaterial({ color: '#1a1c1f', transparent: true, opacity: 0.4 }))
      mesh.position.set(...p.offset)
      edges.position.set(...p.offset)
      mesh.updateMatrixWorld()
      mesh.userData.id = p.id
      this.group.add(mesh, edges)
      this.pieces.push({ id: p.id, mesh, edges })
    }
    const had = this.bounds
    this.bounds = s.parts.length ? s.bounds : null
    this.setColors(s)
    if (!had && this.canvas.width > 2) this.fit()
    this.draw()
  }

  /** Color de cada pieza según su material (sin reacomodar nada). */
  setColors(s: RenderScene): void {
    s.parts.forEach((p, i) => {
      const m = s.materials.get(p.material)
      const q = this.pieces[i]
      if (!m || !q) return
      q.mesh.material.color.set(paramOf(m, 'emission') > 0 ? paramOf(m, 'emissionColor') : paramOf(m, 'color'))
      const clear = paramOf(m, 'transmission') > 0.5 || paramOf(m, 'opacity') < 0.6
      q.mesh.material.transparent = clear
      q.mesh.material.opacity = clear ? 0.35 : 1
    })
    this.setSelection([...this.chosen])
  }

  setSelection(ids: readonly string[]): void {
    this.chosen = new Set(ids)
    for (const p of this.pieces) {
      const on = this.chosen.has(p.id)
      p.mesh.material.emissive.copy(INK).multiplyScalar(on ? 0.45 : 0)
      const line = p.edges.material as THREE.LineBasicMaterial
      line.color.set(on ? '#a9c0ff' : '#1a1c1f')
      line.opacity = on ? 1 : 0.4
    }
    this.draw()
  }

  fit(): void {
    if (!this.bounds) return
    this.view = fitOrbit(this.bounds, this.view?.az ?? -0.6, this.view?.el ?? 0.38, FOV, this.camera.aspect, 1.15)
    this.draw()
  }

  getView(): Orbit | null {
    return this.view
  }

  /** Pone la vista en un ángulo (los botones Front, Top…). */
  look(az: number, el: number): void {
    if (this.view) this.view = { ...this.view, az, el }
    this.fit()
  }

  /** Pieza bajo un punto de esta vista, en píxeles. */
  at(x: number, y: number): string | null {
    this.place()
    const ndc = new THREE.Vector2((x / this.canvas.clientWidth) * 2 - 1, 1 - (y / this.canvas.clientHeight) * 2)
    this.ray.setFromCamera(ndc, this.camera)
    return this.hit()?.id ?? null
  }

  /** Primera pieza que toca un rayo, y dónde (para la imagen del render). */
  cast(origin: P3, dir: P3): { id: string; point: P3 } | null {
    this.ray.set(new THREE.Vector3(...origin), new THREE.Vector3(...dir).normalize())
    return this.hit()
  }

  private hit(): { id: string; point: P3 } | null {
    this.ray.firstHitOnly = true
    // `indirect`: el índice es el de la escena, que también usa el motor; reordenarlo le rompería el suyo.
    for (const p of this.pieces) p.mesh.geometry.boundsTree ??= new MeshBVH(p.mesh.geometry, { indirect: true } as MeshBVHOptions)
    const h = this.ray.intersectObjects(this.pieces.map((p) => p.mesh), false)[0]
    return h ? { id: h.object.userData.id as string, point: [h.point.x, h.point.y, h.point.z] } : null
  }

  /** Piezas en una ventana: de izquierda a derecha, las contenidas; al revés, también las que toca. */
  private inBox(r: { x0: number; y0: number; x1: number; y1: number }): string[] {
    this.place()
    const [w, h] = [this.canvas.clientWidth, this.canvas.clientHeight]
    const crossing = r.x1 < r.x0
    const [lx, hx] = [Math.min(r.x0, r.x1), Math.max(r.x0, r.x1)]
    const [ly, hy] = [Math.min(r.y0, r.y1), Math.max(r.y0, r.y1)]
    const v = new THREE.Vector3()
    const out = new Set<string>()
    const partial = new Set<string>()
    for (const p of this.pieces) {
      const pos = p.mesh.geometry.getAttribute('position')
      let inside = 0
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).add(p.mesh.position).project(this.camera)
        const x = ((v.x + 1) / 2) * w
        const y = ((1 - v.y) / 2) * h
        if (v.z < 1 && x >= lx && x <= hx && y >= ly && y <= hy) inside++
      }
      if (inside === pos.count || (crossing && inside > 0)) out.add(p.id)
      if (inside < pos.count) partial.add(p.id)
    }
    // Captura: también una cara grande que la ventana cruza sin tomar ningún vértice.
    if (crossing) for (let i = 0; i <= 6; i++) for (let j = 0; j <= 6; j++) {
      const id = this.at(lx + ((hx - lx) * i) / 6, ly + ((hy - ly) * j) / 6)
      if (id) out.add(id)
    }
    else for (const id of partial) out.delete(id)
    return [...out]
  }

  private place(): void {
    if (!this.view) return
    this.camera.position.set(...orbitPosition(this.view))
    this.camera.lookAt(...this.view.target)
    this.camera.near = this.view.dist / 500
    this.camera.far = this.view.dist * 100
    this.camera.updateProjectionMatrix()
    this.camera.updateMatrixWorld()
  }

  private draw(): void {
    if (this.raf) return
    this.raf = requestAnimationFrame(() => {
      this.raf = 0
      this.place()
      this.renderer.render(this.scene, this.camera)
    })
  }

  private clear(): void {
    for (const p of this.pieces) {
      p.mesh.geometry.dispose()
      p.mesh.material.dispose()
      p.edges.geometry.dispose()
      ;(p.edges.material as THREE.Material).dispose()
    }
    this.group.clear()
    this.pieces = []
  }

  dispose(): void {
    cancelAnimationFrame(this.raf)
    this.detach()
    this.clear()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
  }
}
