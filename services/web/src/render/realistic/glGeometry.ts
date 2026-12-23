import * as THREE from 'three'
import { MeshBVH, SAH, type MeshBVHOptions } from 'three-mesh-bvh'

/**
 * La escena del motor WebGL 2 en una sola malla, armada derecho desde las piezas. La biblioteca del motor guarda cuatro
 * copias de cada vértice y no las suelta: un modelo de cientos de miles de triángulos ocupaba 700 MB, y un celular cierra
 * la página. Acá se escribe una vez, y lo que ya está en la GPU se suelta.
 */
export interface Merged {
  geometry: THREE.BufferGeometry
  materials: THREE.Material[]
  bvh: MeshBVH
  bvhChanged: true
}

type Piece = THREE.Mesh<THREE.BufferGeometry, THREE.Material>

const piecesOf = (scene: THREE.Object3D): Piece[] => scene.children.filter((c): c is Piece => (c as THREE.Mesh).isMesh)

/** Las piezas sólo están corridas (`SceneBuilder`): sin giros ni escala. */
export function mergePieces(scene: THREE.Object3D): Merged {
  const pieces = piecesOf(scene)
  let [vertices, corners] = [0, 0]
  for (const m of pieces) {
    vertices += m.geometry.attributes.position.count
    corners += m.geometry.index!.count
  }
  const materials = [...new Set(pieces.map((m) => m.material))]
  const at = new Map(materials.map((m, i) => [m, i]))
  const position = new Float32Array(3 * vertices)
  const index = new Uint32Array(corners)
  const which = materials.length <= 255 ? new Uint8Array(vertices) : new Uint16Array(vertices)
  let [v, c] = [0, 0]
  for (const m of pieces) {
    const p = m.geometry.attributes.position.array
    const ix = m.geometry.index!.array
    const { x, y, z } = m.position
    for (let i = 0; i < p.length; i += 3) {
      position[3 * v + i] = p[i] + x
      position[3 * v + i + 1] = p[i + 1] + y
      position[3 * v + i + 2] = p[i + 2] + z
    }
    for (let i = 0; i < ix.length; i++) index[c + i] = ix[i] + v
    which.fill(at.get(m.material)!, v, v + p.length / 3)
    v += p.length / 3
    c += ix.length
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3))
  geometry.setAttribute('materialIndex', new THREE.BufferAttribute(which, 1))
  geometry.setIndex(new THREE.BufferAttribute(index, 1))
  const bvh = new MeshBVH(geometry, { strategy: SAH, maxLeafTris: 1 } as MeshBVHOptions)
  return { geometry, materials, bvh, bvhChanged: true }
}

/** Normal, tangente, UV y color (blanco) de cada vértice, una capa cada uno, en el orden de `mergePieces`. */
export function writeAttributes(scene: THREE.Object3D, tex: THREE.DataArrayTexture): void {
  const pieces = piecesOf(scene)
  const side = Math.ceil(Math.sqrt(pieces.reduce((n, m) => n + m.geometry.attributes.position.count, 0))) || 1
  const layer = 4 * side * side
  const data = new Float32Array(4 * layer)
  let v = 0
  for (const { geometry } of pieces) {
    const { normal, tangent, uv } = geometry.attributes
    const count = normal.count
    for (let i = 0; i < count; i++) {
      const o = 4 * (v + i)
      for (let k = 0; k < 3; k++) data[o + k] = normal.array[3 * i + k]
      data[2 * layer + o] = uv.array[2 * i]
      data[2 * layer + o + 1] = uv.array[2 * i + 1]
    }
    data.set(tangent.array, layer + 4 * v)
    v += count
  }
  data.fill(1, 3 * layer)
  tex.dispose()
  Object.assign(tex.image, { data, width: side, height: side, depth: 4 })
  tex.needsUpdate = true
}

/** Sube las texturas a la GPU y suelta su copia en memoria. */
export function handOver(renderer: THREE.WebGLRenderer, textures: THREE.Texture[]): void {
  for (const t of textures) {
    renderer.initTexture(t)
    ;(t.image as { data: unknown }).data = null
  }
}
