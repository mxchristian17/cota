import * as THREE from 'three'
import { partDocument, partSolids } from '../core/parts/files'
import { designation } from '../core/parts/library'
import type { PartRecipe } from '../core/document/types'
import { onSolidsChanged, solidMesh, solidSettled } from './csg'
import { buildScene } from './realistic/convert'
import { studio } from './realistic/thumbs'

/** Imagen chica de una pieza estándar, con sus filetes y la luz del estudio. Se hacen de a una y quedan guardadas. */

const cache = new Map<string, string>()
let gpu: ReturnType<typeof studio> | null = null
let idle: ReturnType<typeof setTimeout> | undefined
let queue: Promise<unknown> = Promise.resolve()

/** Sin nada que dibujar no se ocupa la GPU: los celulares admiten pocos contextos a la vez. */
function release(): void {
  gpu?.env.dispose()
  gpu?.renderer.dispose()
  gpu?.renderer.forceContextLoss()
  gpu = null
}

/** Espera la forma exacta: el boceto trae los círculos en facetas. */
async function settled(r: PartRecipe): Promise<void> {
  const solids = partSolids(r)
  for (const e of solids) solidMesh(e.props)
  const until = performance.now() + 8000
  while (!solids.every((e) => solidSettled(e.props)) && performance.now() < until)
    await new Promise<void>((done) => {
      const end = (): void => {
        off()
        clearTimeout(t)
        done()
      }
      const off = onSolidsChanged(end)
      const t = setTimeout(end, 400)
    })
}

/** Un tornillo se muestra en diagonal, con la cabeza arriba; una tuerca, desde arriba y un poco de costado. */
const POSE = {
  long: new THREE.Vector3(-0.68, 0.5, 0.54).normalize(),
  flat: new THREE.Vector3(-0.12, 0.72, 0.68).normalize(),
}

function draw(r: PartRecipe, width: number, height: number): string {
  gpu ??= studio(width, height)
  const { renderer, env } = gpu
  const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), r.length ? POSE.long : POSE.flat)
  const metal = new THREE.MeshStandardMaterial({ color: '#c9ced4', metalness: 1, roughness: 0.3 })
  const scene = new THREE.Scene()
  scene.environment = env
  scene.background = new THREE.Color('#2b2e33')
  const box = new THREE.Box3()
  const geometries = buildScene(partDocument(r)).parts.map(({ shape, offset }) => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(shape.position.slice(), 3))
    g.setAttribute('normal', new THREE.BufferAttribute(shape.normal.slice(), 3))
    g.setIndex(new THREE.BufferAttribute(shape.index, 1))
    g.translate(offset[0], offset[1], offset[2]).applyQuaternion(turn)
    g.computeBoundingBox()
    box.union(g.boundingBox!)
    scene.add(new THREE.Mesh(g, metal))
    return g
  })
  const [size, mid] = [box.getSize(new THREE.Vector3()), box.getCenter(new THREE.Vector3())]
  const half = 0.56 * Math.max(size.y, (size.x * height) / width)
  const wide = (half * width) / height
  const cam = new THREE.OrthographicCamera(-wide, wide, half, -half, 0, 4 * size.length())
  cam.position.set(mid.x, mid.y, mid.z + 2 * size.length())
  // El doble de grande y achicada: los filetes finos no salen con dientes.
  renderer.setSize(2 * width, 2 * height, false)
  renderer.render(scene, cam)
  const out = document.createElement('canvas')
  out.width = width
  out.height = height
  const g2 = out.getContext('2d')!
  g2.imageSmoothingQuality = 'high'
  g2.drawImage(renderer.domElement, 0, 0, width, height)
  for (const g of geometries) g.dispose()
  metal.dispose()
  return out.toDataURL('image/png')
}

const keyOf = (r: PartRecipe, w: number, h: number): string => `${designation(r)}|${w}x${h}`
export const readyThumb = (r: PartRecipe, w: number, h: number): string | undefined => cache.get(keyOf(r, w, h))

/** `wanted`: si para cuando le toca ya no hace falta, no se dibuja. */
export function partThumb(r: PartRecipe, w: number, h: number, wanted: () => boolean = () => true): Promise<string | null> {
  const key = keyOf(r, w, h)
  const job = queue.then(async () => {
    if (cache.has(key)) return cache.get(key)!
    if (!wanted()) return null
    await settled(r)
    if (!wanted()) return null
    const url = draw(r, w, h)
    cache.set(key, url)
    if (cache.size > 200) cache.delete(cache.keys().next().value!)
    return url
  })
  queue = job.catch(() => null).then(() => {
    clearTimeout(idle)
    idle = setTimeout(release, 4000)
  })
  return job.catch(() => null)
}
