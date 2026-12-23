import * as THREE from 'three'
import { ISO_AZ, type CameraMode, type ViewName } from '../core/view'

const ISO_EL = Math.atan(1 / Math.SQRT2) // ~35.264°
const EL_LIMIT = 1.5533 // ~89° (evita el gimbal lock del top/bottom exacto)
/** Giro de un arrastre de todo el ancho de la vista en las órbitas (270°), y el ancho mínimo para calcularlo. */
const ORBIT_SWEEP = 1.5 * Math.PI
const ORBIT_MIN_WIDTH = 400

/** Parte visible (el canvas) de una vista más grande: tamaño de la vista entera y dónde empieza el canvas, en px. */
export interface ViewFrame {
  fullWidth: number
  fullHeight: number
  offsetX: number
  offsetY: number
}

/**
 * Controla dos cámaras (ortográfica y perspectiva) sobre un objetivo orbitable,
 * con vistas estándar (TOP/BOTTOM/FRONT/BACK/LEFT/RIGHT/ISO).
 */
/**
 * Near de la perspectiva como fracción de la distancia al objetivo. La precisión de profundidad cae con
 * d²/near: el near fijo de 0,1 daba ~2,4 mm a 2 m y ~24 cm a 20 m, y las aristas se mezclaban con las caras (puntitos
 * en *Hidden*). Proporcional, la precisión relativa es la misma a cualquier distancia; sólo se recorta lo que queda
 * más cerca de la cámara que esa fracción de la distancia al objetivo.
 */
export const PERSP_NEAR_RATIO = 1e-3
/** Far de la perspectiva: lejos de todo dibujo (no cambia la precisión, que depende del near). */
export const PERSP_FAR_MIN = 1_000_000

/** Campo de visión vertical en grados; `level` = mira a nivel, con la lente corrida (verticales derechas). */
export interface Lens {
  fov: number
  level: boolean
}

/** Campo de visión de la perspectiva del modelo, en grados. */
const DEFAULT_FOV = 50

export class CameraController {
  readonly ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, -100000, 100000)
  readonly persp = new THREE.PerspectiveCamera(DEFAULT_FOV, 1, 0.1, 1_000_000)
  mode: CameraMode = 'ortho'
  readonly target = new THREE.Vector3(0, 0, 0)
  radius = 200
  /** Rango del zoom (alto visible). Los viewports de layout lo amplían: escalas 1:5000 o 100:1. */
  minRadius = 1
  maxRadius = 500_000
  az = -Math.PI / 2
  el = Math.PI / 2
  private width = 1
  private height = 1
  /**
   * Recorte de una vista más grande que su canvas (viewport de layout que se sale de la pantalla): la vista
   * mide `fullWidth × fullHeight` px y el canvas muestra la parte que empieza en `offsetX, offsetY`. La cámara (objetivo,
   * alto visible, ángulos) sigue siendo la de la vista entera; sólo se dibuja el pedazo visible.
   */
  frame: ViewFrame | null = null

  get camera(): THREE.Camera {
    return this.mode === 'ortho' ? this.ortho : this.persp
  }

  private get orthoHeight(): number {
    return this.radius
  }

  /** Ancho y alto en px de la vista entera (con recorte, más que el canvas). */
  private get viewWidth(): number {
    return this.frame?.fullWidth ?? this.width
  }
  private get viewPxHeight(): number {
    return this.frame?.fullHeight ?? this.height
  }

  /** Proporción ancho / alto de la vista entera. */
  get viewAspect(): number {
    return this.viewWidth / this.viewPxHeight
  }

  worldPerPx(): number {
    if (this.mode === 'ortho') return this.orthoHeight / this.viewPxHeight
    return (2 * this.radius * Math.tan(((this.persp.fov * Math.PI) / 180) / 2)) / this.viewPxHeight
  }

  /** Mundo por píxel a la profundidad de `p` (en perspectiva lo lejano se ve más chico). */
  worldPerPxAt(p: { x: number; y: number; z: number }): number {
    if (this.mode === 'ortho') return this.worldPerPx()
    const cam = this.persp
    const dir = new THREE.Vector3()
    cam.getWorldDirection(dir)
    const d = Math.max(1e-6, new THREE.Vector3(p.x, p.y, p.z).sub(cam.position).dot(dir))
    return (2 * d * Math.tan(((cam.fov * Math.PI) / 180) / 2)) / this.height
  }

  setSize(w: number, h: number): void {
    this.width = Math.max(1, w)
    this.height = Math.max(1, h)
    this.update()
  }

  get pxWidth(): number {
    return this.width
  }
  get pxHeight(): number {
    return this.height
  }

  private readonly ndcScratch = new THREE.Vector3()

  /** Lente de una cámara de render, o null = la de siempre. */
  private lens: Lens | null = null
  setLens(lens: Lens | null): void {
    this.lens = lens
    this.persp.fov = lens?.fov ?? DEFAULT_FOV
    this.update()
  }

  /** Proyecta un punto de mundo a píxeles del canvas (origen arriba-izquierda). null si queda detrás. */
  project(v: THREE.Vector3): [number, number] | null {
    const ndc = this.ndcScratch.copy(v).project(this.camera) // sin copia nueva: el snap proyecta miles de puntos por cuadro
    if (ndc.z > 1) return null // detrás de la cámara / más allá del far
    return [(ndc.x * 0.5 + 0.5) * this.width, (-ndc.y * 0.5 + 0.5) * this.height]
  }

  /** Encuadra una caja 3D en la vista actual (extents/window), independiente de la orientación. */
  fitBounds(box: THREE.Box3, pad = 1.2): void {
    if (box.isEmpty()) return
    const center = new THREE.Vector3()
    box.getCenter(center)
    this.target.copy(center)
    const size = new THREE.Vector3()
    box.getSize(size)
    const sphere = Math.max(size.length() / 2, 1) // radio de esfera envolvente
    const aspect = this.viewAspect
    if (this.mode === 'persp') {
      const halfFov = ((this.persp.fov * Math.PI) / 180) / 2
      const distV = (sphere * pad) / Math.tan(halfFov)
      const distH = (sphere * pad) / (Math.tan(halfFov) * aspect)
      this.radius = Math.min(this.maxRadius, Math.max(this.minRadius, distV, distH))
    } else {
      // Paralela: la extensión de la caja **proyectada en pantalla** (como ZOOM Extents/Window del
      // CAD clásico), no la esfera envolvente, que dejaba el dibujo chico y la ventana mal encuadrada.
      this.update()
      this.camera.updateMatrixWorld(true)
      const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0)
      const up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1)
      let [w, h] = [0, 0]
      for (const x of [box.min.x, box.max.x])
        for (const y of [box.min.y, box.max.y])
          for (const z of [box.min.z, box.max.z]) {
            const d = new THREE.Vector3(x, y, z).sub(center)
            w = Math.max(w, Math.abs(d.dot(right)) * 2)
            h = Math.max(h, Math.abs(d.dot(up)) * 2)
          }
      const fit = Math.max(h, w / aspect, 1e-6) * pad
      this.radius = Math.min(this.maxRadius, Math.max(this.minRadius, fit))
    }
    this.update()
  }

  /** "Arriba" fijado por una vista en planta de una UCS (PLAN); lo borra cualquier otra vista u órbita. */
  private upOverride: THREE.Vector3 | null = null

  /** "Arriba" fijado (PLAN) o null: se guarda con la vista (ZOOM Previous, vistas guardadas). */
  get fixedUp(): [number, number, number] | null {
    return this.upOverride ? [this.upOverride.x, this.upOverride.y, this.upOverride.z] : null
  }

  set fixedUp(v: [number, number, number] | null) {
    this.upOverride = v ? new THREE.Vector3(...v) : null
  }

  /** Alto visible (unidades de mundo) en el plano del objetivo. */
  get viewHeight(): number {
    return this.mode === 'ortho' ? this.orthoHeight : 2 * this.radius * Math.tan(((this.persp.fov * Math.PI) / 180) / 2)
  }

  /** Fija el alto visible (en perspectiva, la distancia que lo da). */
  set viewHeight(h: number) {
    const r = this.mode === 'ortho' ? h : h / (2 * Math.tan(((this.persp.fov * Math.PI) / 180) / 2))
    this.radius = Math.min(this.maxRadius, Math.max(this.minRadius, r))
    this.update()
  }

  /** Vista en planta de una UCS: mira a lo largo de −Z de la UCS con su Y hacia arriba. */
  setPlan(z: [number, number, number], y: [number, number, number]): void {
    this.az = Math.atan2(z[1], z[0])
    this.el = Math.asin(Math.max(-1, Math.min(1, z[2])))
    // Con la Z casi vertical el acimut no está definido: se toma el de la Y (así coincide con TOP).
    if (Math.abs(z[2]) > 1 - 1e-9) this.az = Math.atan2(-y[1], -y[0])
    this.upOverride = new THREE.Vector3(...y)
    this.update()
  }

  /** "Arriba" de la pantalla: Z; en planta, +Y (TOP) o −Y (BOTTOM: la X queda a la derecha, como el CAD clásico). */
  private upVector(): THREE.Vector3 {
    if (this.upOverride) return this.upOverride.clone()
    if (Math.abs(this.el) <= EL_LIMIT) return new THREE.Vector3(0, 0, 1)
    return new THREE.Vector3(0, this.el > 0 ? 1 : -1, 0)
  }

  /** Vista estándar. Conserva la proyección actual (paralela o perspectiva), como el CAD clásico (D5). */
  setView(name: ViewName): CameraMode {
    this.upOverride = null
    switch (name) {
      case 'TOP':
        this.az = -Math.PI / 2
        this.el = Math.PI / 2
        break
      case 'BOTTOM':
        this.az = -Math.PI / 2
        this.el = -Math.PI / 2
        break
      case 'FRONT':
        this.az = -Math.PI / 2
        this.el = 0
        break
      case 'BACK':
        this.az = Math.PI / 2
        this.el = 0
        break
      case 'RIGHT':
        this.az = 0
        this.el = 0
        break
      case 'LEFT':
        this.az = Math.PI
        this.el = 0
        break
      case 'ISO':
      case 'SWISO':
      case 'NEISO':
      case 'NWISO':
        this.az = ISO_AZ[name]!
        this.el = ISO_EL
        break
    }
    this.update()
    return this.mode
  }

  /** Mira desde un azimut y una elevación cualquiera (aristas y esquinas del cubo desplegado). */
  setAngles(az: number, el: number): void {
    this.upOverride = null
    this.az = az
    this.el = el
    this.update()
  }

  setMode(m: CameraMode): void {
    this.mode = m
    this.update()
  }

  /**
   * Radianes por píxel de las órbitas: un arrastre de todo el ancho de la vista gira 270° (`ORBIT_SWEEP`). Con 0,01 fijo
   * 60 px giraban ~35° por eje y la vista se escapaba (R36); el mínimo de ancho deja el teléfono como estaba.
   */
  orbitRate(): number {
    return ORBIT_SWEEP / Math.max(ORBIT_MIN_WIDTH, this.viewWidth)
  }

  orbit(dxPx: number, dyPx: number): void {
    this.upOverride = null
    const k = this.orbitRate()
    this.az -= dxPx * k
    this.el = Math.max(-EL_LIMIT, Math.min(EL_LIMIT, this.el + dyPx * k))
    this.update()
  }

  /**
   * Órbita como `orbit`, pero alrededor de `pivot` (lo seleccionado): la vista gira con ese punto quieto en la pantalla,
   * en vez de girar alrededor del centro de la vista.
   */
  orbitAbout(dxPx: number, dyPx: number, pivot: THREE.Vector3): void {
    const k = this.orbitRate()
    const az = this.az - dxPx * k
    const el = Math.max(-EL_LIMIT, Math.min(EL_LIMIT, this.el + dyPx * k))
    // El mismo giro que lleva la dirección de vista de (az, el) a la nueva: primero en planta, después en altura.
    const yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), az - this.az)
    const pitch = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(-Math.sin(az), Math.cos(az), 0), -(el - this.el))
    this.target.sub(pivot).applyQuaternion(pitch.multiply(yaw)).add(pivot)
    this.upOverride = null
    this.az = az
    this.el = el
    this.update()
  }

  /**
   * Órbita libre (3DFORBIT): gira la vista alrededor de los ejes de la pantalla sin el límite del polo; la vertical de
   * la cámara acompaña el giro (la vista puede quedar inclinada, como en el CAD clásico).
   */
  freeOrbit(dxPx: number, dyPx: number): void {
    const eye = this.eye().sub(this.target).normalize()
    const up = this.upVector().normalize()
    const right = new THREE.Vector3().crossVectors(up, eye).normalize()
    const k = this.orbitRate()
    const q = new THREE.Quaternion()
      .setFromAxisAngle(up, -dxPx * k)
      .multiply(new THREE.Quaternion().setFromAxisAngle(right, -dyPx * k))
    eye.applyQuaternion(q)
    const newUp = up.applyQuaternion(q).normalize()
    this.az = Math.atan2(eye.y, eye.x)
    this.el = Math.asin(Math.max(-1, Math.min(1, eye.z)))
    this.upOverride = newUp
    this.update()
  }

  pan(dxPx: number, dyPx: number): void {
    const wpp = this.worldPerPx()
    const e = this.camera.matrixWorld.elements
    const right = new THREE.Vector3(e[0], e[1], e[2])
    const up = new THREE.Vector3(e[4], e[5], e[6])
    this.target.addScaledVector(right, -dxPx * wpp)
    this.target.addScaledVector(up, dyPx * wpp)
    this.update()
  }

  zoom(factor: number): void {
    this.radius = Math.min(this.maxRadius, Math.max(this.minRadius, this.radius * factor))
    this.update()
  }

  /** Dirección de vista (del target hacia dónde mira la cámara), normalizada. */
  viewDirection(): THREE.Vector3 {
    return this.target.clone().sub(this.eye()).normalize()
  }

  private eye(): THREE.Vector3 {
    const ce = Math.cos(this.el)
    const se = Math.sin(this.el)
    const ca = Math.cos(this.az)
    const sa = Math.sin(this.az)
    const dir = new THREE.Vector3(ce * ca, ce * sa, se)
    return this.target.clone().addScaledVector(dir, this.radius)
  }

  update(): void {
    const aspect = this.viewAspect
    const eye = this.eye()
    const up = this.upVector()

    this.persp.aspect = aspect
    this.persp.near = this.radius * PERSP_NEAR_RATIO
    this.persp.far = Math.max(PERSP_FAR_MIN, this.radius * 10)
    this.persp.position.copy(eye)
    this.persp.up.copy(up)
    this.persp.lookAt(this.target)
    this.persp.updateProjectionMatrix()

    const halfH = this.orthoHeight / 2
    const halfW = halfH * aspect
    // Profundidad suficiente para que el objetivo quede dentro del frustum aun con zoom muy alejado.
    const depth = Math.max(100_000, this.radius * 4)
    this.ortho.near = -depth
    this.ortho.far = depth
    this.ortho.left = -halfW
    this.ortho.right = halfW
    this.ortho.top = halfH
    this.ortho.bottom = -halfH
    this.ortho.position.copy(eye)
    this.ortho.up.copy(up)
    this.ortho.lookAt(this.target)
    this.ortho.updateProjectionMatrix()
    // Con recorte, cada cámara dibuja sólo la parte de la vista que cae en el canvas (las dos recalculan su proyección).
    const f = this.frame
    for (const cam of [this.persp, this.ortho]) {
      if (f) cam.setViewOffset(f.fullWidth, f.fullHeight, f.offsetX, f.offsetY, this.width, this.height)
      else if (cam.view?.enabled) cam.clearViewOffset()
    }
    if (this.lens?.level) {
      // Verticales derechas: la cámara mira a nivel y la lente se corre hasta que el objetivo quede en el centro.
      const flat = Math.hypot(this.target.x - eye.x, this.target.y - eye.y)
      const m = this.persp.projectionMatrix
      this.persp.lookAt(this.target.x, this.target.y, eye.z)
      m.elements[9] += (m.elements[5] * (this.target.z - eye.z)) / Math.max(flat, 1e-9)
      this.persp.projectionMatrixInverse.copy(m).invert()
    }
  }

  rayFromNdc(nx: number, ny: number): THREE.Ray {
    const rc = new THREE.Raycaster()
    rc.setFromCamera(new THREE.Vector2(nx, ny), this.camera)
    // En paralela, three.js arranca el rayo en el plano de la cámara, pero esta vista también muestra lo que queda
    // detrás de ella (near negativo): al acercarse con la rueda, la cámara puede quedar delante de la geometría y el
    // rayo no la alcanzaba (no se podía elegir ni marcar puntos sobre ella). Sale del plano near.
    if (this.mode === 'ortho') rc.ray.origin.set(nx, ny, -1).unproject(this.camera)
    return rc.ray
  }
}
